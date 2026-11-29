// A case about a key person on the path of a case: the problems its review raises in plain words, the options
// with the path of their money, and who does what next. The templates are those of this repo, loaded as they
// load; the reading model is a stand-in that reads a case as test/reader.ts scripts it. The two cases are the
// reference cases of the topic (evals/cases.json): three owners entered the old way, and an owner alone
// entered by the interview.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { fact, flag, library, rule, template, type Reading } from "./reader";
import { answer, startInterview } from "@/lib/case-interview";
import { casePath, review, type CasePath } from "@/lib/case-path";
import { addFact } from "@/lib/cases";
import { enter, readCases } from "@/lib/reference-cases";
import type { Template } from "@/lib/scenarios";
import type { View } from "@/lib/shell";
import { getStructure, savePart } from "@/lib/structure";

const WORK: View = { lang: "en", presenting: false };
const RUSSIAN: View = { lang: "ru", presenting: true };
const [KEY, SOLE, RED] = ["key-person-key-shareholder", "key-person-sole-owner", "buy-sell-corporate-redemption"].map(template);
const A = "Shareholder A";
const stated = (t: Template, ids: string[], gives: "ALL" | "PART" = "ALL") => ids.map((id): Reading["facts"][number] => [fact(t, id), [A], gives]);
const sends = (t: Template, ids: string[]) => ids.map((id): Reading["rules"][number] => [rule(t, id), [A], []]);
const without = (t: Template, missing: string[]) => t.required_facts.map((f) => f.id).filter((id) => !missing.includes(id));
// The facts of a template that another does not word alike: a fact two templates word alike is one fact to a reader.
const itsOwn = (t: Template, other: Template) => t.required_facts.filter((f) => !other.required_facts.some((o) => o.fact === f.fact)).map((f) => f.id);

// Three owners, a buy-back and a policy for the business, read as the file expects: the loss and the reserves
// are not in the case, nor what the shares are worth and what the articles say. A careful reader also sees
// that the policy is assigned to the lender and that the agreement does not mention it.
const THREE: Reading = {
  issues: [[KEY.title, [A]], [RED.title, [A]]],
  flags: [[flag(KEY, "policy-assigned-to-lender"), [A]], [flag(KEY, "agreement-silent"), [A]]],
  facts: [...stated(KEY, without(KEY, ["loss", "reserves"])), ...stated(RED, itsOwn(RED, KEY).filter((id) => !["value", "incorporation", "shares"].includes(id)))],
  rules: [...sends(KEY, ["agreement", "loss-and-tax", "lender"]), ...sends(RED, ["tax-of-the-buy-back"])],
};
// The reference case of an owner alone, read as its file expects: the loss, what happens to the business, the
// policies and the reserves are not in the case, and it goes to four specialists.
const SOLE_AS_EXPECTED: Reading = {
  issues: [[SOLE.title, [A]]],
  flags: [[flag(SOLE, "lender-requires-insurance"), [A]], [flag(SOLE, "debt-guaranteed"), [A]], [flag(SOLE, "only-director"), [A]]],
  facts: stated(SOLE, without(SOLE, ["loss", "after-the-death", "insurance", "reserves"])),
  rules: sends(SOLE, ["underwriting", "loss-and-tax", "who-acts", "lender"]),
};
// An owner alone who brings in the sales and has guaranteed the loan: what the answers give a reader, as the
// reading model read them on 2026-11-16 (evals/results/2026-11-16-key-person-interview.txt).
const ALONE: Reading = {
  issues: [[SOLE.title, [A]]],
  flags: [[flag(SOLE, "debt-guaranteed"), [A]]],
  facts: [...stated(SOLE, ["ownership", "dependence", "insurance"]), ...stated(SOLE, ["debt"], "PART")],
  rules: sends(SOLE, ["underwriting", "loss-and-tax", "lender"]),
};

let db: PGlite;
let lib: Awaited<ReturnType<typeof library>>;
const reference = (id: string) => readCases(readFileSync(join(import.meta.dirname, "..", "evals", "cases.json"), "utf8")).find((c) => c.id === id)!;
async function threeOwners(read = THREE) {
  const id = (await enter(db, lib.models(), reference("key-person-three-owners"))).case;
  await review(db, lib.models(read), id);
  return id;
}
// An owner alone who brings in the sales, asked the questions of the topic; nothing is settled about the
// business afterwards. `about`: the answers about the debt and the insurance.
async function ownerAlone(about: [string, string][] = [["debt", "GUARANTEED"], ["insurance", "NONE"]]) {
  const id = await startInterview(db, "KEY_PERSON");
  for (const [question, value] of [["owners", "1"], ["dependence", "SALES"], ...about, ["after", "NOT_SURE"]]) await answer(db, id, question, value);
  await review(db, lib.models(ALONE), id);
  return id;
}
const path = async (id: number, view = WORK) => (await casePath(db, id, view))!;
const aboutKeyPerson = (p: CasePath) => p.options!.find((x) => x.topic === "key-person")!;

beforeAll(async () => {
  lib = await library();
  db = lib.db;
  // The rule the credit to the capital dividend account is worked out under, as the loader would put it.
  await db.query(`insert into rule_versions (rule, version, figures, effective_from, status) values ('federal-cda-life-insurance-proceeds', 'from-2016', '{}'::jsonb, '2016-03-22', 'ENACTED')`);
}, 120_000);
afterAll(async () => { await db.close(); });

describe("the reference case of three owners on the path of a case", () => {
  it("raises its problems in plain words, in the order of the templates, those of the buy-back among them", async () => {
    const { review: found, reach } = await path(await threeOwners());
    expect(reach).toBe(4);
    expect(found!.problems.map((p) => [p.id, p.title])).toEqual([
      ["agreement-silent", "The agreement says nothing of the insurance on the key person"],
      ["price-not-checked", "The price of the shares has not been checked"],
      ["loss-has-no-figure", "Nobody has put a figure on what the business would lose"],
      ["company-can-pay", "Nobody has checked that the company can pay"],
      ["reserves-not-known", "What the company has set aside is not known"],
      ["money-in-the-company", "What is left of the insurance money, and for whom, is not worked out"],
      // The two topics word the flag about the lender alike, and each has its own card for it: what the
      // pledge leaves the business, and what it leaves for buying the shares.
      ["policy-pledged", "A policy is pledged to a lender"],
    ]);
    // No card is an issue under the English title of its template: both templates have their plain words.
    expect(found!.problems.every((p) => p.text !== null)).toBe(true);
    expect(found!.counters).toMatchObject({ problems: 7, specialists: 2 });
  });

  it("asks, inside a problem, the open question behind it, and says who can answer", async () => {
    const { review: found } = await path(await threeOwners());
    const loss = found!.problems.find((p) => p.id === "loss-has-no-figure")!;
    expect(loss.picture).toEqual({ kind: "questions", open: ["What would the business lose if the key person died: how much profit, for how long, and what would it cost to find and pay someone for the work?"] });
    expect(loss.who).toEqual(["Your accountant"]);
    expect(found!.problems.find((p) => p.id === "money-in-the-company")!.who).toEqual(["Your accountant", "Your lawyer"]);
  });

  it("puts the calculator its template names inside the problem about the insurance money, with what the case still lacks", async () => {
    const id = await threeOwners();
    const money = async () => (await path(id)).review!.problems.find((p) => p.id === "money-in-the-company")!;
    // The policy of the company pays $1,500,000; nobody gave its cost basis or a day of death to plan for.
    expect(await money()).toMatchObject({ picture: { kind: "split", whole: "1500000.00" }, calculation: { worked: null, lacking: ["DEATH", "COST_BASIS"] } });
    // With both in the case, the next review works the figure out: $1,500,000 less the $12,000 of cost basis.
    const policy = (await getStructure(db, id)).policies[0];
    await savePart(db, lib.models(), id, "policy", { ...policy.typed, acb: "12,000", statement_date: "2026-09-30" }, policy.id);
    await addFact(db, lib.models(), id, { text: "Death of Shareholder A assumed on 2027-06-30, for planning.", state: "ASSUMED", origin: "ADVISOR_ASSUMPTION", gives: "DEATH" });
    await review(db, lib.models(THREE), id);
    expect((await money()).calculation).toEqual({ worked: { calculator: "cda-life-insurance-proceeds", on: "YOU", proceeds: "1500000.00", added: "1488000.00", notAdded: "12000.00", statement: "2026-09-30" }, lacking: [] });
  });

  it("compares the five ways of the topic, No insurance first, and marks the company’s policy as the plan of today", async () => {
    const { topic, options } = aboutKeyPerson(await path(await threeOwners()));
    expect(topic).toBe("key-person");
    expect(options.map((o) => [o.id, o.name, o.today])).toEqual([
      ["no-insurance", "No insurance", false],
      ["key-person-insurance", "The company insures the key person", true],
      ["debt-cover", "Insurance for the debt only", false],
      ["reserve", "A reserve in the company", false],
      ["succession", "A successor is trained", false],
    ]);
    for (const o of options) {
      expect([o.name, o.text, ...Object.values(o.rows!)].every((said) => typeof said === "string" && said.trim().length > 0), o.id).toBe(true);
      expect(o.path.length, o.id).toBeGreaterThan(0);
    }
  });

  it("draws the path of each way from the case: the insurance on the key person where it moves, and no figure for a loss or a debt nobody has put one on", async () => {
    const { options } = aboutKeyPerson(await path(await threeOwners()));
    const of = (id: string) => options.find((o) => o.id === id)!;
    // The one policy is on the key person: the owners who are not insured do not make the figure "nothing or".
    expect(of("key-person-insurance")).toMatchObject({ path: [{ from: "insurer", to: "company", moves: "insurance", amounts: ["1500000"] }], ready: ["1500000"], illustration: true });
    expect(of("debt-cover")).toMatchObject({ path: [{ from: "insurer", to: "bank", moves: "debt", amounts: [] }], ready: [] });
    expect(of("reserve")).toMatchObject({ path: [{ from: "reserve", to: "company", moves: "loss", amounts: [] }], ready: [], illustration: false });
    // A successor puts no money in the company on the day: what is lost has to be found, as with no insurance.
    expect(of("succession")).toMatchObject({ path: [{ from: "lender", to: "company", moves: "loss", amounts: [] }], ready: ["0"] });
    expect(of("no-insurance")).toMatchObject({ path: [{ from: "lender", to: "company", moves: "loss", amounts: [] }], ready: ["0"] });
    expect(of("no-insurance").rows).toEqual({ funds: "Savings, a loan or a sale", pays: "Nobody. Nothing is paid now", waits: "The business waits. It depends on what it can find" });
  });

  it("leaves the comparison of the buy-back in the same case as it is among partners", async () => {
    const buyBack = (await path(await threeOwners())).options!.find((x) => x.topic === "buy-sell")!;
    // One owner of three is insured: the money for the shares of either of the others is nothing.
    expect(buyBack.options.find((o) => o.id === "corporate-redemption")!.ready).toEqual(["0", "1500000"]);
  });

  it("says who does what next in plain words: what the client brings, and each specialist with what to ask", async () => {
    const { next } = await path(await threeOwners());
    expect(next!.brings.every((b) => b.plain)).toBe(true);
    expect(next!.brings.map((b) => b.question)).toEqual(expect.arrayContaining([
      "What would the business lose if the key person died: how much profit, for how long, and what would it cost to find and pay someone for the work?",
      "How much does the company hold in cash and investments that it could use, and how much could it set aside each year?",
    ]));
    expect(next!.asks).toEqual([
      { role: "CPA", who: "Your accountant", recorded: null, ask: [
        "Put a figure on what the business would lose, and work out what the insurance money does in the company’s accounts and how money could leave the company afterwards.",
        "Work out how the buy-back is taxed for the family, and what the company’s accounts allow.",
      ] },
      { role: "CORPORATE_LAWYER", who: "Your lawyer", recorded: null, ask: [
        "Write into the agreement between the owners what the insurance on the key person is for, and whether the money counts in the price of the shares.",
        "Read the loan papers: what the lender requires on the key person’s life, and what a personal guarantee means.",
      ] },
    ]);
    // An insured way is compared, so the insurer is asked for an illustration.
    expect(next!.does).toEqual(["PAGE", "ILLUSTRATION", "REVIEWS", "RECOMMEND"]);
  });

  it("says the same in Russian, with no word left empty", async () => {
    const [en, ru] = await threeOwners().then((id) => Promise.all([path(id), path(id, RUSSIAN)]));
    expect(ru.review!.problems.map((p) => p.id)).toEqual(en.review!.problems.map((p) => p.id));
    expect(ru.review!.problems[0]).toMatchObject({ title: "В соглашении ничего нет о страховании ключевого человека", who: ["Ваш юрист"] });
    expect(aboutKeyPerson(ru).options.map((o) => o.name)).toEqual(["Без страховки", "Компания страхует ключевого человека", "Страховка только под долг", "Резерв в компании", "Готовят преемника"]);
    const words = [
      ...ru.review!.problems.flatMap((p) => [p.title, p.text, ...p.who, ...(p.picture.kind === "questions" ? p.picture.open : [])]),
      ...aboutKeyPerson(ru).options.flatMap((o) => [o.name, o.text, ...Object.values(o.rows!)]),
      ...ru.next!.brings.map((b) => b.question), ...ru.next!.asks.flatMap((a) => [a.who, ...a.ask]),
    ];
    for (const said of words) expect(said, String(said)).toMatch(/[а-яё]/i);
    // A client is looking: no cost is given.
    expect(ru.cost).toBeNull();
  });
});

describe("the reference case of an owner alone on the path of a case", () => {
  const ownerOfReference = async () => {
    const id = (await enter(db, lib.models(), reference("key-person-sole-owner"))).case;
    await review(db, lib.models(SOLE_AS_EXPECTED), id);
    return id;
  };

  it("goes through the four steps: its drawing, its problems in plain words, the five ways and what next", async () => {
    const p = await path(await ownerOfReference());
    expect(p.reach).toBe(4);
    // Entered the old way, the case says in words, not in its structure, who the business depends on: the
    // drawing shows the owner, the company and no insurance, and lists the lender and the spouse beside it.
    expect(p.drawing).toMatchObject({ owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: 100 } }], insurance: "MISSING", key: null, money: null, others: [{ role: "SPOUSE", n: null }, { role: "LENDER", n: null }] });
    expect(p.review!.problems.map((problem) => [problem.id, problem.title])).toEqual([
      ["loss-has-no-figure", "Nobody has put a figure on what the business would lose"],
      ["debt-rests-on-the-person", "The company’s debt is tied to the key person"],
      ["after-not-decided", "Nothing says what happens to the business when the owner is gone"],
      ["nobody-else-can-act", "Nobody else can sign or decide for the company"],
      ["policy-details-missing", "The policies are not fully on record"],
      ["reserves-not-known", "What the company has set aside is not known"],
    ]);
    // The four critical facts the file expects to be missing are the four open questions.
    expect(p.review!.counters).toEqual({ problems: 6, questions: 4, specialists: 3 });
    const compared = aboutKeyPerson(p);
    expect(compared.options.map((o) => [o.id, o.today])).toEqual([["no-insurance", true], ["key-person-insurance", false], ["debt-cover", false], ["reserve", false], ["succession", false]]);
    expect(p.next!.brings.map((b) => b.plain)).toEqual([true, true, true, true]);
    expect(p.next!.asks.map((a) => [a.who, a.ask.length])).toEqual([["Your accountant", 1], ["Your lawyer", 2], ["An insurance specialist", 1]]);
  });

  it("says what happens to the business in a card of its own once the client has said it would close", async () => {
    const id = (await enter(db, lib.models(), reference("key-person-sole-owner"))).case;
    // What happens afterwards is in the case now, and it is that the business ends.
    await review(db, lib.models({ ...SOLE_AS_EXPECTED, flags: [[flag(SOLE, "business-ends-with-the-owner"), [A]]], facts: stated(SOLE, without(SOLE, ["loss", "insurance", "reserves"])) }), id);
    const ids = (await path(id)).review!.problems.map((problem) => problem.id);
    expect(ids).toContain("business-ends-with-the-owner");
    // The card that says nobody knows what happens does not stand beside it.
    expect(ids).not.toContain("after-not-decided");
  });
});

describe("an owner alone, entered by the interview, on the path of a case", () => {
  it("goes through the four steps: the drawing with the key person, the problems, the options and what next", async () => {
    const p = await path(await ownerAlone());
    expect(p).toMatchObject({ topic: "KEY_PERSON", reach: 4, interview: { question: null } });
    expect(p.drawing.key).toEqual({ on: [0], who: "IN_PLACE", rests: { state: "IN_PLACE", things: ["SALES", "GUARANTEE"] } });
    expect(p.review!.problems.map((problem) => problem.id)).toEqual(["loss-has-no-figure", "debt-not-on-record", "debt-rests-on-the-person", "after-not-decided", "reserves-not-known"]);
    // The loss, what the company owes, what happens afterwards and the reserves are still to be brought.
    expect(p.review!.counters).toEqual({ problems: 5, questions: 4, specialists: 3 });
    expect(p.next!.brings).toHaveLength(4);
    expect(p.next!.asks.map((a) => [a.role, a.who])).toEqual([["CPA", "Your accountant"], ["CORPORATE_LAWYER", "Your lawyer"], ["MGA_SPECIALIST", "An insurance specialist"]]);
  });

  it("marks No insurance as the plan of today when the client said there is none, and nothing when the client is not sure", async () => {
    const today = async (id: number) => aboutKeyPerson(await path(id)).options.filter((o) => o.today).map((o) => o.id);
    expect(await today(await ownerAlone())).toEqual(["no-insurance"]);
    expect(await today(await ownerAlone([["debt", "NONE"], ["insurance", "NOT_SURE"]]))).toEqual([]);
    expect(await today(await ownerAlone([["debt", "NONE"], ["insurance", "COMPANY"], ["amount", "1000000"]]))).toEqual(["key-person-insurance"]);
    // A policy the key person holds personally is none of the ways compared.
    expect(await today(await ownerAlone([["debt", "NONE"], ["insurance", "PERSON"], ["amount", "1000000"]]))).toEqual([]);
  });

  it("puts the problems and the comparison of its own topic first when the review raises another topic too", async () => {
    // Three owners with an agreement and a policy of the company: a reader names the buy-back first here.
    const id = await startInterview(db, "KEY_PERSON");
    for (const [question, value] of [["owners", "3"], ["split", "UNEQUAL"], ["who", "ME"], ["dependence", "SKILL"], ["debt", "OWED"], ["insurance", "COMPANY"], ["amount", "1500000"], ["purpose", "LOSS"], ["agreement", "OLDER"]]) await answer(db, id, question, value);
    await review(db, lib.models({ issues: [[RED.title, [A]], [KEY.title, [A]]], flags: [], facts: stated(KEY, ["dependence"]), rules: [] }), id);
    const p = await path(id);
    expect(p.options!.map((x) => x.topic)).toEqual(["key-person", "buy-sell"]);
    expect(p.review!.problems.map((problem) => problem.id)).toEqual([
      // What the templates about a key person raise, in their order; three of them the buy-back raises as well.
      "agreement-not-read", "shares-split-unknown", "loss-has-no-figure", "one-policy-two-jobs", "debt-not-on-record", "policy-details-missing", "reserves-not-known",
      // And what only the buy-back raises.
      "price-not-checked", "company-can-pay",
    ]);
    // A case entered the old way is about no topic: its problems stand in the order of the templates alone.
    const old = (await path(await threeOwners())).review!.problems.map((problem) => problem.id);
    expect(old.indexOf("price-not-checked")).toBeLessThan(old.indexOf("loss-has-no-figure"));
  });

  it("is not reviewed before the last question has its answer", async () => {
    const id = await startInterview(db, "KEY_PERSON");
    await answer(db, id, "owners", "2");
    await expect(review(db, lib.models(ALONE), id)).rejects.toThrow(/not all answered/);
    expect(await path(id)).toMatchObject({ reach: 1, review: null, options: null, next: null, interview: { question: { id: "split" }, n: 2, left: 5 } });
  });
});
