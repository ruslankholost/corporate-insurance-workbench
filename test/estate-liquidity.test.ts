// Two made-up cases with estate facts, read as test/reader.ts reads a case. In the first the owner is alive and
// plans for the tax at death. In the second the owner has died and the estate holds the shares.
// The tests are over what the app makes of the estate liquidity templates: the issues, the facts to ask for, who
// the case goes to, the alternatives compared, the calculation offered, and the law and tax behind them. Each
// point stands at its place in a saved source, and material that is not in force is named as such.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { expectItsPlaces, fact, flag, known, library, places, point, rule, sent, statesOf, template, unknown, waits } from "./reader";
import { compare } from "@/lib/alternatives";
import { listAnalyses, toAsk, type Analysis } from "@/lib/analysis";
import { calculationsOf } from "@/lib/case-calculations";
import { claimsShown, onPoints } from "@/lib/law";
import { getTemplate, type Template } from "@/lib/scenarios";

const [sole, joint, pipeline, carryBack] = ["sole-owner", "joint-last-to-die", "pipeline", "loss-carry-back"].map((id) => template(`estate-liquidity-${id}`));

let db: PGlite;
let analysed: Awaited<ReturnType<typeof library>>["analysed"];
let claimOn: Awaited<ReturnType<typeof library>>["claimOn"];
beforeAll(async () => { ({ db, analysed, claimOn } = await library()); }, 180_000);
afterAll(async () => { await db.close(); });

// The policy both cases hold: the company owns it on the owner's life and is paid by it, with the carrier's figure.
const policy = (insured: number, company: number, face: string) =>
  ["policy", { type: "TERM_100", face_amount: face, insured_id: insured, owner_id: company, payor_id: company, beneficiary_id: company, acb: "150,000", statement_date: "2026-02-28" }] as const;
const POLICY = "Policy 1: Term to 100";

describe("an owner with a spouse whose estate is mostly the shares", () => {
  const ASKS = "Shareholder A asks where the money for the tax on the shares of OpCo would come from at death.";
  const VALUE = "The accountant puts the shares of OpCo at about $4,000,000, as of June 30, 2026.";
  const COST = "The adjusted cost base of the shares of Shareholder A.";
  const WILLS = "The will of Shareholder A leaves everything to Spouse A, and the will of Spouse A leaves everything to Child A.";
  const MARRIED = "Shareholder A and Spouse A are married, live together and have no marriage contract.";
  const JOINT = "A joint last-to-die policy on Shareholder A and Spouse A is proposed, to be owned by OpCo.";
  const OUTSIDE = "Outside OpCo, Shareholder A holds a house and about $200,000 in registered plans.";
  const ROUND = "The policy in place was bought for a round figure ten years ago, with no estimate of the tax behind it.";
  const SELLS = "Spouse A would sell OpCo after the death of Shareholder A.";
  const DEATH = "Death of Shareholder A assumed on 2031-12-31, for planning.";
  const INSTALMENTS = "CRA’s archived guide says that to delay payment the legal representative gives CRA security and completes Form T2075.";
  const HOLDS = "Shareholder A holds 100%";
  const SHOWS_THE_OWNER = [ASKS, HOLDS];
  const SHOWS_THE_SPOUSES = [JOINT, WILLS, MARRIED];
  const assumed = (text: string, gives?: "DEATH") => ({ text, state: "ASSUMED" as const, origin: "ADVISOR_ASSUMPTION" as const, gives });

  let a: Analysis;
  let id: number;
  let archived: number;
  beforeAll(async () => {
    archived = await claimOn(sole, "cra-t4011-2023", "page-33-p-14", INSTALMENTS, "complete Form T2075");
    ({ a, id } = await analysed("An owner with a spouse, and an estate that is mostly the shares", ["SHAREHOLDER", "SPOUSE", "OPCO", "CHILD"],
      ([owner, , company]) => [["class", { corporation_id: company, name: "Common" }], ["holding", { holder_id: owner, percent: 100 }], [...policy(owner, company, "1,000,000")]],
      [known(ASKS), known(VALUE, "DOCUMENT_SEEN"), unknown(COST), known(WILLS, "DOCUMENT_SEEN"), known(MARRIED), known(JOINT), assumed(OUTSIDE), known(ROUND), assumed(SELLS), assumed(DEATH, "DEATH")],
      {
        issues: [[sole.title, SHOWS_THE_OWNER], [joint.title, SHOWS_THE_SPOUSES]],
        flags: [[flag(sole, "shares-to-a-spouse"), [WILLS]], [flag(sole, "cover-is-a-round-number"), [ROUND]], [flag(joint, "survivor-may-sell"), [SELLS]]],
        facts: [
          [fact(sole, "ownership"), [HOLDS], "ALL"],
          [fact(sole, "value"), [VALUE], "ALL"],
          [fact(sole, "cost-of-shares"), [COST], "ALL"],
          [fact(sole, "heirs"), [WILLS], "ALL"],
          [fact(sole, "other-property"), [OUTSIDE], "ALL"],
          [fact(sole, "insurance"), [POLICY], "ALL"],
          [fact(sole, "spouse"), [MARRIED], "ALL"],
          [fact(sole, "business-after"), [SELLS], "ALL"],
          [fact(joint, "both-wills"), [WILLS], "ALL"],
          // The case says who is to own the joint policy, and not who pays for it or who receives its money.
          [fact(joint, "policy-owner"), [JOINT], "PART"],
        ],
        rules: [
          [rule(sole, "tax-at-death"), SHOWS_THE_OWNER, [fact(sole, "cost-of-shares"), fact(sole, "deduction")]],
          [rule(sole, "spouse-and-trust"), [WILLS], []],
          [rule(sole, "underwriting"), [JOINT], [fact(sole, "underwriting")]],
          [rule(sole, "illustration"), [JOINT], []],
          [rule(joint, "wills-and-trust"), SHOWS_THE_SPOUSES, []],
          [rule(joint, "tax-at-each-death"), SHOWS_THE_SPOUSES, [fact(joint, "policy-owner"), fact(joint, "first-death-needs")]],
        ],
        claims: [[INSTALMENTS, [point(sole, "cra-on-the-instalment-election")]]],
      }));
  });

  it("is two issues of one topic: the tax at the owner’s death, and the spouses with a joint last-to-die policy", () => {
    expect(a.dropped).toEqual([]);
    expect(a.issues.map((i) => [i.template, i.topic])).toEqual([["estate-liquidity-sole-owner", "estate-liquidity"], ["estate-liquidity-joint-last-to-die", "estate-liquidity"]]);
    // Shares that go to a spouse are a matter of the Act: the transfer, and the cost the spouse takes over. That
    // the cover is a round number is a matter of fact.
    expect(a.issues[0].redFlags.map((f) => [f.id, f.law])).toEqual([["shares-to-a-spouse", ["spouse-transfer", "spouse-takes-the-cost"]], ["cover-is-a-round-number", []]]);
    expect(a.issues[1].redFlags.map((f) => [f.id, f.law])).toEqual([["survivor-may-sell", ["spouse-takes-the-cost"]]]);
  });

  it("asks once for a fact both templates word alike, and first for the critical ones the case does not know", () => {
    const [owner, spouses] = a.issues.map(statesOf);
    expect(owner).toEqual({
      ownership: "KNOWN", value: "KNOWN", heirs: "KNOWN", insurance: "KNOWN", spouse: "KNOWN",
      // Assumptions of the advisor, an open question of the case, and what the case does not speak to.
      "other-property": "ASSUMED", "business-after": "ASSUMED",
      "cost-of-shares": "UNKNOWN", "tax-estimate": "UNKNOWN", deduction: "UNKNOWN", debts: "UNKNOWN", underwriting: "UNKNOWN", residence: "UNKNOWN", incorporation: "UNKNOWN",
    });
    expect(spouses).toMatchObject({ ownership: "KNOWN", spouse: "KNOWN", "both-wills": "KNOWN", insurance: "KNOWN", value: "KNOWN", "policy-owner": "UNKNOWN", "cost-of-shares": "UNKNOWN", "first-death-needs": "UNKNOWN" });
    // The plan's critical facts for the owner are the value and the cost of the shares; for the spouses, who owns
    // what and what the wills say. What is not known stands before what is assumed.
    expect(toAsk(a.issues).map((o) => [o.fact, o.state, o.issues])).toEqual([
      [fact(sole, "cost-of-shares"), "UNKNOWN", [sole.title]],
      [fact(joint, "policy-owner"), "UNKNOWN", [joint.title]],
      [fact(sole, "other-property"), "ASSUMED", [sole.title]],
    ]);
  });

  it("goes to the accountant and to a tax lawyer for the wills, as the plan has it, and to the MGA and the carrier for the policy proposed", () => {
    expect(sent(a.issues)).toEqual([
      ["CPA", [[rule(sole, "tax-at-death"), waits(sole, ["cost-of-shares", "deduction"])], [rule(joint, "tax-at-each-death"), waits(joint, ["policy-owner", "first-death-needs"])]]],
      ["TAX_LAWYER", [[rule(sole, "spouse-and-trust"), []], [rule(joint, "wills-and-trust"), []]]],
      ["MGA_SPECIALIST", [[rule(sole, "underwriting"), waits(sole, ["underwriting"])]]],
      ["CARRIER", [[rule(sole, "illustration"), []]]],
    ]);
  });

  it("compares insurance on one life and on two with a reserve, a sale, tax paid over the years and No insurance, in one table", async () => {
    const { comparisons } = await compare(db, id);
    expect(comparisons.map((c) => [c.topic, c.issues])).toEqual([["estate-liquidity", [sole.title, joint.title]]]);
    const [c] = comparisons;
    expect(c.alternatives.map((alt) => alt.id)).toEqual(["no-insurance", "corporate-owned-insurance", "personally-owned-insurance", "liquid-reserve", "asset-sale", "tax-by-instalments", "joint-last-to-die"]);
    // Only a policy waits for a carrier's illustration, and only what a corporation receives has a credit to work out.
    expect(c.alternatives.filter((alt) => alt.illustration).map((alt) => alt.id)).toEqual(["corporate-owned-insurance", "personally-owned-insurance", "joint-last-to-die"]);
    expect(Object.fromEntries(c.alternatives.map((alt) => [alt.id, alt.calculators]))).toEqual({
      "no-insurance": [], "corporate-owned-insurance": ["cda-life-insurance-proceeds"], "personally-owned-insurance": [], "liquid-reserve": [], "asset-sale": [], "tax-by-instalments": [],
      "joint-last-to-die": ["cda-life-insurance-proceeds"],
    });
    // Paying the tax over the years is told by the Act's own rule and by what CRA's archived guide says of it.
    const instalments = c.alternatives.find((alt) => alt.id === "tax-by-instalments")!;
    expect(instalments.law.map((p) => p.id)).toEqual(["tax-due-day", "tax-in-instalments", "cra-on-the-instalment-election"]);
    // What it still turns on: the unknown before the assumed.
    expect([instalments.toKnow.map((f) => f.fact), instalments.turnsOn]).toEqual([[fact(sole, "cost-of-shares"), fact(sole, "tax-estimate"), fact(sole, "other-property"), fact(sole, "business-after")], 5]);
    // The joint policy is a column of the second issue alone, and No insurance of both.
    expect(c.alternatives.find((alt) => alt.id === "joint-last-to-die")!.issues).toEqual([joint.title]);
    expect(c.alternatives[0].issues).toEqual([sole.title, joint.title]);
    expect(c.open).toBe(false);
    expect(c.missing.facts.map((f) => f.fact)).toEqual(toAsk(a.issues).map((o) => o.fact));
    expect(c.missing.reviews.map((r) => r.role)).toEqual(["CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "MGA_SPECIALIST", "CARRIER"]);
  });

  it("offers the credit to the capital dividend account for the policy the company owns, on the day of death the case assumes and the carrier’s figures", async () => {
    expect(a.issues.map((i) => i.calculators.map((calc) => calc.id))).toEqual([["cda-life-insurance-proceeds"], ["cda-life-insurance-proceeds"]]);
    const offers = (await calculationsOf(db, id)).offers.filter((o) => o.calculator === "cda-life-insurance-proceeds");
    expect(offers.map((o) => [o.subject?.label, o.lacking])).toEqual([["Policy 1", []]]);
    expect(offers[0].taken.map((t) => [t.input, t.value])).toEqual([["death", "2031-12-31"], ["proceeds", "1000000.00"], ["costBasis", "150000.00"], ["statementDate", "2026-02-28"]]);
    expect(offers[0].taken[0].from.words).toBe(DEATH);
  });

  it("has no statement of law or tax without a source: each point names its places in a saved source, or is a question that waits for one", async () => {
    const [owner, spouses] = a.issues;
    expectItsPlaces(owner, sole);
    expectItsPlaces(spouses, joint);
    // The tax paid over the years, the cost a spouse takes over and Ontario's tax on the estate, where the saved Acts have them.
    expect(places(owner, "tax-in-instalments")).toEqual(["ca-ita-full 159-5", "ca-ita-full 159-7"]);
    expect(places(owner, "spouse-takes-the-cost")).toEqual(["ca-ita-full 70-6-d", "ca-ita-full 70-6-d-ii", "ca-ita-full 70-6-d-cont", "cra-folio-s6-f4-c1 1.4"]);
    expect(places(owner, "estate-administration-tax")).toEqual(["on-estate-administration-tax-act 2-1", "on-estate-administration-tax-act 2-2", "on-estate-administration-tax-act 2-2-b", "on-estate-administration-tax-act 2-6.1", "on-estate-administration-tax-act 1-1-value-of-the-estate"]);
    expect(places(spouses, "spouse-trust-at-second-death")).toEqual(["ca-ita-full 104-4", "ca-ita-full 104-4-a-i", "ca-ita-full 104-4-a-iii", "ca-ita-full 104-4-a-cont-2"]);
    expect(places(spouses, "spouse-election")).toEqual(expect.arrayContaining(["on-family-law-act 5-2", "on-family-law-act 6-1", "on-family-law-act 6-14"]));
    // What is never said about such a case comes from both templates, a statement they share once.
    const { notToSay } = (await listAnalyses(db, id))[0];
    expect(notToSay).toHaveLength(13);
    expect(new Set(notToSay).size).toBe(13);
    expect(notToSay).toEqual(expect.arrayContaining([
      "No tax falls due on the shares at the owner’s death until the heirs sell them.",
      "Leaving the shares to a spouse means the tax on them is never paid.",
      "Any trust for a spouse puts the tax off until the spouse dies, whatever its terms.",
    ]));
  });

  it("names a claim that rests on CRA’s archived guide as archived, and not as the law in force", async () => {
    const [owner] = a.issues;
    // The one claim of this base states one point; every other point stands as what the base does not establish.
    expect(owner.law.filter((p) => p.claims.length > 0).map((p) => [p.id, p.claims])).toEqual([["cra-on-the-instalment-election", [archived]]]);
    const shown = await claimsShown(db, owner.law.flatMap((p) => p.claims));
    expect(shown.get(archived)).toMatchObject({ statement: INSTALMENTS, notInForce: "ARCHIVED", sources: [{ sourceId: "cra-t4011-2023", status: "ARCHIVED", standing: "ARCHIVED" }] });
    expect(onPoints(owner.law, shown).open).toEqual(owner.law.filter((p) => p.id !== "cra-on-the-instalment-election"));
  });
});

describe("an estate that holds the shares after the death", () => {
  const DIED = "Trust is the estate of Shareholder A, who died on 2026-01-20.";
  const YEARS = "The estate has designated itself as a graduated rate estate, and its first taxation year ends on January 19, 2027.";
  const TWICE = "The executors want the money of OpCo out without the same value being taxed twice, and ask about a pipeline and about a buy-back with the loss carried back.";
  const GAIN = "The final return reported a capital gain of $3,000,000 on the shares of OpCo, and no capital gains deduction was claimed.";
  const CAPITAL = "The paid-up capital of the shares of OpCo.";
  const SOLD = "OpCo sold its business in 2025 and now holds only cash and investments.";
  const HEIR = "Child A is the only beneficiary of the estate and is resident in Canada.";
  const NOTES = "Finance’s notes to the bill say that the change to subsection 164(6) applies where the individual dies on or after August 12, 2024.";
  const ELECTION = "The legal representative of a graduated rate estate may elect to treat a capital loss of one of its first three taxation years as a loss of the person who died.";
  const HOLDS = "Trust holds 100%";
  const SHOWS_THE_ESTATE = [DIED, HOLDS, TWICE];
  const PAID_TO_THE_COMPANY = [POLICY, DIED];

  let a: Analysis;
  let id: number;
  let proposed: number;
  let inForce: number;
  beforeAll(async () => {
    proposed = await claimOn(carryBack, "ca-fin-2025-11-notes-c15", "clause-78-p-19", NOTES, "individuals who die on or after August 12, 2024");
    inForce = await claimOn(carryBack, "ca-ita-full", "164-6", ELECTION, "within the first three taxation years of the estate");
    ({ a, id } = await analysed("An estate that holds the shares, and the company’s money", ["SHAREHOLDER", "TRUST", "OPCO", "CHILD"],
      ([owner, estate, company]) => [["class", { corporation_id: company, name: "Common" }], ["holding", { holder_id: estate, percent: 100 }], [...policy(owner, company, "2,000,000")]],
      [known(DIED, "DOCUMENT_SEEN", "DEATH"), known(YEARS, "DOCUMENT_SEEN"), known(TWICE), known(GAIN, "DOCUMENT_SEEN"), unknown(CAPITAL), known(SOLD), known(HEIR)],
      {
        issues: [[pipeline.title, SHOWS_THE_ESTATE], [carryBack.title, SHOWS_THE_ESTATE]],
        flags: [[flag(pipeline, "business-has-stopped"), [SOLD]], [flag(pipeline, "insurance-money-in-the-corporation"), PAID_TO_THE_COMPANY]],
        facts: [
          [fact(pipeline, "estate-timeline"), [DIED, YEARS], "ALL"],
          [fact(pipeline, "estate-holds"), [DIED, HOLDS], "ALL"],
          [fact(pipeline, "estate-cost-of-shares"), [CAPITAL], "ALL"],
          [fact(pipeline, "gain-at-death"), [GAIN], "ALL"],
          // The case says what the company holds, and not the balances of its accounts.
          [fact(pipeline, "corporation-holds"), [SOLD], "PART"],
          [fact(pipeline, "business-after"), [SOLD], "ALL"],
          [fact(pipeline, "beneficiaries"), [HEIR], "ALL"],
          [fact(carryBack, "policy-cost-basis"), [POLICY], "ALL"],
        ],
        rules: [
          [rule(pipeline, "tax-opinion"), SHOWS_THE_ESTATE, [fact(pipeline, "estate-cost-of-shares"), fact(pipeline, "corporation-holds")]],
          [rule(pipeline, "figures"), SHOWS_THE_ESTATE, [fact(pipeline, "estate-cost-of-shares"), fact(pipeline, "corporation-holds")]],
          [rule(pipeline, "corporate-steps"), [TWICE], []],
          [rule(pipeline, "carrier-figure"), PAID_TO_THE_COMPANY, []],
          [rule(carryBack, "election"), SHOWS_THE_ESTATE, [fact(carryBack, "estate-cost-of-shares")]],
        ],
        claims: [[NOTES, [point(carryBack, "finance-on-the-three-years")]], [ELECTION, [point(carryBack, "estate-loss-carried-back")]]],
      }));
  });

  it("is two issues of one topic, the pipeline and the loss carried back, with the red flags the case shows", () => {
    expect(a.dropped).toEqual([]);
    expect(a.issues.map((i) => [i.template, i.topic])).toEqual([["estate-liquidity-pipeline", "estate-liquidity"], ["estate-liquidity-loss-carry-back", "estate-liquidity"]]);
    // A company that no longer carries on its business is a matter of the rule on a winding-up; insurance money
    // in the company, of the capital dividend account and of the rule that cuts the estate's loss.
    expect(a.issues[0].redFlags.map((f) => [f.id, f.law])).toEqual([
      ["business-has-stopped", ["distribution-on-winding-up"]],
      ["insurance-money-in-the-corporation", ["insurance-in-the-account", "capital-dividend-election", "estate-loss-and-capital-dividends"]],
    ]);
    expect(a.issues[1].redFlags.map((f) => f.id)).toEqual(["insurance-money-in-the-corporation"]);
  });

  it("asks for the critical facts the case does not give, once for both routes", () => {
    const [byNote, byLoss] = a.issues.map(statesOf);
    expect(byNote).toEqual({
      "estate-timeline": "KNOWN", "estate-holds": "KNOWN", "gain-at-death": "KNOWN", "business-after": "KNOWN", beneficiaries: "KNOWN",
      // An open question of the case, a fact given in part, and what the case does not speak to.
      "estate-cost-of-shares": "UNKNOWN", "corporation-holds": "UNKNOWN", "history-of-shares": "UNKNOWN", "steps-taken": "UNKNOWN", "returns-filed": "UNKNOWN", incorporation: "UNKNOWN",
    });
    expect(byLoss).toMatchObject({ "estate-timeline": "KNOWN", "estate-holds": "KNOWN", "gain-at-death": "KNOWN", "policy-cost-basis": "KNOWN", "estate-cost-of-shares": "UNKNOWN", "corporation-holds": "UNKNOWN", shares: "UNKNOWN" });
    expect(toAsk(a.issues).map((o) => [o.fact, o.state, o.issues])).toEqual([
      [fact(pipeline, "estate-cost-of-shares"), "UNKNOWN", [pipeline.title, carryBack.title]],
      [fact(pipeline, "corporation-holds"), "UNKNOWN", [pipeline.title, carryBack.title]],
    ]);
  });

  it("goes to a tax lawyer and to the accountant, as the plan has it, to the corporate lawyer for the steps and to the carrier for its figure", () => {
    expect(sent(a.issues)).toEqual([
      ["CPA", [[rule(pipeline, "figures"), waits(pipeline, ["estate-cost-of-shares", "corporation-holds"])], [rule(carryBack, "election"), waits(carryBack, ["estate-cost-of-shares"])]]],
      ["TAX_LAWYER", [[rule(pipeline, "tax-opinion"), waits(pipeline, ["estate-cost-of-shares", "corporation-holds"])]]],
      ["CORPORATE_LAWYER", [[rule(pipeline, "corporate-steps"), []]]],
      ["CARRIER", [[rule(pipeline, "carrier-figure"), []]]],
    ]);
  });

  it("compares the two routes with doing neither, each a column that needs the accountant and a tax lawyer, and none waiting for an illustration", async () => {
    const { comparisons } = await compare(db, id);
    expect(comparisons.map((c) => [c.topic, c.issues])).toEqual([["estate-liquidity", [pipeline.title, carryBack.title]]]);
    const [c] = comparisons;
    expect(c.alternatives.map((alt) => [alt.id, alt.reviews.map((r) => r.role), alt.illustration, alt.calculators])).toEqual([
      ["no-insurance", ["CPA"], false, []],
      ["pipeline", ["CPA", "TAX_LAWYER"], false, []],
      ["loss-carry-back", ["CPA", "TAX_LAWYER"], false, ["cda-life-insurance-proceeds"]],
    ]);
    // Both issues name both routes: each is told once.
    expect(c.alternatives.map((alt) => alt.issues)).toEqual([[pipeline.title, carryBack.title], [pipeline.title, carryBack.title], [pipeline.title, carryBack.title]]);
    const route = (alt: string) => c.alternatives.find((x) => x.id === alt)!;
    expect(route("pipeline").law.map((p) => p.id)).toEqual(["estate-cost", "sale-to-a-related-corporation", "distribution-on-winding-up", "general-anti-avoidance-rule"]);
    expect(route("loss-carry-back").law.map((p) => p.id)).toEqual([
      "capital-dividend-election", "taxable-dividend-in-income", "buy-back-is-a-dividend", "proceeds-less-the-deemed-dividend", "estate-loss-carried-back", "graduated-rate-estate",
      "estate-taxation-year", "affiliated-loss-and-the-election", "estate-loss-and-capital-dividends", "cra-on-the-three-years", "cra-on-filing-the-election", "finance-on-the-three-years",
      "solvency-ontario", "solvency-federal",
    ]);
    expect(c.open).toBe(false);
    expect(c.missing.facts.map((f) => f.fact)).toEqual(toAsk(a.issues).map((o) => o.fact));
    expect(c.missing.reviews.map((r) => r.role)).toEqual(["CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "CARRIER"]);
  });

  it("offers the credit to the capital dividend account for the insurance money the company receives, on the day of the death", async () => {
    expect(a.issues.map((i) => i.calculators.map((calc) => [calc.id, calc.alternatives]))).toEqual([[["cda-life-insurance-proceeds", ["loss-carry-back"]]], [["cda-life-insurance-proceeds", ["loss-carry-back"]]]]);
    const offers = (await calculationsOf(db, id)).offers.filter((o) => o.calculator === "cda-life-insurance-proceeds");
    expect(offers.map((o) => [o.subject?.label, o.lacking])).toEqual([["Policy 1", []]]);
    expect(offers[0].taken.map((t) => [t.input, t.value])).toEqual([["death", "2026-01-20"], ["proceeds", "2000000.00"], ["costBasis", "150000.00"], ["statementDate", "2026-02-28"]]);
  });

  it("has no statement of law or tax without a source: each point names its places in a saved source, or is a question that waits for one", async () => {
    const [byNote, byLoss] = a.issues;
    expectItsPlaces(byNote, pipeline);
    expectItsPlaces(byLoss, carryBack);
    // The rules a pipeline meets, and what makes an estate one that may carry its loss back, where the saved Act has them.
    expect(places(byNote, "distribution-on-winding-up")).toEqual(["ca-ita-full 84-2", "ca-ita-full 84-2-a", "ca-ita-full 84-2-cont", "ca-ita-full 84-2-b", "ca-ita-full 84-2-cont-2"]);
    expect(places(byNote, "sale-to-a-related-corporation")).toEqual(expect.arrayContaining(["ca-ita-full 84.1-1", "ca-ita-full 84.1-1-b-formula-e-ii", "ca-ita-full 84.1-2-a.1-ii"]));
    expect(places(byLoss, "graduated-rate-estate")).toEqual(["a", "b", "c", "d", "e"].reduce((all, p) => [...all, `ca-ita-full 248-1-graduated-rate-estate-${p}`], ["ca-ita-full 248-1-graduated-rate-estate"]));
    expect(places(byLoss, "affiliated-loss-and-the-election")).toEqual([
      "ca-ita-full 40-3.6", "ca-ita-full 40-3.6-a", "ca-ita-full 40-3.6-b", "ca-ita-full 40-3.6-b-i", "ca-ita-full 40-3.6-b-cont", "ca-ita-full 40-3.6-b-ii",
      "ca-ita-full 251.1-1", "ca-ita-full 251.1-1-b", "ca-ita-full 251.1-1-b-i", "ca-ita-full 40-3.61",
    ]);
    // What CRA has not said in the library is asked as a question, and nothing rests on it.
    expect(byNote.law.filter((p) => p.id === null).map((p) => p.point)).toContain("What the Canada Revenue Agency requires before it treats the repayment of the note in a pipeline as something other than a dividend on a winding-up.");
    // What is never said about such a case: of the pipeline first, then what the loss carried back adds.
    expect((await listAnalyses(db, id))[0].notToSay).toEqual([
      "The Income Tax Act gives an estate a pipeline as a relief, so it needs no tax opinion.",
      "Because the estate’s shares cost it their value at the death, the corporation’s money can be paid to the estate with no further tax.",
      "Any estate can carry its loss back, however long after the death the shares are bought back.",
      "A buy-back of the shares by the corporation is always tax-free for the estate.",
      "The estate’s loss on the buy-back always cancels the tax on the gain at death.",
      "The estate’s loss goes back to the final return by itself: nothing has to be elected or filed.",
      "The estate has its first three taxation years for the election whenever the person died.",
      "Once the insurance is paid, the corporation can always buy the shares back.",
      "The insurance proceeds are added to the capital dividend account in full, whatever the adjusted cost basis of the policy.",
      "The corporation can simply pay the insurance money out as a tax-free dividend.",
    ]);
  });

  it("names a claim that rests on Finance’s notes to a bill as proposed, and one that rests on the Act as the law in force", async () => {
    const [, byLoss] = a.issues;
    expect(byLoss.law.filter((p) => p.claims.length > 0).map((p) => [p.id, p.claims])).toEqual([["estate-loss-carried-back", [inForce]], ["finance-on-the-three-years", [proposed]]]);
    const shown = await claimsShown(db, byLoss.law.flatMap((p) => p.claims));
    expect(shown.get(proposed)).toMatchObject({ statement: NOTES, notInForce: "PROPOSED", sources: [{ sourceId: "ca-fin-2025-11-notes-c15", status: "PROPOSED", standing: "PROPOSED" }] });
    expect(shown.get(inForce)).toMatchObject({ statement: ELECTION, notInForce: null, sources: [{ sourceId: "ca-ita-full", standing: "CURRENT" }] });
    // Under the route itself both stand, each with what it is in law.
    const { comparisons: [c] } = await compare(db, id);
    expect(c.alternatives.find((alt) => alt.id === "loss-carry-back")!.law.filter((p) => p.claims.length > 0).map((p) => p.id)).toEqual(["estate-loss-carried-back", "finance-on-the-three-years"]);
  });
});

describe("material that is not in force, in the estate liquidity templates as they open", () => {
  it("is named with its status at each passage: CRA’s archived guide, and Finance’s notes to the bill that changed the loss carry-back", async () => {
    const notInForce = async (t: Template) => (await getTemplate(db, t.id))!.sources.flatMap((s) => s.passages.filter((p) => p.status !== "CURRENT" && p.status !== "UNKNOWN").map((p) => `${s.id}: ${p.source} ${p.status}`));
    expect([...new Set(await notInForce(sole))]).toEqual(["cra-on-the-instalment-election: cra-t4011-2023 ARCHIVED"]);
    expect(await notInForce(joint)).toEqual([]);
    for (const t of [pipeline, carryBack]) expect([...new Set(await notInForce(t))], t.id).toEqual(["finance-on-the-three-years: ca-fin-2025-11-notes-c15 PROPOSED"]);
    // What the Act itself says of the three years stands beside it, in force.
    const act = (await getTemplate(db, carryBack.id))!.sources.find((s) => s.id === "estate-loss-carried-back")!;
    expect(act.passages.map((p) => [p.source, p.status, p.found])).toEqual(Array(4).fill(["ca-ita-full", "CURRENT", true]));
  });
});
