// Two made-up cases with surplus facts, read as test/reader.ts reads a case. The tests are over what the app
// makes of the corporate surplus templates: the issues, the facts to ask for, who the case goes to, the
// alternatives compared with investing among them, the calculations offered, and the law and tax behind them,
// each point at its place in a saved source.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { expectItsPlaces, fact, flag, known, library, places, rule, sent, statesOf, template, unknown, waits } from "./reader";
import { compare } from "@/lib/alternatives";
import { listAnalyses, toAsk, type Analysis } from "@/lib/analysis";
import { calculationsOf } from "@/lib/case-calculations";
import { claimsShown, onPoints } from "@/lib/law";

const [opco, holdco, passive, refundable] = ["operating-company", "holding-company", "passive-income", "refundable-tax"].map((id) => template(`corporate-surplus-${id}`));

let db: PGlite;
let analysed: Awaited<ReturnType<typeof library>>["analysed"];
beforeAll(async () => { ({ db, analysed } = await library()); }, 180_000);
afterAll(async () => { await db.close(); });

describe("an operating company with cash it does not need, some of it already invested", () => {
  const SURPLUS = "OpCo has held about $900,000 more cash than the business needs in each of the last four years.";
  const NEEDS = "OpCo plans no purchase of equipment or property in the next five years.";
  const INCOME = "The adjusted aggregate investment income of OpCo for the taxation year that ended on December 31, 2025 was $90,000, by its accountant’s figures.";
  const YEAR_END = "The taxation year of OpCo ends on 2026-12-31.";
  const DEDUCTION = "OpCo claims the small business deduction on about $400,000 of income from its business.";
  const PLACE_FOR_IT = "Shareholder A looks at a policy only as a place to put the surplus, and names no need for money at a death.";
  const IN_THE_END = "Shareholder A wants the money as income in retirement.";
  const HOW_LONG = "How long the money can stay put.";
  const HOLDS = "Shareholder A holds 100%";
  const SHOWS_A_SURPLUS = [SURPLUS, HOLDS];
  const SHOWS_INVESTMENT_INCOME = [INCOME, DEDUCTION];

  let a: Analysis;
  let id: number;
  beforeAll(async () => {
    ({ a, id } = await analysed("An operating company with cash it does not need", ["SHAREHOLDER", "OPCO"],
      ([owner, company]) => [["class", { corporation_id: company, name: "Common" }], ["holding", { holder_id: owner, percent: 100 }]],
      [
        known(SURPLUS, "DOCUMENT_SEEN"), known(NEEDS), known(INCOME, "DOCUMENT_SEEN", "INVESTMENT_INCOME"), known(YEAR_END, "DOCUMENT_SEEN", "TAXATION_YEAR_END"), known(DEDUCTION), known(PLACE_FOR_IT),
        { text: IN_THE_END, state: "ASSUMED", origin: "ADVISOR_ASSUMPTION" }, unknown(HOW_LONG),
      ],
      {
        issues: [[opco.title, SHOWS_A_SURPLUS], [passive.title, SHOWS_INVESTMENT_INCOME]],
        flags: [[flag(opco, "no-need-at-death"), [PLACE_FOR_IT]], [flag(opco, "earns-investment-income"), SHOWS_INVESTMENT_INCOME]],
        facts: [
          [fact(opco, "surplus"), [SURPLUS], "ALL"],
          [fact(opco, "business-needs"), [NEEDS], "ALL"],
          [fact(opco, "horizon"), [HOW_LONG], "ALL"],
          [fact(opco, "purpose"), [IN_THE_END], "ALL"],
          [fact(opco, "ownership"), [HOLDS], "ALL"],
          [fact(opco, "investment-income"), [INCOME], "ALL"],
          [fact(opco, "year-end"), [YEAR_END], "ALL"],
          [fact(opco, "business-income"), [DEDUCTION], "ALL"],
          // The case names no need at a death: that is said, so the fact is given.
          [fact(opco, "need-at-death"), [PLACE_FOR_IT], "ALL"],
        ],
        rules: [
          [rule(opco, "tax"), SHOWS_A_SURPLUS, [fact(opco, "associated"), fact(opco, "horizon")]],
          [rule(opco, "underwriting"), SHOWS_A_SURPLUS, [fact(opco, "underwriting")]],
          [rule(opco, "illustration"), SHOWS_A_SURPLUS, []],
          [rule(passive, "investment-income-figure"), SHOWS_INVESTMENT_INCOME, [fact(passive, "associated"), fact(passive, "business-limit")]],
        ],
      }));
  });

  it("is two issues of one topic: what to do with the surplus, and what its income does to the business limit", () => {
    expect(a.dropped).toEqual([]);
    expect(a.issues.map((i) => [i.template, i.topic])).toEqual([["corporate-surplus-operating-company", "corporate-surplus"], ["corporate-surplus-passive-income", "corporate-surplus"]]);
    // That a policy is only a place for the money is a matter of fact; investment income beside the small
    // business deduction is a matter of the federal Act and of Ontario's.
    expect(a.issues[0].redFlags.map((f) => [f.id, f.law])).toEqual([
      ["no-need-at-death", []],
      ["earns-investment-income", ["passive-income-and-the-business-limit", "adjusted-aggregate-investment-income", "cra-on-the-reduction", "ontario-small-business-deduction"]],
    ]);
    expect(a.issues[1].redFlags).toEqual([]);
  });

  it("asks once for a fact both templates word alike, and first for the critical ones the case does not know", () => {
    const [surplus, income] = a.issues.map(statesOf);
    expect(surplus).toMatchObject({
      surplus: "KNOWN", "business-needs": "KNOWN", ownership: "KNOWN", "investment-income": "KNOWN", "year-end": "KNOWN", "business-income": "KNOWN", "need-at-death": "KNOWN",
      // An assumption of the advisor, an open question of the case, and what the case does not speak to.
      purpose: "ASSUMED", horizon: "UNKNOWN", debt: "UNKNOWN", associated: "UNKNOWN", insurance: "UNKNOWN", underwriting: "UNKNOWN",
    });
    expect(income).toMatchObject({ "investment-income": "KNOWN", "year-end": "KNOWN", "business-income": "KNOWN", ownership: "KNOWN", associated: "UNKNOWN", "business-limit": "UNKNOWN" });
    // The associated corporations are critical to the business limit and not to the surplus: asked once, as critical.
    expect(toAsk(a.issues).map((o) => [o.fact, o.state, o.issues])).toEqual([
      [fact(opco, "horizon"), "UNKNOWN", [opco.title]],
      [fact(opco, "debt"), "UNKNOWN", [opco.title]],
      [fact(passive, "associated"), "UNKNOWN", [passive.title]],
      [fact(opco, "purpose"), "ASSUMED", [opco.title]],
    ]);
  });

  it("goes to the accountant, as the plan has it, and to the MGA and the carrier for the policy, each review waiting on the facts it turns on", () => {
    expect(sent(a.issues)).toEqual([
      ["CPA", [[rule(opco, "tax"), waits(opco, ["horizon", "associated"])], [rule(passive, "investment-income-figure"), waits(passive, ["associated", "business-limit"])]]],
      ["MGA_SPECIALIST", [[rule(opco, "underwriting"), waits(opco, ["underwriting"])]]],
      ["CARRIER", [[rule(opco, "illustration"), []]]],
    ]);
  });

  it("compares a policy with investing, with paying down debt, with paying the money out and with a holding company, No insurance first", async () => {
    const { comparisons } = await compare(db, id);
    expect(comparisons.map((c) => [c.topic, c.issues])).toEqual([["corporate-surplus", [opco.title, passive.title]]]);
    const [c] = comparisons;
    expect(c.alternatives.map((alt) => alt.id)).toEqual(["no-insurance", "corporate-investing", "segregated-funds", "corporate-owned-policy", "debt-repayment", "pay-out", "holding-company"]);
    // Only the policy waits for a carrier's illustration.
    expect(c.alternatives.filter((alt) => alt.illustration).map((alt) => alt.id)).toEqual(["corporate-owned-policy"]);
    // Investing is a column for both issues, told once.
    const investing = c.alternatives.find((alt) => alt.id === "corporate-investing")!;
    expect(investing.issues).toEqual([opco.title, passive.title]);
    // What it rests on is its tax mechanics, each wording once whichever template names it: what the small
    // business deduction is given on, what investment income does to the limit federally and in Ontario, the
    // tax on that income, the two refundable accounts and the refund, and what a capital gain leaves untaxed.
    expect(investing.law.map((p) => p.id)).toEqual([
      "small-business-deduction", "active-business-and-investment-business", "passive-income-and-the-business-limit", "adjusted-aggregate-investment-income", "cra-on-the-reduction",
      "ontario-small-business-deduction", "aggregate-investment-income", "refundable-tax-on-investment-income", "non-eligible-account", "eligible-account", "part-iv-tax", "dividend-refund",
      "half-of-a-capital-gain", "capital-losses-and-the-account",
    ]);
    // What it still turns on, for both issues: the unknown before the assumed, the critical first.
    expect([investing.toKnow.map((f) => f.fact), investing.turnsOn]).toEqual([
      [fact(opco, "horizon"), fact(passive, "associated"), fact(passive, "business-limit"), fact(passive, "investments"), fact(passive, "gains-expected"), fact(opco, "purpose")], 11,
    ]);
    // Paying down debt turns on what is owed, which the case does not say.
    const debt = c.alternatives.find((alt) => alt.id === "debt-repayment")!;
    expect([debt.toKnow.map((f) => f.fact), debt.turnsOn, debt.law]).toEqual([[fact(opco, "debt")], 4, []]);
    expect(c.open).toBe(false);
    expect(c.missing.facts.map((f) => f.fact)).toEqual(toAsk(a.issues).map((o) => o.fact));
    // The holding company column brings the corporate lawyer in.
    expect(c.missing.reviews.map((r) => r.role)).toEqual(["CPA", "CORPORATE_LAWYER", "MGA_SPECIALIST", "CARRIER"]);
  });

  it("offers the business limit, federal and Ontario, where the corporation goes on earning investment income, on the figures the facts give", async () => {
    const { comparisons: [c] } = await compare(db, id);
    expect(Object.fromEntries(c.alternatives.map((alt) => [alt.id, alt.calculators]))).toEqual({
      "no-insurance": ["federal-business-limit"], "corporate-investing": ["federal-business-limit"], "segregated-funds": ["federal-business-limit"], "holding-company": ["federal-business-limit"],
      "corporate-owned-policy": ["cda-life-insurance-proceeds"], "debt-repayment": [], "pay-out": [],
    });
    expect(a.issues.map((i) => i.calculators.map((calc) => calc.id))).toEqual([["federal-business-limit", "cda-life-insurance-proceeds"], ["federal-business-limit", "cda-life-insurance-proceeds"]]);
    const { offers } = await calculationsOf(db, id);
    const limit = offers.find((o) => o.calculator === "federal-business-limit")!;
    // The year and the income are the two facts that say they give them; nothing is typed.
    expect(limit.taken.map((t) => [t.input, t.value, t.from.words])).toEqual([["yearEnd", "2026-12-31", YEAR_END], ["ownIncome", "90000.00", INCOME]]);
    expect(limit.lacking).toEqual([]);
    expect(limit.without).toHaveLength(2);
    // The case has no policy, so the credit to the capital dividend account has nothing to work on yet.
    expect(offers.find((o) => o.calculator === "cda-life-insurance-proceeds")!.lacking).not.toEqual([]);
  });

  it("has no statement of law or tax without a source: each point names its places in a saved source, or is a question that waits for one", async () => {
    for (const [issue, t] of [[a.issues[0], opco], [a.issues[1], passive]] as const) {
      expectItsPlaces(issue, t);
      // A point that waits for a source rests on nothing, and is listed all the same.
      expect(issue.law.filter((p) => p.id === null).map((p) => [p.point, p.restsOn]), t.id).toEqual(t.waiting.map((w) => [w.point, []]));
    }
    // The tax on investment income and what a segregated fund is for income tax, as the Act saved here has them.
    expect(places(a.issues[0], "refundable-tax-on-investment-income")).toEqual(["ca-ita-full 123.3", "ca-ita-full 123.3-a", "ca-ita-full 123.3-b"]);
    expect(places(a.issues[0], "segregated-fund-trust")).toEqual([
      "ca-ita-full 138.1-1", "ca-ita-full 138.1-1-a", "ca-ita-full 138.1-1-b", "ca-ita-full 138.1-1-e-i", "ca-ita-full 138.1-1-f", "ca-ita-full 138.1-1-j", "ca-ita-full 138.1-3",
      "ca-ita-full 104-13", "ca-ita-full 104-13-a", "ca-ita-full 108-5-a",
    ]);
    // Ontario's own rule, in its Act and as CRA and the Ministry of Finance put it.
    expect(places(a.issues[1], "ontario-small-business-deduction")).toEqual([
      "on-taxation-act-2007 31-1", "on-taxation-act-2007 31-1-a", "on-taxation-act-2007 31-1-b", "cra-ontario-sbd ontario-small-business-deduction-p-5", "on-page-corporate-income-tax-rates small-business-deduction-p-4",
    ]);
    // The base of this test holds no claim, so every point stands as what the base does not establish.
    const law = a.issues.flatMap((i) => i.law);
    expect(onPoints(law, await claimsShown(db, law.flatMap((p) => p.claims))).claims).toEqual([]);
    expect((await listAnalyses(db, id))[0].notToSay).toEqual([...new Set([...opco.forbidden, ...passive.forbidden].map((f) => f.statement))]);
  });
});

describe("a holding company with investments and refundable tax on hand", () => {
  const INVESTED = "HoldCo holds about $2,000,000 in investments, built up from dividends OpCo has paid it.";
  const ON_HAND = "The last return of HoldCo shows $40,000 of non-eligible and $15,000 of eligible refundable dividend tax on hand.";
  const ALL_BACK = "Shareholder A counts on getting all the refundable tax back with one dividend next year.";
  const DEDUCTION = "OpCo claims the small business deduction.";
  const WHICH = "Which dividends HoldCo means to pay, and whether they are to be eligible.";
  const HOLDINGS = ["Shareholder A holds 100%", "HoldCo holds 100%"];

  let a: Analysis;
  let id: number;
  beforeAll(async () => {
    ({ a, id } = await analysed("A holding company with investments", ["SHAREHOLDER", "HOLDCO", "OPCO"],
      ([owner, holding, operating]) => [
        ["class", { corporation_id: holding, name: "Common" }],
        ["holding", { holder_id: owner, percent: 100 }],
        ["class", { corporation_id: operating, name: "Common" }],
        ["holding", { holder_id: holding, percent: 100 }],
      ],
      [known(INVESTED), known(ON_HAND, "DOCUMENT_SEEN"), known(ALL_BACK), known(DEDUCTION), unknown(WHICH)],
      {
        issues: [[holdco.title, [INVESTED, ...HOLDINGS]], [refundable.title, [ON_HAND, ALL_BACK]]],
        flags: [[flag(holdco, "holding-company-is-associated"), [DEDUCTION, ...HOLDINGS]], [flag(refundable, "counts-on-the-whole-refund"), [ALL_BACK]]],
        facts: [
          [fact(holdco, "ownership"), HOLDINGS, "ALL"],
          [fact(holdco, "holdings"), [INVESTED], "ALL"],
          // Who owns what is said; what has moved between the two is said only in part.
          [fact(holdco, "structure"), [INVESTED, ...HOLDINGS], "PART"],
          [fact(refundable, "refundable-accounts"), [ON_HAND], "ALL"],
          [fact(refundable, "dividends"), [WHICH], "ALL"],
        ],
        rules: [
          [rule(holdco, "tax"), [INVESTED, ...HOLDINGS], [fact(holdco, "investment-income")]],
          [rule(refundable, "dividend-plan"), [ON_HAND, ALL_BACK], [fact(refundable, "dividends"), fact(refundable, "dividend-accounts")]],
        ],
      }));
  });

  it("is two issues of one topic, each with the red flag the case shows and the law that makes it matter", () => {
    expect(a.dropped).toEqual([]);
    expect(a.issues.map((i) => i.template)).toEqual(["corporate-surplus-holding-company", "corporate-surplus-refundable-tax"]);
    expect(a.issues.map((i) => i.redFlags.map((f) => [f.id, f.law]))).toEqual([
      [["holding-company-is-associated", ["passive-income-and-the-business-limit", "associated-corporations"]]],
      [["counts-on-the-whole-refund", ["dividend-refund", "cra-on-the-two-accounts"]]],
    ]);
  });

  it("asks for what the plan marks critical: the structure, the investment income of the associated group, the type of dividend", () => {
    expect(fact(holdco, "ownership")).toBe(fact(refundable, "ownership"));
    expect(toAsk(a.issues).map((o) => [o.fact, o.issues])).toEqual([
      [fact(holdco, "structure"), [holdco.title]],
      [fact(holdco, "horizon"), [holdco.title]],
      [fact(holdco, "purpose"), [holdco.title]],
      [fact(holdco, "investment-income"), [holdco.title]],
      [fact(holdco, "associated"), [holdco.title]],
      [fact(refundable, "dividends"), [refundable.title]],
      [fact(refundable, "dividend-accounts"), [refundable.title]],
    ]);
  });

  it("goes to the accountant on both counts", () => {
    expect(sent(a.issues)).toEqual([
      ["CPA", [[rule(holdco, "tax"), waits(holdco, ["investment-income"])], [rule(refundable, "dividend-plan"), waits(refundable, ["dividends", "dividend-accounts"])]]],
    ]);
  });

  it("has one comparison, with each alternative once and No insurance first", async () => {
    const { comparisons } = await compare(db, id);
    expect(comparisons.map((c) => [c.topic, c.alternatives.map((alt) => alt.id)])).toEqual([["corporate-surplus", ["no-insurance", "corporate-investing", "segregated-funds", "corporate-owned-policy", "pay-out"]]]);
    // Paying the money out rests on what both templates name for it.
    const paid = comparisons[0].alternatives.find((alt) => alt.id === "pay-out")!;
    expect(paid.issues).toEqual([holdco.title, refundable.title]);
    expect(paid.law.map((p) => p.id)).toEqual(expect.arrayContaining(["dividend-refund", "eligible-dividend-designation", "taxable-dividend-in-income", "dividend-solvency-ontario", "dividend-solvency-federal"]));
  });

  it("rests every point of law of both issues on places in saved sources", () => {
    expectItsPlaces(a.issues[0], holdco);
    expectItsPlaces(a.issues[1], refundable);
    // When corporations are associated, and what a dividend brings back from which account.
    expect(places(a.issues[0], "associated-corporations")).toEqual(["ca-ita-full 256-1", "ca-ita-full 256-1-a", "ca-ita-full 256-1-b", "ca-ita-full 256-1-c"]);
    expect(places(a.issues[1], "dividend-refund")).toEqual([
      "ca-ita-full 129-1", "ca-ita-full 129-1-a", "ca-ita-full 129-1-a-i", "ca-ita-full 129-1-a-i-a", "ca-ita-full 129-1-a-i-b", "ca-ita-full 129-1-a-ii", "ca-ita-full 129-1-a-ii-a-i", "ca-ita-full 129-1-a-ii-a-ii",
      "ca-ita-full 129-1-a-ii-b-i", "ca-ita-full 129-1-a-ii-b-i-1", "ca-ita-full 129-1-a-ii-b-i-2",
    ]);
  });
});
