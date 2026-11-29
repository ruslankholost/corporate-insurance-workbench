import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";
import { collectPage } from "./library";
import { scripted } from "./models";
import { stateOf } from "@/lib/analysis";
import { ASK_THE_CARRIER, ESTIMATE, getRun, listRuns, runCdaCredit, type Calculator } from "@/lib/calculations";
import { calculationsOf, runInCase } from "@/lib/case-calculations";
import { addFact, addParty, changeFact, createCase, deleteCase, getCase, removeFact, type NewFact } from "@/lib/cases";
import { createClaim } from "@/lib/claims";
import { EXPLAINING_A_RUN, RUN_EXPLANATION_PROMPT, WITHHELD_FIGURE, explain, numbersIn, onlyNumbersOf } from "@/lib/explanations";
import { gateway, type Ask } from "@/lib/gateway";
import { addMissingPassages } from "@/lib/passages";
import { getStructure, savePart } from "@/lib/structure";

// Made-up versions of the rules, put in the table as the loader would. Their figures are not those of any real
// Act, and each rule that matters here has an earlier version and a later one, so a test that passes has read
// the version from the day of the case and not from today.
const VERSIONS: [rule: string, version: string, from: string, to: string | null, figures: Record<string, string>][] = [
  ["federal-cda-life-insurance-proceeds", "to-2019", "2010-07-01", "2020-01-01", {}],
  ["federal-cda-life-insurance-proceeds", "from-2020", "2020-01-01", null, {}],
  ["federal-business-limit", "from-2005", "2005-01-01", "2015-01-01", { limit: "300000" }],
  ["federal-business-limit", "from-2015", "2015-01-01", null, { limit: "400000" }],
  ["federal-passive-income-reduction", "from-2012", "2012-01-01", null, { divisor: "400000", multiplier: "4", threshold: "40000" }],
  ["ontario-business-limit", "from-2001", "2001-01-01", null, { limit: "350000" }],
  ["ontario-small-business-deduction", "from-2001", "2001-01-01", null, {}],
  ["ontario-small-business-deduction-rate", "from-2001", "2001-01-01", null, { rate: "6" }],
  ["ontario-basic-rate", "from-2001", "2001-01-01", null, { rate: "10" }],
];
const CDA: Calculator = "cda-life-insurance-proceeds";
const LIMIT: Calculator = "federal-business-limit";

let db: PGlite;
// The model that checks a text for identifying data finds none here.
const models = () => gateway(db, scripted({ answer: () => ({ hits: [] }) }));

// The words of a made-up Act that the rule of the account rests on.
const ACCOUNT = "Where a death occurs after June 30, 2010, the account takes the proceeds of the policy less the cost basis of the interest in it; paragraph 7 does not count a policy of class 44.";

beforeAll(async () => {
  db = await freshDb();
  await collectPage(db, { id: "made-up-tax-act", title: "Made-up Tax Act", authority_level: "A1_STATUTE", file: "sources/raw/made-up-tax-act.html" }, `<main><h1>Made-up Tax Act</h1><h2>Account</h2><p>${ACCOUNT}</p></main>`);
  await addMissingPassages(db);
  const passageId = (await db.query<{ id: string }>(`select id from passages where text like '%the account takes%'`)).rows[0].id;
  const claim = await createClaim(db, { statement: "For a death after June 30, 2010 the account takes the proceeds of a policy less its cost basis.", type: "TAX", topics: ["general-tax"], asOf: "2026-11-14" },
    [{ passageId, relation: "SUPPORTS", quote: "paragraph 7 does not count a policy of class 44" }]);
  for (const [rule, version, from, to, figures] of VERSIONS) {
    await db.query(`insert into rule_versions (rule, version, figures, effective_from, effective_to, status, claim_id) values ($1, $2, $3::jsonb, $4, $5, 'ENACTED', $6)`,
      [rule, version, JSON.stringify(figures), from, to, rule === "federal-cda-life-insurance-proceeds" ? claim : null]);
  }
});
afterAll(async () => { await db.close(); });

const DEATH = "Death of Shareholder A assumed on 2026-12-31, for planning.";
const assumed = (text: string, gives: NewFact["gives"]): NewFact => ({ text, state: "ASSUMED", origin: "ADVISOR_ASSUMPTION", gives });
const seen = (text: string, gives?: NewFact["gives"]): NewFact => ({ text, state: "KNOWN", origin: "DOCUMENT_SEEN", gives });

// Two shareholders and their company. The company owns a policy on the first shareholder and is its
// beneficiary, with the carrier's figure for the cost basis; `policy` changes what the policy holds.
async function company(policy: Record<string, unknown> | null = {}) {
  const id = await createCase(db, models(), "Two partners and a policy in the company");
  const [a, b, opco] = [await addParty(db, id, "SHAREHOLDER"), await addParty(db, id, "SHAREHOLDER"), await addParty(db, id, "OPCO")];
  const held = { type: "WHOLE_LIFE", face_amount: "2,000,000", insured_id: a.id, owner_id: opco.id, payor_id: opco.id, beneficiary_id: opco.id, acb: "150,000", statement_date: "2025-06-30" };
  const policyId = policy === null ? 0 : await savePart(db, models(), id, "policy", { ...held, ...policy });
  const history = async () => (await getCase(db, id))!.history.map((e) => e.what);
  // Everything the case holds, to see that something left it alone.
  const held_ = async () => ({ c: { ...(await getCase(db, id))!, history: [] }, s: await getStructure(db, id), state: await stateOf(db, id) });
  return { id, a, b, opco, policyId, policy: { ...held, ...policy }, history, held: held_ };
}
const offersOf = async (caseId: number, calculator: Calculator) => (await calculationsOf(db, caseId)).offers.filter((o) => o.calculator === calculator);
const runsOf = async (caseId: number) => (await calculationsOf(db, caseId)).runs;
const count = async (caseId: number) => Number((await db.query<{ n: number }>(`select count(*) as n from calculation_runs where case_id = $1`, [caseId])).rows[0].n);

describe("what a calculator takes from a case", () => {
  it("the credit to the capital dividend account is offered for a policy a corporation of the case is the beneficiary of, with every input from the structure and from the fact that gives the day of death", async () => {
    const c = await company();
    const death = await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    expect(await offersOf(c.id, CDA)).toEqual([{
      calculator: CDA,
      subject: { id: c.policyId, label: "Policy 1" },
      taken: [
        { input: "death", label: "Date of death", is: "DAY", value: "2026-12-31", from: { kind: "fact", id: death, words: DEATH, standing: "Assumed · Advisor’s assumption" } },
        { input: "proceeds", label: "Proceeds received by the corporation", is: "AMOUNT", value: "2000000.00", from: { kind: "policy", id: c.policyId, words: "Face amount of Policy 1, of which OpCo is the beneficiary", standing: null } },
        { input: "costBasis", label: "Adjusted cost basis of the policy, as the carrier gives it", is: "AMOUNT", value: "150000.00", from: { kind: "policy", id: c.policyId, words: "Adjusted cost basis of Policy 1, the carrier’s figure", standing: null } },
        { input: "statementDate", label: "Date of the carrier’s statement", is: "DAY", value: "2025-06-30", from: { kind: "policy", id: c.policyId, words: "Carrier’s statement for Policy 1", standing: null } },
      ],
      without: [],
      lacking: [],
      lackKinds: [],
    }]);
  });

  it("each policy of a corporation has an offer of its own; a policy that pays a person, a lender or nobody on record has none", async () => {
    const c = await company();
    const lender = await addParty(db, c.id, "LENDER");
    const holdco = await addParty(db, c.id, "HOLDCO");
    const policy = { type: "TERM", insured_id: c.b.id };
    await savePart(db, models(), c.id, "policy", { ...policy, beneficiary_id: c.a.id });
    await savePart(db, models(), c.id, "policy", { ...policy, beneficiary_id: lender.id });
    await savePart(db, models(), c.id, "policy", policy);
    const fifth = await savePart(db, models(), c.id, "policy", { ...policy, beneficiary_id: holdco.id, face_amount: "500,000" });
    expect((await offersOf(c.id, CDA)).map((o) => o.subject)).toEqual([{ id: c.policyId, label: "Policy 1" }, { id: fifth, label: "Policy 5" }]);
  });

  it("what the case lacks is listed as facts to get: the day of death, the face amount, the carrier’s figure with its date", async () => {
    const c = await company({ face_amount: "", acb: "", statement_date: "" });
    const [offer] = await offersOf(c.id, CDA);
    expect(offer.taken).toEqual([]);
    expect(offer.lacking).toEqual([
      "Day of death the case is worked out for. No fact of the case gives it: add the fact, as your assumption if it is one, and say that it gives this figure.",
      "The face amount of Policy 1. The structure of the case has it as not known.",
      `The adjusted cost basis of Policy 1 as the carrier states it, with the date of the carrier’s statement. ${ASK_THE_CARRIER}.`,
    ]);
    // A cash value with its statement is not a cost basis.
    await savePart(db, models(), c.id, "policy", { ...c.policy, face_amount: "2,000,000", acb: "", cash_value: "90,000", statement_date: "2025-06-30" }, c.policyId);
    expect((await offersOf(c.id, CDA))[0].lacking).toEqual([expect.stringMatching(/^Day of death/), expect.stringMatching(/^The adjusted cost basis of Policy 1/)]);
    expect((await offersOf(c.id, CDA))[0].taken.map((t) => t.input)).toEqual(["proceeds"]);
  });

  it("a case with no policy that a corporation is the beneficiary of is told so", async () => {
    const c = await company(null);
    expect(await offersOf(c.id, CDA)).toEqual([{
      calculator: CDA, subject: null, taken: [], without: [],
      lacking: [
        "A policy of which a corporation of the case is the beneficiary. The structure of the case has none: the calculator works on what a corporation receives.",
        expect.stringMatching(/^Day of death the case is worked out for\. No fact of the case gives it/),
      ],
      // The same by kind, for a screen that says it in plain words.
      lackKinds: ["PAID_POLICY", "DEATH"],
    }]);
  });

  it("the business limit takes the year and the income from the facts that give them, and says what it takes for the two figures it can go without", async () => {
    const c = await company(null);
    expect(await offersOf(c.id, LIMIT)).toEqual([{
      calculator: LIMIT, subject: null, taken: [],
      without: [
        "No fact gives the adjusted aggregate investment income of the associated corporations, in total: it is taken as zero.",
        "No fact gives the business limit before the reduction, as assigned to the corporation: the whole limit of the year is taken.",
      ],
      lacking: [
        expect.stringMatching(/^Last day of the taxation year\. No fact of the case gives it/),
        expect.stringMatching(/^Adjusted aggregate investment income of the corporation\. No fact of the case gives it/),
      ],
      lackKinds: ["TAXATION_YEAR_END", "INVESTMENT_INCOME"],
    }]);
    const year = await addFact(db, models(), c.id, { text: "The taxation year of OpCo ends on 2014-12-31.", state: "KNOWN", origin: "CLIENT_SAID", gives: "TAXATION_YEAR_END" });
    const income = await addFact(db, models(), c.id, seen("The accountant’s schedule puts the investment income of OpCo for 2013 at $90,000.", "INVESTMENT_INCOME"));
    const share = await addFact(db, models(), c.id, seen("The agreement of the associated corporations assigns OpCo $200,000 of the limit.", "BUSINESS_LIMIT"));
    const [offer] = await offersOf(c.id, LIMIT);
    expect(offer.lacking).toEqual([]);
    expect(offer.without).toEqual(["No fact gives the adjusted aggregate investment income of the associated corporations, in total: it is taken as zero."]);
    expect(offer.taken.map((t) => [t.input, t.value, t.from.id, t.from.standing])).toEqual([
      ["yearEnd", "2014-12-31", year, "Known · Client said"], ["ownIncome", "90000.00", income, "Known · Document seen"], ["limitBefore", "200000.00", share, "Known · Document seen"],
    ]);
  });
});

describe("a calculation run in a case", () => {
  it("is worked out on what the case gives, saved with the case as an educational estimate, and written in its history", async () => {
    const c = await company();
    await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    const [offer] = await offersOf(c.id, CDA);
    const id = await runInCase(db, c.id, CDA, c.policyId);

    const run = await getRun(db, id);
    expect(run).toMatchObject({
      id, calculator: CDA, label: ESTIMATE,
      inputs: { death: "2026-12-31", proceeds: "2000000.00", costBasis: "150000.00", statementDate: "2025-06-30" },
      // $2,000,000 less the carrier's $150,000.
      result: { credit: "1850000.00", notCredited: "150000.00" },
      inCase: { caseId: c.id, subject: { id: c.policyId, label: "Policy 1" }, taken: offer.taken },
    });
    expect(run!.assumptions.length).toBeGreaterThan(0);
    expect(run!.versions).toMatchObject([{ rule: "federal-cda-life-insurance-proceeds", version: "from-2020" }]);
    expect(await runsOf(c.id)).toEqual([{ ...run, current: true }]);
    expect((await c.history())[0]).toBe(`Calculation run: Capital dividend account credit from life insurance proceeds, Policy 1: $1,850,000 to the capital dividend account. ${ESTIMATE}`);
  });

  it("uses the version of the rule in force on the day of the case, not the one in force today", async () => {
    const c = await company({ statement_date: "2015-03-31" });
    const death = await addFact(db, models(), c.id, seen("Shareholder A died on 2015-05-05.", "DEATH"));
    expect((await getRun(db, await runInCase(db, c.id, CDA, c.policyId)))!.versions).toMatchObject([{ version: "to-2019", from: "2010-07-01", to: "2020-01-01" }]);
    // A day the base has no version for is refused: the run does not fall back on the rule of today.
    await changeFact(db, models(), c.id, death, seen("Shareholder A died on 2009-05-05.", "DEATH"));
    await expect(runInCase(db, c.id, CDA, c.policyId)).rejects.toThrow(/no enacted version of the rule “Capital dividend account: proceeds of life insurance” for a death on May 5, 2009/);
    expect(await count(c.id)).toBe(1);
  });

  it("the taxation year of the case picks the versions of the business limit, and the figures come from its facts", async () => {
    const c = await company(null);
    await addFact(db, models(), c.id, { text: "The taxation year of OpCo ends on 2014-12-31.", state: "KNOWN", origin: "CLIENT_SAID", gives: "TAXATION_YEAR_END" });
    await addFact(db, models(), c.id, seen("The accountant’s schedule puts the investment income of OpCo for 2013 at $90,000.", "INVESTMENT_INCOME"));
    const run = await getRun(db, await runInCase(db, c.id, LIMIT, null));
    if (run?.calculator !== LIMIT) throw new Error("not a run of the business limit");
    // The year begins on January 1, 2014: the limit of $300,000, not today's $400,000.
    // 300,000 ÷ 400,000 × 4 × (90,000 − 40,000) = 150,000.
    expect(run.versions.map((v) => v.version)).toEqual(["from-2005", "from-2012"]);
    expect(run).toMatchObject({ yearBegins: "2014-01-01", inputs: { yearEnd: "2014-12-31", ownIncome: "90000.00", associatedIncome: "0.00", limitBefore: null }, result: { limitBefore: "300000.00", reduction: "150000.00", limit: "150000.00" }, inCase: { caseId: c.id, subject: null } });
    expect(run.ontario?.result.limit).toBe("350000.00");
    expect((await c.history())[0]).toBe(`Calculation run: Business limit and passive income, federal and Ontario: federal business limit $150,000 after the reduction, Ontario business limit $350,000. ${ESTIMATE}`);
  });

  it("is refused while the case lacks an input, with what to get, and nothing is saved", async () => {
    const c = await company({ acb: "", statement_date: "" });
    const before = await c.held();
    const lines = (await c.history()).length;
    await expect(runInCase(db, c.id, CDA, c.policyId)).rejects.toThrow(/^Nothing was worked out\. The case does not give: Day of death the case is worked out for\..*The adjusted cost basis of Policy 1 as the carrier states it.*Ask the carrier/s);
    await expect(runInCase(db, c.id, LIMIT, null)).rejects.toThrow(/Nothing was worked out\. The case does not give: Last day of the taxation year/);
    expect(await count(c.id)).toBe(0);
    expect(await c.held()).toEqual(before);
    expect(await c.history()).toHaveLength(lines);
  });

  it("is refused for what the case does not have: another case’s policy, a policy that pays a person, a calculator there is none of", async () => {
    const [c, other] = [await company(), await company()];
    await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    const personal = await savePart(db, models(), c.id, "policy", { type: "TERM", insured_id: c.a.id, beneficiary_id: c.b.id });
    for (const subject of [other.policyId, personal, null, 0]) await expect(runInCase(db, c.id, CDA, subject)).rejects.toThrow(/Case \d+ has nothing of that number to run this calculator for/);
    await expect(runInCase(db, c.id, "premium-projection" as Calculator, null)).rejects.toThrow(/calculator "premium-projection" is not allowed/);
    await expect(runInCase(db, 0, CDA, c.policyId)).rejects.toThrow(/There is no case 0/);
    expect(await count(c.id)).toBe(0);
  });

  it("never changes the case: its facts, its structure and its state are what they were, whatever is run and however often", async () => {
    const c = await company();
    await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    await addFact(db, models(), c.id, { text: "The taxation year of OpCo ends on 2025-12-31.", state: "KNOWN", origin: "CLIENT_SAID", gives: "TAXATION_YEAR_END" });
    await addFact(db, models(), c.id, seen("The accountant’s schedule puts the investment income of OpCo for 2024 at $90,000.", "INVESTMENT_INCOME"));
    await addFact(db, models(), c.id, { text: "Whether the agreement says how a buy-out is funded.", state: "UNKNOWN", origin: null });
    const before = await c.held();
    for (let n = 0; n < 3; n++) {
      await runInCase(db, c.id, CDA, c.policyId);
      await runInCase(db, c.id, LIMIT, null);
      await calculationsOf(db, c.id);
    }
    expect(await c.held()).toEqual(before);
    expect(await count(c.id)).toBe(6);
  });

  it("goes with its case when the case is deleted; a run made outside a case is of no case and stays", async () => {
    const c = await company();
    await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    const inCase = await runInCase(db, c.id, CDA, c.policyId);
    const outside = await runCdaCredit(db, { death: "2026-01-15", proceeds: "1,000,000", costBasis: "150,000", statementDate: "2026-02-10" });
    expect(await getRun(db, outside)).toMatchObject({ inCase: null });
    expect((await runsOf(c.id)).map((r) => r.id)).toEqual([inCase]);
    // The list of all runs says which case each was made in.
    expect((await listRuns(db)).filter((r) => [inCase, outside].includes(r.id)).map((r) => [r.id, r.inCase?.caseId ?? null])).toEqual([[outside, null], [inCase, c.id]]);
    await deleteCase(db, c.id);
    expect(await getRun(db, inCase)).toBeNull();
    expect(await getRun(db, outside)).not.toBeNull();
  });

  it("the table takes a run with a case and what it took from it, or with neither", async () => {
    const c = await company();
    const insert = (caseId: number | null, fromCase: string | null) => db.query(`insert into calculation_runs (calculator, body, case_id, from_case) values ('cda-life-insurance-proceeds', '{}', $1, $2::jsonb)`, [caseId, fromCase]);
    await expect(insert(c.id, null)).rejects.toThrow(/in_a_case_or_not/);
    await expect(insert(null, `{"subject":null,"taken":[]}`)).rejects.toThrow(/in_a_case_or_not/);
  });
});

describe("a run and the case after it", () => {
  it("is shown as made on an earlier state of the case once a fact it took an input from changes, and not when anything else in the case does", async () => {
    const c = await company();
    const death = await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    const id = await runInCase(db, c.id, CDA, c.policyId);
    const current = async () => (await runsOf(c.id)).find((r) => r.id === id)!.current;
    expect(await current()).toBe(true);

    // The case changes, but nothing the run took from it does.
    const other = await addFact(db, models(), c.id, seen("The shares of each shareholder were valued at $3,000,000 on 2024-06-30."));
    await changeFact(db, models(), c.id, other, seen("The shares of each shareholder were valued at $3,500,000 on 2024-06-30."));
    await savePart(db, models(), c.id, "agreement", { kind: "BUY_SELL", in_place: "NO" });
    await savePart(db, models(), c.id, "policy", { ...c.policy, note: "The premium is paid yearly." }, c.policyId);
    expect(await current()).toBe(true);

    // The fact that gave the day of death says another day.
    await changeFact(db, models(), c.id, death, assumed("Death of Shareholder A assumed on 2027-06-30, for planning.", "DEATH"));
    expect(await current()).toBe(false);
    // Put back as it was, the run is of the case as it stands again; the run itself was never touched.
    await changeFact(db, models(), c.id, death, assumed(DEATH, "DEATH"));
    expect(await current()).toBe(true);
    // The same day in other words is another state of the fact too: the run shows the words it was taken from.
    await changeFact(db, models(), c.id, death, assumed("For planning, Shareholder A is taken to die on 2026-12-31.", "DEATH"));
    expect(await current()).toBe(false);
    await changeFact(db, models(), c.id, death, assumed(DEATH, "DEATH"));
    // The same day, held with another sureness, is another state of the fact.
    await changeFact(db, models(), c.id, death, { text: DEATH, state: "ASSUMED", origin: "CLIENT_SAID", gives: "DEATH" });
    expect(await current()).toBe(false);

    // A run made now is of the case as it stands; the earlier one stays as it was made.
    const again = await runInCase(db, c.id, CDA, c.policyId);
    expect((await runsOf(c.id)).map((r) => [r.id, r.current])).toEqual([[again, true], [id, false]]);
  });

  it.each([
    ["the face amount of the policy changes", (c: Awaited<ReturnType<typeof company>>) => savePart(db, models(), c.id, "policy", { ...c.policy, face_amount: "2,500,000" }, c.policyId)],
    ["the carrier’s figure changes", (c: Awaited<ReturnType<typeof company>>) => savePart(db, models(), c.id, "policy", { ...c.policy, acb: "175,000", statement_date: "2026-06-30" }, c.policyId)],
    ["the policy stops paying the corporation", (c: Awaited<ReturnType<typeof company>>) => savePart(db, models(), c.id, "policy", { ...c.policy, beneficiary_id: c.b.id }, c.policyId)],
    ["the fact that gave the day no longer gives it", async (c: Awaited<ReturnType<typeof company>>) => { const f = (await getCase(db, c.id))!.facts[0]; await changeFact(db, models(), c.id, f.id, { text: f.text, state: f.state, origin: f.origin }); }],
    ["the fact that gave the day is removed", async (c: Awaited<ReturnType<typeof company>>) => removeFact(db, c.id, (await getCase(db, c.id))!.facts[0].id)],
  ])("is of an earlier state once %s", async (_what, change) => {
    const c = await company();
    await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    const id = await runInCase(db, c.id, CDA, c.policyId);
    await change(c);
    expect(await runsOf(c.id)).toMatchObject([{ id, current: false, result: { credit: "1850000.00" } }]);
  });

  it("a run for one policy is held against that policy alone: a change to another policy of the case leaves it as it was", async () => {
    const c = await company();
    await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    const other = { type: "TERM", face_amount: "500,000", insured_id: c.b.id, owner_id: c.opco.id, payor_id: c.opco.id, beneficiary_id: c.opco.id, acb: "20,000", statement_date: "2025-06-30" };
    const second = await savePart(db, models(), c.id, "policy", other);
    const id = await runInCase(db, c.id, CDA, second);
    // $500,000 less the carrier's $20,000.
    expect(await runsOf(c.id)).toMatchObject([{ id, current: true, result: { credit: "480000.00" }, inCase: { subject: { id: second, label: "Policy 2" } } }]);
    await savePart(db, models(), c.id, "policy", { ...c.policy, face_amount: "2,500,000" }, c.policyId);
    expect(await runsOf(c.id)).toMatchObject([{ id, current: true }]);
    await savePart(db, models(), c.id, "policy", { ...other, face_amount: "600,000" }, second);
    expect(await runsOf(c.id)).toMatchObject([{ id, current: false }]);
  });

  it("a run of the business limit is of an earlier state once a fact gives a figure it went without", async () => {
    const c = await company(null);
    await addFact(db, models(), c.id, { text: "The taxation year of OpCo ends on 2025-12-31.", state: "KNOWN", origin: "CLIENT_SAID", gives: "TAXATION_YEAR_END" });
    await addFact(db, models(), c.id, seen("The accountant’s schedule puts the investment income of OpCo for 2024 at $90,000.", "INVESTMENT_INCOME"));
    const id = await runInCase(db, c.id, LIMIT, null);
    expect(await runsOf(c.id)).toMatchObject([{ id, current: true }]);
    await addFact(db, models(), c.id, seen("The associated corporations had $30,000 of investment income in 2024.", "ASSOCIATED_INVESTMENT_INCOME"));
    expect(await runsOf(c.id)).toMatchObject([{ id, current: false }]);
  });
});

describe("the numbers of a text", () => {
  it("are read as numbers, however they are written: with commas, spaces or nothing between the thousands, with cents or without", () => {
    expect(numbersIn("It adds $1,850,000.00 to the account, of $2,000,000.")).toEqual(["1850000", "2000000"]);
    expect(numbersIn("На счёт идёт 1 850 000 долларов из 2\u00a0000\u00a0000, то есть 92,5%.")).toEqual(["1850000", "2000000", "92.5"]);
    expect(numbersIn("A rate of 8.3% for 181 days and 9.30% for 184.")).toEqual(["8.3", "181", "9.3", "184"]);
    // A date, a provision and a fraction are the numbers they are made of.
    expect(numbersIn("On 2026-12-31 (December 31, 2026), under 89(1)(d)(iii), a 10/8 policy.")).toEqual(["2026", "12", "31", "31", "2026", "89", "1", "10", "8"]);
    expect(numbersIn("In 2016, 22 policies and 07 more.")).toEqual(["2016", "22", "7"]);
    expect(numbersIn("No figure here, not even one.")).toEqual([]);
  });

  it("a sentence stays when every number in it stands in the material, and a note takes the place of one with a number that does not", () => {
    const material = "Proceeds $2,000,000. Cost basis $150,000.00. Credit $1,850,000. Death on 2026-12-31.";
    const note = "[Withheld.]";
    expect(onlyNumbersOf(material, "The corporation receives $2,000,000. It keeps $1.85 million. The rest, 150 000 dollars, is the cost basis!\n\nRoughly 92.5% is credited. The death is taken on December 31, 2026.", note))
      .toBe("The corporation receives $2,000,000. [Withheld.] The rest, 150 000 dollars, is the cost basis!\n\n[Withheld.] The death is taken on December 31, 2026.");
    // A sentence of Russian ends where one of English does.
    expect(onlyNumbersOf(material, "На счёт идёт 1 850 000 долларов. Налог составит 400 000 долларов. Это оценка.", note)).toBe("На счёт идёт 1 850 000 долларов. [Withheld.] Это оценка.");
    expect(onlyNumbersOf(material, "Nothing with a figure.", note)).toBe("Nothing with a figure.");
  });

  it("an amount of money stays only when the material has that amount of money: the digits of a date or of a provision do not make one", () => {
    // The material holds 2, 7, 12, 31, 89 and 2026 as numbers, and no amount but $1,000,000.
    const material = "Face amount $1,000,000. Version 2, from 2026-12-31. Subsection 89(7) of the Act.";
    const kept = (text: string) => onlyNumbersOf(material, text, "[W]");
    expect(kept("The tax is $2. The tax is 7 dollars. Налог составит 31 доллар. It adds $1,000,000. Выплата 1 000 000 долларов.")).toBe("[W] [W] [W] It adds $1,000,000. Выплата 1 000 000 долларов.");
    // A number that is no amount may be any number of the material.
    expect(kept("Version 2 is used. See subsection 89(7). The death is taken on December 31, 2026.")).toBe("Version 2 is used. See subsection 89(7). The death is taken on December 31, 2026.");
    // An amount restated in other units is withheld whatever its digits, and so is one written in words.
    expect(kept("It is 1.0 million dollars. It is $1 million. It is $1M. Это 1 млн долларов. It is one million dollars. Это один миллион.")).toBe("[W] [W] [W] [W] [W] [W]");
    expect(kept("About 2 thousand of it is lost. Около 2 тыс. теряется. It comes to 2M. It comes to 2 mil. It comes to 7k.")).toBe("[W] [W] [W] [W] [W]");
  });
});

describe("the explanation of a run made in a case", () => {
  // What the stand-in model writes: a figure of the run, a figure it worked out itself, a figure of a fact of
  // the case, the number of a provision that the claim quotes, and a figure from nowhere.
  const ENGLISH = "The account takes $1,850,000 of the $2,000,000 that OpCo receives. That is about 92.5% of the proceeds. The shares of each shareholder were valued at $3,000,000. Paragraph 7 does not count a policy of class 44.\n\nThe estate would save roughly $400,000 of tax.";
  const RUSSIAN = "На счёт капитальных дивидендов идёт 1 850 000 долларов из 2 000 000, которые получает OpCo. Это около 92,5% выплаты. Акции каждого акционера оценены в 3 000 000 долларов. Пункт 7 не считает полис класса 44.\n\nНаследники сэкономят примерно 400 000 долларов налога.";
  let asks: Ask[];
  const explaining = (write = { english: ENGLISH, russian: RUSSIAN }) => gateway(db, scripted({ answer: (_prompt, ask) => { asks.push(ask); return ask.work === "explaining" ? write : { hits: [] }; } }));
  async function ran() {
    asks = [];
    const c = await company();
    await addFact(db, models(), c.id, assumed(DEATH, "DEATH"));
    const valued = await addFact(db, models(), c.id, seen("The shares of each shareholder were valued at $3,000,000 on 2024-06-30."));
    return { ...c, valued, run: await runInCase(db, c.id, CDA, c.policyId) };
  }

  it("is written from the run as it was saved: what it took from the case, its assumptions, its result, the claim its rule rests on with the words that claim quotes, and the facts of the case", async () => {
    const c = await ran();
    await explain(db, explaining(), "RUN", String(c.run));
    expect(asks).toHaveLength(1);
    expect(asks[0]).toMatchObject({ work: "explaining", system: EXPLAINING_A_RUN });
    const { prompt } = asks[0];
    expect(prompt).toMatch(/^<run>\n[\s\S]*\n<\/run>$/);
    for (const words of [
      "Capital dividend account credit from life insurance proceeds", ESTIMATE, "Made in a case, for Policy 1",
      `Date of death: December 31, 2026 (2026-12-31). Taken from a fact of the case: “${DEATH}” (Assumed · Advisor’s assumption)`,
      "Proceeds received by the corporation: $2,000,000. Taken from the structure of the case: Face amount of Policy 1, of which OpCo is the beneficiary",
      "Credit to the capital dividend account: $1,850,000",
      "One policy is worked out alone.",
      "Capital dividend account: proceeds of life insurance, version from-2020",
      "For a death after June 30, 2010 the account takes the proceeds of a policy less its cost basis.",
      "“paragraph 7 does not count a policy of class 44” (Made-up Tax Act)",
      "The shares of each shareholder were valued at $3,000,000 on 2024-06-30. (Known · Document seen)",
    ]) expect(prompt).toContain(words);
  });

  it("keeps a figure that comes from the run, from a fact of the case or from the words a claim quotes, and withholds every sentence with a figure that is none of these", async () => {
    const c = await ran();
    const e = await explain(db, explaining(), "RUN", String(c.run));
    expect(e.english).toBe(`The account takes $1,850,000 of the $2,000,000 that OpCo receives. ${WITHHELD_FIGURE.english} The shares of each shareholder were valued at $3,000,000. Paragraph 7 does not count a policy of class 44.\n\n${WITHHELD_FIGURE.english}`);
    expect(e.russian).toBe(`На счёт капитальных дивидендов идёт 1 850 000 долларов из 2 000 000, которые получает OpCo. ${WITHHELD_FIGURE.russian} Акции каждого акционера оценены в 3 000 000 долларов. Пункт 7 не считает полис класса 44.\n\n${WITHHELD_FIGURE.russian}`);
    expect(e).toMatchObject({ kind: "RUN", promptVersion: RUN_EXPLANATION_PROMPT });
    // What is kept is what is shown: the figure that was withheld is stored nowhere.
    const kept = (await db.query<{ english: string; russian: string }>(`select english, russian from explanations where kind = 'RUN' and written_for = $1`, [String(c.run)])).rows;
    expect(JSON.stringify(kept)).not.toMatch(/400|92/);
  });

  it("is kept, and written anew once a fact of the case reads otherwise; a figure of the new fact may then stand", async () => {
    const c = await ran();
    // A fact no other case here has: two runs that read the same share one explanation.
    await addFact(db, models(), c.id, seen("OpCo was incorporated under the Ontario Act."));
    const first = await explain(db, explaining(), "RUN", String(c.run));
    expect(await explain(db, explaining(), "RUN", String(c.run))).toEqual(first);
    expect(asks.filter((a) => a.work === "explaining")).toHaveLength(1);
    await changeFact(db, models(), c.id, c.valued, seen("The shares of each shareholder were valued at $400,000 on 2024-06-30."));
    const second = await explain(db, explaining(), "RUN", String(c.run));
    expect(asks.filter((a) => a.work === "explaining")).toHaveLength(2);
    expect(second.english).toContain("The estate would save roughly $400,000 of tax.");
    expect(second.english).not.toContain("$3,000,000");
  });

  it("shows the model an amount that came from a fact as an amount, with the fact it came from", async () => {
    asks = [];
    const c = await company(null);
    await addFact(db, models(), c.id, { text: "The taxation year of OpCo ends on 2025-12-31.", state: "KNOWN", origin: "CLIENT_SAID", gives: "TAXATION_YEAR_END" });
    await addFact(db, models(), c.id, seen("The accountant’s schedule puts the investment income of OpCo for 2024 at $90,000.", "INVESTMENT_INCOME"));
    await explain(db, explaining(), "RUN", String(await runInCase(db, c.id, LIMIT, null)));
    expect(asks[0].prompt).toContain("Made in a case, for the case as a whole.");
    expect(asks[0].prompt).toContain("Adjusted aggregate investment income of the corporation: $90,000. Taken from a fact of the case: “The accountant’s schedule puts the investment income of OpCo for 2024 at $90,000.” (Known · Document seen)");
    expect(asks[0].prompt).toContain("Ontario business limit: $350,000");
    // A figure of a rule that is money is shown as money, so the model can write it as the run page does.
    expect(asks[0].prompt).toContain("Federal business limit, version from-2015 (Enacted, unverified when the run was made), from January 1, 2015. Business limit: $400,000");
    expect(asks[0].prompt).toContain("The multiplier: 4");
  });

  it("is written for a run made outside a case, from the run alone, and for nothing that is no run", async () => {
    asks = [];
    const outside = await runCdaCredit(db, { death: "2026-01-15", proceeds: "1,000,000", costBasis: "150,000", statementDate: "2026-02-10" });
    const e = await explain(db, explaining({ english: "The account takes $850,000. A fact of some case says $3,000,000.", russian: "На счёт идёт 850 000 долларов. В каком-то кейсе сказано 3 000 000 долларов." }), "RUN", String(outside));
    expect(asks[0].prompt).not.toMatch(/Made in a case|Facts of the case/);
    expect(asks[0].prompt).toContain("Proceeds received by the corporation: $1,000,000\n");
    expect(e.english).toBe(`The account takes $850,000. ${WITHHELD_FIGURE.english}`);
    await expect(explain(db, explaining(), "RUN", "999999")).rejects.toThrow(/There is no run 999999/);
  });
});
