import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { drawing, tally, type Drawing, type Situation } from "./drawing";

// The people and the corporations the made-up situations are built from.
const [A, B, C, D] = [1, 2, 3, 4].map((n) => ({ id: n, role: "SHAREHOLDER" }));
const OPCO = { id: 10, role: "OPCO" };
const HOLDCO = { id: 11, role: "HOLDCO" };
const held = (holder: number, percent: number, corporation = OPCO.id, shares = 100) => ({ holder, corporation, shares, percent });
const agreed = (inPlace: string, updatedYear: number | null = null, kind = "SHAREHOLDERS") => ({ kind, inPlace, updatedYear });
const TWO = { parties: [A, B, OPCO], holdings: [held(1, 50), held(2, 50)], agreements: [], policies: [] } satisfies Situation;
const drawn = (s: Partial<Situation>, year = 2026) => drawing({ ...TWO, ...s }, year);
const names = (d: Drawing) => d.owners.map((o) => o.name);
const shares = (d: Drawing) => d.owners.map((o) => o.share);

describe("the drawing of who owns what", () => {
  it("draws the stage case: two owners with half each, one company, an agreement out of date, a policy of the company on each owner, and no price for the shares", () => {
    const stage: Situation = {
      parties: [A, B, OPCO],
      holdings: [held(1, 50), held(2, 50)],
      agreements: [agreed("YES", 2022)],
      policies: [{ insured: 1, owner: 10, amount: "2000000" }, { insured: 2, owner: 10, amount: "2000000" }],
    };
    expect(drawing(stage, 2026)).toEqual({
      owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: 50 } }, { name: "PARTNER", share: { state: "IN_PLACE", percent: 50 } }],
      company: "IN_PLACE",
      agreement: { state: "OUT_OF_DATE", is: "OLD", year: 2022 },
      policies: [{ on: 0, heldBy: "COMPANY", holder: null, amount: "2000000" }, { on: 1, heldBy: "COMPANY", holder: null, amount: "2000000" }],
      insurance: "IN_PLACE",
      price: { state: "MISSING", valued: null },
      key: null,
      money: null,
      others: [],
    });
  });

  it("names the owners: you alone; you and your partner; you and partners by number", () => {
    expect(names(drawn({ parties: [A, OPCO], holdings: [held(1, 100)] }))).toEqual(["YOU"]);
    expect(names(drawn({}))).toEqual(["YOU", "PARTNER"]);
    expect(names(drawn({ parties: [A, B, C, OPCO], holdings: [held(1, 40), held(2, 30), held(3, 30)] }))).toEqual(["YOU", "PARTNER_1", "PARTNER_2"]);
  });

  // What each owner holds of the company, as the line between them says it.
  it.each<[string, Partial<Situation>, Drawing["owners"][number]["share"][]]>([
    ["three owners", { parties: [A, B, C, OPCO], holdings: [held(1, 40), held(2, 30), held(3, 30)] }, [{ state: "IN_PLACE", percent: 40 }, { state: "IN_PLACE", percent: 30 }, { state: "IN_PLACE", percent: 30 }]],
    ["an unequal split", { holdings: [held(1, 60), held(2, 40)] }, [{ state: "IN_PLACE", percent: 60 }, { state: "IN_PLACE", percent: 40 }]],
    ["a split nobody has given", { holdings: [] }, [{ state: "MISSING", percent: null }, { state: "MISSING", percent: null }]],
    ["a split given for one owner only", { holdings: [held(1, 50)] }, [{ state: "IN_PLACE", percent: 50 }, { state: "MISSING", percent: null }]],
    ["the first class of shares, when the company has several", { holdings: [held(1, 50, 10, 100), held(2, 50, 10, 100), held(1, 100, 10, 200)] }, [{ state: "IN_PLACE", percent: 50 }, { state: "IN_PLACE", percent: 50 }]],
    // Two lots of one class add up as money does, with no stray digits.
    ["two lots of the same class", { holdings: [held(1, 10.1), held(1, 20.2), held(2, 69.7)] }, [{ state: "IN_PLACE", percent: 30.3 }, { state: "IN_PLACE", percent: 69.7 }]],
    // A fourth owner has no place on the sheet. What that owner holds does not make up for a figure nobody gave.
    ["a fourth owner, and one owner whose share nobody gave", { parties: [A, B, C, D, OPCO], holdings: [held(1, 25), held(2, 25), held(4, 25)] }, [{ state: "IN_PLACE", percent: 25 }, { state: "IN_PLACE", percent: 25 }, { state: "MISSING", percent: null }]],
    // The owner holds the company through a holding company: nothing is missing, and no percent stands on the line.
    ["a company held through a holding company", { parties: [A, HOLDCO, OPCO], holdings: [held(1, 100, 11), held(11, 100, 10)] }, [{ state: "IN_PLACE", percent: null }]],
  ])("the shares: %s", (_what, situation, expected) => {
    expect(shares(drawn(situation))).toEqual(expected);
  });

  // The agreement between the owners. In 2026 an agreement last updated in 2024 is two years old.
  it.each<[string, Situation["agreements"], Drawing["agreement"]]>([
    ["signed this year", [agreed("YES", 2026)], { state: "IN_PLACE", is: "RECENT", year: 2026 }],
    ["updated two years ago", [agreed("YES", 2024)], { state: "IN_PLACE", is: "RECENT", year: 2024 }],
    ["updated three years ago", [agreed("YES", 2023)], { state: "OUT_OF_DATE", is: "OLD", year: 2023 }],
    ["in place, nobody knows since when", [agreed("YES")], { state: "IN_PLACE", is: "UNDATED", year: null }],
    ["a buy-sell agreement counts as one", [agreed("YES", 2025, "BUY_SELL")], { state: "IN_PLACE", is: "RECENT", year: 2025 }],
    ["there is none", [agreed("NO")], { state: "MISSING", is: "NONE", year: null }],
    ["nobody is sure", [agreed("UNKNOWN")], { state: "MISSING", is: "UNSURE", year: null }],
    ["the case says nothing of one", [], { state: "MISSING", is: "UNSURE", year: null }],
    ["an employment agreement is not one between the owners", [agreed("YES", 2026, "EMPLOYMENT")], { state: "MISSING", is: "UNSURE", year: null }],
    ["of two, the newer one counts", [agreed("YES", 2019), agreed("YES", 2025)], { state: "IN_PLACE", is: "RECENT", year: 2025 }],
    ["one in place counts before one that is not", [agreed("NO"), agreed("YES", 2020, "BUY_SELL")], { state: "OUT_OF_DATE", is: "OLD", year: 2020 }],
    ["none, said outright, counts before a doubt", [agreed("UNKNOWN"), agreed("NO")], { state: "MISSING", is: "NONE", year: null }],
  ])("the agreement: %s", (_what, agreements, expected) => {
    expect(drawn({ agreements }).agreement).toEqual(expected);
  });

  it("draws the policies on the owners, and says who holds each", () => {
    // Each owner holds a policy on the other.
    const crossed = drawn({ policies: [{ insured: 2, owner: 1, amount: "1000000" }, { insured: 1, owner: 2, amount: "1000000" }] });
    expect(crossed.policies).toEqual([{ on: 1, heldBy: "OWNER", holder: 0, amount: "1000000" }, { on: 0, heldBy: "OWNER", holder: 1, amount: "1000000" }]);
    expect(crossed.insurance).toBe("IN_PLACE");
    // A policy with no owner on record, and one held by a holding company: neither is the company's nor an owner's.
    const elsewhere = drawn({ parties: [A, B, OPCO, HOLDCO], policies: [{ insured: 1, owner: null, amount: null }, { insured: 2, owner: 11, amount: "500000" }] });
    expect(elsewhere.policies).toEqual([{ on: 0, heldBy: "OTHER", holder: null, amount: null }, { on: 1, heldBy: "OTHER", holder: null, amount: "500000" }]);
  });

  it("says that there is no insurance when no policy is on an owner", () => {
    expect(drawn({ policies: [] })).toMatchObject({ policies: [], insurance: "MISSING" });
    // A policy on somebody who is not an owner is not a policy on an owner.
    const key = { id: 5, role: "KEY_PERSON" };
    expect(drawn({ parties: [A, B, OPCO, key], policies: [{ insured: 5, owner: 10, amount: "750000" }] })).toMatchObject({ policies: [], insurance: "MISSING" });
  });

  it.each<[Situation["valuation"], Drawing["price"]]>([
    ["RECENT", { state: "IN_PLACE", valued: "RECENT" }],
    ["OLD", { state: "OUT_OF_DATE", valued: "OLD" }],
    ["NEVER", { state: "MISSING", valued: "NEVER" }],
    [undefined, { state: "MISSING", valued: null }],
  ])("the price of the shares, last valued %s", (valuation, expected) => {
    expect(drawn({ valuation }).price).toEqual(expected);
  });

  it("draws neither an agreement nor a price for one owner alone: there is nobody to agree with and nobody to buy from", () => {
    expect(drawn({ parties: [A, OPCO], holdings: [held(1, 100)], agreements: [agreed("YES", 2026)] })).toMatchObject({ agreement: null, price: null });
  });

  it("lists everybody the grammar does not draw, in the order of the case, and numbers those of one role", () => {
    const [lender, trust, spouse, child, other, second] = [{ id: 20, role: "LENDER" }, { id: 21, role: "TRUST" }, { id: 22, role: "SPOUSE" }, { id: 23, role: "CHILD" }, { id: 24, role: "OPCO" }, { id: 25, role: "CHILD" }];
    const d = drawn({ parties: [A, HOLDCO, B, OPCO, lender, trust, C, spouse, D, child, other, second] });
    expect(names(d)).toEqual(["YOU", "PARTNER_1", "PARTNER_2"]);
    // The holding company, the lender, the trust, the family, the fourth owner and a second operating company.
    // The two children are told apart by a number; nobody else needs one.
    expect(d.others).toEqual([
      { role: "HOLDCO", n: null }, { role: "LENDER", n: null }, { role: "TRUST", n: null }, { role: "SPOUSE", n: null },
      { role: "SHAREHOLDER", n: null }, { role: "CHILD", n: 1 }, { role: "OPCO", n: null }, { role: "CHILD", n: 2 },
    ]);
  });

  it("takes another corporation for the company when the case has no operating company, and says so when it has none at all", () => {
    expect(drawn({ parties: [A, B, HOLDCO], holdings: [held(1, 50, 11), held(2, 50, 11)] })).toMatchObject({ company: "IN_PLACE", others: [], owners: [{ share: { percent: 50 } }, { share: { percent: 50 } }] });
    expect(drawn({ parties: [A, B], holdings: [] })).toMatchObject({ company: "MISSING", owners: [{ share: { state: "MISSING" } }, { share: { state: "MISSING" } }] });
    expect(drawing({ parties: [], holdings: [], agreements: [], policies: [] }, 2026)).toEqual({ owners: [], company: "MISSING", agreement: null, policies: [], insurance: "MISSING", price: null, key: null, money: null, others: [] });
  });

  // During the interview: what no question was answered about yet is neither in place nor missing.
  describe("a case that is still being asked about", () => {
    const EVERYTHING: Situation["unasked"] = ["owners", "shares", "agreement", "policies", "price"];

    it("is a blank sheet before the first answer: nobody is drawn, and nothing is said to be missing", () => {
      expect(drawing({ parties: [], holdings: [], agreements: [], policies: [], unasked: EVERYTHING }, 2026)).toEqual({
        owners: [], company: "NOT_ASKED", agreement: { state: "NOT_ASKED", is: "NOT_ASKED", year: null }, policies: [], insurance: "NOT_ASKED", price: { state: "NOT_ASKED", valued: null }, key: null, money: null, others: [],
      });
    });

    it("draws the owners and the company once they are known, and leaves the rest as not asked yet", () => {
      expect(drawn({ holdings: [], unasked: ["shares", "agreement", "policies", "price"] })).toEqual({
        owners: [{ name: "YOU", share: { state: "NOT_ASKED", percent: null } }, { name: "PARTNER", share: { state: "NOT_ASKED", percent: null } }],
        company: "IN_PLACE", agreement: { state: "NOT_ASKED", is: "NOT_ASKED", year: null }, policies: [], insurance: "NOT_ASKED", price: { state: "NOT_ASKED", valued: null }, key: null, money: null, others: [],
      });
    });

    it("says missing, not “not asked”, of a thing the answer left open", () => {
      // The split, the agreement, the insurance and the price were all asked about, and nobody knew.
      expect(drawn({ holdings: [], unasked: [] })).toMatchObject({ owners: [{ share: { state: "MISSING" } }, { share: { state: "MISSING" } }], agreement: { state: "MISSING", is: "UNSURE" }, insurance: "MISSING", price: { state: "MISSING", valued: null } });
    });

    it("draws what the case already holds, asked about or not", () => {
      const held = drawn({ agreements: [agreed("YES", 2025)], policies: [{ insured: 1, owner: 10, amount: "500000" }], valuation: "RECENT", unasked: EVERYTHING });
      expect(held).toMatchObject({ company: "IN_PLACE", owners: [{ share: { state: "IN_PLACE", percent: 50 } }, { share: { state: "IN_PLACE", percent: 50 } }], agreement: { state: "IN_PLACE", is: "RECENT" }, insurance: "IN_PLACE", price: { state: "IN_PLACE" } });
    });

    it("keeps the agreement and the price off the sheet of one owner alone, asked about or not", () => {
      expect(drawn({ parties: [A, OPCO], holdings: [], unasked: ["shares", "agreement", "policies", "price"] })).toMatchObject({ agreement: null, price: null });
    });
  });

  // What the client said where the structure has no place for it.
  it.each<[string, Partial<Situation>, Drawing["agreement"]]>([
    ["in place, and the client said it is from the last two years", { agreements: [agreed("YES")], agreementAge: "RECENT" }, { state: "IN_PLACE", is: "RECENT", year: null }],
    ["in place, and the client said it is older", { agreements: [agreed("YES")], agreementAge: "OLD" }, { state: "OUT_OF_DATE", is: "OLD", year: null }],
    ["a year on record counts before what was said", { agreements: [agreed("YES", 2025)], agreementAge: "OLD" }, { state: "IN_PLACE", is: "RECENT", year: 2025 }],
    ["what was said of an agreement the case does not have counts for nothing", { agreements: [agreed("NO")], agreementAge: "RECENT" }, { state: "MISSING", is: "NONE", year: null }],
  ])("the age of the agreement: %s", (_what, situation, expected) => {
    expect(drawn(situation).agreement).toEqual(expected);
  });

  it("draws a policy nobody is on record as holding as held by the owners, when the client said they hold the policies", () => {
    const policies = [{ insured: 1, owner: null, amount: "750000" }, { insured: 2, owner: 10, amount: "750000" }];
    expect(drawn({ policies, ownersHoldPolicies: true }).policies).toEqual([{ on: 0, heldBy: "OWNERS", holder: null, amount: "750000" }, { on: 1, heldBy: "COMPANY", holder: null, amount: "750000" }]);
    expect(drawn({ policies }).policies[0]).toEqual({ on: 0, heldBy: "OTHER", holder: null, amount: "750000" });
  });

  it("counts what is in place and what is missing or out of date, each thing once", () => {
    // The stage case: the company, the shares and the insurance are in place; the agreement is old; no price.
    expect(tally(drawn({ agreements: [agreed("YES", 2022)], policies: [{ insured: 1, owner: 10, amount: "2000000" }] }))).toEqual({ inPlace: 3, gaps: 2 });
    // Nothing settled: only the company and the shares are there.
    expect(tally(drawn({}))).toEqual({ inPlace: 2, gaps: 3 });
    // One share nobody gave makes the shares a gap, once.
    expect(tally(drawn({ parties: [A, B, C, OPCO], holdings: [held(1, 40)], agreements: [agreed("YES", 2026)], valuation: "RECENT" }))).toEqual({ inPlace: 3, gaps: 2 });
    // One owner has no agreement and no price to count.
    expect(tally(drawn({ parties: [A, OPCO], holdings: [held(1, 100)] }))).toEqual({ inPlace: 2, gaps: 1 });
    // What was not asked about yet is neither.
    expect(tally(drawing({ parties: [], holdings: [], agreements: [], policies: [], unasked: ["owners", "shares", "agreement", "policies", "price"] }, 2026))).toEqual({ inPlace: 0, gaps: 0 });
    expect(tally(drawn({ holdings: [], unasked: ["shares", "agreement", "policies", "price"] }))).toEqual({ inPlace: 1, gaps: 0 });
  });

  // A case about a key person: who the business depends on, and what rests on that person. The structure of
  // a case has no place for either, so both come from what the client said.
  describe("a case about a key person", () => {
    const ALONE = { parties: [A, OPCO], holdings: [held(1, 100)], agreements: [], policies: [] } satisfies Situation;
    const key = (said: Situation["key"], more: Partial<Situation> = {}) => drawing({ ...ALONE, key: said, ...more }, 2026).key;

    it("draws an owner alone whom the business depends on for its sales, with the debt that owner guaranteed", () => {
      expect(drawing({ ...ALONE, key: { who: [0], for: "SALES", guarantee: true } }, 2026)).toEqual({
        owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: 100 } }],
        company: "IN_PLACE", agreement: null, policies: [], insurance: "MISSING", price: null,
        key: { on: [0], who: "IN_PLACE", rests: { state: "IN_PLACE", things: ["SALES", "GUARANTEE"] } },
        money: null, others: [],
      });
    });

    it.each<[string, NonNullable<Situation["key"]>["for"], string[]]>([
      ["sales and clients", "SALES", ["SALES"]],
      ["a licence or a skill", "SKILL", ["SKILL"]],
      ["the daily running", "RUNNING", ["RUNNING"]],
      ["credit", "CREDIT", ["CREDIT"]],
    ])("says what rests on that person: %s", (_what, depends, things) => {
      expect(key({ who: [0], for: depends })).toEqual({ on: [0], who: "IN_PLACE", rests: { state: "IN_PLACE", things } });
    });

    it("marks the owner the client named among several, or each of them", () => {
      const three = { parties: [A, B, C, OPCO], holdings: [held(1, 40), held(2, 30), held(3, 30)] };
      expect(key({ who: [1], for: "SKILL" }, three)!.on).toEqual([1]);
      expect(key({ who: "EACH", for: "SKILL" }, three)!.on).toEqual([0, 1, 2]);
      expect(key({ who: "EACH", for: "SKILL" }, TWO)!.on).toEqual([0, 1]);
      // An owner the sheet has no place for is not marked: a fourth owner, or a partner of an owner alone.
      expect(key({ who: [3], for: "SKILL" }, { parties: [A, B, C, D, OPCO] })).toMatchObject({ on: [], who: "MISSING" });
      expect(key({ who: [1], for: "SKILL" })).toMatchObject({ on: [], who: "MISSING" });
    });

    it("says missing of what nobody was sure of, and “not asked” of what no question was answered about yet", () => {
      // Nobody is sure which owner, or for what.
      expect(key({ who: null, for: null }, { ...TWO, unasked: [] })).toEqual({ on: [], who: "MISSING", rests: { state: "MISSING", things: [] } });
      // The owners are known; who the business depends on and for what are still to be asked.
      expect(key({ who: null, for: null }, { ...TWO, unasked: ["key", "rests", "policies", "agreement"] })).toEqual({ on: [], who: "NOT_ASKED", rests: { state: "NOT_ASKED", things: [] } });
      // An owner alone is the key person as soon as the owner is known.
      expect(key({ who: [0], for: null }, { unasked: ["rests", "policies"] })).toEqual({ on: [0], who: "IN_PLACE", rests: { state: "NOT_ASKED", things: [] } });
      // A guarantee is a thing that rests on the person, whether or not anybody said what else does.
      expect(key({ who: [0], for: null, guarantee: true }, { unasked: [] })!.rests).toEqual({ state: "MISSING", things: ["GUARANTEE"] });
    });

    it("is a blank sheet before the first answer, with no agreement and no price on it", () => {
      expect(drawing({ parties: [], holdings: [], agreements: [], policies: [], key: { who: null, for: null }, unasked: ["owners", "rests", "policies"] }, 2026)).toEqual({
        owners: [], company: "NOT_ASKED", agreement: null, policies: [], insurance: "NOT_ASKED", price: null,
        key: { on: [], who: "NOT_ASKED", rests: { state: "NOT_ASKED", things: [] } }, money: null, others: [],
      });
    });

    it("keeps the price of the shares off the sheet: who buys them is another question", () => {
      const several = drawing({ ...TWO, agreements: [agreed("YES", 2025)], valuation: "NEVER", key: { who: [0], for: "RUNNING" } }, 2026);
      expect(several.price).toBeNull();
      // The agreement between several owners stays: it says what the insurance on one of them is for.
      expect(several.agreement).toEqual({ state: "IN_PLACE", is: "RECENT", year: 2025 });
    });

    it("draws the policy on the key person, held by the company or by that person", () => {
      const insured = (owner: number) => drawing({ ...TWO, policies: [{ insured: 2, owner, amount: "1000000" }], key: { who: [1], for: "SALES" } }, 2026);
      expect(insured(10)).toMatchObject({ policies: [{ on: 1, heldBy: "COMPANY", holder: null, amount: "1000000" }], insurance: "IN_PLACE" });
      expect(insured(2)).toMatchObject({ policies: [{ on: 1, heldBy: "OWNER", holder: 1, amount: "1000000" }] });
    });

    it("counts the key person once: in place when it is known who and for what", () => {
      // The company and the shares are there; no insurance.
      expect(tally(drawing({ ...ALONE, key: { who: [0], for: "SALES" } }, 2026))).toEqual({ inPlace: 3, gaps: 1 });
      expect(tally(drawing({ ...ALONE, key: { who: [0], for: null }, unasked: [] }, 2026))).toEqual({ inPlace: 2, gaps: 2 });
      expect(tally(drawing({ ...TWO, key: { who: null, for: "SALES" }, unasked: [] }, 2026))).toEqual({ inPlace: 2, gaps: 3 });
      // What was not asked about yet is neither.
      expect(tally(drawing({ ...ALONE, key: { who: [0], for: null }, unasked: ["rests", "policies"] }, 2026))).toEqual({ inPlace: 2, gaps: 0 });
    });

    it("draws nobody as the key person in a case that is not about one", () => {
      expect(drawn({}).key).toBeNull();
      expect(tally(drawn({}))).toEqual({ inPlace: 2, gaps: 3 });
    });
  });

  // A case about money left in the company: the money the business does not need, and the company it sits
  // in. The structure of a case has no place for either, so both come from what the client said.
  describe("a case about money left in the company", () => {
    const ALONE = { parties: [A, OPCO], holdings: [held(1, 100)], agreements: [], policies: [] } satisfies Situation;
    const money = (said: Situation["money"], more: Partial<Situation> = {}) => drawing({ ...ALONE, money: said, ...more }, 2026).money;

    it("draws the money in the company that runs the business, with how much there is; insurance, an agreement and a price are not on its sheet", () => {
      expect(drawing({ ...ALONE, money: { in: "OPERATING", amount: "900000" } }, 2026)).toEqual({
        owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: 100 } }],
        company: "IN_PLACE", agreement: null, policies: [], insurance: null, price: null, key: null,
        money: { in: "OPERATING", where: "IN_PLACE", amount: "900000", sum: "IN_PLACE" },
        others: [],
      });
    });

    it("draws the holding company the money sits in, and does not list it beside the drawing", () => {
      const d = drawing({ ...ALONE, parties: [A, OPCO, HOLDCO], money: { in: "HOLDING", amount: "500000" } }, 2026);
      expect(d.money).toEqual({ in: "HOLDING", where: "IN_PLACE", amount: "500000", sum: "IN_PLACE" });
      expect(d.others).toEqual([]);
      // A second holding company, and a holding company of a case whose money sits elsewhere, are listed.
      expect(drawing({ ...ALONE, parties: [A, OPCO, HOLDCO, { id: 12, role: "HOLDCO" }], money: { in: "HOLDING", amount: null } }, 2026).others).toEqual([{ role: "HOLDCO", n: null }]);
      expect(drawing({ ...ALONE, parties: [A, OPCO, HOLDCO], money: { in: "OPERATING", amount: null } }, 2026).others).toEqual([{ role: "HOLDCO", n: null }]);
    });

    it("says missing of what nobody was sure of, and “not asked” of what no question was answered about yet", () => {
      expect(money({ in: null, amount: null }, { unasked: [] })).toEqual({ in: null, where: "MISSING", amount: null, sum: "MISSING" });
      expect(money({ in: null, amount: null }, { unasked: ["where", "money"] })).toEqual({ in: null, where: "NOT_ASKED", amount: null, sum: "NOT_ASKED" });
      expect(money({ in: "HOLDING", amount: null }, { unasked: ["money"] })).toEqual({ in: "HOLDING", where: "IN_PLACE", amount: null, sum: "NOT_ASKED" });
      expect(money({ in: null, amount: "250000" }, { unasked: [] })).toEqual({ in: null, where: "MISSING", amount: "250000", sum: "IN_PLACE" });
    });

    it("is a blank sheet before the first answer, with the money still to be asked about", () => {
      expect(drawing({ parties: [], holdings: [], agreements: [], policies: [], money: { in: null, amount: null }, unasked: ["owners", "where", "money"] }, 2026)).toEqual({
        owners: [], company: "NOT_ASKED", agreement: null, policies: [], insurance: null, price: null, key: null,
        money: { in: null, where: "NOT_ASKED", amount: null, sum: "NOT_ASKED" }, others: [],
      });
    });

    it("keeps the agreement and the price of several owners off the sheet: the topic asks about neither", () => {
      expect(drawing({ ...TWO, valuation: "NEVER", money: { in: "OPERATING", amount: "500000" } }, 2026)).toMatchObject({ agreement: null, price: null, insurance: null });
    });

    it("draws a policy the case holds all the same", () => {
      expect(drawing({ ...ALONE, policies: [{ insured: 1, owner: 10, amount: "1000000" }], money: { in: "OPERATING", amount: null } }, 2026)).toMatchObject({ policies: [{ on: 0, heldBy: "COMPANY" }], insurance: "IN_PLACE" });
    });

    it("counts the money once: in place when it is known where it sits and how much there is; insurance counts for nothing", () => {
      // The company and the shares are there.
      expect(tally(drawing({ ...ALONE, money: { in: "OPERATING", amount: "900000" } }, 2026))).toEqual({ inPlace: 3, gaps: 0 });
      expect(tally(drawing({ ...ALONE, money: { in: "OPERATING", amount: null }, unasked: [] }, 2026))).toEqual({ inPlace: 2, gaps: 1 });
      expect(tally(drawing({ ...ALONE, money: { in: null, amount: null }, unasked: [] }, 2026))).toEqual({ inPlace: 2, gaps: 1 });
      // What was not asked about yet is neither.
      expect(tally(drawing({ ...ALONE, money: { in: "OPERATING", amount: null }, unasked: ["money"] }, 2026))).toEqual({ inPlace: 2, gaps: 0 });
    });

    it("draws no money in a case that is not about it", () => {
      expect(drawn({}).money).toBeNull();
      expect(drawn({}).insurance).toBe("MISSING");
    });
  });

  it("imports no database, login or model code: it takes nothing from any other file", () => {
    const source = readFileSync(join(import.meta.dirname, "drawing.ts"), "utf8");
    // No import of any kind, no require, and nothing passed on from another file.
    expect(source).not.toMatch(/\bimport\b|\brequire\s*\(|\bfrom\s*["'`]/);
  });
});
