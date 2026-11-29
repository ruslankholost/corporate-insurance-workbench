import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";
import { scripted, type Script } from "./models";
import { addParty, createCase, deleteCase, getCase, removeParty, type Party, type Role } from "@/lib/cases";
import { gateway, type Ask } from "@/lib/gateway";
import { IdentifyingData } from "@/lib/identifying";
import { getStructure, removePart, savePart, type Kind, type Typed } from "@/lib/structure";

// What the stand-in model takes for identifying data: made-up names and a made-up illness.
const JOHN = "John Carpenter";
const PLUMBING = "Maple Ridge Plumbing Inc.";
const ILLNESS = "type 2 diabetes";
const KNOWN_TO_THE_MODEL = { [JOHN]: "PERSON_NAME", [PLUMBING]: "COMPANY_NAME", [ILLNESS]: "HEALTH" };
const reads = (prompt: string) => ({ hits: Object.entries(KNOWN_TO_THE_MODEL).filter(([words]) => prompt.includes(words)).map(([words, kind]) => ({ words, kind })) });

let db: PGlite;
// Every request the checking model received in a test.
let asks: Ask[];
const checking = (script: Script = {}) => gateway(db, scripted({ answer: (prompt, ask) => { asks.push(ask); return reads(prompt); }, ...script }));

// A case with these parties, in this order, and the two things every test does to it.
async function built(title: string, ...roles: Role[]) {
  const id = await createCase(db, checking(), title);
  const parties: Party[] = [];
  for (const role of roles) parties.push(await addParty(db, id, role));
  const save = (kind: Kind, typed: Typed, part?: number) => savePart(db, checking(), id, kind, typed, part);
  const history = async () => (await getCase(db, id))!.history.map((e) => e.what);
  return { id, parties, save, history };
}
const count = async (table: string, caseId: number) => Number((await db.query<{ n: number }>(`select count(*) as n from ${table} where case_id = $1`, [caseId])).rows[0].n);

beforeAll(async () => { db = await freshDb(); });
beforeEach(() => { asks = []; });
afterAll(async () => { await db.close(); });

describe("ownership", () => {
  it("a person, a trust and a corporation each hold a percentage of a share class, and a holding company stands over an operating one", async () => {
    const { id, parties: [a, b, opco, holdco, trust], save, history } = await built("Two families behind one company", "SHAREHOLDER", "SHAREHOLDER", "OPCO", "HOLDCO", "TRUST");
    const common = await save("class", { corporation_id: opco.id, name: "Common" });
    const preferred = await save("class", { corporation_id: opco.id, name: " Class B preferred shares " });
    const above = await save("class", { corporation_id: holdco.id, name: "Common" });
    await save("holding", { class_id: common, holder_id: a.id, percent: 50 });
    await save("holding", { class_id: common, holder_id: holdco.id, percent: "50" });
    await save("holding", { class_id: preferred, holder_id: trust.id, percent: 100 });
    await save("holding", { class_id: above, holder_id: b.id, percent: 60 });

    const s = await getStructure(db, id);
    expect(s.ownership.map((o) => [o.corporation.label, o.classes.map((c) => [c.name, c.held, c.holdings.map((h) => [h.holder, h.percent])])])).toEqual([
      ["OpCo", [["Common", 100, [["Shareholder A", 50], ["HoldCo", 50]]], ["Class B preferred", 100, [["Trust", 100]]]]],
      ["HoldCo", [["Common", 60, [["Shareholder B", 60]]]]],
    ]);
    expect(s.ownership[0].classes[0].holdings[1].words).toEqual(["HoldCo holds 50% of the Common shares of OpCo"]);
    expect((await history()).slice(0, 5)).toEqual([
      "Added to the structure: Shareholder B holds 60% of the Common shares of HoldCo",
      "Added to the structure: Trust holds 100% of the Class B preferred shares of OpCo",
      "Added to the structure: HoldCo holds 50% of the Common shares of OpCo",
      "Added to the structure: Shareholder A holds 50% of the Common shares of OpCo",
      "Added to the structure: Common shares of HoldCo",
    ]);
    // The title and the names of the three classes were read by the model; a holding has no text to read.
    expect(asks).toHaveLength(4);
  });

  it("the holdings of one class cannot pass 100 percent: the app says how much is held, and the table refuses it as well", async () => {
    const { id, parties: [a, b, c, d, opco], save } = await built("Three partners and a manager", "SHAREHOLDER", "SHAREHOLDER", "SHAREHOLDER", "KEY_PERSON", "OPCO");
    const common = await save("class", { corporation_id: opco.id, name: "Common" });
    await save("holding", { class_id: common, holder_id: a.id, percent: 33.33 });
    await save("holding", { class_id: common, holder_id: b.id, percent: 33.33 });
    const third = await save("holding", { class_id: common, holder_id: c.id, percent: 33.34 });
    const held = async () => (await getStructure(db, id)).ownership[0].classes[0].held;
    expect(await held()).toBe(100);

    await expect(save("holding", { class_id: common, holder_id: d.id, percent: 0.01 })).rejects.toThrow("cannot pass 100 percent: 100% of the Common shares of OpCo is already held, and 0.01% more would make 100.01%");
    // A holding that grows is counted without what it was.
    await expect(save("holding", { class_id: common, holder_id: c.id, percent: 33.35 }, third)).rejects.toThrow(/cannot pass 100 percent: 66.66% .* and 33.35% more would make 100.01%/);
    await save("holding", { class_id: common, holder_id: c.id, percent: 30 }, third);
    await expect(save("holding", { class_id: common, holder_id: d.id, percent: 3.35 })).rejects.toThrow(/would make 100.01%/);
    await save("holding", { class_id: common, holder_id: d.id, percent: 3.34 });
    expect(await held()).toBe(100);

    // The table holds the rule on its own, for a new holding and for one that grows.
    const e = await addParty(db, id, "SPOUSE");
    await expect(db.query(`insert into case_holdings (case_id, class_id, holder_id, percent) values ($1, $2, $3, 0.01)`, [id, common, e.id])).rejects.toThrow(/cannot pass 100 percent; this would make 100.01/);
    await expect(db.query(`update case_holdings set percent = 30.01 where id = $1`, [third])).rejects.toThrow(/cannot pass 100 percent/);
    expect(await held()).toBe(100);

    // A holding moved from another class is counted in the class it lands in, by the app and by the table.
    const preferred = await save("class", { corporation_id: opco.id, name: "Preferred" });
    const moved = await save("holding", { class_id: preferred, holder_id: e.id, percent: 5 });
    await expect(save("holding", { class_id: common, holder_id: e.id, percent: 5 }, moved)).rejects.toThrow(/cannot pass 100 percent: 100% of the Common shares of OpCo is already held/);
    await expect(db.query(`update case_holdings set class_id = $1 where id = $2`, [common, moved])).rejects.toThrow(/cannot pass 100 percent; this would make 105/);
    expect(await held()).toBe(100);

    for (const percent of [0, -5, 100.01, "half", 33.333, ""]) await expect(save("holding", { class_id: common, holder_id: e.id, percent }), String(percent)).rejects.toThrow(/percentage of its class/);
  });

  it("a holding is of a class and a holder of its own case, a holder has one line in a class, and a corporation does not hold its own shares", async () => {
    const { id, parties: [a, opco], save, history } = await built("One owner", "SHAREHOLDER", "OPCO");
    const elsewhere = await built("Another business", "SHAREHOLDER", "OPCO");
    const theirs = await elsewhere.save("class", { corporation_id: elsewhere.parties[1].id, name: "Common" });
    const before = await history();

    await expect(save("class", { corporation_id: a.id, name: "Common" })).rejects.toThrow("The corporation: choose a corporation of the case");
    await expect(save("class", { corporation_id: elsewhere.parties[1].id, name: "Common" })).rejects.toThrow(/choose a corporation of the case/);
    await expect(save("class", { corporation_id: opco.id, name: "  " })).rejects.toThrow(/needs a name/);
    await expect(save("class", { corporation_id: opco.id, name: "x".repeat(61) })).rejects.toThrow(/60 characters/);
    expect(await history()).toEqual(before);

    const common = await save("class", { corporation_id: opco.id, name: "Common" });
    await expect(save("class", { corporation_id: opco.id, name: "common shares" })).rejects.toThrow("OpCo already has common shares");
    await expect(save("holding", { class_id: theirs, holder_id: a.id, percent: 10 })).rejects.toThrow("The share class: choose a class of the case");
    await expect(save("holding", { class_id: common, holder_id: elsewhere.parties[0].id, percent: 10 })).rejects.toThrow("The holder: choose someone of the case");
    await expect(save("holding", { class_id: common, holder_id: opco.id, percent: 10 })).rejects.toThrow("OpCo does not hold its own shares");
    await save("holding", { class_id: common, holder_id: a.id, percent: 40 });
    await expect(save("holding", { class_id: common, holder_id: a.id, percent: 10 })).rejects.toThrow("Shareholder A already holds Common shares of OpCo; change that holding");
    // The table ties a holding to its own case too.
    await expect(db.query(`insert into case_holdings (case_id, class_id, holder_id, percent) values ($1, $2, $3, 1)`, [id, common, elsewhere.parties[0].id])).rejects.toThrow(/holder_of_the_case/);
    await expect(db.query(`insert into case_holdings (case_id, class_id, holder_id, percent) values ($1, $2, $3, 1)`, [id, theirs, a.id])).rejects.toThrow(/class_of_the_case/);
    expect((await getStructure(db, id)).ownership[0].classes[0]).toMatchObject({ held: 40, holdings: [{ holder: "Shareholder A", percent: 40 }] });

    // A class does not move to a corporation that holds it: that corporation would then hold its own shares.
    const holdco = await addParty(db, id, "HOLDCO");
    const other = await addParty(db, id, "OTHER_CORPORATION");
    await save("holding", { class_id: common, holder_id: holdco.id, percent: 60 });
    await expect(save("class", { corporation_id: holdco.id, name: "Common" }, common)).rejects.toThrow("HoldCo holds these shares, so they are not its own");
    await save("class", { corporation_id: other.id, name: "Common" }, common);
    expect((await getStructure(db, id)).ownership.map((o) => [o.corporation.label, o.classes[0].held])).toEqual([["OtherCo", 100]]);
  });

  it("a holding is changed and removed, and a class that is held stays until its holdings are removed", async () => {
    const { id, parties: [a, opco], save, history } = await built("A founder selling down", "SHAREHOLDER", "OPCO");
    const common = await save("class", { corporation_id: opco.id, name: "Common" });
    const holding = await save("holding", { class_id: common, holder_id: a.id, percent: 100 });
    expect(await save("holding", { class_id: common, holder_id: a.id, percent: 75 }, holding)).toBe(holding);
    // Saved again as it stands, it changes nothing and writes no line.
    await save("holding", { class_id: common, holder_id: a.id, percent: "75" }, holding);
    expect((await history()).slice(0, 2)).toEqual([
      "Changed in the structure: Shareholder A holds 75% of the Common shares of OpCo. Before: Shareholder A holds 100% of the Common shares of OpCo",
      "Added to the structure: Shareholder A holds 100% of the Common shares of OpCo",
    ]);

    expect((await getStructure(db, id)).ownership[0].classes[0]).toMatchObject({ bound: true, typed: { corporation_id: String(opco.id), name: "Common" }, holdings: [{ bound: false, typed: { class_id: String(common), holder_id: String(a.id), percent: "75" } }] });
    await expect(removePart(db, id, "class", common)).rejects.toThrow("Something in the structure still refers to this share class (Common shares of OpCo); remove or change that first");
    await removePart(db, id, "holding", holding);
    expect((await getStructure(db, id)).ownership[0].classes[0]).toMatchObject({ bound: false, held: 0, holdings: [] });
    // A class is renamed, and the new name is read as the first one was.
    asks = [];
    await save("class", { corporation_id: opco.id, name: "Class A common" }, common);
    expect(asks).toHaveLength(1);
    await removePart(db, id, "class", common);
    expect((await getStructure(db, id)).ownership).toEqual([]);
    expect((await history()).slice(0, 3)).toEqual([
      "Removed from the structure: Class A common shares of OpCo",
      "Changed in the structure: Class A common shares of OpCo. Before: Common shares of OpCo",
      "Removed from the structure: Shareholder A holds 75% of the Common shares of OpCo",
    ]);
    await expect(removePart(db, id, "holding", holding)).rejects.toThrow(/no such holding/);
  });
});

describe("trusts", () => {
  it("a trust carries a label of the case, and the case shows what it holds and who it is for", async () => {
    const { id, parties: [spouse, son, daughter, holdco, trust, second], save, history } = await built("A family trust over the holding company", "SPOUSE", "CHILD", "CHILD", "HOLDCO", "TRUST", "TRUST");
    expect([trust.label, second.label]).toEqual(["Trust", "Trust 2"]);
    const common = await save("class", { corporation_id: holdco.id, name: "Common" });
    await save("holding", { class_id: common, holder_id: trust.id, percent: 100 });
    await save("policy", { type: "WHOLE_LIFE", insured_id: spouse.id, owner_id: trust.id });
    await save("beneficiary", { trust_id: trust.id, beneficiary_id: son.id });
    const last = await save("beneficiary", { trust_id: trust.id, beneficiary_id: daughter.id });
    await save("beneficiary", { trust_id: second.id, beneficiary_id: spouse.id });

    const shown = async () => (await getStructure(db, id)).trusts.map((t) => [t.trust.label, t.holds, t.beneficiaries.map((b) => b.label)]);
    expect(await shown()).toEqual([
      ["Trust", ["100% of the Common shares of HoldCo", "Policy 1, as its owner"], ["Child A", "Child B"]],
      ["Trust 2", [], ["Spouse A"]],
    ]);
    await expect(save("beneficiary", { trust_id: holdco.id, beneficiary_id: son.id })).rejects.toThrow("The trust: choose a trust of the case");
    await expect(save("beneficiary", { trust_id: trust.id, beneficiary_id: trust.id })).rejects.toThrow("A trust is not its own beneficiary");
    await expect(save("beneficiary", { trust_id: trust.id, beneficiary_id: son.id })).rejects.toThrow("Child A is already a beneficiary of Trust");
    await expect(save("beneficiary", { trust_id: trust.id, beneficiary_id: 999_999 })).rejects.toThrow("The beneficiary: choose someone of the case");

    await removePart(db, id, "beneficiary", last);
    expect((await shown())[0][2]).toEqual(["Child A"]);
    expect((await history()).slice(0, 2)).toEqual(["Removed from the structure: Child B is a beneficiary of Trust", "Added to the structure: Spouse A is a beneficiary of Trust 2"]);
  });
});

describe("policies", () => {
  it("a policy records its owner, its payor, the life insured and its beneficiary separately, each by a label of the case, with its type and face amount", async () => {
    const { id, parties: [a, spouse, opco, holdco], save, history } = await built("Cover held in the holding company", "SHAREHOLDER", "SPOUSE", "OPCO", "HOLDCO");
    const policy = await save("policy", { type: "TERM", face_amount: "$2,000,000", insured_id: a.id, owner_id: holdco.id, payor_id: opco.id, beneficiary_id: spouse.id });
    const [shown] = (await getStructure(db, id)).policies;
    expect(shown.words).toEqual(["Policy 1: Term, $2,000,000, on the life of Shareholder A", "owner HoldCo", "payor OpCo", "beneficiary Spouse A"]);
    // The values of a policy are never worked out: one saved without the carrier's figures has none.
    expect(shown).toMatchObject({ id: policy, bound: false, typed: { type: "TERM", face_amount: "2000000", insured_id: String(a.id), owner_id: String(holdco.id), payor_id: String(opco.id), beneficiary_id: String(spouse.id), cash_value: "", acb: "", statement_date: "", note: "" } });
    expect((await history())[0]).toBe("Added to the structure: Policy 1: Term, $2,000,000, on the life of Shareholder A; owner HoldCo; payor OpCo; beneficiary Spouse A");

    // What is not known yet is left open, all but whose life is insured.
    await save("policy", { type: "OTHER", insured_id: spouse.id, owner_id: "", face_amount: null });
    expect((await getStructure(db, id)).policies[1].words).toEqual(["Policy 2: Other or not known, face amount not known, on the life of Spouse A", "owner not known", "payor not known", "beneficiary not known"]);

    const before = await history();
    await expect(save("policy", { type: "ENDOWMENT", insured_id: a.id })).rejects.toThrow(/type "ENDOWMENT" is not allowed/);
    await expect(save("policy", { type: "TERM" })).rejects.toThrow("The life insured: choose a person of the case");
    await expect(save("policy", { type: "TERM", insured_id: opco.id })).rejects.toThrow("The life insured: choose a person of the case");
    await expect(save("policy", { type: "TERM", insured_id: a.id, owner_id: 999_999 })).rejects.toThrow("The owner: choose someone of the case");
    for (const face_amount of ["two million", "0", "-5", "2.5"]) await expect(save("policy", { type: "TERM", insured_id: a.id, face_amount }), face_amount).rejects.toThrow("The face amount is an amount in whole dollars");
    await expect(save("policy", { type: "TERM", insured_id: a.id, note: "x".repeat(501) })).rejects.toThrow(/500 characters/);
    await expect(db.query(`insert into case_policies (case_id, ordinal, type, insured_id) values ($1, 9, 'ENDOWMENT', $2)`, [id, a.id])).rejects.toThrow(/case_policies_type_check/);
    expect(await history()).toEqual(before);
  });

  it("a cash value and an adjusted cost basis are stored only as the carrier's figures, with the date of the carrier's statement", async () => {
    const { id, parties: [a, opco], save } = await built("A whole life policy in the company", "SHAREHOLDER", "OPCO");
    const policy = { type: "WHOLE_LIFE", face_amount: 1_000_000, insured_id: a.id, owner_id: opco.id };
    await expect(save("policy", { ...policy, cash_value: "48,200" })).rejects.toThrow(/give the date of the carrier’s statement/);
    await expect(save("policy", { ...policy, acb: 0 })).rejects.toThrow(/give the date of the carrier’s statement/);
    await expect(save("policy", { ...policy, statement_date: "2026-06-30" })).rejects.toThrow(/stands with a figure copied from it/);
    for (const statement_date of ["2099-01-01", "2026-02-31", "June 30"]) await expect(save("policy", { ...policy, acb: "31,750", statement_date }), statement_date).rejects.toThrow(/a day that has passed/);
    await expect(save("policy", { ...policy, cash_value: "about 50k", statement_date: "2026-06-30" })).rejects.toThrow("The cash value is an amount in whole dollars");
    expect((await getStructure(db, id)).policies).toEqual([]);

    const saved = await save("policy", { ...policy, cash_value: "48,200", acb: "$31,750", statement_date: "2026-06-30" });
    await save("policy", { ...policy, acb: 0, statement_date: "2025-12-31" });
    const shown = (await getStructure(db, id)).policies;
    expect(shown[0].words[4]).toBe("carrier’s statement of 2026-06-30: cash value $48,200, adjusted cost basis $31,750");
    expect(shown[1].words[4]).toBe("carrier’s statement of 2025-12-31: adjusted cost basis $0");
    expect(shown[0].typed).toMatchObject({ cash_value: "48200", acb: "31750", statement_date: "2026-06-30" });
    // The table keeps a figure and its date together as well.
    await expect(db.query(`update case_policies set statement_date = null where id = $1`, [saved])).rejects.toThrow(/carrier_figures_carry_their_date/);
    await expect(db.query(`insert into case_policies (case_id, ordinal, type, insured_id, cash_value) values ($1, 9, 'TERM', $2, 100)`, [id, a.id])).rejects.toThrow(/carrier_figures_carry_their_date/);
  });

  it("a policy is changed, keeps its number, and the history says what it was", async () => {
    const { id, parties: [a, b, opco], save, history } = await built("A policy that changed hands", "SHAREHOLDER", "SHAREHOLDER", "OPCO");
    const first = await save("policy", { type: "TERM", face_amount: 500_000, insured_id: a.id, owner_id: a.id, payor_id: a.id, beneficiary_id: b.id });
    const second = await save("policy", { type: "TERM", face_amount: 500_000, insured_id: b.id });
    await save("policy", { type: "TERM", face_amount: 500_000, insured_id: a.id, owner_id: opco.id, payor_id: opco.id, beneficiary_id: opco.id, note: "Transferred to OpCo in 2024." }, first);
    expect((await history())[0]).toBe(
      "Changed in the structure: Policy 1: Term, $500,000, on the life of Shareholder A; owner OpCo; payor OpCo; beneficiary OpCo; note: “Transferred to OpCo in 2024.”. " +
      "Before: Policy 1: Term, $500,000, on the life of Shareholder A; owner Shareholder A; payor Shareholder A; beneficiary Shareholder B");

    // A number that was freed goes to the next policy; the other keeps its own.
    await removePart(db, id, "policy", first);
    await save("policy", { type: "UNIVERSAL_LIFE", insured_id: a.id });
    expect((await getStructure(db, id)).policies.map((p) => [p.id === second, p.words[0]])).toEqual([
      [true, "Policy 2: Term, $500,000, on the life of Shareholder B"],
      [false, "Policy 1: Universal life, face amount not known, on the life of Shareholder A"],
    ]);
    await expect(save("policy", { type: "TERM", insured_id: a.id }, first)).rejects.toThrow(/no such policy/);
  });
});

describe("loans", () => {
  it("a loan records who lent, who borrowed, how much and the policy assigned as collateral, and that policy stays while the loan names it", async () => {
    const { id, parties: [a, key, opco, lender], save, history } = await built("The lender asks for cover on the manager", "SHAREHOLDER", "KEY_PERSON", "OPCO", "LENDER");
    expect(lender.label).toBe("Lender");
    const policy = await save("policy", { type: "TERM", face_amount: 1_500_000, insured_id: key.id, owner_id: opco.id, payor_id: opco.id, beneficiary_id: opco.id });
    const loan = await save("loan", { lender_id: lender.id, borrower_id: opco.id, amount: "1,500,000", collateral_policy_id: policy, note: "Demand loan, renewed each year." });
    await save("loan", { lender_id: a.id, borrower_id: opco.id });
    let s = await getStructure(db, id);
    expect(s.loans.map((l) => l.words)).toEqual([
      ["Lender lent $1,500,000 to OpCo", "Policy 1 is assigned as collateral", "note: “Demand loan, renewed each year.”"],
      ["Shareholder A lent an amount not known to OpCo", "no policy is assigned as collateral"],
    ]);
    expect(s.loans[0].typed).toEqual({ lender_id: String(lender.id), borrower_id: String(opco.id), amount: "1500000", collateral_policy_id: String(policy), note: "Demand loan, renewed each year." });

    const elsewhere = await built("Another business", "SHAREHOLDER");
    const theirs = await elsewhere.save("policy", { type: "TERM", insured_id: elsewhere.parties[0].id });
    await expect(save("loan", { lender_id: opco.id, borrower_id: opco.id })).rejects.toThrow("OpCo does not lend to itself");
    await expect(save("loan", { lender_id: lender.id })).rejects.toThrow("The borrower: choose someone of the case");
    await expect(save("loan", { lender_id: lender.id, borrower_id: opco.id, amount: "0" })).rejects.toThrow("The amount of a loan is an amount in whole dollars");
    await expect(save("loan", { lender_id: lender.id, borrower_id: opco.id, collateral_policy_id: theirs })).rejects.toThrow("The policy assigned as collateral: choose a policy of the case");
    await expect(db.query(`insert into case_loans (case_id, lender_id, borrower_id, collateral_policy_id) values ($1, $2, $3, $4)`, [id, lender.id, opco.id, theirs])).rejects.toThrow(/collateral_of_the_case/);

    // The policy is held in place by the loan until the loan lets it go.
    expect(s.policies[0].bound).toBe(true);
    await expect(removePart(db, id, "policy", policy)).rejects.toThrow(/still refers to this policy \(Policy 1: Term, \$1,500,000, on the life of Key person A; .*\); remove or change that first/);
    await save("loan", { lender_id: lender.id, borrower_id: opco.id, amount: 1_200_000 }, loan);
    s = await getStructure(db, id);
    expect(s.policies[0].bound).toBe(false);
    await removePart(db, id, "policy", policy);
    await removePart(db, id, "loan", loan);
    expect((await history()).slice(0, 3)).toEqual([
      "Removed from the structure: Lender lent $1,200,000 to OpCo; no policy is assigned as collateral",
      "Removed from the structure: Policy 1: Term, $1,500,000, on the life of Key person A; owner OpCo; payor OpCo; beneficiary OpCo",
      "Changed in the structure: Lender lent $1,200,000 to OpCo; no policy is assigned as collateral. Before: Lender lent $1,500,000 to OpCo; Policy 1 is assigned as collateral; note: “Demand loan, renewed each year.”",
    ]);
  });
});

describe("agreements", () => {
  it("an agreement records its kind, its parties, whether it is in place, when it was last updated and how it says a buy-out is funded", async () => {
    const { id, parties: [a, b, opco], save } = await built("Two partners, an old agreement", "SHAREHOLDER", "SHAREHOLDER", "OPCO");
    await save("agreement", { kind: "SHAREHOLDERS", in_place: "YES", updated_year: "2014", funding: "Life insurance owned by OpCo on each shareholder.", parties: [opco.id, a.id, b.id] });
    await save("agreement", { kind: "BUY_SELL", in_place: "NO", parties: `${a.id},${b.id}` });
    await save("agreement", { kind: "EMPLOYMENT", in_place: "UNKNOWN" });
    await save("agreement", { kind: "TRUST_DEED", in_place: "YES", note: "Not seen yet." });
    const s = await getStructure(db, id);
    expect(s.agreements.map((x) => x.words)).toEqual([
      ["Shareholders’ agreement among Shareholder A, Shareholder B, OpCo", "in place, last updated in 2014", "on funding a buy-out it says: “Life insurance owned by OpCo on each shareholder.”"],
      ["Buy-sell agreement among Shareholder A, Shareholder B", "there is none"],
      ["Employment agreement", "not known whether there is one"],
      ["Trust deed", "in place, year of the last update not known", "note: “Not seen yet.”"],
    ]);
    expect(s.agreements[0].typed).toEqual({ kind: "SHAREHOLDERS", in_place: "YES", updated_year: "2014", funding: "Life insurance owned by OpCo on each shareholder.", note: "", parties: [a.id, b.id, opco.id].join(",") });

    const elsewhere = await built("Another business", "SHAREHOLDER");
    await expect(save("agreement", { kind: "HANDSHAKE", in_place: "YES" })).rejects.toThrow(/kind "HANDSHAKE" is not allowed/);
    await expect(save("agreement", { kind: "BUY_SELL", in_place: "MAYBE" })).rejects.toThrow(/in_place "MAYBE" is not allowed/);
    for (const updated_year of [1850, new Date().getFullYear() + 2, "last spring", 2014.5]) await expect(save("agreement", { kind: "BUY_SELL", in_place: "YES", updated_year }), String(updated_year)).rejects.toThrow(/a year that has come/);
    await expect(save("agreement", { kind: "BUY_SELL", in_place: "NO", updated_year: 2014 })).rejects.toThrow(/Only an agreement that is in place/);
    await expect(save("agreement", { kind: "BUY_SELL", in_place: "UNKNOWN", funding: "Insurance." })).rejects.toThrow(/Only an agreement that is in place/);
    await expect(save("agreement", { kind: "BUY_SELL", in_place: "YES", funding: "x".repeat(301) })).rejects.toThrow(/300 characters/);
    await expect(save("agreement", { kind: "BUY_SELL", in_place: "NO", parties: [a.id, elsewhere.parties[0].id] })).rejects.toThrow("The parties: choose someone of the case");
    await expect(db.query(`update case_agreements set in_place = 'NO' where id = $1`, [s.agreements[0].id])).rejects.toThrow(/only_one_in_place_says_more/);
    expect((await getStructure(db, id)).agreements).toHaveLength(4);
  });

  it("an agreement is changed: parties leave and join, and the history says what it was", async () => {
    const { id, parties: [a, b, opco], save, history } = await built("A partner bought out", "SHAREHOLDER", "SHAREHOLDER", "OPCO");
    const agreement = await save("agreement", { kind: "SHAREHOLDERS", in_place: "YES", updated_year: 2014, parties: [a.id, b.id] });
    // Only who is party to it changes.
    await save("agreement", { kind: "SHAREHOLDERS", in_place: "YES", updated_year: 2014, parties: [a.id, opco.id] }, agreement);
    expect((await history())[0]).toBe("Changed in the structure: Shareholders’ agreement among Shareholder A, OpCo; in place, last updated in 2014. Before: Shareholders’ agreement among Shareholder A, Shareholder B; in place, last updated in 2014");
    // Shareholder B is no longer party to it, in the case as it is stored and not only in the line written.
    expect((await getStructure(db, id)).agreements[0]).toMatchObject({ words: ["Shareholders’ agreement among Shareholder A, OpCo", "in place, last updated in 2014"], typed: { parties: `${a.id},${opco.id}` } });
    await save("agreement", { kind: "SHAREHOLDERS", in_place: "YES", updated_year: 2026, parties: [a.id, b.id, opco.id] }, agreement);
    const lines = (await history()).length;
    await save("agreement", { kind: "SHAREHOLDERS", in_place: "YES", updated_year: "2026", parties: `${opco.id},${b.id},${a.id}` }, agreement);
    expect(await history()).toHaveLength(lines);
    expect((await getStructure(db, id)).agreements.map((x) => x.words)).toEqual([["Shareholders’ agreement among Shareholder A, Shareholder B, OpCo", "in place, last updated in 2026"]]);

    // Its parties go with it: nothing is left to hold them in the case.
    await removePart(db, id, "agreement", agreement);
    expect(await count("case_agreement_parties", id)).toBe(0);
    await removeParty(db, id, b.id);
    expect((await history()).slice(0, 2)).toEqual(["Shareholder B removed", "Removed from the structure: Shareholders’ agreement among Shareholder A, Shareholder B, OpCo; in place, last updated in 2026"]);
  });
});

describe("the free text of the structure", () => {
  type Sent = (who: { a: number; opco: number }) => Typed;
  it.each<[string, Kind, Sent, string, string]>([
    ["the name of a share class", "class", (p) => ({ corporation_id: p.opco, name: `${JOHN} family` }), JOHN, "PERSON_NAME"],
    ["a note on a policy", "policy", (p) => ({ type: "TERM", insured_id: p.a, note: `Sold by the broker of ${PLUMBING}` }), PLUMBING, "COMPANY_NAME"],
    ["a note on a loan", "loan", (p) => ({ lender_id: p.a, borrower_id: p.opco, note: "The papers are at 88 Dundas St East." }), "88 Dundas St", "STREET_ADDRESS"],
    ["what an agreement says about funding a buy-out", "agreement", () => ({ kind: "BUY_SELL", in_place: "YES", funding: `Insurance, though Shareholder A has ${ILLNESS}.` }), ILLNESS, "HEALTH"],
    ["a note on an agreement", "agreement", () => ({ kind: "OTHER", in_place: "NO", note: "Its file number is 046 454 286." }), "046 454 286", "NINE_DIGIT_NUMBER"],
  ])("%s that holds identifying data is refused with the words and the reason, and nothing is saved", async (_what, kind, sent, words, reason) => {
    const { id, parties: [a, opco], save, history } = await built("Two partners", "SHAREHOLDER", "OPCO");
    const before = await history();
    const refused = await save(kind, sent({ a: a.id, opco: opco.id })).catch((e) => e);
    expect(refused).toBeInstanceOf(IdentifyingData);
    expect(refused.hits).toEqual([{ words, reason }]);
    expect(await getStructure(db, id)).toEqual({ ownership: [], trusts: [], policies: [], loans: [], agreements: [], bound: [] });
    expect(await history()).toEqual(before);
  });

  it("when the model cannot be asked, a part with a note is refused and not let through", async () => {
    const { id, parties: [a, opco] } = await built("Two partners", "SHAREHOLDER", "OPCO");
    const loan = { lender_id: a.id, borrower_id: opco.id, note: "A shareholder loan, repaid when cash allows." };
    await expect(savePart(db, checking({ down: "529 the provider is overloaded" }), id, "loan", loan)).rejects.toThrow(/could not be checked for identifying data.*overloaded/);
    await expect(savePart(db, checking({ babble: "It looks fine to me." }), id, "loan", loan)).rejects.toThrow(/could not be checked/);
    expect((await getStructure(db, id)).loans).toEqual([]);
    // A change to new words is refused the same way, and the part stays as it was.
    const saved = await savePart(db, checking(), id, "loan", loan);
    await expect(savePart(db, checking(), id, "loan", { ...loan, note: `Lent on the advice of ${JOHN}.` }, saved)).rejects.toBeInstanceOf(IdentifyingData);
    await expect(savePart(db, checking({ down: "timeout" }), id, "loan", { ...loan, note: "Repaid in full by 2030." }, saved)).rejects.toThrow(/could not be checked/);
    expect((await getStructure(db, id)).loans[0].words[2]).toBe("note: “A shareholder loan, repaid when cash allows.”");
  });

  it("only new words are read by the model: words that stay were read when they were saved, and a part without text asks nobody", async () => {
    const { parties: [a, b, opco, trust], save } = await built("Two partners and a trust", "SHAREHOLDER", "SHAREHOLDER", "OPCO", "TRUST");
    const common = await save("class", { corporation_id: opco.id, name: "Common" });
    asks = [];
    await save("holding", { class_id: common, holder_id: a.id, percent: 50 });
    await save("beneficiary", { trust_id: trust.id, beneficiary_id: b.id });
    await save("loan", { lender_id: a.id, borrower_id: opco.id, amount: 100_000 });
    const policy = await save("policy", { type: "TERM", insured_id: a.id });
    expect(asks).toEqual([]);

    await save("policy", { type: "TERM", insured_id: a.id, note: "Convertible until age 65." }, policy);
    expect(asks.map((ask) => ask.prompt)).toEqual(["<note>\nConvertible until age 65.\n</note>"]);
    await save("policy", { type: "TERM", insured_id: a.id, beneficiary_id: opco.id, note: " Convertible until age 65. " }, policy);
    expect(asks).toHaveLength(1);

    // The two texts of an agreement are read together, and afterwards only the one that changed.
    const agreement = await save("agreement", { kind: "BUY_SELL", in_place: "YES", funding: "Each shareholder insures the other.", note: "Signed with the first agreement." });
    expect(asks[1].prompt).toBe("<note>\nEach shareholder insures the other.\nSigned with the first agreement.\n</note>");
    await save("agreement", { kind: "BUY_SELL", in_place: "YES", funding: "Each shareholder insures the other.", note: "Signed a year after the first agreement." }, agreement);
    expect(asks[2].prompt).toBe("<note>\nSigned a year after the first agreement.\n</note>");
    expect(asks).toHaveLength(3);
  });
});

describe("the structure and the rest of the case", () => {
  it("a party the structure refers to cannot be removed from the case until nothing refers to it", async () => {
    // Each of them is tied in by one thing only: a holding, a trust, a policy, an agreement, a share class.
    const { id, parties: [a, b, key, child, opco, trust], save } = await built("Everyone is tied in", "SHAREHOLDER", "SHAREHOLDER", "KEY_PERSON", "CHILD", "OPCO", "TRUST");
    const spare = await addParty(db, id, "SPOUSE");
    const common = await save("class", { corporation_id: opco.id, name: "Common" });
    const holding = await save("holding", { class_id: common, holder_id: a.id, percent: 50 });
    const policy = await save("policy", { type: "TERM", insured_id: key.id });
    const agreement = await save("agreement", { kind: "SHAREHOLDERS", in_place: "NO", parties: [child.id] });
    const beneficiary = await save("beneficiary", { trust_id: trust.id, beneficiary_id: b.id });
    const numbered = (ids: number[]) => [...ids].sort((x, y) => x - y);
    expect(numbered((await getStructure(db, id)).bound)).toEqual(numbered([a.id, b.id, key.id, child.id, opco.id, trust.id]));

    for (const party of [a, b, key, child, opco, trust]) await expect(removeParty(db, id, party.id), party.label).rejects.toThrow(`${party.label} is part of the structure of the case; remove what refers to ${party.label} first`);
    await removeParty(db, id, spare.id);
    expect((await getCase(db, id))!.people.map((p) => p.label)).toEqual(["Shareholder A", "Shareholder B", "Key person A", "Child A"]);

    await removePart(db, id, "holding", holding);
    await removeParty(db, id, a.id);
    await removePart(db, id, "policy", policy);
    await removeParty(db, id, key.id);
    await removePart(db, id, "agreement", agreement);
    await removeParty(db, id, child.id);
    await removePart(db, id, "beneficiary", beneficiary);
    await removeParty(db, id, b.id);
    await removeParty(db, id, trust.id);
    expect((await getStructure(db, id)).bound).toEqual([opco.id]);
  });

  it("a part of one case is not changed or removed through another, and there is no part of a kind the app does not know", async () => {
    const { id, parties: [a, opco], save } = await built("Its own structure", "SHAREHOLDER", "OPCO");
    const other = await built("Another business", "SHAREHOLDER", "OPCO");
    const common = await save("class", { corporation_id: opco.id, name: "Common" });
    const policy = await save("policy", { type: "TERM", insured_id: a.id });
    await expect(other.save("class", { corporation_id: other.parties[1].id, name: "Preferred" }, common)).rejects.toThrow(/no such share class/);
    await expect(removePart(db, other.id, "policy", policy)).rejects.toThrow(/no such policy/);
    await expect(db.query(`insert into case_loans (case_id, lender_id, borrower_id) values ($1, $2, $3)`, [other.id, a.id, opco.id])).rejects.toThrow(/lender_of_the_case/);
    expect((await getStructure(db, id)).policies).toHaveLength(1);

    await expect(save("yacht" as never, {})).rejects.toThrow(/kind "yacht" is not allowed/);
    await expect(removePart(db, id, "yacht" as never, 1)).rejects.toThrow(/kind "yacht" is not allowed/);
    await expect(savePart(db, checking(), 999_999, "class", { corporation_id: opco.id, name: "Common" })).rejects.toThrow(/no case 999999/);
    await expect(getStructure(db, 999_999)).rejects.toThrow(/no case 999999/);
  });

  it("a case is deleted with its whole structure", async () => {
    const { id, parties: [a, b, opco, trust], save } = await built("Started by mistake", "SHAREHOLDER", "SHAREHOLDER", "OPCO", "TRUST");
    const common = await save("class", { corporation_id: opco.id, name: "Common" });
    await save("holding", { class_id: common, holder_id: a.id, percent: 50 });
    await save("beneficiary", { trust_id: trust.id, beneficiary_id: b.id });
    const policy = await save("policy", { type: "TERM", insured_id: a.id, owner_id: opco.id });
    await save("loan", { lender_id: b.id, borrower_id: opco.id, collateral_policy_id: policy });
    await save("agreement", { kind: "SHAREHOLDERS", in_place: "NO", parties: [a.id, b.id] });
    const tables = ["case_share_classes", "case_holdings", "case_trust_beneficiaries", "case_policies", "case_loans", "case_agreements", "case_agreement_parties", "case_parties", "case_events"];
    expect(await Promise.all(tables.map((table) => count(table, id)))).toEqual([1, 1, 1, 1, 1, 1, 2, 4, 11]);
    await deleteCase(db, id);
    expect(await Promise.all(tables.map((table) => count(table, id)))).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
