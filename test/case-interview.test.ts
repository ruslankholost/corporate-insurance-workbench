import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";
import { scripted } from "./models";
import { analyseCase } from "@/lib/analysis";
import { answer, answersOf, startInterview } from "@/lib/case-interview";
import { casePath } from "@/lib/case-path";
import { addFact, addParty, createCase, getCase, removeFact } from "@/lib/cases";
import { copyCase } from "@/lib/copies";
import { gateway } from "@/lib/gateway";
import { NOT_SURE, QUESTIONS, isSentence, type Answers, type Asked } from "@/lib/interview";
import { enter, readCases } from "@/lib/reference-cases";
import { parseTemplate } from "@/lib/scenarios";
import { getStructure, savePart } from "@/lib/structure";

const NOVEMBER_2026 = new Date("2026-11-15T17:00:00Z");
const WORK = { lang: "en", presenting: false } as const;
// The answers of the stage case, in the order the interview asks for them.
const STAGE: [string, string][] = [["owners", "2"], ["split", "EQUAL"], ["agreement", "OLDER"], ["insurance", "COMPANY"], ["amount", "2000000"], ["value", "EARLIER"]];
const OLDER = "The agreement between the owners on what happens to the shares when an owner dies was signed or last updated more than two years ago.";
const VALUED_EARLIER = "The shares of the company were last valued more than two years ago.";

let db: PGlite;
// The models of the old forms, scripted: the check of free text finds nothing, an analysis raises nothing.
const models = () => gateway(db, scripted({ answer: (_prompt, ask) => (ask.work === "analysing" ? { issues: [], red_flags: [], required_facts: [], escalations: [] } : ask.work === "grounding" ? { points: [], states_law: [], forbidden: [] } : { hits: [] }) }));
const calls = async () => (await db.query<{ n: number }>(`select count(*)::int as n from model_calls`)).rows[0].n;
const interviewed = async (answers: [string, string][] = STAGE, topic: Asked = "PARTNERS") => {
  const id = await startInterview(db, topic, NOVEMBER_2026);
  for (const [question, value] of answers) await answer(db, id, question, value);
  return id;
};

// What a case holds, in the labels of the app: who is in it, who holds what, the policies and the agreements.
async function held(id: number) {
  const [c, s] = [(await getCase(db, id))!, await getStructure(db, id)];
  const label = (party: string) => [...c.people, ...c.corporations, ...c.trusts].find((p) => String(p.id) === party)?.label ?? null;
  return {
    parties: [...c.people, ...c.corporations, ...c.trusts].map((p) => p.label),
    holdings: s.ownership.flatMap((o) => o.classes.flatMap((shares) => shares.holdings.map((h) => `${h.holder} holds ${h.percent}% of the ${shares.name} shares of ${o.corporation.label}`))),
    policies: s.policies.map((p) => ({ on: label(p.typed.insured_id), owner: label(p.typed.owner_id), amount: p.typed.face_amount })),
    agreements: s.agreements.map((a) => ({ kind: a.typed.kind, inPlace: a.typed.in_place, year: a.typed.updated_year, among: a.typed.parties.split(",").filter(Boolean).map(label) })),
  };
}
const facts = async (id: number) => (await getCase(db, id))!.facts.map((f) => ({ text: f.text, state: f.state, origin: f.origin }));
const history = async (id: number) => (await getCase(db, id))!.history.map((e) => e.what).reverse();

// A made-up template, so that there is something to analyse a case against.
const BUY_OUT = {
  id: "made-up-buy-out", title: "A made-up buy-out", topic: "buy-sell",
  trigger: "A corporation has two or more shareholders, and nothing settles who buys the shares of one who dies.",
  required_facts: [{ id: "value", fact: "What the shares are worth today", critical: true }],
  red_flags: [{ id: "no-agreement", flag: "There is no written agreement.", law: [] }],
  escalations: [{ id: "tax", role: "CPA", when: "Always before a recommendation: how the buy-out is taxed." }],
  alternatives: [{ id: "no-insurance", title: "No insurance", how: "Whoever buys pays when it happens.", addresses: "Nothing is paid now.", cash: "The whole price at the death.", facts: ["value"], reviews: [], illustration: false, law: [] }],
  forbidden: [{ id: "all-counts", statement: "All of the proceeds count.", law: ["basis"] }],
  sources: [{ id: "basis", point: "Proceeds count only above the cost basis of the policy.", passages: [{ source: "made-up-act", place: "1", words: "count only above the cost basis" }] }],
};

beforeAll(async () => {
  db = await freshDb();
  const t = parseTemplate(structuredClone(BUY_OUT));
  await db.query(`insert into scenario_templates (id, topic, body, sha256) values ($1, $2, $3, $4)`, [t.id, t.topic, JSON.stringify(t), createHash("sha256").update(JSON.stringify(t)).digest("hex")]);
});
afterAll(async () => { await db.close(); });

// The slices of a case, each on its own: who is in it, the shares, the agreement, the policies, and the
// sentences of each question among the facts.
const slices = async (id: number, topic: Asked = "PARTNERS") => {
  const [h, said] = [await held(id), (await facts(id)).map((f) => f.text)];
  return { owners: h.parties, shares: h.holdings, agreement: h.agreements, policies: h.policies, ...Object.fromEntries(QUESTIONS[topic].map((q) => [`said of ${q.id}`, said.filter((text) => isSentence(topic, q.id, text))])) };
};
const changedBy = async (id: number, topic: Asked, question: string, value: string) => {
  const before = await slices(id, topic);
  await answer(db, id, question, value);
  const after = await slices(id, topic);
  return Object.keys(before).filter((slice) => JSON.stringify(before[slice as keyof typeof before]) !== JSON.stringify(after[slice as keyof typeof after])).sort();
};
describe("starting a case from a topic", () => {
  it("makes a case of the advisor's own about that topic, titled by the topic and the day in Toronto", async () => {
    // Three in the morning by the world clock on the 16th is the evening of the 15th in Toronto.
    const id = await startInterview(db, "PARTNERS", new Date("2026-11-16T03:00:00Z"));
    expect(await getCase(db, id)).toMatchObject({ title: "Business partners, 15 Nov 2026", topic: "PARTNERS", example: false, outcome: "IN_WORK", people: [], corporations: [], facts: [] });
    expect(await history(id)).toEqual(["Case started as “Business partners, 15 Nov 2026”"]);
    expect(await answersOf(db, id)).toEqual({});
  });

  it("starts no case for a topic whose questions are not written yet", async () => {
    const before = (await db.query(`select 1 from cases`)).rows.length;
    for (const topic of ["ESTATE", "ANYTHING"] as never[]) await expect(startInterview(db, topic)).rejects.toThrow(/not built yet|one of/);
    expect((await db.query(`select 1 from cases`)).rows.length).toBe(before);
  });
});

describe("answering the questions of a case", () => {
  it("turns the answers of the stage case into the structure of the stage case", async () => {
    const stage = readCases(readFileSync(join(import.meta.dirname, "..", "evals", "cases.json"), "utf8")).find((c) => c.stage)!;
    const [old, asked] = [(await enter(db, models(), stage)).case, await interviewed()];
    const [theirs, ours] = [await held(old), await held(asked)];
    expect(ours.parties).toEqual(["Shareholder A", "Shareholder B", "OpCo"]);
    expect(ours.parties).toEqual(theirs.parties);
    expect(ours.holdings).toEqual(["Shareholder A holds 50% of the Common shares of OpCo", "Shareholder B holds 50% of the Common shares of OpCo"]);
    expect(ours.holdings).toEqual(theirs.holdings);
    expect(ours.policies).toEqual([{ on: "Shareholder A", owner: "OpCo", amount: "2000000" }, { on: "Shareholder B", owner: "OpCo", amount: "2000000" }]);
    expect(ours.policies).toEqual(theirs.policies);
    // The interview asks whether the agreement is older than two years, not for its year, and not whether the
    // company signed it too.
    expect(ours.agreements).toEqual([{ kind: "SHAREHOLDERS", inPlace: "YES", year: "", among: ["Shareholder A", "Shareholder B"] }]);
    expect(theirs.agreements).toMatchObject([{ kind: "SHAREHOLDERS", inPlace: "YES" }]);
    // The two cases are drawn alike: the same owners, company and policies, an agreement that is out of date.
    const [drawnOld, drawnAsked] = [(await casePath(db, old, WORK, { now: NOVEMBER_2026 }))!.drawing, (await casePath(db, asked, WORK, { now: NOVEMBER_2026 }))!.drawing];
    expect(drawnAsked).toEqual({ ...drawnOld, agreement: { state: "OUT_OF_DATE", is: "OLD", year: null }, price: { state: "OUT_OF_DATE", valued: "OLD" } });
  });

  it("keeps every answer as it was given, and says which question is open next", async () => {
    const id = await startInterview(db, "PARTNERS", NOVEMBER_2026);
    const next: (string | null)[] = [];
    for (const [question, value] of STAGE) next.push(await answer(db, id, question, value));
    expect(next).toEqual(["split", "agreement", "insurance", "amount", "value", null]);
    expect(await answersOf(db, id)).toEqual({ owners: "2", split: "EQUAL", agreement: "OLDER", insurance: "COMPANY", amount: "2000000", value: "EARLIER" } satisfies Answers);
  });

  it("writes what the structure has no place for as facts the client said, in fixed sentences", async () => {
    expect(await facts(await interviewed())).toEqual([
      { text: OLDER, state: "KNOWN", origin: "CLIENT_SAID" },
      { text: VALUED_EARLIER, state: "KNOWN", origin: "CLIENT_SAID" },
    ]);
  });

  // What a case with no figure for the shares takes to be so, as an assumption: the owners hold the company.
  const HELD = "Each owner holds shares of the company; no percentage is on record. The case takes the owners to hold their shares personally until that is known.";

  it("writes “not sure” as not known: an agreement nobody is sure of, and open questions with no origin", async () => {
    const id = await interviewed([["owners", NOT_SURE], ["split", NOT_SURE], ["agreement", NOT_SURE], ["insurance", NOT_SURE], ["value", NOT_SURE]]);
    expect(await answersOf(db, id)).toEqual({ owners: NOT_SURE, split: NOT_SURE, agreement: NOT_SURE, insurance: NOT_SURE, value: NOT_SURE });
    expect(await held(id)).toEqual({ parties: ["Shareholder A", "Shareholder B", "OpCo"], holdings: [], policies: [], agreements: [{ kind: "SHAREHOLDERS", inPlace: "UNKNOWN", year: "", among: ["Shareholder A", "Shareholder B"] }] });
    expect(await facts(id)).toEqual([
      { text: "How many owners the company has. The case lists two until that is known.", state: "UNKNOWN", origin: null },
      { text: "How the shares of the company are split between the owners.", state: "UNKNOWN", origin: null },
      { text: HELD, state: "ASSUMED", origin: "ADVISOR_ASSUMPTION" },
      { text: "Whether there is life insurance on the owners to pay for the shares.", state: "UNKNOWN", origin: null },
      { text: "When the shares of the company were last valued.", state: "UNKNOWN", origin: null },
    ]);
  });

  it("takes an amount typed as digits, and writes a policy the owners hold with nobody as its owner", async () => {
    const id = await interviewed([["owners", "2"], ["insurance", "OWNERS"], ["amount", "750000"]]);
    expect((await held(id)).policies).toEqual([{ on: "Shareholder A", owner: null, amount: "750000" }, { on: "Shareholder B", owner: null, amount: "750000" }]);
    expect((await casePath(db, id, WORK, { now: NOVEMBER_2026 }))!.drawing.policies).toEqual([{ on: 0, heldBy: "OWNERS", holder: null, amount: "750000" }, { on: 1, heldBy: "OWNERS", holder: null, amount: "750000" }]);
  });

  it("changes only the slice of the question that is answered again", async () => {
    const id = await interviewed();
    const [before, factsBefore, historyBefore] = [await held(id), await facts(id), await history(id)];
    await answer(db, id, "agreement", "NONE");
    const after = await held(id);
    expect(after.agreements).toEqual([{ kind: "SHAREHOLDERS", inPlace: "NO", year: "", among: ["Shareholder A", "Shareholder B"] }]);
    expect({ ...after, agreements: before.agreements }).toEqual(before);
    // The sentence on the age of the agreement goes with the agreement; the fact on the valuation stays.
    expect(factsBefore.map((f) => f.text)).toEqual([OLDER, VALUED_EARLIER]);
    expect((await facts(id)).map((f) => f.text)).toEqual([VALUED_EARLIER]);
    const added = (await history(id)).slice(historyBefore.length);
    expect(added).toHaveLength(3);
    for (const line of added) expect(line).toMatch(/agreement/i);
  });

  it.each<[string, string, string[]]>([
    ["split", "UNEQUAL", ["shares", "said of split"]],
    ["agreement", NOT_SURE, ["agreement", "said of agreement"]],
    ["insurance", "OWNERS", ["policies", "said of insurance"]],
    ["insurance", "NONE", ["policies", "said of insurance"]],
    ["amount", "500000", ["policies"]],
    ["amount", NOT_SURE, ["policies", "said of amount"]],
    ["value", "NEVER", ["said of value"]],
  ])("a new answer to “%s” (%s) changes its own slice and no other", async (question, value, own) => {
    expect(await changedBy(await interviewed(), "PARTNERS", question, value)).toEqual([...own].sort());
  });

  it("writes nothing when the same answer is given again", async () => {
    const id = await interviewed();
    const before = await history(id);
    for (const [question, value] of STAGE) await answer(db, id, question, value);
    expect(await history(id)).toEqual(before);
  });

  it("leaves alone what the advisor wrote in Details, outside the slice of the answer", async () => {
    const id = await interviewed();
    const s = await getStructure(db, id);
    const [a, b] = (await getCase(db, id))!.people;
    // In Details: who pays for the first policy, the year of the agreement, and a fact in his own words.
    await savePart(db, models(), id, "policy", { ...s.policies[0].typed, type: "TERM", payor_id: b.id }, s.policies[0].id);
    await savePart(db, models(), id, "agreement", { ...s.agreements[0].typed, updated_year: 2021 }, s.agreements[0].id);
    await addFact(db, models(), id, { text: "The two owners are brothers-in-law.", state: "KNOWN", origin: "CLIENT_SAID" });
    await answer(db, id, "value", "NEVER");
    await answer(db, id, "split", "UNEQUAL");
    const now = await getStructure(db, id);
    expect(now.policies[0].typed).toMatchObject({ type: "TERM", payor_id: String(b.id), insured_id: String(a.id), face_amount: "2000000" });
    expect(now.agreements[0].typed.updated_year).toBe("2021");
    expect((await facts(id)).map((f) => f.text)).toEqual([
      OLDER, "The two owners are brothers-in-law.", "The shares of the company have never been valued.",
      "What percent of the shares each owner holds. The client said the shares are not split equally.", HELD,
    ]);
    // The year he gave stays when the question is answered again with an agreement still in place; and the
    // drawing goes by the year on record.
    await answer(db, id, "agreement", "RECENT");
    expect((await getStructure(db, id)).agreements[0].typed).toMatchObject({ in_place: "YES", updated_year: "2021" });
    expect((await casePath(db, id, WORK, { now: NOVEMBER_2026 }))!.drawing.agreement).toEqual({ state: "OUT_OF_DATE", is: "OLD", year: 2021 });
  });

  it("keeps the shares the advisor gave in Details when the same answer is tapped again, and through every other answer", async () => {
    const id = await interviewed([["owners", "2"], ["split", "UNEQUAL"], ["agreement", "OLDER"], ["insurance", "COMPANY"], ["amount", "2000000"], ["value", "EARLIER"]]);
    const [a, b, opco] = [...(await getCase(db, id))!.people, ...(await getCase(db, id))!.corporations];
    // He learned the split after the meeting and wrote it down in Details.
    const common = await savePart(db, models(), id, "class", { corporation_id: opco.id, name: "Common" });
    await savePart(db, models(), id, "holding", { class_id: common, holder_id: a.id, percent: 60 });
    await savePart(db, models(), id, "holding", { class_id: common, holder_id: b.id, percent: 40 });
    const sixtyForty = ["Shareholder A holds 60% of the Common shares of OpCo", "Shareholder B holds 40% of the Common shares of OpCo"];
    for (const [question, value] of [["split", "UNEQUAL"], ["owners", "2"], ["agreement", "RECENT"], ["insurance", "OWNERS"], ["amount", "750000"], ["value", "RECENT"]]) await answer(db, id, question, value);
    expect((await held(id)).holdings).toEqual(sixtyForty);
    // A different answer about the split is a new statement about the shares, and replaces them.
    await answer(db, id, "split", "EQUAL");
    expect((await held(id)).holdings).toEqual(["Shareholder A holds 50% of the Common shares of OpCo", "Shareholder B holds 50% of the Common shares of OpCo"]);
  });

  it("does not bring back a sentence the advisor removed in Details when another question is answered", async () => {
    const id = await interviewed([["owners", "2"], ["split", "UNEQUAL"], ["agreement", "OLDER"]]);
    const open = "What percent of the shares each owner holds. The client said the shares are not split equally.";
    const asFact = (await getCase(db, id))!.facts.find((f) => f.text === open)!;
    // The percentages are known now, so he took the open question out.
    await removeFact(db, id, asFact.id);
    for (const [question, value] of [["insurance", "COMPANY"], ["amount", "1000000"], ["value", "NEVER"], ["agreement", "NONE"]]) await answer(db, id, question, value);
    expect((await facts(id)).map((f) => f.text)).not.toContain(open);
  });

  it("leaves the policies of the owners who stay as Details has them when the number of owners changes", async () => {
    const id = await interviewed();
    const first = (await getStructure(db, id)).policies[0];
    // The carrier's statement gave the exact amount of the first policy.
    await savePart(db, models(), id, "policy", { ...first.typed, type: "TERM", face_amount: "2,150,000" }, first.id);
    await answer(db, id, "owners", "3");
    expect((await held(id)).policies).toEqual([{ on: "Shareholder A", owner: "OpCo", amount: "2150000" }, { on: "Shareholder B", owner: "OpCo", amount: "2000000" }, { on: "Shareholder C", owner: "OpCo", amount: "2000000" }]);
    expect((await getStructure(db, id)).policies[0].typed.type).toBe("TERM");
    await answer(db, id, "owners", "2");
    expect((await held(id)).policies).toEqual([{ on: "Shareholder A", owner: "OpCo", amount: "2150000" }, { on: "Shareholder B", owner: "OpCo", amount: "2000000" }]);
  });

  it("drops the amount when the client says there is no insurance, and asks for it again when there is", async () => {
    const id = await interviewed();
    expect(await answer(db, id, "insurance", "NONE")).toBeNull();
    expect(await answersOf(db, id)).toEqual({ owners: "2", split: "EQUAL", agreement: "OLDER", insurance: "NONE", value: "EARLIER" });
    expect((await held(id)).policies).toEqual([]);
    expect((await facts(id)).map((f) => f.text)).toContain("There is no life insurance on the owners to pay for the shares.");
    expect(await answer(db, id, "insurance", "OWNERS")).toBe("amount");
    expect((await held(id)).policies).toEqual([{ on: "Shareholder A", owner: null, amount: "" }, { on: "Shareholder B", owner: null, amount: "" }]);
    expect((await facts(id)).map((f) => f.text)).not.toContain("There is no life insurance on the owners to pay for the shares.");
    expect(await answer(db, id, "amount", NOT_SURE)).toBeNull();
    expect((await facts(id)).map((f) => f.text)).toContain("The amount each owner is insured for.");
  });

  it("follows a change in the number of owners through everything that hangs on an owner", async () => {
    const id = await interviewed();
    await answer(db, id, "owners", "3");
    expect(await held(id)).toEqual({
      parties: ["Shareholder A", "Shareholder B", "Shareholder C", "OpCo"],
      holdings: ["Shareholder A holds 33.34% of the Common shares of OpCo", "Shareholder B holds 33.33% of the Common shares of OpCo", "Shareholder C holds 33.33% of the Common shares of OpCo"],
      policies: [{ on: "Shareholder A", owner: "OpCo", amount: "2000000" }, { on: "Shareholder B", owner: "OpCo", amount: "2000000" }, { on: "Shareholder C", owner: "OpCo", amount: "2000000" }],
      agreements: [{ kind: "SHAREHOLDERS", inPlace: "YES", year: "", among: ["Shareholder A", "Shareholder B", "Shareholder C"] }],
    });
    // More than three: four are listed, nobody knows the split of a number that is not sure, and the number is
    // an open question.
    await answer(db, id, "owners", "MORE");
    expect(await held(id)).toMatchObject({ parties: ["Shareholder A", "Shareholder B", "Shareholder C", "Shareholder D", "OpCo"], holdings: [] });
    expect((await facts(id)).map((f) => f.text)).toEqual(expect.arrayContaining(["How many owners the company has. The client said more than three; the case lists four.", "The owners hold equal shares of the company."]));
    // Back to two: the third and the fourth go, with what was theirs.
    await answer(db, id, "owners", "2");
    expect(await held(id)).toEqual({
      parties: ["Shareholder A", "Shareholder B", "OpCo"],
      holdings: ["Shareholder A holds 50% of the Common shares of OpCo", "Shareholder B holds 50% of the Common shares of OpCo"],
      policies: [{ on: "Shareholder A", owner: "OpCo", amount: "2000000" }, { on: "Shareholder B", owner: "OpCo", amount: "2000000" }],
      agreements: [{ kind: "SHAREHOLDERS", inPlace: "YES", year: "", among: ["Shareholder A", "Shareholder B"] }],
    });
    expect((await facts(id)).map((f) => f.text)).toEqual([OLDER, VALUED_EARLIER]);
  });

  it("refuses what is no question of the case and what is no answer to the question, and stores nothing", async () => {
    const id = await interviewed([["owners", "2"]]);
    const before = [await held(id), await answersOf(db, id), await history(id)];
    await expect(answer(db, id, "amount", "500000")).rejects.toThrow(/not asked/);
    await expect(answer(db, id, "birthday", "RECENT")).rejects.toThrow(/not asked/);
    await expect(answer(db, id, "split", "MOSTLY")).rejects.toThrow(/no answer/);
    await expect(answer(db, id, "split", "The Smith brothers hold it all")).rejects.toThrow(/no answer/);
    expect([await held(id), await answersOf(db, id), await history(id)]).toEqual(before);
    await expect(answer(db, 999_999, "owners", "2")).rejects.toThrow(/no case/);
    // A case started under a working title, the old way, is not entered by questions.
    const old = await createCase(db, models(), "Two partners, the old way");
    await expect(answer(db, old, "owners", "2")).rejects.toThrow(/not entered by questions/);
  });

  it("asks no model: neither starting a case nor any answer makes a call", async () => {
    const before = await calls();
    const id = await interviewed();
    for (const [question, value] of [["owners", "MORE"], ["split", NOT_SURE], ["agreement", "RECENT"], ["insurance", "OWNERS"], ["amount", "1250000"], ["value", "NEVER"], ["owners", "3"], ["split", "EQUAL"]]) await answer(db, id, question, value);
    expect(await calls()).toBe(before);
    // It could not: the module that stores the answers has no way to the models at all.
    expect(readFileSync(join(import.meta.dirname, "..", "src", "lib", "case-interview.ts"), "utf8")).not.toMatch(/gateway|identifying/i);
  });

  it("leaves a case that can be analysed like any other", async () => {
    const id = await interviewed();
    const analysis = await analyseCase(db, models(), id);
    expect(analysis).toBeGreaterThan(0);
  });

  it("goes into a copy of the case with the rest of it", async () => {
    const id = await interviewed();
    const copy = await copyCase(db, id);
    expect(await answersOf(db, copy)).toEqual(await answersOf(db, id));
    // The copy is answered on its own.
    await answer(db, copy, "value", "RECENT");
    expect((await answersOf(db, id)).value).toBe("EARLIER");
    expect((await facts(id)).map((f) => f.text)).toContain(VALUED_EARLIER);
  });
});

// A case about a key person: an owner the business depends on, alone or among several.
describe("answering the questions about a key person", () => {
  const K = "KEY_PERSON";
  // An owner alone who brings in the sales, with a loan the owner guaranteed and no insurance.
  const SOLE: [string, string][] = [["owners", "1"], ["dependence", "SALES"], ["debt", "GUARANTEED"], ["insurance", "NONE"], ["after", NOT_SURE]];
  // Three owners; the business depends on the client, whom the company insures for $1,500,000 against the
  // loss to the business.
  const THREE: [string, string][] = [["owners", "3"], ["split", "UNEQUAL"], ["who", "ME"], ["dependence", "SKILL"], ["debt", "OWED"], ["insurance", "COMPANY"], ["amount", "1500000"], ["purpose", "LOSS"], ["agreement", "OLDER"]];
  const reference = (id: string) => readCases(readFileSync(join(import.meta.dirname, "..", "evals", "cases.json"), "utf8")).find((c) => c.id === id)!;
  const said = async (id: number) => (await facts(id)).map((f) => f.text);

  it("starts a case of that topic, titled by the topic and the day", async () => {
    const id = await startInterview(db, K, NOVEMBER_2026);
    expect(await getCase(db, id)).toMatchObject({ title: "A key person, 15 Nov 2026", topic: K, example: false, people: [], corporations: [], facts: [] });
  });

  it("turns the answers of an owner alone into the owner and the company of the reference case, and says the rest as facts", async () => {
    const [old, asked] = [(await enter(db, models(), reference("key-person-sole-owner"))).case, await interviewed(SOLE, K)];
    const [theirs, ours] = [await held(old), await held(asked)];
    expect(ours).toEqual({ parties: ["Shareholder A", "OpCo"], holdings: ["Shareholder A holds 100% of the Common shares of OpCo"], policies: [], agreements: [] });
    expect(ours.holdings).toEqual(theirs.holdings);
    // The reference case names its lender and the owner's spouse; the interview asks for neither.
    expect(theirs.parties).toEqual(expect.arrayContaining(ours.parties));
    expect(await facts(asked)).toEqual([
      { text: "Shareholder A owns the company alone and is the key person of the business.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The key person brings in most of the sales and the clients of the business.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The company owes money to a lender, and the key person has guaranteed the debt personally. How much it owes and what the lender requires has not been asked.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "There is no life insurance on the key person.", state: "KNOWN", origin: "CLIENT_SAID" },
      // As in the reference case, nothing is settled about the business afterwards.
      { text: "What is to happen to the business if the owner dies: carried on by family or staff, sold, or wound up.", state: "UNKNOWN", origin: null },
    ]);
  });

  it("turns the answers of three owners into the owners, the agreement and the one policy of the reference case", async () => {
    const [old, asked] = [(await enter(db, models(), reference("key-person-three-owners"))).case, await interviewed(THREE, K)];
    const [theirs, ours] = [await held(old), await held(asked)];
    expect(ours.parties).toEqual(["Shareholder A", "Shareholder B", "Shareholder C", "OpCo"]);
    // The company holds the one policy, on the life of the owner the business depends on.
    expect(ours.policies).toEqual([{ on: "Shareholder A", owner: "OpCo", amount: "1500000" }]);
    expect(ours.policies).toEqual(theirs.policies);
    expect(ours.agreements).toEqual([{ kind: "SHAREHOLDERS", inPlace: "YES", year: "", among: ["Shareholder A", "Shareholder B", "Shareholder C"] }]);
    expect(theirs.agreements).toMatchObject([{ kind: "SHAREHOLDERS", inPlace: "YES", among: ours.agreements[0].among }]);
    // The split is not equal, and the interview asks for no percentages.
    expect(ours.holdings).toEqual([]);
  });

  it("keeps every answer as it was given, and says which question is open next", async () => {
    const id = await startInterview(db, K, NOVEMBER_2026);
    const next: (string | null)[] = [];
    for (const [question, value] of THREE) next.push(await answer(db, id, question, value));
    expect(next).toEqual(["split", "who", "dependence", "debt", "insurance", "amount", "purpose", "agreement", null]);
    expect(await answersOf(db, id)).toEqual({ owners: "3", split: "UNEQUAL", who: "ME", dependence: "SKILL", debt: "OWED", insurance: "COMPANY", amount: "1500000", purpose: "LOSS", agreement: "OLDER" } satisfies Answers);
  });

  it("draws the person the business depends on and what rests on that person", async () => {
    const drawn = async (answers: [string, string][]) => (await casePath(db, await interviewed(answers, K), WORK, { now: NOVEMBER_2026 }))!;
    expect((await drawn(SOLE)).drawing).toEqual({
      owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: 100 } }],
      company: "IN_PLACE", agreement: null, policies: [], insurance: "MISSING", price: null,
      key: { on: [0], who: "IN_PLACE", rests: { state: "IN_PLACE", things: ["SALES", "GUARANTEE"] } },
      money: null, others: [],
    });
    const three = await drawn(THREE);
    expect(three.drawing).toMatchObject({
      agreement: { state: "OUT_OF_DATE", is: "OLD", year: null }, price: null, insurance: "IN_PLACE",
      policies: [{ on: 0, heldBy: "COMPANY", holder: null, amount: "1500000" }],
      key: { on: [0], who: "IN_PLACE", rests: { state: "IN_PLACE", things: ["SKILL"] } },
    });
    // The company, the insurance and the key person are in place; the shares have no figures and the agreement is old.
    expect(three.tally).toEqual({ inPlace: 3, gaps: 2 });
    // Before the first answer the sheet is blank, and it has no place for an agreement or a price.
    expect((await drawn([])).drawing).toMatchObject({ owners: [], company: "NOT_ASKED", agreement: null, price: null, key: { on: [], who: "NOT_ASKED", rests: { state: "NOT_ASKED" } } });
  });

  it("moves the policy to the life of the owner who is named, and insures each when the business depends on each", async () => {
    const id = await interviewed(THREE, K);
    await answer(db, id, "who", "PARTNER");
    expect((await held(id)).policies).toEqual([{ on: "Shareholder B", owner: "OpCo", amount: "1500000" }]);
    expect(await said(id)).toContain("The business depends most on Shareholder B, who is its key person.");
    expect(await said(id)).not.toContain("The business depends most on Shareholder A, who is its key person.");
    await answer(db, id, "who", "EACH");
    expect((await held(id)).policies.map((p) => p.on).sort()).toEqual(["Shareholder A", "Shareholder B", "Shareholder C"]);
    expect((await casePath(db, id, WORK, { now: NOVEMBER_2026 }))!.drawing.key!.on).toEqual([0, 1, 2]);
    // Nobody is sure who: the case takes the client, in its policy, in its facts and on its drawing alike.
    await answer(db, id, "who", NOT_SURE);
    expect((await held(id)).policies).toEqual([{ on: "Shareholder A", owner: "OpCo", amount: "1500000" }]);
    expect(await said(id)).toContain("Which of the owners the business depends on most. The case takes Shareholder A as the key person until that is known.");
    expect((await casePath(db, id, WORK, { now: NOVEMBER_2026 }))!.drawing.key).toMatchObject({ on: [0], who: "IN_PLACE" });
  });

  it("writes a policy the key person holds with that person as its owner", async () => {
    const id = await interviewed([["owners", "2"], ["who", "PARTNER"], ["insurance", "PERSON"], ["amount", "750000"]], K);
    expect((await held(id)).policies).toEqual([{ on: "Shareholder B", owner: "Shareholder B", amount: "750000" }]);
    expect((await casePath(db, id, WORK, { now: NOVEMBER_2026 }))!.drawing.policies).toEqual([{ on: 1, heldBy: "OWNER", holder: 1, amount: "750000" }]);
    // The company took the policy over.
    await answer(db, id, "insurance", "COMPANY");
    expect((await held(id)).policies).toEqual([{ on: "Shareholder B", owner: "OpCo", amount: "750000" }]);
    await answer(db, id, "insurance", "PERSON");
    expect((await held(id)).policies).toEqual([{ on: "Shareholder B", owner: "Shareholder B", amount: "750000" }]);
  });

  it("follows the owners down to one: the partners go with what was theirs, and what is asked of several is dropped", async () => {
    const id = await interviewed(THREE, K);
    await answer(db, id, "who", "PARTNER");
    // An owner alone is asked one thing the three were not: what is to happen to the business.
    expect(await answer(db, id, "owners", "1")).toBe("after");
    expect(await answersOf(db, id)).toEqual({ owners: "1", dependence: "SKILL", debt: "OWED", insurance: "COMPANY", amount: "1500000" });
    // The policy was on the partner, who is gone: the owner who is left is the key person, and insured as the answers say.
    expect(await held(id)).toEqual({ parties: ["Shareholder A", "OpCo"], holdings: ["Shareholder A holds 100% of the Common shares of OpCo"], policies: [{ on: "Shareholder A", owner: "OpCo", amount: "1500000" }], agreements: [] });
    expect(await said(id)).toEqual([
      "The key person holds the licence or the skill the work of the business needs.",
      "The company owes money to a lender. The client said nobody has guaranteed the debt personally. How much it owes and what the lender requires has not been asked.",
      "Shareholder A owns the company alone and is the key person of the business.",
    ]);
    // And up again: the partner is asked about anew.
    expect(await answer(db, id, "owners", "2")).toBe("split");
    expect(await held(id)).toMatchObject({ parties: ["Shareholder A", "Shareholder B", "OpCo"], holdings: [], policies: [{ on: "Shareholder A", owner: "OpCo", amount: "1500000" }] });
    expect(await said(id)).not.toContain("Shareholder A owns the company alone and is the key person of the business.");
  });

  it.each<[string, string, string[]]>([
    ["split", "EQUAL", ["shares", "said of split"]],
    ["who", "PARTNER", ["policies", "said of who"]],
    ["dependence", "CREDIT", ["said of dependence"]],
    ["dependence", NOT_SURE, ["said of dependence"]],
    ["debt", "NONE", ["said of debt"]],
    ["insurance", "PERSON", ["policies"]],
    // With no policy there is no money to be meant for anything.
    ["insurance", "NONE", ["policies", "said of insurance", "said of purpose"]],
    ["purpose", "BOTH", ["said of purpose"]],
    ["amount", NOT_SURE, ["policies", "said of amount"]],
    ["agreement", "NONE", ["agreement", "said of agreement"]],
  ])("a new answer to “%s” (%s) changes its own slice and no other", async (question, value, own) => {
    expect(await changedBy(await interviewed(THREE, K), K, question, value)).toEqual([...own].sort());
  });

  it("writes nothing when the same answer is given again, and asks no model", async () => {
    const before = await calls();
    const id = await interviewed(THREE, K);
    const lines = await history(id);
    for (const [question, value] of THREE) await answer(db, id, question, value);
    expect(await history(id)).toEqual(lines);
    expect(await calls()).toBe(before);
  });

  it("refuses a question and an answer of the other topic", async () => {
    const id = await interviewed([["owners", "1"]], K);
    await expect(answer(db, id, "value", "NEVER")).rejects.toThrow(/not asked/);
    await expect(answer(db, id, "insurance", "OWNERS")).rejects.toThrow(/no answer/);
    // Among partners nobody owns alone, and nobody is asked who the business depends on.
    const partners = await interviewed([]);
    await expect(answer(db, partners, "owners", "1")).rejects.toThrow(/no answer/);
    await expect(answer(db, partners, "who", "ME")).rejects.toThrow(/not asked/);
  });

  it("leaves a case that can be analysed like any other", async () => {
    expect(await analyseCase(db, models(), await interviewed(SOLE, K))).toBeGreaterThan(0);
  });
});

// Money left in the company: the questions of the third topic, stored.
describe("answering the questions of a case about money left in the company", () => {
  const S: Asked = "SURPLUS";
  // An owner alone whose company has held $900,000 it does not need for years, invested; no debt.
  const OPERATING: [string, string][] = [["owners", "1"], ["where", "OPERATING"], ["surplus", "900000"], ["needs", "SPARE"], ["debt", "NONE"], ["invested", "INVESTED"], ["rate", "YES"], ["horizon", "LATER"], ["purpose", "RETIREMENT"]];
  const texts = async (id: number) => (await facts(id)).map((f) => f.text);
  const SPARE = (amount: string) => `The money that the business does not need comes to about ${amount}.`;

  it("turns the answers into an owner with all the shares of one company, and what the client said as facts", async () => {
    const id = await interviewed(OPERATING, S);
    expect(await held(id)).toEqual({ parties: ["Shareholder A", "OpCo"], holdings: ["Shareholder A holds 100% of the Common shares of OpCo"], policies: [], agreements: [] });
    expect(await facts(id)).toEqual([
      { text: "Shareholder A owns the company alone.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The money is held by OpCo, the corporation that carries on the business. The question is what to do with the cash it holds beyond what the business needs.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: SPARE("$900,000"), state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The corporation has held more cash than the business needs for more than one year, and the business has no use planned for it in the next few years.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The corporation has no debt: it owes nothing to anyone, pays no interest and has no loan agreement.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The money is invested: the corporation earns investment income on it. How much that income was in its last taxation year, and what it does to the business limit, is to be worked out with its accountant.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The corporation that carries on the business claims the small business deduction.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The money can stay put for more than five years: the owner does not expect to want it back sooner.", state: "KNOWN", origin: "CLIENT_SAID" },
      { text: "The owner wants the money to give income in retirement.", state: "KNOWN", origin: "CLIENT_SAID" },
    ]);
    expect(await answersOf(db, id)).toEqual(Object.fromEntries(OPERATING));
  });

  it("lists a holding company once the money sits in one, and takes it out again when it does not", async () => {
    const id = await interviewed([["owners", "1"], ["where", "OPERATING"], ["surplus", "500000"], ["needs", "SPARE"], ["debt", "OWED"]], S);
    expect((await held(id)).parties).toEqual(["Shareholder A", "OpCo"]);
    // A holding company runs no business: what a business needs and owes is no longer asked, and goes.
    expect(await answer(db, id, "where", "HOLDING")).toBe("invested");
    expect((await held(id)).parties).toEqual(["Shareholder A", "OpCo", "HoldCo"]);
    expect(await answersOf(db, id)).toEqual({ owners: "1", where: "HOLDING", surplus: "500000" });
    expect(await texts(id)).toEqual([
      "Shareholder A owns the company alone.", SPARE("$500,000"),
      "The money is held by HoldCo, a holding company that carries on no business of its own. The question is what to do with the cash or investments it holds, which no business needs. What has moved between HoldCo and the operating company so far has not been asked.",
    ]);
    // The client takes the answer back: the holding company it listed goes, and the case says what it takes
    // to be so, as an assumption of its own and no word of the client's.
    await answer(db, id, "where", NOT_SURE);
    expect((await held(id)).parties).toEqual(["Shareholder A", "OpCo"]);
    expect((await facts(id)).slice(-2)).toEqual([
      { text: "Which corporation holds the money the business does not need: the one that carries on the business, or a holding company.", state: "UNKNOWN", origin: null },
      { text: "The case is about money left in the company, the topic the client picked: a corporation of the client holds money the business may not need, and the question is what to do with it. The case takes that corporation to be OpCo, the one that carries on the business, until it is known which corporation holds the money.", state: "ASSUMED", origin: "ADVISOR_ASSUMPTION" },
    ]);
  });

  it("leaves alone a holding company the advisor listed himself, and one he gave something in Details", async () => {
    // The money sits in the company that runs the business; he added a holding company for another reason.
    const listed = await interviewed([["owners", "1"], ["where", "OPERATING"]], S);
    await addParty(db, listed, "HOLDCO");
    await answer(db, listed, "where", NOT_SURE);
    expect((await held(listed)).parties).toEqual(["Shareholder A", "OpCo", "HoldCo"]);

    const id = await interviewed([["owners", "1"], ["where", "HOLDING"]], S);
    const [c, s] = [(await getCase(db, id))!, await getStructure(db, id)];
    const holdCo = c.corporations.find((p) => p.role === "HOLDCO")!;
    // He wrote down that the holding company holds the operating company.
    const common = s.ownership.find((o) => o.corporation.label === "OpCo")!.classes[0];
    await savePart(db, models(), id, "holding", { ...common.holdings[0].typed, percent: 40 }, common.holdings[0].id);
    await savePart(db, models(), id, "holding", { class_id: common.id, holder_id: holdCo.id, percent: 60 });
    await answer(db, id, "where", "OPERATING");
    expect((await held(id)).parties).toEqual(["Shareholder A", "OpCo", "HoldCo"]);
    expect((await held(id)).holdings).toContain("HoldCo holds 60% of the Common shares of OpCo");
  });

  it("writes another amount in place of the one before, and nothing else", async () => {
    const id = await interviewed(OPERATING, S);
    const before = await texts(id);
    await answer(db, id, "surplus", "1250000");
    const now = await texts(id);
    expect(now.filter((t) => !before.includes(t))).toEqual([SPARE("$1,250,000")]);
    expect(before.filter((t) => !now.includes(t))).toEqual([SPARE("$900,000")]);
    await answer(db, id, "surplus", NOT_SURE);
    expect((await facts(id)).at(-1)).toEqual({ text: "How much money is held that the business does not need.", state: "UNKNOWN", origin: null });
    expect((await texts(id)).filter((t) => t.includes("comes to about"))).toEqual([]);
  });

  it("draws the money and the company it sits in as the answers come", async () => {
    const drawn = async (answers: [string, string][]) => (await casePath(db, await interviewed(answers, S), WORK, { now: NOVEMBER_2026 }))!;
    const whole = await drawn(OPERATING);
    expect(whole.drawing).toEqual({
      owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: 100 } }],
      company: "IN_PLACE", agreement: null, policies: [], insurance: null, price: null, key: null,
      money: { in: "OPERATING", where: "IN_PLACE", amount: "900000", sum: "IN_PLACE" },
      others: [],
    });
    // The company, the shares and the money are in place, and nothing is said to be missing.
    expect(whole.tally).toEqual({ inPlace: 3, gaps: 0 });
    // A holding company is drawn with the money, not listed beside the drawing.
    expect((await drawn([["owners", "2"], ["split", "EQUAL"], ["where", "HOLDING"]])).drawing).toMatchObject({ money: { in: "HOLDING", where: "IN_PLACE", amount: null, sum: "NOT_ASKED" }, agreement: null, price: null, others: [] });
    expect((await drawn([["owners", "1"], ["where", NOT_SURE], ["surplus", NOT_SURE]])).drawing.money).toEqual({ in: null, where: "MISSING", amount: null, sum: "MISSING" });
    // Before the first answer the sheet is blank, with the money still to be asked about.
    expect((await drawn([])).drawing).toMatchObject({ owners: [], company: "NOT_ASKED", insurance: null, money: { in: null, where: "NOT_ASKED", sum: "NOT_ASKED" } });
  });

  it("writes nothing when the same answer is given again, and asks no model", async () => {
    const before = await calls();
    const id = await interviewed(OPERATING, S);
    const lines = await history(id);
    for (const [question, value] of OPERATING) await answer(db, id, question, value);
    expect(await history(id)).toEqual(lines);
    expect(await calls()).toBe(before);
  });

  it("refuses a question of another topic, and leaves a case that can be analysed like any other", async () => {
    const id = await interviewed([["owners", "1"]], S);
    await expect(answer(db, id, "insurance", "NONE")).rejects.toThrow(/not asked/);
    await expect(answer(db, id, "purpose", "LOSS")).rejects.toThrow(/no answer/);
    expect(await analyseCase(db, models(), await interviewed(OPERATING, S))).toBeGreaterThan(0);
  });
});
