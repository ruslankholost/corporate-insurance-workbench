import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { freshDb } from "./db";
import { scripted } from "./models";
import { compare, recommend, takeOut } from "@/lib/alternatives";
import { analyseCase, listAnalyses, stateOf } from "@/lib/analysis";
import { CALCULATORS } from "@/lib/calculations";
import { calculationsOf, runInCase } from "@/lib/case-calculations";
import { addFact, addParty, changeFact, createCase, deleteCase, getCase, removeFact, removeParty, renameCase, type FactState, type NewFact } from "@/lib/cases";
import { torontoDay } from "@/lib/checks";
import { CARRIED, copyCase, differenceOf } from "@/lib/copies";
import { listReviews, recordReview } from "@/lib/escalations";
import { gateway } from "@/lib/gateway";
import { home } from "@/lib/home";
import { parseTemplate } from "@/lib/scenarios";
import { getStructure, removePart, savePart, type Structure } from "@/lib/structure";

// Made-up templates. The law in them is beside the point here: what a change to a case does shows in the
// issues, the required facts, the escalation rules, the alternatives and the runs.
const ASKED = {
  ownership: "Who holds what percentage of each share class",
  agreement: "Whether an agreement is in place and what it says",
  value: "What the shares are worth today",
  means: "What each shareholder could pay from their own money",
  role: "What the key person does that nobody else can",
  backup: "Who could step in for the key person",
};
type Asked = keyof typeof ASKED;
const asked = (critical: Asked[], rest: Asked[] = []) => [...critical.map((id) => ({ id, fact: ASKED[id], critical: true })), ...rest.map((id) => ({ id, fact: ASKED[id], critical: false }))];
const rest = {
  forbidden: [{ id: "all-counts", statement: "All of the proceeds count.", law: ["basis"] }],
  sources: [{ id: "basis", point: "Proceeds count only above the cost basis of the policy.", passages: [{ source: "made-up-act", place: "1", words: "count only above the cost basis" }] }],
};
const CDA = "cda-life-insurance-proceeds";
const FLAG = "The agreement is older than the present ownership.";
const TAX = "Always before a recommendation: how the buy-out is taxed.";
const DEBT = "The corporation has heavy debt.";
const REPLACING = "The cost of replacing the key person is to be estimated.";
const NO_INSURANCE = { id: "no-insurance", title: "No insurance", how: "No policy is bought. Whoever buys pays from what they have when it happens.", addresses: "Nothing is paid now, and the estate waits for its money.", cash: "Nothing now. The whole price at the death.", facts: ["ownership", "means"], reviews: [], illustration: false, law: [] };
const BUY_BACK = {
  id: "made-up-buy-back", title: "A made-up buy-back", topic: "buy-sell",
  trigger: "A corporation has two or more shareholders, and it is to buy back the shares of one who dies.",
  required_facts: asked(["ownership", "agreement", "value"], ["means"]),
  red_flags: [{ id: "old", flag: FLAG, law: [] }],
  alternatives: [
    { id: "redemption", title: "The corporation buys the shares back", how: "The corporation owns the policies and pays the estate.", addresses: "The estate is paid at once.", cash: "Premiums, paid by the corporation.", facts: ["ownership", "agreement", "value"], reviews: ["CPA"], illustration: true, law: [] },
    { id: "cross-purchase", title: "The survivors buy the shares", how: "Each shareholder owns a policy on the other.", addresses: "The estate is paid at once, and the money stays out of the corporation.", cash: "Premiums, paid by each shareholder.", facts: ["ownership", "value", "means"], reviews: ["CPA"], illustration: true, law: [] },
    NO_INSURANCE,
  ],
  escalations: [{ id: "tax", role: "CPA", when: TAX }, { id: "debt", role: "CORPORATE_LAWYER", when: DEBT }],
  calculators: [{ id: CDA, alternatives: ["redemption"] }],
  ...rest,
};
const KEY_PERSON = {
  id: "made-up-key-person", title: "A made-up key person", topic: "key-person",
  trigger: "The business depends on the work of one person.",
  required_facts: asked(["role", "backup"]),
  red_flags: [{ id: "nobody", flag: "Nobody else knows the customers.", law: [] }],
  alternatives: [
    { id: "key-policy", title: "A policy on the key person", how: "The corporation owns it.", addresses: "Money to hire a replacement.", cash: "Premiums.", facts: ["role", "backup"], reviews: ["MGA_SPECIALIST"], illustration: true, law: [] },
    { ...NO_INSURANCE, how: "No policy is bought. The business carries the loss.", facts: ["role"] },
  ],
  escalations: [{ id: "replacement", role: "CPA", when: REPLACING }],
  ...rest,
};

// What a case says of each required fact, when it says it, and three more things a case may say.
const SAID: Record<Exclude<Asked, "backup">, string> = {
  ownership: "Shareholder A and Shareholder B each hold half of the common shares.",
  agreement: "The shareholders signed an agreement in 2021: the corporation buys the shares of one who dies.",
  value: "A valuator put the shares of each shareholder at $2,000,000.",
  means: "Neither shareholder could pay more than $200,000 from their own money.",
  role: "Shareholder A brings in most of the sales.",
};
const SIGNED_EARLY = "The agreement was signed before Shareholder B bought in.";
const OWES = "The corporation owes its bank more than it earns in a year.";
const DEATH = "Death of Shareholder A assumed on 2026-12-31, for planning.";
const REASONS = "The corporation can carry the premiums, and the agreement already says it buys the shares.";

let db: PGlite;
const numbered = (opens: string, closes: string) => (prompt: string, words: string) => {
  const line = prompt.split("\n").find((l) => l.startsWith(opens) && l.includes(words));
  return line ? Number(line.slice(opens.length, line.indexOf(closes))) : null;
};
// The stand-in analysing model reads the case for what it says. A case that says who holds the shares raises the
// buy-back, and one that says what the key person does raises the key person. The red flag of the buy-back
// shows when the case says the agreement was signed early. The case goes to the CPA for every buy-back, which
// waits on what the shares are worth, and to the corporate lawyer when it says the corporation owes its bank.
const reads = (p: string) => {
  const [line, template, fact, rule] = [(words: string) => numbered("[", "]")(p, words), (title: string) => numbered("Template T", ":")(p, title), (id: Asked) => numbered("Q", ".")(p, ASKED[id]), (when: string) => numbered("E", ".")(p, when)];
  const [holds, sells] = [line(SAID.ownership), line(SAID.role)];
  return {
    issues: [...(holds ? [{ template: template(BUY_BACK.title), raised_by: [holds] }] : []), ...(sells ? [{ template: template(KEY_PERSON.title), raised_by: [sells] }] : [])],
    red_flags: holds && line(SIGNED_EARLY) ? [{ flag: numbered("R", ".")(p, FLAG), matched_by: [line(SIGNED_EARLY)] }] : [],
    required_facts: (Object.keys(SAID) as (keyof typeof SAID)[]).flatMap((id) => (fact(id) && line(SAID[id]) ? [{ fact: fact(id), stated_by: [line(SAID[id])], gives: "ALL" }] : [])),
    escalations: [
      ...(holds ? [{ rule: rule(TAX), shown_by: [holds], waits_on: [fact("value")] }] : []),
      ...(holds && line(OWES) ? [{ rule: rule(DEBT), shown_by: [line(OWES)], waits_on: [] }] : []),
      ...(sells ? [{ rule: rule(REPLACING), shown_by: [sells], waits_on: [] }] : []),
    ],
  };
};
// The model that checks a text finds nothing in these made-up cases, and the one that brings the law under the
// issues picks nothing: that is test/law.test.ts.
const models = () => gateway(db, scripted({
  answer: (prompt, ask) => (ask.work === "analysing" ? reads(prompt) : ask.work === "grounding" ? { points: [], states_law: [], forbidden: [] } : { hits: [] }),
}));
const modelCalls = async () => (await db.query<{ n: number }>(`select count(*)::int as n from model_calls`)).rows[0].n;

beforeAll(async () => {
  db = await freshDb();
  const rows = [BUY_BACK, KEY_PERSON].map((t) => parseTemplate(structuredClone(t))).map((t) => ({ id: t.id, topic: t.topic, body: t, sha256: createHash("sha256").update(JSON.stringify(t)).digest("hex") }));
  await db.query(`insert into scenario_templates (id, topic, body, sha256) select id, topic, body, sha256 from jsonb_to_recordset($1::jsonb) as t(id text, topic text, body jsonb, sha256 text)`, [JSON.stringify(rows)]);
  await db.query(`insert into rule_versions (rule, version, figures, effective_from, effective_to, status, claim_id) values ('federal-cda-life-insurance-proceeds', 'from-2010', '{}'::jsonb, '2010-07-01', null, 'ENACTED', null)`);
});
afterAll(async () => { await db.close(); });

const TITLE = "Two partners, a holding company and a trust";
const FACTS: NewFact[] = [
  { text: "Shareholder A and Shareholder B started the business together.", state: "KNOWN", origin: "CLIENT_SAID", gives: null },
  { text: "Death of Shareholder A assumed on 2026-12-31, for planning.", state: "ASSUMED", origin: "ADVISOR_ASSUMPTION", gives: "DEATH" },
  { text: "Whether Shareholder B has a will.", state: "UNKNOWN", origin: null, gives: null },
  { text: "The last return shows investment income of $80,000.", state: "KNOWN", origin: "DOCUMENT_SEEN", gives: "INVESTMENT_INCOME" },
];

// A case with every kind of part in it. Its rows are made out of order, so that no table hands out its numbers
// in step with another: the three agreements differ only in who is party to them, and the second and the
// third say the same in every column.
async function full() {
  const id = await createCase(db, models(), TITLE);
  const [a, opco, b, trust, holdco, lender, key] = [
    await addParty(db, id, "SHAREHOLDER"), await addParty(db, id, "OPCO"), await addParty(db, id, "SHAREHOLDER"), await addParty(db, id, "TRUST"),
    await addParty(db, id, "HOLDCO"), await addParty(db, id, "LENDER"), await addParty(db, id, "KEY_PERSON"),
  ];
  const part = (kind: Parameters<typeof savePart>[3], typed: Record<string, unknown>) => savePart(db, models(), id, kind, typed);
  await part("agreement", { kind: "SHAREHOLDERS", in_place: "YES", updated_year: "2019", funding: "The survivors buy the shares.", note: "Signed before the trust came in.", parties: [a.id, b.id] });
  const preferred = await part("class", { corporation_id: opco.id, name: "Class A preferred" });
  const common = await part("class", { corporation_id: opco.id, name: "Common" });
  const ofHoldco = await part("class", { corporation_id: holdco.id, name: "Common" });
  await part("holding", { class_id: common, holder_id: holdco.id, percent: "50" });
  await part("holding", { class_id: preferred, holder_id: trust.id, percent: "100" });
  await part("holding", { class_id: common, holder_id: a.id, percent: "33.33" });
  await part("holding", { class_id: ofHoldco, holder_id: b.id, percent: "100" });
  await part("beneficiary", { trust_id: trust.id, beneficiary_id: b.id });
  await part("beneficiary", { trust_id: trust.id, beneficiary_id: a.id });
  await part("agreement", { kind: "BUY_SELL", in_place: "UNKNOWN", parties: [a.id, opco.id] });
  const onB = await part("policy", { type: "TERM", insured_id: b.id });
  const onA = await part("policy", { type: "WHOLE_LIFE", face_amount: "2,000,000", insured_id: a.id, owner_id: opco.id, payor_id: holdco.id, beneficiary_id: opco.id, cash_value: "40,000", acb: "150,000", statement_date: "2026-06-30", note: "Issued in 2015." });
  await part("loan", { lender_id: a.id, borrower_id: opco.id });
  await part("loan", { lender_id: lender.id, borrower_id: opco.id, amount: "750,000", collateral_policy_id: onA, note: "A line of credit." });
  await part("agreement", { kind: "BUY_SELL", in_place: "UNKNOWN", parties: [b.id, trust.id, key.id] });
  const facts: number[] = [];
  for (const fact of FACTS) facts.push(await addFact(db, models(), id, fact));
  return { id, a, b, opco, holdco, trust, lender, key, common, onA, onB, facts };
}

// Who is in a case, by label and role.
const everyone = async (id: number) => {
  const c = (await getCase(db, id))!;
  return [...c.people, ...c.corporations, ...c.trusts].map((p) => [p.label, p.role]);
};
// The facts of a case as they were typed, in the order of the case.
const facts = async (id: number) => (await getCase(db, id))!.facts.map(({ id: _, ...fact }) => fact);
// The structure of a case in its own words, which name everyone by label: two cases with the same structure read
// the same, whatever numbers their rows carry.
const said = (s: Structure) => ({
  ownership: s.ownership.map((o) => [o.corporation.label, o.classes.map((k) => [k.words, k.held, k.bound, k.holdings.map((h) => h.words)])]),
  trusts: s.trusts.map((t) => [t.trust.label, t.holds, t.beneficiaries.map((b) => b.label)]),
  policies: s.policies.map((p) => [p.words, p.bound]),
  loans: s.loans.map((l) => l.words),
  agreements: s.agreements.map((x) => x.words),
});
const structure = async (id: number) => said(await getStructure(db, id));
const history = async (id: number) => (await getCase(db, id))!.history.map((e) => e.what);

describe("a copy of a case", () => {
  it("carries everyone in the original, its structure and its facts, and asks no model", async () => {
    const original = await full();
    const before = await modelCalls();
    const copy = await copyCase(db, original.id);
    expect(await modelCalls()).toBe(before);

    expect(copy).not.toBe(original.id);
    expect(await everyone(copy)).toEqual(await everyone(original.id));
    expect(await everyone(copy)).toHaveLength(7);
    expect(await facts(copy)).toEqual(FACTS);
    // Every part, with the people, the class and the policy it refers to, and each agreement with its own parties.
    expect(await structure(copy)).toEqual(await structure(original.id));
    expect((await structure(copy)).agreements.map((words) => words[0])).toEqual([
      "Shareholders’ agreement among Shareholder A, Shareholder B",
      "Buy-sell agreement among Shareholder A, OpCo",
      "Buy-sell agreement among Shareholder B, Key person A, Trust",
    ]);
    expect((await structure(copy)).loans[1]).toEqual(["Lender lent $750,000 to OpCo", "Policy 2 is assigned as collateral", "note: “A line of credit.”"]);

    // The copy refers to its own people and to nobody of the original.
    const [mine, theirs] = [await getCase(db, copy), await getCase(db, original.id)];
    const ids = (c: NonNullable<typeof mine>) => [...c.people, ...c.corporations, ...c.trusts].map((p) => p.id);
    expect(ids(mine!).filter((id) => ids(theirs!).includes(id))).toEqual([]);
    expect((await getStructure(db, copy)).bound.every((id) => ids(mine!).includes(id))).toBe(true);
  });

  it("knows every table that belongs to a case, and every column of the tables it carries", async () => {
    const { rows } = await db.query<{ table: string; columns: string[] }>(
      `select table_name::text as "table", array_agg(column_name::text) as columns from information_schema.columns
       where table_schema = 'public' and table_name in (select table_name from information_schema.columns where table_schema = 'public' and column_name = 'case_id')
       group by table_name`);
    // What is made of a case stays with it: its history, its analyses, its runs, its reviews, what the advisor
    // did with its comparisons, and the calls to models made for it: a copy has cost nothing yet.
    const stays = ["calculation_runs", "case_alternatives_out", "case_analyses", "case_events", "case_recommendations", "case_reviews", "model_calls"];
    expect(rows.map((r) => r.table).sort()).toEqual([...CARRIED.map((t) => t.table), ...stays].sort());
    for (const t of CARRIED) {
      const own = rows.find((r) => r.table === t.table)!.columns.filter((column) => !["id", "case_id", "created_at"].includes(column));
      expect(own.sort(), t.table).toEqual([...t.same, ...Object.keys(t.names ?? {})].sort());
    }
  });

  it("says which case it was copied from, in its title, on the case and in the first line of its history", async () => {
    const original = await full();
    const copy = await copyCase(db, original.id);
    expect(await getCase(db, copy)).toMatchObject({ title: `Copy of ${TITLE}`, copiedFrom: { id: original.id, title: TITLE }, copies: [] });
    expect(await history(copy)).toEqual([`Case started as a copy of case ${original.id}, “${TITLE}”, with everyone in it, its structure and its facts. Its analyses, its calculation runs, its reviews and its recommendations stay with the original`]);
    // The original lists its copies, a copy of a copy among those of the copy.
    const second = await copyCase(db, original.id);
    const ofCopy = await copyCase(db, copy);
    expect(await getCase(db, original.id)).toMatchObject({ copiedFrom: null, copies: [{ id: copy, title: `Copy of ${TITLE}` }, { id: second, title: `Copy of ${TITLE}` }] });
    expect(await getCase(db, copy)).toMatchObject({ copies: [{ id: ofCopy, title: `Copy of Copy of ${TITLE}` }] });
    expect((await getCase(db, ofCopy))!.copiedFrom).toMatchObject({ id: copy });
  });

  it("keeps the title of the original when there is no room in a title to say it is a copy", async () => {
    const long = "A".repeat(115);
    const copy = await copyCase(db, await createCase(db, models(), long));
    expect(await getCase(db, copy)).toMatchObject({ title: long, people: [], facts: [] });
  });

  it("is not made of a case that does not exist", async () => {
    const cases = async () => (await home(db, { lang: "en", presenting: false }, { examples: true })).cards.length;
    const before = await cases();
    await expect(copyCase(db, 999_999)).rejects.toThrow("There is no case 999999");
    await expect(copyCase(db, Number("x"))).rejects.toThrow("There is no case NaN");
    expect(await cases()).toBe(before);
  });

  it("stays whole when the original is deleted, and its history still names the original", async () => {
    const original = await full();
    const copy = await copyCase(db, original.id);
    const [who, what, how] = [await everyone(copy), await facts(copy), await structure(copy)];
    await deleteCase(db, original.id);
    expect(await getCase(db, copy)).toMatchObject({ copiedFrom: null });
    expect([await everyone(copy), await facts(copy), await structure(copy)]).toEqual([who, what, how]);
    expect((await history(copy))[0]).toContain(`a copy of case ${original.id}, “${TITLE}”`);
  });
});

const told = (text: string, state: FactState, gives?: NewFact["gives"]): NewFact =>
  ({ text, state, origin: state === "UNKNOWN" ? null : state === "ASSUMED" ? "ADVISOR_ASSUMPTION" : "DOCUMENT_SEEN", gives });

// Two shareholders and their company, which owns a policy on the first of them and is its beneficiary. The case
// says who holds the shares, what the agreement says and what the shares are worth, and assumes a day of death.
async function partners() {
  const id = await createCase(db, models(), "Two partners and a buy-back");
  const [a, b, opco] = [await addParty(db, id, "SHAREHOLDER"), await addParty(db, id, "SHAREHOLDER"), await addParty(db, id, "OPCO")];
  const policy = await savePart(db, models(), id, "policy", { type: "WHOLE_LIFE", face_amount: "2,000,000", insured_id: a.id, owner_id: opco.id, payor_id: opco.id, beneficiary_id: opco.id, acb: "150,000", statement_date: "2026-06-30" });
  for (const fact of ["ownership", "agreement", "value"] as const) await addFact(db, models(), id, told(SAID[fact], "KNOWN"));
  await addFact(db, models(), id, told(DEATH, "ASSUMED", "DEATH"));
  return { id, a, b, opco, policy };
}
const review = (id: number, role: "CPA" | "CORPORATE_LAWYER" = "CPA") => recordReview(db, models(), id, { role, reviewedOn: torontoDay(new Date()), note: "Read the case and had nothing to add." });
// The fact of a case that says these words, and the one policy of a case as a form holds it.
const factOf = async (id: number, text: string) => (await getCase(db, id))!.facts.find((f) => f.text === text)!;
const policyOf = async (id: number) => (await getStructure(db, id)).policies[0];
// Everything a case holds and everything made of it, but for the list of its copies.
const whole = async (id: number) => {
  const { copies: _, ...held } = (await getCase(db, id))!;
  return { held, structure: await getStructure(db, id), state: await stateOf(db, id), analyses: await listAnalyses(db, id), reviews: await listReviews(db, id), compared: await compare(db, id), calculations: await calculationsOf(db, id) };
};
// A case that was analysed, run, reviewed and recommended on, with one alternative taken out of its comparison.
async function worked() {
  const c = await partners();
  await analyseCase(db, models(), c.id);
  await runInCase(db, c.id, CDA, c.policy);
  await review(c.id);
  await takeOut(db, c.id, "buy-sell", "cross-purchase");
  await recommend(db, models(), c.id, "buy-sell", { alternative: "redemption", reasons: REASONS });
  return c;
}

describe("what was made of the original", () => {
  it("is not copied: the copy has no analysis, run, review, recommendation or alternative taken out", async () => {
    const original = await worked();
    expect(await whole(original.id)).toMatchObject({
      analyses: [{}], reviews: [{ role: "CPA" }], calculations: { runs: [{}] },
      compared: { comparisons: [{ out: [{ id: "cross-purchase" }], recommendation: { alternative: "redemption", current: true } }] },
    });
    const copy = await copyCase(db, original.id);
    expect(await whole(copy)).toMatchObject({ analyses: [], reviews: [], calculations: { runs: [] }, compared: { analysis: null, comparisons: [] } });
    const rows = async (table: string) => (await db.query(`select 1 from ${table} where case_id = $1`, [copy])).rows.length;
    expect([await rows("case_reviews"), await rows("case_recommendations"), await rows("case_alternatives_out"), await rows("case_analyses"), await rows("calculation_runs")]).toEqual([0, 0, 0, 0, 0]);

    // Analysed on its own, the copy compares every alternative again and has no recommendation.
    await analyseCase(db, models(), copy);
    expect((await compare(db, copy)).comparisons).toMatchObject([{ alternatives: [{ id: "no-insurance" }, { id: "redemption" }, { id: "cross-purchase" }], out: [], recommendation: null, open: false }]);
  });

  it("is left as it was by everything done to the copy, and by deleting the copy", async () => {
    const original = await worked();
    const before = await whole(original.id);
    const copy = await copyCase(db, original.id);
    expect(await whole(original.id)).toEqual(before);

    await renameCase(db, models(), copy, "The same partners, with no agreement");
    await changeFact(db, models(), copy, (await factOf(copy, SAID.value)).id, told("A valuator put the shares of each shareholder at $3,000,000.", "ASSUMED"));
    await removeFact(db, copy, (await factOf(copy, SAID.agreement)).id);
    await addFact(db, models(), copy, told(OWES, "KNOWN"));
    await changeFact(db, models(), copy, (await factOf(copy, DEATH)).id, told("Death of Shareholder A assumed on 2027-06-30, for planning.", "ASSUMED", "DEATH"));
    const policy = await policyOf(copy);
    await savePart(db, models(), copy, "policy", { ...policy.typed, face_amount: "3,000,000", acb: "250,000" }, policy.id);
    await removeParty(db, copy, (await getCase(db, copy))!.people[1].id);
    await addParty(db, copy, "HOLDCO");
    await analyseCase(db, models(), copy);
    await runInCase(db, copy, CDA, policy.id);
    await review(copy);
    await review(copy, "CORPORATE_LAWYER");
    await takeOut(db, copy, "buy-sell", "redemption");
    expect(await whole(original.id)).toEqual(before);
    // The history of the copy still starts with the copying, under everything done since.
    expect((await history(copy)).at(-1)).toContain(`Case started as a copy of case ${original.id}, “Two partners and a buy-back”`);

    // The policy goes from the copy, and then the copy itself.
    await removePart(db, copy, "policy", policy.id);
    await deleteCase(db, copy);
    expect(await whole(original.id)).toEqual(before);
    expect((await getCase(db, original.id))!.copies).toEqual([]);
  });
});

// The copy of a case that was analysed and run, with what sets it beside its original.
async function copied() {
  const original = await partners();
  await analyseCase(db, models(), original.id);
  await runInCase(db, original.id, CDA, original.policy);
  const copy = await copyCase(db, original.id);
  return { original, copy, analyse: () => analyseCase(db, models(), copy), difference: async () => (await differenceOf(db, copy))! };
}
const NOTHING = { issues: [], critical: [], escalations: [], alternatives: [], calculations: [] };
const CREDIT = `${CALCULATORS[CDA].title} · Policy 1`;
// One thing the two cases differ in: the lines only the original has of it, the lines only the copy has (null
// for a case that has no such thing), and the lines they share.
const row = (what: string, original: string[] | null, copy: string[] | null, both: string[] = []) => ({ what, original, copy, both });
const KNOWN = "Known · Document seen";
const ASSUMED = "Assumed · Advisor’s assumption";
const GIVES_DEATH = "Gives the calculators the day of death the case is worked out for";

describe("a copy set beside its original", () => {
  it("is there only for a copy whose original still exists", async () => {
    const { original, copy } = await copied();
    expect(await differenceOf(db, original.id)).toBeNull();
    expect(await differenceOf(db, 999_999)).toBeNull();
    expect(await differenceOf(db, Number("x"))).toBeNull();
    expect(await differenceOf(db, copy)).toMatchObject({ original: { id: original.id, title: "Two partners and a buy-back" }, copy: { id: copy, title: "Copy of Two partners and a buy-back" } });
    await deleteCase(db, original.id);
    expect(await differenceOf(db, copy)).toBeNull();
  });

  it("shows the facts that differ before the copy is analysed, and nothing of what an analysis makes of them", async () => {
    const { copy, difference } = await copied();
    // A copy as it was made holds what the original holds.
    expect(await difference()).toMatchObject({ original: { analysis: { outOfDate: { theCase: false } } }, copy: { analysis: null }, held: [], facts: [], made: null });

    // One fact changes how sure it is, one is reworded, one is removed and one is added. A fact that keeps its
    // words is one row, with what it still gives the calculators among what the two share; another wording is
    // another fact.
    const later = "Death of Shareholder A assumed on 2027-06-30, for planning.";
    await changeFact(db, models(), copy, (await factOf(copy, SAID.value)).id, told(SAID.value, "ASSUMED"));
    await changeFact(db, models(), copy, (await factOf(copy, DEATH)).id, told(later, "ASSUMED", "DEATH"));
    await removeFact(db, copy, (await factOf(copy, SAID.agreement)).id);
    await addFact(db, models(), copy, told("Whether the shareholders signed any agreement.", "UNKNOWN"));
    const before = await modelCalls();
    const d = await difference();
    expect(await modelCalls()).toBe(before);
    expect(d.facts).toEqual([
      row(SAID.agreement, [KNOWN], null),
      row(SAID.value, [KNOWN], [ASSUMED]),
      row(DEATH, [ASSUMED, GIVES_DEATH], null),
      row(later, null, [ASSUMED, GIVES_DEATH]),
      row("Whether the shareholders signed any agreement.", null, ["Unknown"]),
    ]);
    expect(d).toMatchObject({ held: [], made: null });

    // The day of death is known in the original now: the fact keeps its words and what it gives.
    const { original } = (await differenceOf(db, copy))!;
    await changeFact(db, models(), original.id, (await factOf(original.id, DEATH)).id, told(later, "KNOWN", "DEATH"));
    expect((await difference()).facts).toContainEqual(row(later, [KNOWN], [ASSUMED], [GIVES_DEATH]));
  });

  it("counts a thing a case has twice in the same words, so that two are not taken for one", async () => {
    const { original, copy, difference } = await copied();
    await addFact(db, models(), original.id, told(OWES, "KNOWN"));
    for (const state of ["KNOWN", "ASSUMED"] as const) await addFact(db, models(), copy, told(OWES, state));
    expect((await difference()).facts).toEqual([row(`${OWES} (2)`, null, [ASSUMED])]);
  });

  it("shows who is in one case and not in the other, and the parts of the structure that differ", async () => {
    const { copy, difference } = await copied();
    // The carrier's figure changes on the policy, a shareholder leaves, and a holding company comes in with a
    // class of shares; then the face amount changes, which is part of what the policy is.
    const policy = await policyOf(copy);
    await savePart(db, models(), copy, "policy", { ...policy.typed, acb: "250,000" }, policy.id);
    await removeParty(db, copy, (await getCase(db, copy))!.people[1].id);
    const holdco = await addParty(db, copy, "HOLDCO");
    await savePart(db, models(), copy, "class", { corporation_id: holdco.id, name: "Common" });
    await addParty(db, copy, "TRUST");
    const [is, parties] = ["Policy 1: Whole life, $2,000,000, on the life of Shareholder A", ["owner OpCo", "payor OpCo", "beneficiary OpCo"]];
    const statement = (basis: string) => `carrier’s statement of 2026-06-30: adjusted cost basis ${basis}`;
    expect((await difference()).held).toEqual([
      row("Shareholder B · Shareholder", [], null),
      row(is, [statement("$150,000")], [statement("$250,000")], parties),
      row("HoldCo · Holding company", null, []),
      row("Trust · Trust", null, []),
      row("Common shares of HoldCo", null, []),
    ]);
    await savePart(db, models(), copy, "policy", { ...policy.typed, face_amount: "3,000,000" }, policy.id);
    expect((await difference()).held.filter((d) => d.what.startsWith("Policy"))).toEqual([
      row(is, [...parties, statement("$150,000")], null),
      row("Policy 1: Whole life, $3,000,000, on the life of Shareholder A", null, [...parties, statement("$150,000")]),
    ]);
  });

  it("shows no difference in what an analysis makes of two cases that hold the same, but for a calculator run in one of them only", async () => {
    const { original, copy, analyse, difference } = await copied();
    const analysis = await analyse();
    expect(await difference()).toMatchObject({
      copy: { analysis: { id: analysis, outOfDate: { theCase: false, library: false, reading: false } } }, held: [], facts: [],
      made: { ...NOTHING, calculations: [row(CREDIT, ["$1,850,000 to the capital dividend account"], ["Not run"])] },
    });
    await runInCase(db, copy, CDA, (await policyOf(copy)).id);
    expect((await difference()).made).toEqual(NOTHING);
    // A review recorded for the original alone is no difference: a copy starts with none.
    await review(original.id);
    expect((await difference()).made).toEqual(NOTHING);
  });

  it("shows what one changed fact does to the critical facts, to who the case goes to and to the alternatives", async () => {
    const { copy, analyse, difference } = await copied();
    await runInCase(db, copy, CDA, (await policyOf(copy)).id);
    // What the shares are worth is no longer known, only assumed.
    await changeFact(db, models(), copy, (await factOf(copy, SAID.value)).id, told(SAID.value, "ASSUMED"));
    await analyse();
    const d = await difference();
    expect(d.facts).toEqual([row(SAID.value, [KNOWN], [ASSUMED])]);
    expect(d.made).toEqual({
      issues: [],
      critical: [row(ASKED.value, ["Known"], ["Assumed"])],
      // The review of the CPA waited on nothing, and now waits on the value.
      escalations: [row(`CPA: ${TAX}`, [], [`Waits on: ${ASKED.value} · Assumed`])],
      // Both comparisons still ask what the shareholders could pay.
      alternatives: [
        row("Buy-sell · The corporation buys the shares back · Still to know", [], [`${ASKED.value} · Assumed`]),
        row("Buy-sell · The survivors buy the shares · Still to know", [], [`${ASKED.value} · Assumed`], [`${ASKED.means} · Unknown`]),
      ],
      calculations: [],
    });
  });

  it("shows a critical fact the original does not have and the copy has, and leaves out a fact that is not critical", async () => {
    const { original, copy, analyse, difference } = await copied();
    await runInCase(db, copy, CDA, (await policyOf(copy)).id);
    // The original loses what its agreement says. The copy learns what the shareholders could pay, which the
    // template asks for and does not hold critical.
    await removeFact(db, original.id, (await factOf(original.id, SAID.agreement)).id);
    await analyseCase(db, models(), original.id);
    await addFact(db, models(), copy, told(SAID.means, "KNOWN"));
    await analyse();
    const d = await difference();
    expect(d.made!.critical).toEqual([row(ASKED.agreement, ["Unknown"], ["Known"])]);
    expect(d.made!.alternatives).toEqual([
      row("Buy-sell · No insurance · Still to know", [`${ASKED.means} · Unknown`], []),
      row("Buy-sell · The corporation buys the shares back · Still to know", [`${ASKED.agreement} · Unknown`], []),
      row("Buy-sell · The survivors buy the shares · Still to know", [`${ASKED.means} · Unknown`], []),
    ]);
  });

  it("shows the issues, the red flags and the escalations that one case has and the other has not, and the alternatives that come with them", async () => {
    const { copy, analyse, difference } = await copied();
    await runInCase(db, copy, CDA, (await policyOf(copy)).id);
    for (const text of [SIGNED_EARLY, OWES, SAID.role]) await addFact(db, models(), copy, told(text, "KNOWN"));
    await analyse();
    await takeOut(db, copy, "buy-sell", "cross-purchase");
    expect((await difference()).made).toEqual({
      issues: [
        row("A made-up buy-back", [], [`Red flag: ${FLAG}`]),
        row("A made-up key person", null, []),
      ],
      // A critical fact the copy is asked for and does not have. The one it has as known is not open in either case.
      critical: [row(ASKED.backup, null, ["Unknown"])],
      escalations: [
        row(`CPA: ${REPLACING}`, null, []),
        row(`Corporate lawyer: ${DEBT}`, null, []),
      ],
      // An alternative only one case compares is one row, with none for its cells.
      alternatives: [
        row("Buy-sell · The survivors buy the shares", ["Compared"], ["Taken out of the comparison"]),
        row("Key person · No insurance", null, ["Compared"]),
        row("Key person · A policy on the key person", null, ["Compared"]),
      ],
      calculations: [],
    });
  });

  it("shows what a changed figure does to a calculation, and says when a run is of an earlier state of its case", async () => {
    const { copy, analyse, difference } = await copied();
    const policy = await policyOf(copy);
    await savePart(db, models(), copy, "policy", { ...policy.typed, acb: "250,000" }, policy.id);
    await analyse();
    await runInCase(db, copy, CDA, policy.id);
    expect((await difference()).made!.calculations).toEqual([row(CREDIT, ["$1,850,000 to the capital dividend account"], ["$1,750,000 to the capital dividend account"])]);

    // The carrier's figure is taken off the policy of the copy: its run no longer speaks of the copy, and the
    // calculator waits for the figure.
    await savePart(db, models(), copy, "policy", { ...policy.typed, acb: "", statement_date: "" }, policy.id);
    const d = await difference();
    expect(d.copy.analysis!.outOfDate.theCase).toBe(true);
    expect(d.made!.calculations).toMatchObject([{ what: CREDIT, copy: ["$1,750,000 to the capital dividend account", "Run on an earlier state of the case", expect.stringContaining("The case does not give: The adjusted cost basis of Policy 1")] }]);
  });
});
