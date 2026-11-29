// Two made-up cases with key person facts, read as test/reader.ts reads a case. The tests are over what the app
// makes of the templates: the issues, the facts to ask for, who the case goes to, the alternatives compared, and
// the law and tax behind them, each point at its place in a saved source.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { fact, flag, known, library, placesOf, rule, statesOf, template, unknown } from "./reader";
import { compare } from "@/lib/alternatives";
import { listAnalyses, sentTo, toAsk, type Analysis } from "@/lib/analysis";
import { claimsShown, onPoints } from "@/lib/law";
import type { Template } from "@/lib/scenarios";

const [sole, several, crossPurchase] = [template("key-person-sole-owner"), template("key-person-key-shareholder"), template("buy-sell-cross-purchase")];

let db: PGlite;
let analysed: Awaited<ReturnType<typeof library>>["analysed"];
beforeAll(async () => { ({ db, analysed } = await library()); }, 120_000);
afterAll(async () => { await db.close(); });

describe("a sole owner the business depends on", () => {
  const DEPENDS = "Shareholder A brings in about four fifths of the sales of OpCo and holds the licence the work is done under.";
  const LOSS = "If Shareholder A died, OpCo would lose about a year of profit before someone could be found to do the work.";
  const BANK = "The loan agreement requires insurance on the life of Shareholder A for as long as the loan is owed.";
  const ALONE = "Shareholder A is the only director of OpCo, and nobody else may sign for it.";
  const AFTER = "What is to happen to the business if Shareholder A dies.";
  const CASH = "What OpCo holds in cash and investments.";
  const [HOLDS, OWES] = ["Shareholder A holds 100%", "Lender lent $600,000 to OpCo"];
  const SHOWS_THE_TRIGGER = [DEPENDS, HOLDS];

  let a: Analysis;
  let id: number;
  beforeAll(async () => {
    ({ a, id } = await analysed("A sole owner who brings in the sales", ["SHAREHOLDER", "OPCO", "LENDER"],
      ([owner, opco, lender]) => [
        ["class", { corporation_id: opco, name: "Common" }],
        ["holding", { holder_id: owner, percent: 100 }],
        ["loan", { lender_id: lender, borrower_id: opco, amount: "600,000" }],
      ],
      [known(DEPENDS), { text: LOSS, state: "ASSUMED", origin: "ADVISOR_ASSUMPTION" }, known(BANK, "DOCUMENT_SEEN"), known(ALONE), unknown(AFTER), unknown(CASH)],
      {
        issues: [[sole.title, SHOWS_THE_TRIGGER]],
        flags: [[flag(sole, "only-director"), [ALONE]], [flag(sole, "nobody-else-can-sign"), [ALONE]]],
        facts: [
          [fact(sole, "ownership"), [HOLDS], "ALL"],
          [fact(sole, "dependence"), [DEPENDS], "ALL"],
          [fact(sole, "loss"), [LOSS], "ALL"],
          // The case says what is owed and what the lender asks for, and nothing of a guarantee.
          [fact(sole, "debt"), [OWES, BANK], "PART"],
          [fact(sole, "after-the-death"), [AFTER], "ALL"],
          [fact(sole, "reserves"), [CASH], "ALL"],
          [fact(sole, "stand-in"), [ALONE], "ALL"],
        ],
        rules: [
          [rule(sole, "underwriting"), SHOWS_THE_TRIGGER, [fact(sole, "loss"), fact(sole, "underwriting")]],
          [rule(sole, "loss-and-tax"), SHOWS_THE_TRIGGER, [fact(sole, "loss")]],
          // The reader names a fact the case has as known among those the review waits on.
          [rule(sole, "who-acts"), [ALONE], [fact(sole, "after-the-death"), fact(sole, "heirs"), fact(sole, "stand-in")]],
          [rule(sole, "lender"), [OWES, BANK], [fact(sole, "debt")]],
          [rule(sole, "illustration"), SHOWS_THE_TRIGGER, []],
        ],
      }));
  });

  it("is one issue, the sole owner template, with the red flags the case shows", () => {
    expect(a.dropped).toEqual([]);
    expect(a.issues.map((i) => [i.template, i.topic])).toEqual([["key-person-sole-owner", "key-person"]]);
    // That the owner is the only director is a matter of the corporations Acts; who may sign is a matter of fact.
    expect(a.issues[0].redFlags.map((f) => [f.id, f.law])).toEqual([["only-director", ["management-ontario", "management-federal"]], ["nobody-else-can-sign", []]]);
  });

  it("has each required fact as sure as the case is of it, and asks first for the critical ones it does not know", () => {
    expect(statesOf(a.issues[0])).toEqual({
      ownership: "KNOWN", dependence: "KNOWN", "stand-in": "KNOWN",
      // An assumption of the advisor.
      loss: "ASSUMED",
      // Given in part, asked by an open question of the case, or not spoken to at all.
      debt: "UNKNOWN", "after-the-death": "UNKNOWN", reserves: "UNKNOWN", insurance: "UNKNOWN",
      heirs: "UNKNOWN", underwriting: "UNKNOWN", collateral: "UNKNOWN", "owner-and-beneficiary": "UNKNOWN", incorporation: "UNKNOWN",
    });
    expect(toAsk(a.issues).map((o) => [o.fact, o.state])).toEqual([
      [fact(sole, "debt"), "UNKNOWN"], [fact(sole, "after-the-death"), "UNKNOWN"], [fact(sole, "insurance"), "UNKNOWN"], [fact(sole, "reserves"), "UNKNOWN"],
      [fact(sole, "loss"), "ASSUMED"],
    ]);
  });

  it("goes to the accountant, the corporate lawyer, the MGA and the carrier, each review waiting on the facts it turns on that the case does not know", () => {
    const waits = (words: Template["required_facts"][number]["id"][]) => words.map((w) => fact(sole, w));
    expect(sentTo(a.issues).map((s) => [s.role, s.why.map((w) => [w.when, w.waitsOn.map((f) => f.fact)])])).toEqual([
      ["CPA", [[rule(sole, "loss-and-tax"), waits(["loss"])]]],
      ["CORPORATE_LAWYER", [[rule(sole, "who-acts"), waits(["after-the-death", "heirs"])], [rule(sole, "lender"), waits(["debt"])]]],
      // What is not known stands before what is assumed.
      ["MGA_SPECIALIST", [[rule(sole, "underwriting"), waits(["underwriting", "loss"])]]],
      ["CARRIER", [[rule(sole, "illustration"), []]]],
    ]);
  });

  it("compares the alternatives of the template, No insurance first, and allows no recommendation while facts and reviews are missing", async () => {
    const { comparisons } = await compare(db, id);
    expect(comparisons.map((c) => c.topic)).toEqual(["key-person"]);
    const [c] = comparisons;
    expect(c.alternatives.map((alt) => alt.id)).toEqual(["no-insurance", "key-person-insurance", "debt-cover", "reserve", "succession"]);
    // What each still turns on: of the facts it names, those the case does not have as known.
    const toKnow = Object.fromEntries(c.alternatives.map((alt) => [alt.id, [alt.toKnow.map((f) => f.fact), alt.turnsOn]]));
    expect(toKnow.succession).toEqual([[fact(sole, "after-the-death")], 3]);
    // In the order to ask: the unknown as the template lists them, then the assumed.
    expect(toKnow["no-insurance"]).toEqual([[fact(sole, "debt"), fact(sole, "after-the-death"), fact(sole, "reserves"), fact(sole, "loss")], 5]);
    // Only a policy waits for a carrier's illustration, and only what the corporation receives has a credit to work out.
    expect(c.alternatives.filter((alt) => alt.illustration).map((alt) => alt.id)).toEqual(["key-person-insurance", "debt-cover"]);
    expect(c.alternatives.filter((alt) => alt.calculators.length > 0).map((alt) => [alt.id, alt.calculators])).toEqual([
      ["key-person-insurance", ["cda-life-insurance-proceeds"]], ["debt-cover", ["cda-life-insurance-proceeds"]],
    ]);
    expect(c.open).toBe(false);
    expect(c.missing.facts.map((f) => f.fact)).toEqual(toAsk(a.issues).map((o) => o.fact));
    expect(c.missing.reviews.map((r) => r.role)).toEqual(["CPA", "CORPORATE_LAWYER", "MGA_SPECIALIST", "CARRIER"]);
  });

  it("has no statement of law or tax without a source: each point names its places in a saved source, or is a question that waits for one", async () => {
    const [issue] = a.issues;
    expect(issue.law.map((p) => p.point)).toEqual([...sole.sources.map((s) => s.point), ...sole.waiting.map((w) => w.point)]);
    // A point is kept with the passages the library holds for it: every place the template names is there.
    for (const p of issue.law.filter((p) => p.id !== null)) expect(p.restsOn.map((r) => `${r.source} ${r.place}`), p.id!).toEqual(placesOf(sole, p.id!));
    // A point that waits for a source rests on nothing, and is listed all the same.
    expect(issue.law.filter((p) => p.id === null).map((p) => [p.point, p.restsOn])).toEqual(sole.waiting.map((w) => [w.point, []]));
    // Who may insure whose life, as the Insurance Act saved here has it.
    const places = (point: string) => issue.law.find((p) => p.id === point)!.restsOn.map((r) => `${r.source} ${r.place}`);
    expect(places("insurable-interest")).toEqual(["on-insurance-act 178-1", "on-insurance-act 178-2", "on-insurance-act 178-2-a", "on-insurance-act 178-2-b"]);
    expect(places("insurable-interest-of-a-corporation")).toEqual(["on-insurance-act 179-b", "on-insurance-act 179-b-i", "on-insurance-act 179-b-ii"]);
    // The base of this test holds no claim, so every point stands as what the base does not establish.
    expect(onPoints(issue.law, await claimsShown(db, issue.law.flatMap((p) => p.claims)))).toEqual({ claims: [], open: issue.law });
    expect((await listAnalyses(db, id))[0].notToSay).toEqual(sole.forbidden.map((f) => f.statement));
  });
});

describe("a key shareholder among several, with no agreement", () => {
  const KEY = "Shareholder A brings in most of the clients of OpCo, and Shareholder B runs the office.";
  const NO_AGREEMENT = "Shareholder A and Shareholder B have no written agreement about what happens to the shares if one of them dies.";
  const TWO_JOBS = "The shareholders want one policy on Shareholder A, owned by OpCo, to make up the loss to the business and to pay for the shares of Shareholder A.";
  const HOLDINGS = ["Shareholder A holds 60%", "Shareholder B holds 40%"];

  let a: Analysis;
  let id: number;
  beforeAll(async () => {
    ({ a, id } = await analysed("Two owners, one of whom brings in the clients", ["SHAREHOLDER", "SHAREHOLDER", "OPCO"],
      ([first, second, opco]) => [
        ["class", { corporation_id: opco, name: "Common" }],
        ["holding", { holder_id: first, percent: 60 }],
        ["holding", { holder_id: second, percent: 40 }],
      ],
      [known(KEY), known(NO_AGREEMENT), known(TWO_JOBS)],
      {
        issues: [[several.title, [KEY, ...HOLDINGS]], [crossPurchase.title, [NO_AGREEMENT, ...HOLDINGS]]],
        flags: [[flag(several, "one-policy-two-jobs"), [TWO_JOBS]], [flag(crossPurchase, "no-agreement"), [NO_AGREEMENT]]],
        facts: [
          [fact(several, "ownership"), HOLDINGS, "ALL"],
          [fact(several, "dependence"), [KEY], "ALL"],
          [fact(several, "purpose"), [TWO_JOBS], "ALL"],
          [fact(several, "agreement"), [NO_AGREEMENT], "ALL"],
        ],
        rules: [
          [rule(several, "agreement"), [KEY, ...HOLDINGS], [fact(several, "price-and-the-insurance")]],
          [rule(several, "loss-and-tax"), [KEY, ...HOLDINGS], [fact(several, "loss")]],
          [rule(crossPurchase, "agreement"), [NO_AGREEMENT], []],
        ],
      }));
  });

  it("is two issues of two topics: what the business loses, and who buys the shares", () => {
    expect(a.dropped).toEqual([]);
    expect(a.issues.map((i) => [i.template, i.topic])).toEqual([["key-person-key-shareholder", "key-person"], ["buy-sell-cross-purchase", "buy-sell"]]);
    expect(a.issues.map((i) => i.redFlags.map((f) => f.id))).toEqual([["one-policy-two-jobs"], ["no-agreement"]]);
  });

  it("asks once for a fact both templates word alike, and has it as sure in one issue as in the other", () => {
    const [keyPerson, buySell] = a.issues.map(statesOf);
    expect([fact(several, "ownership"), fact(several, "agreement")]).toEqual([fact(crossPurchase, "ownership"), fact(crossPurchase, "agreement")]);
    expect(keyPerson).toMatchObject({ ownership: "KNOWN", agreement: "KNOWN", dependence: "KNOWN", purpose: "KNOWN", loss: "UNKNOWN", debt: "UNKNOWN", insurance: "UNKNOWN", reserves: "UNKNOWN" });
    expect(buySell).toMatchObject({ ownership: "KNOWN", agreement: "KNOWN" });
    // Nothing that is known is asked for, and the facts of the key person issue stand under its title.
    const open = toAsk(a.issues);
    expect(open.map((o) => o.fact)).not.toContain(fact(several, "agreement"));
    expect(open.filter((o) => o.issues.includes(several.title)).map((o) => o.fact)).toEqual(["loss", "debt", "insurance", "reserves"].map((f) => fact(several, f)));
  });

  it("sends the key person issue to the accountant and the corporate lawyer, as the plan has it", () => {
    const sent = sentTo([a.issues[0]]);
    expect(sent.map((s) => [s.role, s.why.map((w) => [w.when, w.waitsOn.map((f) => f.fact)])])).toEqual([
      ["CPA", [[rule(several, "loss-and-tax"), [fact(several, "loss")]]]],
      ["CORPORATE_LAWYER", [[rule(several, "agreement"), [fact(several, "price-and-the-insurance")]]]],
    ]);
  });

  it("has a comparison for each topic, each with No insurance first and its own alternatives", async () => {
    const { comparisons } = await compare(db, id);
    expect(comparisons.map((c) => [c.topic, c.alternatives.map((alt) => alt.id)])).toEqual([
      ["key-person", ["no-insurance", "key-person-insurance", "debt-cover", "reserve", "succession"]],
      ["buy-sell", ["no-insurance", "cross-purchase", "corporate-redemption", "hybrid"]],
    ]);
    // No insurance is told in the words of each topic.
    const told = (t: Template) => t.alternatives.find((alt) => alt.id === "no-insurance")!.how;
    expect(comparisons.map((c) => c.alternatives[0].how)).toEqual([told(several), told(crossPurchase)]);
    expect(told(several)).not.toBe(told(crossPurchase));
  });

  it("rests every point of law of the key person issue on places in saved sources", () => {
    const [issue] = a.issues;
    expect(issue.law.filter((p) => p.id !== null).map((p) => p.id)).toEqual(several.sources.map((s) => s.id));
    for (const p of issue.law.filter((p) => p.id !== null)) expect(p.restsOn.map((r) => `${r.source} ${r.place}`), p.id!).toEqual(placesOf(several, p.id!));
  });
});
