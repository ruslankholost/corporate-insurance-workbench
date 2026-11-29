// A case about money left in the company on the path of a case: the problems its review raises in plain
// words, the figure of the business limit inside one of them, the ways to deal with the money with the path
// each gives it, and who does what next. The templates and the rules of the calculator are those of this
// repo, loaded as they load; the reading model is a stand-in that reads a case as test/reader.ts scripts it.
// The cases are the two reference cases of the topic (evals/cases.json), entered the old way, and an owner
// alone entered by the interview.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { ruleFiles } from "../scripts/load-rules";
import { REPO, collect } from "./library";
import { fact, flag, library, rule, template, type Reading } from "./reader";
import { answer, startInterview } from "@/lib/case-interview";
import { casePath, review, type CasePath } from "@/lib/case-path";
import { enter, readCases } from "@/lib/reference-cases";
import { loadRules } from "@/lib/rules";
import type { Template } from "@/lib/scenarios";
import type { View } from "@/lib/shell";

const WORK: View = { lang: "en", presenting: false };
const RUSSIAN: View = { lang: "ru", presenting: true };
const [OPERATING, HOLDING, PASSIVE, REFUND] = ["corporate-surplus-operating-company", "corporate-surplus-holding-company", "corporate-surplus-passive-income", "corporate-surplus-refundable-tax"].map(template);
const A = "Shareholder A";
const stated = (t: Template, ids: string[], gives: "ALL" | "PART" = "ALL") => ids.map((id): Reading["facts"][number] => [fact(t, id), [A], gives]);
const sends = (t: Template, ids: string[]) => ids.map((id): Reading["rules"][number] => [rule(t, id), [A], []]);
const without = (t: Template, missing: string[]) => t.required_facts.map((f) => f.id).filter((id) => !missing.includes(id));
// The facts of a template that another does not word alike: a fact two templates word alike is one fact to a reader.
const itsOwn = (t: Template, other: Template) => t.required_facts.filter((f) => !other.required_facts.some((o) => o.fact === f.fact)).map((f) => f.id);

// The reference case of an operating company, read as its file expects: how long the money can stay and what
// it is for are not in the case, nor the corporations associated with it. A careful reader also sees that a
// policy is looked at only as a place for the money, and that the company earns investment income while it
// claims the small business deduction.
const OPERATING_AS_EXPECTED: Reading = {
  issues: [[OPERATING.title, [A]], [PASSIVE.title, [A]]],
  flags: [[flag(OPERATING, "no-need-at-death"), [A]], [flag(OPERATING, "earns-investment-income"), [A]]],
  facts: stated(OPERATING, without(OPERATING, ["horizon", "purpose", "associated"])),
  rules: [...sends(OPERATING, ["tax"]), ...sends(PASSIVE, ["investment-income-figure", "tax"])],
};
// The reference case of a holding company, read as its file expects: the time the money can stay, what it is
// for, the investment income and the associated corporations are not in the case, nor the dividends planned
// and the balances of two accounts. The owner counts on the whole refund from one dividend.
const HOLDING_AS_EXPECTED: Reading = {
  issues: [[HOLDING.title, [A]], [REFUND.title, [A]]],
  flags: [[flag(REFUND, "counts-on-the-whole-refund"), [A]]],
  facts: [...stated(HOLDING, without(HOLDING, ["horizon", "purpose", "investment-income", "associated"])), ...stated(REFUND, itsOwn(REFUND, HOLDING).filter((id) => !["dividends", "dividend-accounts"].includes(id)))],
  rules: [...sends(HOLDING, ["tax"]), ...sends(REFUND, ["dividend-plan"])],
};
// An owner alone with $900,000 that has been spare for years, invested, in a company that claims the small
// business deduction: what the answers give a reader, as the reading model read them on 2026-11-16
// (evals/results/2026-11-16-surplus-interview.txt). The amount is there and the number of years is not.
const ANSWERS: [string, string][] = [["owners", "1"], ["where", "OPERATING"], ["surplus", "900000"], ["needs", "SPARE"], ["debt", "NONE"], ["invested", "INVESTED"], ["rate", "YES"], ["horizon", "LATER"], ["purpose", "RETIREMENT"]];
const AS_ANSWERED: Reading = {
  issues: [[OPERATING.title, [A]], [PASSIVE.title, [A]]],
  flags: [[flag(OPERATING, "earns-investment-income"), [A]]],
  facts: [...stated(OPERATING, ["business-needs", "horizon", "purpose", "ownership", "debt"]), ...stated(OPERATING, ["surplus"], "PART")],
  rules: [...sends(OPERATING, ["tax"]), ...sends(PASSIVE, ["investment-income-figure", "tax"])],
};

let db: PGlite;
let lib: Awaited<ReturnType<typeof library>>;
const reference = (id: string) => readCases(readFileSync(join(import.meta.dirname, "..", "evals", "cases.json"), "utf8")).find((c) => c.id === id)!;
async function entered(id: string, read: Reading) {
  const made = (await enter(db, lib.models(), reference(id))).case;
  await review(db, lib.models(read), made);
  return made;
}
const operatingCompany = () => entered("surplus-operating-company", OPERATING_AS_EXPECTED);
const holdingCompany = () => entered("surplus-holding-company", HOLDING_AS_EXPECTED);
async function interviewed(answers = ANSWERS, read = AS_ANSWERED) {
  const id = await startInterview(db, "SURPLUS");
  for (const [question, value] of answers) await answer(db, id, question, value);
  await review(db, lib.models(read), id);
  return id;
}
const path = async (id: number, view = WORK) => (await casePath(db, id, view))!;
const ways = (p: CasePath) => p.options!.find((x) => x.topic === "corporate-surplus")!;
const limit = (p: CasePath) => p.review!.problems.find((x) => x.id === "investment-income-to-measure")!;

beforeAll(async () => {
  lib = await library();
  db = lib.db;
  // The rules the business limit is worked out under, from the files of this repo, with the sources they quote.
  const rules = ruleFiles(REPO);
  const have = new Set((await db.query<{ id: string }>(`select id from sources`)).rows.map((r) => r.id));
  const quoted = new Set(rules.flatMap((f) => [...JSON.stringify(f.raw).matchAll(/"source":\s*"([^"]+)"/g)].map((m) => m[1])));
  await collect(db, ...[...quoted].filter((id) => !have.has(id)));
  await loadRules(db, rules);
}, 240_000);
afterAll(async () => { await db.close(); });

describe("the reference case of an operating company on the path of a case", () => {
  it("raises its problems in plain words, in the order of the templates", async () => {
    const { review: found, reach } = await path(await operatingCompany());
    expect(reach).toBe(4);
    expect(found!.problems.map((p) => [p.id, p.title])).toEqual([
      ["time-frame-open", "How long the money can stay has to be pinned down"],
      ["purpose-open", "What the money is for in the end is not said"],
      ["investment-income-to-measure", "What the money earns has to be checked against a limit"],
      ["policy-only-to-park-money", "A policy is looked at only as a place to put the money"],
    ]);
    // No card is an issue under the English title of its template: both templates have their plain words.
    expect(found!.problems.every((p) => p.text !== null)).toBe(true);
    expect(found!.counters).toEqual({ problems: 4, questions: 3, specialists: 1 });
  });

  it("puts the figure of the business limit inside the problem about what the money earns", async () => {
    // The case gives the year and the income: $90,000 of investment income for the year that ended in 2025
    // is $40,000 above the $50,000 the rule allows, and every dollar above it takes five off the limit of
    // $500,000 for the year that ends on 31 December 2026.
    const card = limit(await path(await operatingCompany()));
    expect(card.calculation).toEqual({ worked: { calculator: "federal-business-limit", before: "500000.00", left: "300000.00", lost: "200000.00", income: "90000.00", yearEnd: "2026-12-31" }, lacking: [] });
    // The questions the case leaves open stand in the same card: the figure takes the income of no other
    // company and the whole limit of the year, and says so one tap deeper.
    expect(card.picture).toEqual({ kind: "questions", open: [
      "Which other companies are linked to this one through you or your family, and what was the investment income of each for its last year?",
      "How is the business limit shared among the linked companies, and how much of it is assigned to this one?",
    ] });
    expect(card.who).toEqual(["Your accountant"]);
  });

  it("compares the seven ways to deal with the money, No insurance first and the plan of today, and waits for no day", async () => {
    const { topic, options } = ways(await path(await operatingCompany()));
    expect(topic).toBe("corporate-surplus");
    expect(options.map((o) => [o.id, o.name, o.today])).toEqual([
      ["no-insurance", "No insurance, nothing changes", true],
      ["corporate-investing", "The company invests the money", false],
      ["segregated-funds", "An investment contract with an insurer", false],
      ["corporate-owned-policy", "A permanent policy the company owns", false],
      ["debt-repayment", "The company pays down its debt", false],
      ["pay-out", "The money is paid out to the owners", false],
      ["holding-company", "The money moves up to a holding company", false],
    ]);
    for (const o of options) {
      expect([o.name, o.text, ...Object.values(o.rows!)].every((said) => typeof said === "string" && said.trim().length > 0), o.id).toBe(true);
      // The money is there already: nothing is "ready on the day".
      expect(o.ready, o.id).toBeNull();
    }
    expect(options.filter((o) => o.illustration).map((o) => o.id)).toEqual(["corporate-owned-policy"]);
    // A case entered the old way holds no figure for the money: its path shows none.
    expect(options[0].path).toEqual([{ from: "company", to: "reserve", moves: "surplus", amounts: [] }]);
  });

  it("says who does what next in plain words", async () => {
    const { next } = await path(await operatingCompany());
    expect(next!.brings.every((b) => b.plain)).toBe(true);
    expect(next!.brings.map((b) => b.question)).toEqual(expect.arrayContaining([
      "How long can the money stay put: when might you want it back, and for what?",
      "What do you want the money to do in the end: income for you later, something for the family, a sale of the business, or a cushion for the business?",
    ]));
    expect(next!.asks).toEqual([
      { role: "CPA", who: "Your accountant", recorded: null, ask: [
        "Work out what the company’s investments earn and what that does for the company, what stands in its accounts, and how the money could leave the company in the end.",
        "Give the investment income of your company and of every company linked to it, for the right years, and say how the limit is shared among them.",
      ] },
    ]);
  });

  it("says the same in Russian, with no word left empty", async () => {
    const [en, ru] = await operatingCompany().then((id) => Promise.all([path(id), path(id, RUSSIAN)]));
    expect(ru.review!.problems.map((p) => p.id)).toEqual(en.review!.problems.map((p) => p.id));
    expect(limit(ru)).toMatchObject({ title: "То, что зарабатывают деньги, нужно сверить с лимитом", who: ["Ваш бухгалтер"], calculation: limit(en).calculation });
    expect(ways(ru).options.map((o) => o.name)).toEqual(["Без страховки, всё как есть", "Компания вкладывает деньги сама", "Вложение через страховую", "Постоянный полис, которым владеет компания", "Компания гасит долг", "Деньги выплачивают владельцам", "Деньги уходят в холдинговую компанию"]);
    const words = [
      ...ru.review!.problems.flatMap((p) => [p.title, p.text, ...p.who, ...(p.picture.kind === "questions" ? p.picture.open : [])]),
      ...ways(ru).options.flatMap((o) => [o.name, o.text, ...Object.values(o.rows!)]),
      ...ru.next!.brings.map((b) => b.question), ...ru.next!.asks.flatMap((a) => [a.who, ...a.ask]),
    ];
    for (const said of words) expect(said, String(said)).toMatch(/[а-яё]/i);
    expect(ru.cost).toBeNull();
  });
});

describe("the reference case of a holding company on the path of a case", () => {
  it("raises the problems of the money in a holding company and of paying it out, and says what the figure of the limit still lacks", async () => {
    const p = await path(await holdingCompany());
    // The dividends are not planned in full, and what is planned counts on the whole refund: a card each.
    expect(p.review!.problems.map((x) => x.id)).toEqual(["time-frame-open", "purpose-open", "investment-income-to-measure", "balances-not-on-record", "payout-not-planned", "payout-counts-on-unchecked"]);
    expect(p.review!.problems.every((x) => x.text !== null)).toBe(true);
    // The case gives neither the investment income nor the last day of the year: nothing is worked out.
    expect(limit(p).calculation).toEqual({ worked: null, lacking: ["TAXATION_YEAR_END", "INVESTMENT_INCOME"] });
    // A holding company has no debt to pay down and no holding company to move the money up to.
    expect(ways(p).options.map((o) => o.id)).toEqual(["no-insurance", "corporate-investing", "segregated-funds", "corporate-owned-policy", "pay-out"]);
  });
});

describe("a case about money left in the company entered by the interview, on the path of a case", () => {
  it("raises what the answers leave open, and nothing the client settled", async () => {
    const p = await path(await interviewed());
    expect(p.review!.problems.map((x) => x.id)).toEqual(["spare-money-unconfirmed", "investment-income-to-measure"]);
    // The interview asks for no figure of the accountant's: the card says what the calculator lacks.
    expect(limit(p).calculation).toEqual({ worked: null, lacking: ["TAXATION_YEAR_END", "INVESTMENT_INCOME"] });
  });

  it("moves the money the client named along the path of each way, and calls none of them the plan of today: nobody asked about insurance", async () => {
    const { options } = ways(await path(await interviewed()));
    const of = (id: string) => options.find((o) => o.id === id)!;
    expect(options.filter((o) => o.today)).toEqual([]);
    expect(of("no-insurance")).toMatchObject({ ready: null, path: [{ from: "company", to: "reserve", moves: "surplus", amounts: ["900000"] }] });
    expect(of("pay-out").path).toEqual([{ from: "company", to: "shareholders", moves: "surplus", amounts: ["900000"] }]);
    expect(of("holding-company").path).toEqual([{ from: "company", to: "holding", moves: "surplus", amounts: ["900000"] }]);
    // No case holds a premium, what a policy would pay, or what the company owes.
    expect(of("corporate-owned-policy")).toMatchObject({ path: [{ from: "company", to: "insurer", moves: "premiums", amounts: [] }, { from: "insurer", to: "company", moves: "insurance", amounts: [] }] });
    expect(of("debt-repayment").path).toEqual([{ from: "company", to: "bank", moves: "debt", amounts: [] }]);
    expect(of("no-insurance").rows).toEqual({ funds: "In the company, as today", pays: "Nothing", waits: "At once" });
  });

  it("draws the company with the money in it, and counts nothing as missing", async () => {
    const p = await path(await interviewed());
    expect(p.drawing.money).toEqual({ in: "OPERATING", where: "IN_PLACE", amount: "900000", sum: "IN_PLACE" });
    expect(p.tally).toEqual({ inPlace: 3, gaps: 0 });
  });
});
