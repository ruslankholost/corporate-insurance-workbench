// The second step of a case, What is not right: the problems the review of the case found, in the client's
// words, with the three counters; and the review that starts by itself. The templates are those of this repo,
// loaded as they load; the reading model is a stand-in that reads a case as test/reader.ts scripts it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { scripted } from "./models";
import { fact, flag, known, library, point, rule, template, type Reading } from "./reader";
import { analyseCase } from "@/lib/analysis";
import { answer, startInterview } from "@/lib/case-interview";
import { casePath, review, workOut } from "@/lib/case-path";
import { addFact } from "@/lib/cases";
import { gateway, type Gateway } from "@/lib/gateway";
import { home } from "@/lib/home";
import { flagClaim, markRead } from "@/lib/marks";
import { enter, readCases } from "@/lib/reference-cases";
import { indexPassages } from "@/lib/search";
import type { Template } from "@/lib/scenarios";
import type { View } from "@/lib/shell";

const WORK: View = { lang: "en", presenting: false };
const RUSSIAN: View = { lang: "ru", presenting: false };
const PRESENTING: View = { lang: "en", presenting: true };
// BARE: a template nobody has written plain words for yet.
const [RED, CDA, CROSS, BARE] = ["buy-sell-corporate-redemption", "buy-sell-capital-dividend-account", "buy-sell-cross-purchase", "estate-liquidity-sole-owner"].map(template);

// A line every such case has: its first shareholder. The stand-in points at it for what a case says.
const A = "Shareholder A";
const stated = (t: Template, ids: string[]) => ids.map((id): Reading["facts"][number] => [fact(t, id), [A], "ALL"]);
const sends = (t: Template, ids: string[]) => ids.map((id): Reading["rules"][number] => [rule(t, id), [A], []]);
// The stage case read as evals/cases.json expects it: the buy-back by the company and the capital dividend
// account, with four critical facts of the first and two of the second not in the case.
const STAGE: Reading = {
  issues: [[RED.title, [A]], [CDA.title, [A]]],
  flags: [],
  facts: [...stated(RED, ["ownership", "agreement", "price", "insurance", "related", "underwriting"]), ...stated(CDA, ["owner-and-beneficiary", "policy-cost-basis"])],
  rules: [...sends(RED, ["agreement-and-articles", "tax-of-the-buy-back"]), ...sends(CDA, ["account", "cost-basis-figure"])],
};
// Two partners with every critical fact of a cross-purchase in the case, but for those named.
const CRITICAL = ["ownership", "agreement", "price", "value", "insurance", "payor", "means"];
const crossPurchase = (flags: Reading["flags"], missing: string[] = []): Reading => ({ issues: [[CROSS.title, [A]]], flags, facts: stated(CROSS, CRITICAL.filter((id) => !missing.includes(id))), rules: [] });

let db: PGlite;
let lib: Awaited<ReturnType<typeof library>>;
const stage = readCases(readFileSync(join(import.meta.dirname, "..", "evals", "cases.json"), "utf8")).find((c) => c.stage)!;
// The stage case, entered the old way and reviewed for the case, so that the review counts in its cost.
const reviewedStage = async (read: Reading = STAGE) => {
  const id = (await enter(db, lib.models(), stage)).case;
  await review(db, lib.models(read).forCase(id), id);
  return id;
};
const reviewOf = async (id: number, view = WORK) => (await casePath(db, id, view))!.review;
const twoPartners = (read: Reading) => lib.analysed("Two partners", ["SHAREHOLDER", "SHAREHOLDER", "OPCO"], () => [], [known("Shareholder A and Shareholder B run the company together.")], read);
const analyses = async (id: number) => (await db.query(`select 1 from case_analyses where case_id = $1`, [id])).rows.length;
const runs = async (id: number) => (await db.query(`select 1 from calculation_runs where case_id = $1`, [id])).rows.length;
const logged = async (id: number) => (await db.query<{ purpose: string }>(`select purpose from model_calls where case_id = $1`, [id])).rows.map((r) => r.purpose);

beforeAll(async () => {
  lib = await library();
  db = lib.db;
  // The passages by their places in their documents, as the library has them once it is indexed.
  await indexPassages(db);
  // The rule the credit to the capital dividend account is worked out under, as the loader would put it.
  await db.query(`insert into rule_versions (rule, version, figures, effective_from, status) values ('federal-cda-life-insurance-proceeds', 'from-2016', '{}'::jsonb, '2016-03-22', 'ENACTED')`);
}, 120_000);
afterAll(async () => { await db.close(); });

describe("the second step of a case: what is not right", () => {
  it("gives the stage case the three problems of the sample, each with its picture and who can answer, and three counters", async () => {
    const id = await reviewedStage();
    expect(await reviewOf(id)).toEqual({
      problems: [
        { id: "price-not-checked", title: "The price of the shares has not been checked", text: expect.stringMatching(/^The money set aside for a buy-out is a fixed amount/),
          picture: { kind: "bar", ready: [{ on: "EACH", amount: "2000000" }] }, who: ["Your accountant"], rules: [], calculation: null },
        { id: "company-can-pay", title: "Nobody has checked that the company can pay", text: expect.stringMatching(/^The plan is that your company pays the family for the shares\./),
          picture: { kind: "questions", open: [
            "Which Act is the company incorporated under: Ontario or federal?",
            "What are the company’s debts, its bank’s loan conditions and its working capital?",
            "What do the company’s articles say about buying its shares back, and what are the paid-up capital and the stated capital of each class?",
          ] }, who: ["Your lawyer"], rules: [], calculation: null },
        { id: "money-out-of-the-company", title: "How the money leaves the company is not worked out", text: expect.stringMatching(/^The insurer pays your company, and your company pays the family\./),
          picture: { kind: "split", whole: "2000000.00" }, who: ["Your accountant", "The insurer"], rules: [],
          // The figures of the stage case: of $2,000,000 paid on the first policy, the carrier's cost basis of
          // $9,500 is not added to the account and $1,990,500 is.
          calculation: { worked: { calculator: "cda-life-insurance-proceeds", on: "YOU", proceeds: "2000000.00", added: "1990500.00", notAdded: "9500.00", statement: "2026-09-30" }, lacking: [] } },
      ],
      // Three problems; six critical facts not known; the lawyer, the accountant and the insurer.
      counters: { problems: 3, questions: 6, specialists: 3 },
    });
  });

  it("puts the problems in the order of the templates, whichever issue the review named first", async () => {
    const id = await reviewedStage({ ...STAGE, issues: [...STAGE.issues].reverse() });
    expect((await reviewOf(id))!.problems.map((p) => p.id)).toEqual(["price-not-checked", "company-can-pay", "money-out-of-the-company"]);
  });

  it("says the same in Russian: the same problems and pictures, every word in Russian and none empty", async () => {
    const id = await reviewedStage();
    const [en, ru] = [(await reviewOf(id))!, (await reviewOf(id, RUSSIAN))!];
    expect(ru.counters).toEqual(en.counters);
    expect(ru.problems.map((p) => [p.id, p.picture.kind])).toEqual(en.problems.map((p) => [p.id, p.picture.kind]));
    expect(ru.problems.map((p) => p.title)).toEqual(["Цена доли не проверена", "Никто не проверил, что компания сможет заплатить", "Не просчитано, как деньги выйдут из компании"]);
    expect(ru.problems[1].who).toEqual(["Ваш юрист"]);
    const words = ru.problems.flatMap((p) => [p.title, p.text!, ...p.who, ...(p.picture.kind === "questions" ? p.picture.open : [])]);
    for (const said of words) expect(said).toMatch(/[а-яё]/i);
  });

  it("shows a problem only when the review matched one of its red flags, or left one of its facts unknown", async () => {
    const NOTHING_ON_PAPER = "Shareholder A and Shareholder B run the company together.";
    // Every critical fact is in the case and no flag is matched: nothing is not right.
    const { id } = await twoPartners(crossPurchase([]));
    expect(await reviewOf(id)).toEqual({ problems: [], counters: { problems: 0, questions: 0, specialists: 0 } });
    // The flag alone brings its problem up.
    await analyseCase(db, lib.models(crossPurchase([[flag(CROSS, "no-agreement"), [NOTHING_ON_PAPER]]])), id);
    expect((await reviewOf(id))!.problems.map((p) => p.id)).toEqual(["no-agreement"]);
    // A fact that is not known brings up the problem that asks for it, with its question; a flag that is not
    // matched brings up nothing.
    await analyseCase(db, lib.models(crossPurchase([], ["means"])), id);
    expect(await reviewOf(id)).toMatchObject({
      problems: [{ id: "means-unknown", picture: { kind: "questions", open: ["How much could each owner pay toward a buy-out from savings or a loan, without insurance?"] }, who: ["Your accountant"] }],
      counters: { problems: 1, questions: 1, specialists: 0 },
    });
  });

  it("draws the bar from the case: nothing set aside where there is no policy", async () => {
    const { id } = await twoPartners(crossPurchase([], ["value"]));
    expect((await reviewOf(id))!.problems.map((p) => [p.id, p.picture])).toEqual([["price-not-checked", { kind: "bar", ready: [{ on: "EACH", amount: "0" }] }]]);
  });

  it("shows an issue whose template has no plain layer yet as one card, under the English title of the template, in either language", async () => {
    const { id } = await lib.analysed("A sole owner", ["SHAREHOLDER", "OPCO"], () => [], [known("Shareholder A owns OpCo alone.")], { issues: [[BARE.title, [A]]], flags: [], facts: [], rules: [] });
    for (const view of [WORK, RUSSIAN]) {
      expect((await reviewOf(id, view))!.problems).toEqual([{ id: BARE.id, title: BARE.title, text: null, picture: { kind: "none" }, who: [], rules: [], calculation: null }]);
    }
    // The home screen counts as the step does: one problem.
    expect((await home(db, WORK, { examples: false })).cards.find((c) => c.id === id)!.review).toMatchObject({ problems: 1 });
  });

  it("opens the rule behind a problem that rests on law: the claim, its source, the exact place, the quote, the day it is valid as of and its three marks", async () => {
    const SOLVENT = "A corporation may buy its own shares only while it can pay its debts as they fall due.";
    const at = RED.sources.find((s) => s.id === "solvency-ontario")!.passages[0];
    const claim = await lib.claimOn(RED, at.source, at.place, SOLVENT, at.words);
    const id = await reviewedStage({ ...STAGE, claims: [[SOLVENT, [point(RED, "solvency-ontario")]]] });
    const behind = async (view = WORK) => Object.fromEntries((await reviewOf(id, view))!.problems.map((p) => [p.id, p.rules]));
    // The claim is behind the problem whose red flags rest on that point of law, and behind no other.
    const rules = await behind();
    expect([rules["price-not-checked"], rules["money-out-of-the-company"]]).toEqual([[], []]);
    expect(rules["company-can-pay"]).toEqual([{
      statement: SOLVENT,
      asOf: "2026-11-15",
      notInForce: null,
      marks: { sourceBacked: true, readByAdvisor: false, confirmedBy: [] },
      quotes: [{ relation: "SUPPORTS", source: "Business Corporations Act, R.S.O. 1990, c. B.16", isPdf: false, unit: "30", place: "30(1)", words: at.words, standing: "CURRENT", saved: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) }],
      // What the advisor's button sends back: the claim, and the quotes the panel showed.
      tool: { claim, shown: [expect.any(Number)] },
    }]);

    // "I have read this" is the existing operation, held to the quotes the panel showed; the panel then says so.
    const [{ tool }] = rules["company-can-pay"];
    await markRead(db, tool!.claim, "advisor@example.test", tool!.shown);
    expect((await behind())["company-can-pay"][0].marks).toEqual({ sourceBacked: true, readByAdvisor: true, confirmedBy: [] });
    // A client sees the same rule with the same marks, and nothing to press or to number it by.
    expect((await behind(PRESENTING))["company-can-pay"]).toEqual([{ ...rules["company-can-pay"][0], marks: { sourceBacked: true, readByAdvisor: true, confirmedBy: [] }, tool: null }]);
    // A claim flagged for review is no rule to show anybody.
    await flagClaim(db, claim, "advisor@example.test", "The words are not in the passage.");
    expect((await behind())["company-can-pay"]).toEqual([]);
  });

  it("works the figure of a problem out when the case gives every input, once, and asks no model for it", async () => {
    // A case reviewed before the step worked figures out: it has its analysis and no run.
    const id = (await enter(db, lib.models(), stage)).case;
    await analyseCase(db, lib.models(STAGE), id);
    const calculation = async () => (await reviewOf(id))!.problems.find((p) => p.id === "money-out-of-the-company")!.calculation;
    expect(await calculation()).toEqual({ worked: null, lacking: [] });
    expect(await workOut(db, id)).toBe(1);
    expect(await calculation()).toEqual({ worked: { calculator: "cda-life-insurance-proceeds", on: "YOU", proceeds: "2000000.00", added: "1990500.00", notAdded: "9500.00", statement: "2026-09-30" }, lacking: [] });
    // Asked again, nothing is worked out a second time.
    expect(await workOut(db, id)).toBe(0);
    expect(await runs(id)).toBe(1);
    expect(await logged(id)).toEqual([]);
  });

  it("lists what the case lacks when the figure cannot be worked out, and works nothing out", async () => {
    // The company holds a policy and is paid by it; nobody gave the carrier's cost basis or a day to plan for.
    const { id } = await lib.analysed("Two partners, a policy of the company", ["SHAREHOLDER", "SHAREHOLDER", "OPCO"],
      ([a, , company]) => [["policy", { type: "TERM", face_amount: "1,000,000", insured_id: a, owner_id: company, beneficiary_id: company }]],
      [known("Shareholder A and Shareholder B run the company together.")],
      { issues: [[CDA.title, [A]]], flags: [], facts: stated(CDA, ["owner-and-beneficiary", "agreement", "ownership"]), rules: [] });
    expect(await workOut(db, id)).toBe(0);
    expect((await reviewOf(id))!.problems.find((p) => p.id === "money-out-of-the-company")).toMatchObject({ picture: { kind: "split", whole: "1000000.00" }, calculation: { worked: null, lacking: ["DEATH", "COST_BASIS"] } });
    expect(await runs(id)).toBe(0);
  });

  it("the home screen counts what the step counts", async () => {
    const id = await reviewedStage();
    const { counters } = (await reviewOf(id))!;
    expect((await home(db, WORK, { examples: true })).cards.find((c) => c.id === id)!.review).toEqual({ problems: counters.problems, questions: counters.questions });
  });

  it("shows what the review of the case cost in work mode, and not while a client is looking", async () => {
    const id = await reviewedStage();
    const [mine, theirs] = [(await casePath(db, id, WORK))!, (await casePath(db, id, PRESENTING))!];
    expect(mine.cost).toBeGreaterThan(0);
    expect(theirs.cost).toBeNull();
    // What a client sees of the review is what the advisor sees.
    expect(theirs.review).toEqual(mine.review);
  });
});

describe("the review that starts by itself", () => {
  it("is made when the case has none, and again only once the case has changed", async () => {
    const id = (await enter(db, lib.models(), stage)).case;
    expect((await casePath(db, id, WORK))!.review).toBeNull();
    await review(db, lib.models(STAGE), id);
    expect(await analyses(id)).toBe(1);
    // Nothing changed: the review stands, and no model is asked.
    await review(db, gateway(db, scripted({ down: "the provider is down" })), id);
    expect(await analyses(id)).toBe(1);
    expect((await reviewOf(id))!.counters.problems).toBe(3);
    // The case changed: the step has no review of the case as it stands, and the next one is made.
    await addFact(db, lib.models(), id, known("OpCo is incorporated under the Ontario Business Corporations Act."));
    expect(await reviewOf(id)).toBeNull();
    await review(db, lib.models(STAGE), id);
    expect(await analyses(id)).toBe(2);
    expect(await reviewOf(id)).not.toBeNull();
  });

  it("is made once when the step asks twice at the same moment", async () => {
    const id = (await enter(db, lib.models(), stage)).case;
    await Promise.all([review(db, lib.models(STAGE), id), review(db, lib.models(STAGE), id)]);
    expect(await analyses(id)).toBe(1);
  });

  it("says so when the case changed while it was being reviewed, and does not leave the step waiting", async () => {
    const id = (await enter(db, lib.models(), stage)).case;
    // The reading model answers; in that time a fact is added to the case in another window.
    const read = lib.models(STAGE);
    const meanwhile: Gateway = { ...read, generate: async (purpose, ask) => {
      const written = await read.generate(purpose, ask);
      if (ask.work === "analysing") await addFact(db, lib.models(), id, known("OpCo banks with one lender."));
      return written;
    } };
    await expect(review(db, meanwhile, id)).rejects.toThrow(/changed while it was being reviewed/);
    expect(await reviewOf(id)).toBeNull();
    // Asked again, the case is reviewed as it now stands.
    await review(db, lib.models(STAGE), id);
    expect(await reviewOf(id)).not.toBeNull();
  });

  it("when it fails, keeps nothing and says so: the step has no review, never an empty one", async () => {
    const id = (await enter(db, lib.models(), stage)).case;
    await expect(review(db, gateway(db, scripted({ down: "the provider is down" })), id)).rejects.toThrow(/the provider is down/);
    expect(await analyses(id)).toBe(0);
    expect(await reviewOf(id)).toBeNull();
  });

  it("waits for the last answer of a case that is entered by questions", async () => {
    const id = await startInterview(db, "PARTNERS");
    for (const [question, value] of [["owners", "2"], ["split", "EQUAL"], ["agreement", "OLDER"], ["insurance", "COMPANY"], ["amount", "2000000"]]) await answer(db, id, question, value);
    expect((await casePath(db, id, WORK))!.reach).toBe(1);
    await expect(review(db, lib.models(STAGE), id)).rejects.toThrow(/not all answered/);
    expect(await analyses(id)).toBe(0);
    await answer(db, id, "value", "EARLIER");
    expect((await casePath(db, id, WORK))!.reach).toBe(2);
    await review(db, lib.models({ issues: [[RED.title, [A]]], flags: [], facts: [], rules: [] }), id);
    expect(await analyses(id)).toBe(1);
    // The interview left the price, the company and the policies open: more than three problems, in order.
    expect((await reviewOf(id))!.problems.map((p) => p.id)).toEqual(["agreement-not-read", "shares-split-unknown", "price-not-checked", "company-can-pay", "policy-details-missing"]);
  });
});
