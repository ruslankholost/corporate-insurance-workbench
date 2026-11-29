import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { freshDb } from "./db";
import { collectPage } from "./library";
import { scripted } from "./models";
import { recommend } from "@/lib/alternatives";
import { analyseCase } from "@/lib/analysis";
import { runInCase } from "@/lib/case-calculations";
import { addFact, addParty, createCase, getCase, type FactState, type NewFact } from "@/lib/cases";
import { torontoDay } from "@/lib/checks";
import { addEvidence, createClaim } from "@/lib/claims";
import { recordReview, removeReview } from "@/lib/escalations";
import { gateway } from "@/lib/gateway";
import { confirmBySpecialist, flagClaim, markRead } from "@/lib/marks";
import { memoOf } from "@/lib/memo";
import { addMissingPassages, readUnit } from "@/lib/passages";
import { parseTemplate, type Template } from "@/lib/scenarios";
import { indexPassages } from "@/lib/search";
import { getStructure, savePart } from "@/lib/structure";

const ADVISOR = "advisor@example.test";
// The made-up pages arrive with the card of a document of the repo, whose copy was saved that day.
const SAVED = "2026-11-12";
const CDA = "cda-life-insurance-proceeds";

// Words of a made-up Act in force and of a made-up bulletin its agency has archived.
const BASIS = "The capital dividend account takes in the proceeds of a policy only above the cost basis of the policy.";
const SOLVENCY = "A corporation shall not buy its own shares while it cannot pay its debts as they fall due.";
const DIVIDEND = "The amount paid for the shares above their paid-up capital is deemed to be a dividend.";
const VESTING = "The agency holds that shares under an agreement vest when the agreement and the will both say so.";
// And of a carrier's brochure: a statement about tax needs more than that behind it, so the system does not
// count a claim that rests on it alone as source-backed.
const BROCHURE = "The carrier says that the insurance money reaches the corporation free of tax.";

// The points of law of the made-up template. The base has a claim for four of them, none for the deemed
// dividend, and no source at all for the question of the premiums.
const POINTS = {
  basis: "Proceeds of a policy enter the capital dividend account only above the cost basis of the policy.",
  solvency: "A corporation may not buy its own shares while it cannot pay its debts as they fall due.",
  dividend: "What a corporation pays for its shares above their paid-up capital is deemed to be a dividend.",
  vesting: "The agency said, in a bulletin it has since archived, that shares under an agreement vest when the agreement and the will say so.",
  brochure: "A carrier says that insurance money reaches a corporation free of tax.",
} as const;
const WAITING = "Whether premiums for a policy that funds a buy-out can be deducted.";

const FACTS = {
  ownership: "Who holds what percentage of each share class",
  agreement: "Whether an agreement is in place and what it says",
  value: "What the shares are worth today",
  means: "What each shareholder could pay from their own money",
};
type Asked = keyof typeof FACTS;
// What a case says of each required fact, when it says it.
const SAID: Record<Asked, string> = {
  ownership: "Shareholder A and Shareholder B each hold half of the common shares.",
  agreement: "The shareholders signed an agreement in 2021: the corporation buys the shares of one who dies.",
  value: "A valuator put the shares of each shareholder at $2,000,000.",
  means: "Neither shareholder could pay more than $200,000 from their own money.",
};
const DEATH = "Death of Shareholder A assumed on 2026-12-31, for planning.";
const NOT_KNOWN = "Whether Shareholder B has a will.";
const TITLE = "A made-up buy-back by the corporation";
const TAX = "Always before a recommendation: how the buy-back is taxed in the hands of the estate.";
const DEBT = "The corporation has heavy debt.";
const REASONS = "The corporation can carry the premiums, and the agreement already says it buys the shares.";

let db: PGlite;
let place: Record<keyof typeof POINTS, { id: string; anchor: string }>;
let claims: Record<"basis" | "solvency" | "vesting" | "brochure" | "rule", number>;

const template = () => parseTemplate({
  id: "made-up-buy-back", title: TITLE, topic: "buy-sell",
  trigger: "A corporation has two or more shareholders, and it is to buy back the shares of one who dies.",
  required_facts: [
    { id: "ownership", fact: FACTS.ownership, critical: true }, { id: "agreement", fact: FACTS.agreement, critical: true },
    { id: "value", fact: FACTS.value, critical: true }, { id: "means", fact: FACTS.means, critical: false },
  ],
  red_flags: [{ id: "old", flag: "The agreement is older than the present ownership.", law: [] }],
  alternatives: [
    { id: "redemption", title: "The corporation buys the shares back", how: "The corporation owns the policies and pays the estate.", addresses: "The estate is paid at once.",
      cash: "Premiums, paid by the corporation.", facts: ["ownership", "agreement", "value"], reviews: ["CPA"], illustration: true, law: ["basis", "dividend", "solvency"] },
    { id: "no-insurance", title: "No insurance", how: "No policy is bought. The buyers pay when it happens.", addresses: "Nothing is paid now.",
      cash: "The whole price at the death.", facts: ["ownership", "means"], reviews: [], illustration: false, law: ["solvency"] },
  ],
  escalations: [{ id: "tax", role: "CPA", when: TAX }, { id: "debt", role: "CORPORATE_LAWYER", when: DEBT }],
  forbidden: [{ id: "all-counts", statement: "All of the proceeds of a policy are added to the capital dividend account.", law: ["basis"] }],
  sources: [
    { id: "basis", point: POINTS.basis, passages: [{ source: "made-up-act", place: place.basis.anchor, words: "only above the cost basis" }] },
    { id: "solvency", point: POINTS.solvency, passages: [{ source: "made-up-act", place: place.solvency.anchor, words: "while it cannot pay its debts" }] },
    { id: "dividend", point: POINTS.dividend, passages: [{ source: "made-up-act", place: place.dividend.anchor, words: "deemed to be a dividend" }] },
    { id: "vesting", point: POINTS.vesting, passages: [{ source: "made-up-bulletin", place: place.vesting.anchor, words: "vest when the agreement and the will both say so" }] },
    { id: "brochure", point: POINTS.brochure, passages: [{ source: "made-up-brochure", place: place.brochure.anchor, words: "free of tax" }] },
  ],
  waiting: [{ point: WAITING, needs: "A statement of the agency on such premiums." }],
  calculators: [{ id: CDA, alternatives: ["redemption"] }],
});

const numbered = (opens: string, closes: string) => (prompt: string, words: string) => {
  const line = prompt.split("\n").find((l) => l.startsWith(opens) && l.includes(words));
  return line ? Number(line.slice(opens.length, line.indexOf(closes))) : null;
};
const every = (prompt: string, opens: string) => prompt.split("\n").flatMap((l) => new RegExp(`^${opens}(\\d+)[.:]`).exec(l)?.[1] ?? []).map(Number);
// The stand-ins for the two models of an analysis. The one that reads the case names the template, ties each
// required fact to the line of the case that gives it and names every red flag and escalation rule. The one
// that brings the law ties each point to the claim that states it.
const models = () => gateway(db, scripted({
  answer: (p, ask) => {
    if (ask.work === "analysing") return {
      issues: every(p, "Template T").map((n) => ({ template: n, raised_by: [1] })),
      red_flags: every(p, "R").map((n) => ({ flag: n, matched_by: [1] })),
      required_facts: (Object.keys(FACTS) as Asked[]).flatMap((id) => {
        const [fact, line] = [numbered("Q", ".")(p, FACTS[id]), numbered("[", "]")(p, SAID[id])];
        return fact && line ? [{ fact, stated_by: [line], gives: "ALL" }] : [];
      }),
      escalations: every(p, "E").map((n) => ({ rule: n, shown_by: [1], waits_on: [] })),
    };
    if (ask.work === "grounding") return {
      points: (["basis", "solvency", "vesting", "brochure"] as const).map((id) => ({ point: numbered("P", ".")(p, POINTS[id])!, claims: [claims[id]] })),
      states_law: [], forbidden: [],
    };
    return { hits: [] };
  },
}));
const modelCalls = async () => (await db.query<{ n: number }>(`select count(*)::int as n from model_calls`)).rows[0].n;

beforeAll(async () => {
  db = await freshDb();
  await collectPage(db, { id: "made-up-act", title: "Made-up Tax Act", authority_level: "A1_STATUTE", jurisdiction: ["CA"] },
    `<main><h1>Made-up Act</h1><h2>Shares</h2><p>${BASIS}</p><p>${SOLVENCY}</p><p>${DIVIDEND}</p></main>`);
  await collectPage(db, { id: "made-up-bulletin", title: "Made-up Bulletin", authority_level: "B1_CRA", jurisdiction: ["CA"], status: "ARCHIVED" },
    `<main><h1>Made-up Bulletin</h1><h2>Agreements</h2><p>${VESTING}</p></main>`);
  await collectPage(db, { id: "made-up-brochure", title: "Made-up Brochure", authority_level: "C2_CARRIER", jurisdiction: ["CA"] },
    `<main><h1>Made-up Brochure</h1><h2>Proceeds</h2><p>${BROCHURE}</p></main>`);
  await addMissingPassages(db);
  await indexPassages(db);
  const at = async (source: string, words: string) => {
    const found = (await readUnit(db, source, source))!.passages.find((p) => p.text.includes(words))!;
    return { id: found.id, anchor: found.anchor };
  };
  place = { basis: await at("made-up-act", "cost basis"), solvency: await at("made-up-act", "cannot pay its debts"), dividend: await at("made-up-act", "deemed to be a dividend"), vesting: await at("made-up-bulletin", "vest when"), brochure: await at("made-up-brochure", "free of tax") };
  const claim = (statement: string, on: { id: string }, quote: string) => createClaim(db, { statement, type: "TAX", topics: ["buy-sell"], asOf: "2026-11-14" }, [{ passageId: on.id, relation: "SUPPORTS", quote }]);
  claims = {
    basis: await claim("Only the proceeds of a policy above its cost basis are added to the capital dividend account.", place.basis, "only above the cost basis of the policy"),
    solvency: await claim("A corporation cannot buy its own shares while it cannot pay its debts as they fall due.", place.solvency, "while it cannot pay its debts as they fall due"),
    vesting: await claim("The agency held that shares under an agreement vest when the agreement and the will both say so.", place.vesting, "vest when the agreement and the will both say so"),
    brochure: await claim("A carrier says that insurance money reaches the corporation free of tax.", place.brochure, "reaches the corporation free of tax"),
    // The rule of the calculator rests on a claim of its own, which no point of the template has.
    rule: await claim("For a death after June 30, 2010 the account takes the proceeds of a policy less its cost basis.", place.basis, "takes in the proceeds of a policy"),
  };
  await db.query(`insert into rule_versions (rule, version, figures, effective_from, effective_to, status, claim_id) values ('federal-cda-life-insurance-proceeds', 'from-2010', '{}'::jsonb, '2010-07-01', null, 'ENACTED', $1)`, [claims.rule]);
});
beforeEach(async () => { await library(template()); });
afterAll(async () => { await db.close(); });

// The library holds these templates and no other. The app cannot remove a template, so the table is cleared as
// the owner of the database.
async function library(...templates: Template[]) {
  await db.exec(`reset role; delete from scenario_templates; set role app_server`);
  const rows = templates.map((t) => ({ id: t.id, topic: t.topic, body: t, sha256: createHash("sha256").update(JSON.stringify(t)).digest("hex") }));
  await db.query(`insert into scenario_templates (id, topic, body, sha256) select id, topic, body, sha256 from jsonb_to_recordset($1::jsonb) as t(id text, topic text, body jsonb, sha256 text)`, [JSON.stringify(rows)]);
}

const told = (text: string, state: FactState, gives?: NewFact["gives"]): NewFact =>
  ({ text, state, origin: state === "UNKNOWN" ? null : state === "ASSUMED" ? "ADVISOR_ASSUMPTION" : "DOCUMENT_SEEN", gives });

// Two shareholders and their company, which owns a policy on the first of them and is its beneficiary. The case
// says these of the required facts, in these states, and assumes a day of death.
async function partners(states: Partial<Record<Asked, FactState>>) {
  const id = await createCase(db, models(), "Two partners and a buy-back");
  const [a, b, opco] = [await addParty(db, id, "SHAREHOLDER"), await addParty(db, id, "SHAREHOLDER"), await addParty(db, id, "OPCO")];
  const held = { type: "WHOLE_LIFE", insured_id: a.id, owner_id: opco.id, payor_id: opco.id, beneficiary_id: opco.id };
  const policy = await savePart(db, models(), id, "policy", { ...held, face_amount: "2,000,000", acb: "150,000", statement_date: "2026-06-30" });
  const facts = {} as Record<Asked, number>;
  for (const [fact, state] of Object.entries(states) as [Asked, FactState][]) facts[fact] = await addFact(db, models(), id, told(SAID[fact], state));
  await addFact(db, models(), id, told(DEATH, "ASSUMED", "DEATH"));
  const review = (...roles: ("CPA" | "CORPORATE_LAWYER")[]) => Promise.all(roles.map((role) => recordReview(db, models(), id, { role, reviewedOn: torontoDay(new Date()), note: "Read the case and had nothing to add." })));
  return { id, a, b, opco, held, policy, facts, review, analyse: () => analyseCase(db, models(), id), memo: async () => (await memoOf(db, id))! };
}
// A case in which nothing is missing: every critical fact is known and both reviews are recorded on it.
async function ready() {
  const c = await partners({ ownership: "KNOWN", agreement: "KNOWN", value: "KNOWN" });
  await c.analyse();
  const [cpa] = await c.review("CPA", "CORPORATE_LAWYER");
  return { ...c, cpa };
}

describe("the memo of a case", () => {
  it("is put together from the saved case and its newest analysis, and no model is asked", async () => {
    const c = await partners({ ownership: "KNOWN", agreement: "KNOWN", value: "ASSUMED" });
    await addFact(db, models(), c.id, { text: SAID.means, state: "KNOWN", origin: "CLIENT_SAID" });
    await addFact(db, models(), c.id, told(NOT_KNOWN, "UNKNOWN"));
    await c.analyse();
    const analysis = await c.analyse();
    const before = await modelCalls();
    const m = await c.memo();
    expect(await modelCalls()).toBe(before);

    expect(m.theCase).toEqual(await getCase(db, c.id));
    expect(m.structure).toEqual(await getStructure(db, c.id));
    expect(torontoDay(m.madeAt)).toBe(torontoDay(new Date()));
    // The facts, by how sure the case is of each and where it comes from: what is known first.
    expect(m.facts.map((g) => [g.state, g.origin, g.facts.map((f) => f.text)])).toEqual([
      ["KNOWN", "DOCUMENT_SEEN", [SAID.ownership, SAID.agreement]],
      ["KNOWN", "CLIENT_SAID", [SAID.means]],
      ["ASSUMED", "ADVISOR_ASSUMPTION", [SAID.value, DEATH]],
      ["UNKNOWN", null, [NOT_KNOWN]],
    ]);
    // The issues are those of the newest analysis, each with its scenario template.
    expect(m.analysis).toMatchObject({ id: analysis, newest: true, outOfDate: { theCase: false, library: false, reading: false } });
    expect(m.analysis!.issues.map((i) => [i.template, i.title, i.redFlags.map((f) => f.id)])).toEqual([["made-up-buy-back", TITLE, ["old"]]]);
    expect(m.comparisons.map((x) => [x.topic, x.alternatives.map((alt) => alt.id)])).toEqual([["buy-sell", ["no-insurance", "redemption"]]]);
  });

  it("lists who the case goes to with the reason and the review that stands for each, and every review recorded", async () => {
    const c = await partners({ ownership: "KNOWN" });
    await c.analyse();
    const [first] = await c.review("CPA");
    const [second] = await c.review("CPA");
    const mga = await recordReview(db, models(), c.id, { role: "MGA_SPECIALIST", reviewedOn: torontoDay(new Date()), note: "Asked for the second policy." });
    const m = await c.memo();
    expect(m.sent.map((s) => [s.role, s.why.map((w) => w.when), s.review?.id ?? null])).toEqual([["CPA", [TAX], second], ["CORPORATE_LAWYER", [DEBT], null]]);
    expect(m.reviews.map((r) => r.id)).toEqual([mga, second, first]);
    // An earlier review of a role, and a review of a role the analysis does not send the case to.
    expect(m.otherReviews.map((r) => r.id)).toEqual([mga, first]);

    // The case changes: the review that stands for the CPA is of an earlier state, and says so.
    await addFact(db, models(), c.id, told("The corporation has no bank debt.", "KNOWN"));
    expect((await c.memo()).sent.map((s) => [s.role, s.review?.id ?? null, s.review?.current ?? null])).toEqual([["CPA", second, false], ["CORPORATE_LAWYER", null, null]]);
  });

  it("carries the newest run of each calculator its issues name, for each policy, and says which policy has none yet", async () => {
    const c = await partners({ ownership: "KNOWN" });
    // A second policy, on the other shareholder, for which the carrier has given no figure.
    const other = await savePart(db, models(), c.id, "policy", { ...c.held, insured_id: c.b.id, face_amount: "1,000,000" });
    await c.analyse();
    await runInCase(db, c.id, CDA, c.policy);
    const newest = await runInCase(db, c.id, CDA, c.policy);
    const m = await c.memo();
    expect(m.calculations.map((w) => [w.calculator, w.subject, w.run?.id ?? null, w.lacking.length])).toEqual([
      [CDA, { id: c.policy, label: "Policy 1" }, newest, 0],
      [CDA, { id: other, label: "Policy 2" }, null, 1],
    ]);
    // A run carries what it took from the case and the version of the rule it used.
    expect(m.calculations[0].run).toMatchObject({ current: true, result: { credit: "1850000.00" }, versions: [{ rule: "federal-cda-life-insurance-proceeds", version: "from-2010" }] });
    expect(m.calculations[0].run!.inCase.taken.map((t) => t.input)).toEqual(["death", "proceeds", "costBasis", "statementDate"]);
    expect(m.unknowns.toGet).toEqual(m.calculations[1].lacking);

    // The carrier's figure is taken off the first policy: its run is of an earlier state of the case, and the
    // figure is among the facts to get, as it is for the second.
    await savePart(db, models(), c.id, "policy", { ...c.held, face_amount: "2,000,000" }, c.policy);
    const after = await c.memo();
    expect(after.calculations.map((w) => [w.run?.id ?? null, w.run?.current ?? null, w.lacking.length])).toEqual([[newest, false, 1], [null, null, 1]]);
    expect(after.unknowns.toGet).toEqual([...after.calculations[0].lacking, ...after.calculations[1].lacking]);
  });

  it("a calculator that two issues name is worked out once", async () => {
    await library(template(), { ...template(), id: "made-up-survivors", title: "A made-up purchase by the survivors" });
    const c = await partners({ ownership: "KNOWN" });
    await c.analyse();
    const run = await runInCase(db, c.id, CDA, c.policy);
    const m = await c.memo();
    expect(m.analysis!.issues.map((i) => i.template)).toEqual(["made-up-buy-back", "made-up-survivors"]);
    expect(m.calculations.map((w) => [w.calculator, w.subject?.label, w.run?.id])).toEqual([[CDA, "Policy 1", run]]);
  });

  it("lists what is open: the critical facts the case does not have as known, the facts a calculator waits for, and the points of law the base does not establish", async () => {
    const c = await partners({ ownership: "KNOWN", value: "ASSUMED" });
    await c.analyse();
    const m = await c.memo();
    expect(m.unknowns.facts.map((f) => [f.fact, f.state])).toEqual([[FACTS.agreement, "UNKNOWN"], [FACTS.value, "ASSUMED"]]);
    expect(m.unknowns.toGet).toEqual([]);
    expect(m.unknowns.law.map((p) => p.point)).toEqual([POINTS.dividend, WAITING]);
  });

  it("has no issue, comparison, calculation or escalation for a case that has not been analysed, and is none for a case that does not exist", async () => {
    const c = await partners({ ownership: "KNOWN" });
    const [review] = await c.review("CPA");
    const m = await c.memo();
    expect(m).toMatchObject({ analysis: null, comparisons: [], calculations: [], sent: [], unknowns: { facts: [], toGet: [], law: [] }, claims: [], sources: [] });
    expect(m.otherReviews).toEqual(m.reviews);
    expect(m.facts.map((g) => g.facts.length)).toEqual([1, 1]);
    expect(m.reviews.map((r) => r.id)).toEqual([review]);
    expect(await memoOf(db, 999_999)).toBeNull();
    expect(await memoOf(db, Number("x"))).toBeNull();
  });
});

describe("law and tax on a memo", () => {
  it("stand only as the claims of the base behind the issues and the runs, each once, with the marks it carries now and the sources it rests on", async () => {
    const c = await partners({ ownership: "KNOWN" });
    await c.analyse();
    await runInCase(db, c.id, CDA, c.policy);
    const quotes = async (claim: number) => (await db.query<{ id: number }>(`select id::int as id from claim_evidence where claim_id = $1`, [claim])).rows.map((r) => r.id);
    await markRead(db, claims.solvency, ADVISOR, await quotes(claims.solvency));
    await addEvidence(db, claims.basis, [{ passageId: place.solvency.id, relation: "SUPPORTS", quote: "shall not buy its own shares" }]);
    await markRead(db, claims.basis, ADVISOR, await quotes(claims.basis));
    await confirmBySpecialist(db, claims.rule, ADVISOR, { role: "CPA", confirmedOn: "2026-11-14" });
    const m = await c.memo();
    expect(m.claims.map((x) => [x.id, x.sourceBacked, x.readByAdvisor, x.confirmedBy, x.notInForce])).toEqual([
      [claims.basis, true, true, [], null],
      [claims.solvency, true, true, [], null],
      [claims.vesting, true, false, [], "ARCHIVED"],
      [claims.brochure, false, false, [], null],
      [claims.rule, true, false, ["CPA"], null],
    ]);
    // Each of the three marks is counted on its own. The claim on the brochure is not source-backed, and the
    // claim on the archived bulletin rests on nothing in force.
    expect(m.counts).toEqual({ sourceBacked: 4, readByAdvisor: 2, specialistConfirmed: 1, unverified: 1, notInForce: 1 });
    // The first of them quotes two passages of the Act.
    expect(m.claims[0].sources).toMatchObject([{ sourceId: "made-up-act", title: "Made-up Tax Act", standing: "CURRENT", saved: SAVED }, { sourceId: "made-up-act", anchor: place.solvency.anchor }]);
    // The sources behind them, each once with what it is in law today and the day its copy was saved: the statute
    // first, whatever its title. A claim that quotes two passages of the Act rests on the Act once.
    expect(m.sources).toEqual([
      { sourceId: "made-up-act", title: "Made-up Tax Act", authorityLevel: "A1_STATUTE", standing: "CURRENT", saved: SAVED, claims: 3 },
      { sourceId: "made-up-bulletin", title: "Made-up Bulletin", authorityLevel: "B1_CRA", standing: "ARCHIVED", saved: SAVED, claims: 1 },
      { sourceId: "made-up-brochure", title: "Made-up Brochure", authorityLevel: "C2_CARRIER", standing: "CURRENT", saved: SAVED, claims: 1 },
    ]);
  });

  it("a claim flagged since the analysis is not on the memo, and its point is among what the base does not establish", async () => {
    const c = await partners({ ownership: "KNOWN" });
    await c.analyse();
    await flagClaim(db, claims.vesting, ADVISOR, "The bulletin is archived.");
    const m = await c.memo();
    expect(m.claims.map((x) => x.id)).toEqual([claims.basis, claims.solvency, claims.brochure]);
    expect(m.unknowns.law.map((p) => p.point)).toEqual([POINTS.dividend, POINTS.vesting, WAITING]);
    expect(m.sources.map((s) => [s.sourceId, s.claims])).toEqual([["made-up-act", 2], ["made-up-brochure", 1]]);
  });
});

describe("the recommendation on a memo", () => {
  it("stands only while the comparison allows one: not once the case has changed, and not once a review it waited for is taken back", async () => {
    const c = await ready();
    expect((await c.memo()).comparisons[0]).toMatchObject({ open: true, recommendation: null, setAside: false });
    await recommend(db, models(), c.id, "buy-sell", { alternative: "redemption", reasons: REASONS });
    expect((await c.memo()).comparisons[0]).toMatchObject({ setAside: false, recommendation: { alternative: "redemption", title: "The corporation buys the shares back", reasons: REASONS, current: true } });

    // A review the comparison lists is taken back: the recommendation on record was written of the case as it
    // stands, and the comparison no longer allows one.
    await removeReview(db, c.id, c.cpa);
    expect((await c.memo()).comparisons[0]).toMatchObject({ open: false, recommendation: null, setAside: true });
    await c.review("CPA");
    expect((await c.memo()).comparisons[0].recommendation).toMatchObject({ alternative: "redemption" });

    // The case changes: the analysis is out of date, and the memo says so and carries no recommendation.
    await addFact(db, models(), c.id, told("The corporation has no bank debt.", "KNOWN"));
    const m = await c.memo();
    expect(m.analysis!.outOfDate.theCase).toBe(true);
    expect(m.comparisons[0]).toMatchObject({ open: false, recommendation: null, setAside: true });

    // Analysed and reviewed again, the comparison allows a recommendation once more. The one on record was
    // written of the earlier state, so it is still not on the memo.
    await c.analyse();
    await c.review("CPA", "CORPORATE_LAWYER");
    expect((await c.memo()).comparisons[0]).toMatchObject({ open: true, recommendation: null, setAside: true });
  });
});
