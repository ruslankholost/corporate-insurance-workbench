import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { freshDb } from "./db";
import { scripted, type Script } from "./models";
import { LONGEST_REASONS, bringBack, compare, recommend, removeRecommendation, takeOut } from "@/lib/alternatives";
import { analyseCase, getAnalysis, stateOf } from "@/lib/analysis";
import { addFact, addParty, changeFact, createCase, deleteCase, getCase, type FactState } from "@/lib/cases";
import { torontoDay } from "@/lib/checks";
import { recordReview, removeReview } from "@/lib/escalations";
import { gateway, type Ask } from "@/lib/gateway";
import { IdentifyingData } from "@/lib/identifying";
import type { SpecialistRole } from "@/lib/marks";
import { parseTemplate } from "@/lib/scenarios";
import { getStructure } from "@/lib/structure";

// Made-up templates. The law in them is beside the point here: a comparison reads the alternatives, the
// required facts and the escalation rules.
const FACTS = {
  ownership: "Who holds what percentage of each share class",
  agreement: "Whether an agreement is in place and what it says",
  value: "What the shares are worth today",
  means: "What each shareholder could pay from their own money",
  heirs: "Who inherits the shares of each shareholder",
  role: "What the key person does that nobody else can",
};
type Asked = keyof typeof FACTS;
const asked = (critical: Asked[], rest: Asked[] = []) => [...critical.map((id) => ({ id, fact: FACTS[id], critical: true })), ...rest.map((id) => ({ id, fact: FACTS[id], critical: false }))];
const rest = {
  red_flags: [{ id: "no-agreement", flag: "There is no written agreement.", law: [] }],
  forbidden: [{ id: "all-counts", statement: "All of the proceeds count.", law: ["basis"] }],
  sources: [{ id: "basis", point: "Proceeds count only above the cost basis of the policy.", passages: [{ source: "made-up-act", place: "1", words: "count only above the cost basis" }] }],
};
const NO_INSURANCE = { id: "no-insurance", title: "No insurance", how: "No policy is bought. Whoever buys pays from what they have when it happens.", addresses: "Nothing is paid now, and the estate waits for its money.", cash: "Nothing now. The whole price at the death.", facts: ["ownership", "means"], reviews: ["CPA"], illustration: false, law: [] };
const REDEMPTION = { id: "redemption", title: "The corporation buys the shares back", how: "The corporation owns the policies and pays the estate.", addresses: "The estate is paid at once.", cash: "Premiums, paid by the corporation.", facts: ["ownership", "agreement", "value"], reviews: ["CPA", "CORPORATE_LAWYER"], illustration: true, law: [] };
const CROSS = { id: "cross-purchase", title: "The survivors buy the shares", how: "Each shareholder owns a policy on the other.", addresses: "The estate is paid at once, and the money stays out of the corporation.", cash: "Premiums, paid by each shareholder.", facts: ["ownership", "value", "means"], reviews: ["CPA", "TAX_LAWYER"], illustration: true, law: [] };
const TAX = { id: "tax", role: "CPA", when: "Always before a recommendation: how the buy-out is taxed." };
const BUY_BACK = {
  id: "made-up-buy-back", title: "A made-up buy-back", topic: "buy-sell",
  trigger: "A corporation has two or more shareholders, and it is to buy back the shares of one who dies.",
  required_facts: asked(["ownership", "agreement", "value"], ["means"]),
  alternatives: [REDEMPTION, CROSS, NO_INSURANCE],
  escalations: [{ id: "agreement", role: "CORPORATE_LAWYER", when: "There is no agreement, or it is older than the present ownership." }, TAX, { id: "illustration", role: "CARRIER", when: "A policy is being compared." }],
  ...rest,
};
// A second template of the same topic. It lists two of the same alternatives, and asks for other facts.
const SURVIVORS = {
  id: "made-up-survivors", title: "A made-up purchase by the survivors", topic: "buy-sell",
  trigger: "A corporation has two or more shareholders, and the survivors are to buy the shares of one who dies.",
  required_facts: asked(["ownership", "means"], ["heirs"]),
  alternatives: [{ ...CROSS, facts: ["ownership", "means", "heirs"] }, NO_INSURANCE],
  escalations: [TAX],
  ...rest,
};
const KEY_PERSON = {
  id: "made-up-key-person", title: "A made-up key person", topic: "key-person",
  trigger: "The business depends on the work of one person.",
  required_facts: asked(["role"]),
  alternatives: [
    // An id is a template's own: this one is also the id of an alternative of the buy-back, and means another thing.
    { id: "redemption", title: "A policy on the key person", how: "The corporation owns it.", addresses: "Money to hire a replacement.", cash: "Premiums.", facts: ["role"], reviews: ["MGA_SPECIALIST"], illustration: true, law: [] },
    { ...NO_INSURANCE, how: "No policy is bought. The business carries the loss.", facts: ["role"], reviews: [] },
  ],
  escalations: [{ id: "replacement", role: "CPA", when: "The cost of replacing the key person is to be estimated." }],
  ...rest,
};

// What a case says of each required fact, when it says it.
const SAID: Record<Asked, string> = {
  ownership: "Shareholder A and Shareholder B each hold half of the common shares.",
  agreement: "The shareholders signed an agreement in 2021: the corporation buys the shares of one who dies.",
  value: "A valuator put the shares of each shareholder at $2,000,000.",
  means: "Neither shareholder could pay more than $200,000 from their own money.",
  heirs: "Each shareholder leaves the shares to a spouse.",
  role: "Shareholder A brings in most of the sales.",
};
// What the stand-in model takes for a name.
const NAME = "Dana Whitfield";
const REASONS = "The corporation can carry the premiums, and the agreement already says it buys the shares. Shareholder B has no money of their own for a purchase.";

let db: PGlite;
// Every text the checking model was shown in a test, and the templates the analysing model names.
let asks: Ask[];
let issues: string[];
const numbered = (opens: string, closes: string) => (prompt: string, words: string) => {
  const line = prompt.split("\n").find((l) => l.startsWith(opens) && l.includes(words));
  return line ? Number(line.slice(opens.length, line.indexOf(closes))) : null;
};
const item = numbered("[", "]");
// The stand-in analysing model: it names the templates the test says, ties each required fact to the line of
// the case that gives it, and names every escalation rule it was shown.
const reads = (p: string) => ({
  issues: issues.map((title) => ({ template: numbered("Template T", ":")(p, title), raised_by: [1, 2] })),
  red_flags: [],
  required_facts: (Object.keys(FACTS) as Asked[]).flatMap((id) => {
    const [fact, line] = [numbered("Q", ".")(p, FACTS[id]), item(p, SAID[id])];
    return fact && line ? [{ fact, stated_by: [line], gives: "ALL" }] : [];
  }),
  escalations: [...new Set(p.split("\n").flatMap((l) => /^E(\d+)\./.exec(l)?.[1] ?? []))].map((n) => ({ rule: Number(n), shown_by: [1, 2], waits_on: [] })),
});
const models = (script: Script = {}) => gateway(db, scripted({
  answer: (prompt, ask) => {
    if (ask.work === "analysing") return reads(prompt);
    // The model that brings the law under the issues picks nothing here: that is test/law.test.ts.
    if (ask.work === "grounding") return { points: [], states_law: [], forbidden: [] };
    asks.push(ask);
    return { hits: prompt.includes(NAME) ? [{ words: NAME, kind: "PERSON_NAME" }] : [] };
  },
  ...script,
}));

// The library holds these templates and no other. The app cannot remove a template, so the table is cleared as
// the owner of the database.
async function library(...templates: object[]) {
  await db.exec(`reset role; delete from scenario_templates; set role app_server`);
  const rows = templates.map((t) => parseTemplate(structuredClone(t))).map((t) => ({ id: t.id, topic: t.topic, body: t, sha256: createHash("sha256").update(JSON.stringify(t)).digest("hex") }));
  await db.query(`insert into scenario_templates (id, topic, body, sha256) select id, topic, body, sha256 from jsonb_to_recordset($1::jsonb) as t(id text, topic text, body jsonb, sha256 text)`, [JSON.stringify(rows)]);
}

// Two shareholders and their company, with these facts in these states.
async function partners(states: Partial<Record<Asked, FactState>>) {
  const id = await createCase(db, models(), "Two partners and a buy-out");
  for (const role of ["SHAREHOLDER", "SHAREHOLDER", "OPCO"] as const) await addParty(db, id, role);
  const facts = {} as Record<Asked, number>;
  for (const [fact, state] of Object.entries(states) as [Asked, FactState][]) {
    facts[fact] = await addFact(db, models(), id, { text: SAID[fact], state, origin: state === "UNKNOWN" ? null : state === "ASSUMED" ? "ADVISOR_ASSUMPTION" : "DOCUMENT_SEEN" });
  }
  const set = (fact: Asked, state: "KNOWN" | "ASSUMED") => changeFact(db, models(), id, facts[fact], { text: SAID[fact], state, origin: state === "ASSUMED" ? "ADVISOR_ASSUMPTION" : "DOCUMENT_SEEN" });
  const history = async () => (await getCase(db, id))!.history.map((e) => e.what);
  const review = (...roles: SpecialistRole[]) => Promise.all(roles.map((role) => recordReview(db, models(), id, { role, reviewedOn: torontoDay(new Date()), note: "Read the case memo and had nothing to add." })));
  const analyse = () => analyseCase(db, models(), id);
  // The one comparison of the case.
  const compared = async () => (await compare(db, id)).comparisons[0];
  return { id, set, history, review, analyse, compared };
}
// A case in which nothing is missing: every critical fact of the buy-back is known, and every review the
// comparison lists is recorded on the case as it stands.
async function ready() {
  const c = await partners({ ownership: "KNOWN", agreement: "KNOWN", value: "KNOWN" });
  await c.analyse();
  await c.review("CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "CARRIER");
  return c;
}
const count = async (table: string, caseId: number) => Number((await db.query<{ n: number }>(`select count(*) as n from ${table} where case_id = $1`, [caseId])).rows[0].n);

beforeAll(async () => { db = await freshDb(); });
beforeEach(async () => {
  asks = [];
  issues = [BUY_BACK.title];
  await library(BUY_BACK, SURVIVORS, KEY_PERSON);
});
afterAll(async () => { await db.close(); });

describe("the alternatives of a case", () => {
  it("an alternative carries the calculators the templates of its issues name for it, each once, and an issue keeps what its template named that day", async () => {
    const credit = (...alternatives: string[]) => ({ id: "cda-life-insurance-proceeds", alternatives });
    await library(
      { ...BUY_BACK, calculators: [credit("redemption", "cross-purchase")] },
      { ...SURVIVORS, calculators: [credit("cross-purchase"), { id: "federal-business-limit", alternatives: ["no-insurance", "cross-purchase"] }] },
      KEY_PERSON,
    );
    issues = [BUY_BACK.title, SURVIVORS.title];
    const c = await partners({ ownership: "KNOWN" });
    await c.analyse();
    expect((await getAnalysis(db, c.id))!.issues.map((i) => [i.template, i.calculators])).toEqual([
      ["made-up-buy-back", [credit("redemption", "cross-purchase")]],
      ["made-up-survivors", [credit("cross-purchase"), { id: "federal-business-limit", alternatives: ["no-insurance", "cross-purchase"] }]],
    ]);
    // Both templates name the credit for the purchase by the survivors: it stands there once.
    expect(Object.fromEntries((await c.compared()).alternatives.map((a) => [a.id, a.calculators]))).toEqual({
      "no-insurance": ["federal-business-limit"],
      redemption: ["cda-life-insurance-proceeds"],
      "cross-purchase": ["cda-life-insurance-proceeds", "federal-business-limit"],
    });

    // A later change of the library leaves the analysis with what it kept.
    await library(BUY_BACK, SURVIVORS, KEY_PERSON);
    expect((await c.compared()).alternatives.map((a) => a.calculators.length)).toEqual([1, 1, 2]);
  });

  it("templates that name no calculator, and an analysis kept before any did, give the alternatives none", async () => {
    const c = await partners({ ownership: "KNOWN" });
    await c.analyse();
    expect((await c.compared()).alternatives.map((a) => a.calculators)).toEqual([[], [], []]);
    // As an analysis was kept before the templates named calculators: its issues have no such list.
    await db.exec(`reset role; update case_analyses set body = jsonb_set(body, '{issues}', (select jsonb_agg(i - 'calculators') from jsonb_array_elements(body->'issues') i)) where case_id = ${c.id}; set role app_server`);
    expect((await getAnalysis(db, c.id))!.issues.map((i) => i.calculators)).toEqual([[]]);
    expect((await c.compared()).alternatives.map((a) => a.calculators)).toEqual([[], [], []]);
  });

  it("come from the templates behind the issues of the newest analysis, on the same rows, with No insurance among them and every row of it filled", async () => {
    const c = await partners({ ownership: "KNOWN", agreement: "KNOWN", value: "ASSUMED" });
    expect(await compare(db, c.id)).toEqual({ analysis: null, comparisons: [] });
    await c.analyse();

    const { analysis, comparisons } = await compare(db, c.id);
    expect(analysis).toMatchObject({ id: expect.any(Number), outOfDate: { theCase: false, library: false, reading: false } });
    expect(comparisons).toHaveLength(1);
    expect(comparisons[0]).toMatchObject({ topic: "buy-sell", issues: [BUY_BACK.title], out: [], recommendation: null });
    // No insurance comes first: what happens when nothing is bought is what the others are set against.
    const [nothing, redemption, cross] = comparisons[0].alternatives;
    expect(comparisons[0].alternatives.map((a) => a.id)).toEqual(["no-insurance", "redemption", "cross-purchase"]);

    // What it addresses, the cash it needs and whether it waits for a carrier illustration are the template's words.
    for (const [shown, said] of [[nothing, NO_INSURANCE], [redemption, REDEMPTION], [cross, CROSS]] as const) {
      expect(shown).toMatchObject({ title: said.title, how: said.how, addresses: said.addresses, cash: said.cash, illustration: said.illustration, issues: [BUY_BACK.title] });
    }
    // What must still be known: of the facts each turns on, those the case does not have as known.
    expect(redemption).toMatchObject({ turnsOn: 3, toKnow: [{ fact: FACTS.value, critical: true, state: "ASSUMED" }] });
    expect(cross).toMatchObject({ turnsOn: 3, toKnow: [{ fact: FACTS.means, critical: false, state: "UNKNOWN" }, { fact: FACTS.value, critical: true, state: "ASSUMED" }] });
    // The reviews each needs, with whether one is recorded for the case.
    expect(redemption.reviews).toEqual([{ role: "CPA", review: null }, { role: "CORPORATE_LAWYER", review: null }]);
    expect(cross.reviews).toEqual([{ role: "CPA", review: null }, { role: "TAX_LAWYER", review: null }]);

    // Every row of No insurance says something.
    expect(nothing).toMatchObject({ illustration: false, turnsOn: 2, toKnow: [{ fact: FACTS.means, critical: false, state: "UNKNOWN" }], reviews: [{ role: "CPA", review: null }] });
    for (const row of [nothing.title, nothing.how, nothing.addresses, nothing.cash]) expect(row).not.toBe("");
  });

  it("an alternative that two issues of a topic list stands once, with the facts both templates tie to it; another topic has a comparison of its own", async () => {
    issues = [BUY_BACK.title, SURVIVORS.title, KEY_PERSON.title];
    const c = await partners({ ownership: "KNOWN", agreement: "KNOWN", value: "ASSUMED", heirs: "UNKNOWN" });
    await c.analyse();
    const { comparisons } = await compare(db, c.id);
    expect(comparisons.map((x) => [x.topic, x.issues, x.alternatives.map((a) => a.id)])).toEqual([
      ["buy-sell", [BUY_BACK.title, SURVIVORS.title], ["no-insurance", "redemption", "cross-purchase"]],
      ["key-person", [KEY_PERSON.title], ["no-insurance", "redemption"]],
    ]);
    const [nothing, redemption, cross] = comparisons[0].alternatives;
    expect(redemption.issues).toEqual([BUY_BACK.title]);
    expect(cross.issues).toEqual([BUY_BACK.title, SURVIVORS.title]);
    // The facts the two templates tie to it, each once, the unknown first and the critical first among them. What
    // the survivors could pay is critical to one of the two templates, so it is critical here.
    expect(cross).toMatchObject({ turnsOn: 4, toKnow: [{ fact: FACTS.means, critical: true, state: "UNKNOWN" }, { fact: FACTS.heirs, critical: false, state: "UNKNOWN" }, { fact: FACTS.value, critical: true, state: "ASSUMED" }] });
    expect(nothing).toMatchObject({ how: NO_INSURANCE.how, turnsOn: 2, toKnow: [{ fact: FACTS.means, critical: true, state: "UNKNOWN" }] });
    // Each comparison has its own No insurance, in the words of its own templates.
    expect(comparisons[1].alternatives[0]).toMatchObject({ how: "No policy is bought. The business carries the loss.", reviews: [], turnsOn: 1 });
  });

  it("No insurance cannot be taken out of a comparison, whatever asks", async () => {
    const c = await ready();
    const before = await c.history();
    await expect(takeOut(db, c.id, "buy-sell", "no-insurance")).rejects.toThrow(/No insurance stays in every comparison/);
    // The table refuses the row too, whatever wrote it.
    await expect(db.query(`insert into case_alternatives_out (case_id, topic, alternative) values ($1, 'buy-sell', 'no-insurance')`, [c.id])).rejects.toThrow(/no_insurance_stays/);
    expect((await c.compared()).alternatives.map((a) => a.id)).toContain("no-insurance");
    expect(await c.history()).toEqual(before);
  });

  it("another alternative can be taken out and brought back, which the history of the case says", async () => {
    const [c, other] = [await ready(), await ready()];
    await takeOut(db, c.id, "buy-sell", "cross-purchase");
    expect(await c.compared()).toMatchObject({ alternatives: [{ id: "no-insurance" }, { id: "redemption" }], out: [{ id: "cross-purchase", title: CROSS.title }] });
    expect((await c.history())[0]).toBe(`Taken out of the comparison (Buy-sell): ${CROSS.title}`);
    // It is out of this comparison only, and stays out when the case is analysed again.
    expect((await other.compared()).out).toEqual([]);
    await c.analyse();
    expect((await c.compared()).out.map((a) => a.id)).toEqual(["cross-purchase"]);

    await expect(takeOut(db, c.id, "buy-sell", "cross-purchase")).rejects.toThrow(/no alternative "cross-purchase" to take out/);
    await expect(takeOut(db, c.id, "buy-sell", "annuity")).rejects.toThrow(/no alternative "annuity"/);
    await expect(takeOut(db, c.id, "key-person", "redemption")).rejects.toThrow(/no comparison for Key person/);
    await expect(takeOut(db, 999_999, "buy-sell", "redemption")).rejects.toThrow(/Case 999999 has no comparison/);
    await expect(bringBack(db, c.id, "buy-sell", "redemption")).rejects.toThrow(/"redemption" is not out of the comparison/);

    await bringBack(db, c.id, "buy-sell", "cross-purchase");
    expect(await c.compared()).toMatchObject({ alternatives: [{ id: "no-insurance" }, { id: "redemption" }, { id: "cross-purchase" }], out: [] });
    expect((await c.history())[0]).toBe(`Brought back into the comparison (Buy-sell): ${CROSS.title}`);

    // Two are out, and one is brought back: the other stays out.
    await takeOut(db, c.id, "buy-sell", "redemption");
    await takeOut(db, c.id, "buy-sell", "cross-purchase");
    await bringBack(db, c.id, "buy-sell", "redemption");
    expect((await c.compared()).out.map((a) => a.id)).toEqual(["cross-purchase"]);
    await deleteCase(db, c.id);
    expect(await count("case_alternatives_out", c.id)).toBe(0);
  });

  it("each comparison of a case is its own: what is taken out of one, or recommended in one, leaves the other as it was", async () => {
    issues = [BUY_BACK.title, KEY_PERSON.title];
    const c = await partners({ ownership: "KNOWN", agreement: "KNOWN", value: "KNOWN", role: "KNOWN" });
    await c.analyse();
    await c.review("CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "MGA_SPECIALIST", "CARRIER");
    const both = async () => (await compare(db, c.id)).comparisons;
    expect((await both()).map((x) => [x.topic, x.open])).toEqual([["buy-sell", true], ["key-person", true]]);

    // Both list an alternative under the id "redemption".
    await takeOut(db, c.id, "key-person", "redemption");
    expect((await both()).map((x) => [x.alternatives.map((a) => a.id), x.out.map((a) => a.id)])).toEqual([[["no-insurance", "redemption", "cross-purchase"], []], [["no-insurance"], ["redemption"]]]);
    await recommend(db, models(), c.id, "key-person", { alternative: "no-insurance", reasons: "The business can carry the loss." });
    expect((await both()).map((x) => x.recommendation?.reasons ?? null)).toEqual([null, "The business can carry the loss."]);
    expect((await c.history())[0]).toBe("Recommendation recorded (Key person): No insurance");
    await recommend(db, models(), c.id, "buy-sell", { alternative: "redemption", reasons: REASONS });
    await removeRecommendation(db, c.id, "key-person");
    expect((await both()).map((x) => x.recommendation?.alternative ?? null)).toEqual(["redemption", null]);
  });
});

describe("a recommendation", () => {
  it("has no row while a critical required fact is unknown or assumed, or a listed review is not recorded, and the comparison says what is missing", async () => {
    // What the agreement says is an open question, and the value is a guess.
    const c = await partners({ ownership: "KNOWN", agreement: "UNKNOWN", value: "ASSUMED" });
    await c.analyse();
    const refused = () => expect(recommend(db, models(), c.id, "buy-sell", { alternative: "redemption", reasons: REASONS })).rejects.toThrow(/waits until every critical fact is known and every listed review is recorded/);
    // The reviews listed: those the analysis sends the case to, and those the alternatives compared need.
    const all = ["CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "CARRIER"] as const;
    const every = all.map((role) => ({ role, review: null }));
    const unknown = { fact: FACTS.agreement, state: "UNKNOWN", issues: [BUY_BACK.title] };
    const assumed = { fact: FACTS.value, state: "ASSUMED", issues: [BUY_BACK.title] };
    expect(await c.compared()).toMatchObject({ open: false, missing: { facts: [unknown, assumed], reviews: every } });
    await refused();

    // With every review recorded, the two facts alone still hold it up.
    await c.review(...all);
    expect(await c.compared()).toMatchObject({ open: false, missing: { facts: [unknown, assumed], reviews: [] } });
    await refused();
    // The unknown one becomes known: the assumed one holds it up as the unknown one did.
    await c.set("agreement", "KNOWN");
    await c.analyse();
    await c.review(...all);
    expect(await c.compared()).toMatchObject({ open: false, missing: { facts: [assumed], reviews: [] } });
    await refused();

    // The fact is known now. A fact that is critical to no issue of the case holds nothing up (what the survivors
    // could pay is unknown), but the reviews were of the case as it was, and none of them counts.
    await c.set("value", "KNOWN");
    await c.analyse();
    const earlier = (role: string) => ({ role, review: expect.objectContaining({ current: false }) });
    expect(await c.compared()).toMatchObject({ open: false, missing: { facts: [], reviews: all.map(earlier) } });

    await c.review("CPA", "CORPORATE_LAWYER", "CARRIER");
    // The tax lawyer is listed by one alternative alone.
    expect((await c.compared()).missing.reviews).toEqual([earlier("TAX_LAWYER")]);
    await refused();
    expect(await count("case_recommendations", c.id)).toBe(0);

    // With that alternative out of the comparison, its review is no longer listed, and nothing is missing.
    await takeOut(db, c.id, "buy-sell", "cross-purchase");
    expect(await c.compared()).toMatchObject({ open: true, missing: { facts: [], reviews: [] } });
    await bringBack(db, c.id, "buy-sell", "cross-purchase");
    expect((await c.compared()).open).toBe(false);
    const [byTaxLawyer] = await c.review("TAX_LAWYER");
    expect((await c.compared()).open).toBe(true);
    // A review that is taken back is missing again.
    await removeReview(db, c.id, byTaxLawyer);
    expect(await c.compared()).toMatchObject({ open: false, missing: { reviews: [earlier("TAX_LAWYER")] } });
  });

  it("is the advisor’s own once nothing is missing: the app names no alternative, and his reasons pass the check for identifying data", async () => {
    const c = await ready();
    expect(await c.compared()).toMatchObject({ open: true, recommendation: null });
    const before = await c.history();
    asks = [];

    const say = (alternative: string, reasons = REASONS, script?: Script) => recommend(db, models(script), c.id, "buy-sell", { alternative, reasons });
    await expect(say("")).rejects.toThrow(/Choose the alternative you recommend/);
    await expect(say("annuity")).rejects.toThrow(/Choose the alternative you recommend/);
    await expect(say("redemption", "   ")).rejects.toThrow(/needs your reasons/);
    await expect(say("redemption", "a".repeat(LONGEST_REASONS + 1))).rejects.toThrow(/2000 characters at most/);
    // None of these was sent to a model.
    expect(asks).toEqual([]);
    await expect(say("redemption", `${NAME} would rather not pay premiums personally.`)).rejects.toThrow(IdentifyingData);
    await expect(say("redemption", REASONS, { down: "529 overloaded" })).rejects.toThrow(/could not be checked/);
    expect(await count("case_recommendations", c.id)).toBe(0);
    expect(await c.history()).toEqual(before);

    asks = [];
    await say("redemption", `  ${REASONS}  `);
    expect((await c.compared()).recommendation).toEqual({ alternative: "redemption", title: REDEMPTION.title, reasons: REASONS, madeAt: expect.any(Date), current: true });
    expect((await c.history())[0]).toBe(`Recommendation recorded (Buy-sell): ${REDEMPTION.title}`);
    expect(asks.map((a) => a.work)).toEqual(["screening"]);
    expect(asks[0].prompt).toContain(REASONS);

    // What the recommendation names stays in the comparison.
    await expect(takeOut(db, c.id, "buy-sell", "redemption")).rejects.toThrow(/is what the recommendation names/);
    // An alternative that is out of the comparison cannot be recommended.
    await takeOut(db, c.id, "buy-sell", "cross-purchase");
    await expect(say("cross-purchase")).rejects.toThrow(/Choose the alternative you recommend/);

    // A new recommendation takes the place of the last, and No insurance can be the one.
    await say("no-insurance", "The buyers can pay from what they have.");
    expect(await count("case_recommendations", c.id)).toBe(1);
    expect((await c.compared()).recommendation).toMatchObject({ alternative: "no-insurance", title: "No insurance", reasons: "The buyers can pay from what they have.", current: true });

    await removeRecommendation(db, c.id, "buy-sell");
    expect((await c.compared()).recommendation).toBeNull();
    expect((await c.history()).slice(0, 2)).toEqual(["Recommendation taken back (Buy-sell): No insurance", "Recommendation recorded (Buy-sell): No insurance"]);
    await expect(removeRecommendation(db, c.id, "buy-sell")).rejects.toThrow(/has no recommendation for Buy-sell/);

    await say("redemption");
    await deleteCase(db, c.id);
    expect(await count("case_recommendations", c.id)).toBe(0);
  });

  it("is shown as made on an earlier state of the case once a fact changes and something is missing again", async () => {
    const c = await ready();
    await recommend(db, models(), c.id, "buy-sell", { alternative: "redemption", reasons: REASONS });
    expect(await c.compared()).toMatchObject({ open: true, recommendation: { current: true } });

    // The value turns out to be a guess. Until the case is analysed again, nothing speaks of the case as it stands.
    await c.set("value", "ASSUMED");
    expect((await compare(db, c.id)).analysis!.outOfDate.theCase).toBe(true);
    expect(await c.compared()).toMatchObject({ open: false, recommendation: { alternative: "redemption", reasons: REASONS, current: false } });
    await expect(recommend(db, models(), c.id, "buy-sell", { alternative: "redemption", reasons: REASONS })).rejects.toThrow(/waits until/);

    // Analysed again: a critical fact is missing, and the reviews were of the case as it was.
    await c.analyse();
    const now = await c.compared();
    expect(now).toMatchObject({ open: false, recommendation: { current: false }, missing: { facts: [{ fact: FACTS.value, state: "ASSUMED" }] } });
    expect(now.missing.reviews.map((r) => [r.role, r.review?.current])).toEqual([["CPA", false], ["TAX_LAWYER", false], ["CORPORATE_LAWYER", false], ["CARRIER", false]]);

    // The fact is known again and the case is what it was: once analysed, the recommendation stands as it did.
    await c.set("value", "KNOWN");
    expect(await c.compared()).toMatchObject({ open: false, recommendation: { current: true } });
    await c.analyse();
    expect(await c.compared()).toMatchObject({ open: true, recommendation: { current: true }, missing: { facts: [], reviews: [] } });

    // Someone joins the case and every review is recorded again. No fact and no review is missing, yet the
    // analysis is of the case as it was, so there is still no row.
    await addParty(db, c.id, "HOLDCO");
    await c.review("CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "CARRIER");
    expect(await c.compared()).toMatchObject({ open: false, missing: { facts: [], reviews: [] }, recommendation: { current: false } });
    // Analysed again, nothing is missing, and the recommendation is still the one made on the earlier state
    // until the advisor writes it again.
    await c.analyse();
    expect(await c.compared()).toMatchObject({ open: true, recommendation: { current: false } });
    await recommend(db, models(), c.id, "buy-sell", { alternative: "redemption", reasons: REASONS });
    expect(await c.compared()).toMatchObject({ open: true, recommendation: { current: true } });

    // The library changes under an analysis: that analysis no longer says what the templates ask for.
    await library({ ...BUY_BACK, trigger: `${BUY_BACK.trigger} Or that is being weighed.` }, SURVIVORS, KEY_PERSON);
    expect(await c.compared()).toMatchObject({ open: false, recommendation: { current: true } });
  });

  it("comparing alternatives never changes the facts of the case, whatever is done in whatever order", async () => {
    const c = await ready();
    const theCase = async () => {
      const { history: _, ...held } = (await getCase(db, c.id))!;
      return { state: await stateOf(db, c.id), held, structure: await getStructure(db, c.id) };
    };
    const before = await theCase();
    const steps = [
      () => compare(db, c.id),
      () => takeOut(db, c.id, "buy-sell", "redemption"),
      () => takeOut(db, c.id, "buy-sell", "cross-purchase"),
      () => takeOut(db, c.id, "buy-sell", "no-insurance"),
      () => bringBack(db, c.id, "buy-sell", "redemption"),
      () => bringBack(db, c.id, "buy-sell", "cross-purchase"),
      () => recommend(db, models(), c.id, "buy-sell", { alternative: "redemption", reasons: REASONS }),
      () => recommend(db, models(), c.id, "buy-sell", { alternative: "no-insurance", reasons: REASONS }),
      () => recommend(db, models(), c.id, "buy-sell", { alternative: "cross-purchase", reasons: `${NAME} said so.` }),
      () => removeRecommendation(db, c.id, "buy-sell"),
    ];
    // The same steps in an order that looks random and is the same on every run. Some are refused as they come
    // (No insurance taken out, a name in the reasons, an alternative that is not there): a refusal changes nothing either.
    let seed = 28;
    const went = new Set<number>();
    for (let n = 0; n < 80; n++) {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      const step = (seed >> 16) % steps.length;
      await steps[step]().then(() => went.add(step), () => {});
      expect(await theCase(), `after step ${n + 1}`).toEqual(before);
    }
    // Every step that can go through did so at least once.
    expect([...went].sort((x, y) => x - y)).toEqual([0, 1, 2, 4, 5, 6, 7, 9]);
  });
});
