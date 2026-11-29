// The last step of a case, What next: what the client brings, whom we ask and what the advisor does, as the
// review of the case leaves them. The templates are those of this repo, loaded as they load; the reading model
// is a stand-in that reads a case as test/reader.ts scripts it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { fact, known, library, rule, template, type Reading } from "./reader";
import { recommend, takeOut } from "@/lib/alternatives";
import { casePath, review } from "@/lib/case-path";
import { addFact } from "@/lib/cases";
import { torontoDay } from "@/lib/checks";
import { recordReview, removeReview } from "@/lib/escalations";
import type { SpecialistRole } from "@/lib/marks";
import { enter, readCases } from "@/lib/reference-cases";
import type { Template } from "@/lib/scenarios";
import type { View } from "@/lib/shell";

const WORK: View = { lang: "en", presenting: false };
const RUSSIAN: View = { lang: "ru", presenting: false };
const PRESENTING: View = { lang: "en", presenting: true };
// BARE: a template nobody has written plain words for yet.
const [RED, CDA, CROSS, BARE] = ["buy-sell-corporate-redemption", "buy-sell-capital-dividend-account", "buy-sell-cross-purchase", "estate-liquidity-sole-owner"].map(template);

const A = "Shareholder A";
const stated = (t: Template, ids: string[]) => ids.map((id): Reading["facts"][number] => [fact(t, id), [A], "ALL"]);
const sends = (t: Template, ids: string[]) => ids.map((id): Reading["rules"][number] => [rule(t, id), [A], []]);
// The stage case read as evals/cases.json expects it: six critical facts are not in the case, and it goes to
// the lawyer, the accountant and the insurer.
const STAGE: Reading = {
  issues: [[RED.title, [A]], [CDA.title, [A]]],
  flags: [],
  facts: [...stated(RED, ["ownership", "agreement", "price", "insurance", "related", "underwriting"]), ...stated(CDA, ["owner-and-beneficiary", "policy-cost-basis"])],
  rules: [...sends(RED, ["agreement-and-articles", "tax-of-the-buy-back"]), ...sends(CDA, ["account", "cost-basis-figure"])],
};

let db: PGlite;
let lib: Awaited<ReturnType<typeof library>>;
const stage = readCases(readFileSync(join(import.meta.dirname, "..", "evals", "cases.json"), "utf8")).find((c) => c.stage)!;
const reviewedStage = async (read: Reading = STAGE) => {
  const id = (await enter(db, lib.models(), stage)).case;
  await review(db, lib.models(read), id);
  return id;
};
const nextOf = async (id: number, view = WORK) => (await casePath(db, id, view))!.next!;
// A purchase by the survivors with every critical fact in the case, sent to nobody.
const SETTLED: Reading = { issues: [[CROSS.title, [A]]], flags: [], facts: stated(CROSS, ["ownership", "agreement", "price", "value", "insurance", "payor", "means"]), rules: [] };
const twoPartners = (read: Reading) => lib.analysed("Two partners", ["SHAREHOLDER", "SHAREHOLDER", "OPCO"], () => [], [known("Shareholder A and Shareholder B run the company together.")], read);
const TODAY = torontoDay(new Date());
// The reviews the alternatives of a purchase by the survivors need between them.
const NEEDED: SpecialistRole[] = ["CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "MGA_SPECIALIST"];
const recorded = (id: number, role: SpecialistRole) => recordReview(db, lib.models(), id, { role, reviewedOn: TODAY, note: "Read the case and had nothing to add." });

beforeAll(async () => {
  lib = await library();
  db = lib.db;
}, 120_000);
afterAll(async () => { await db.close(); });

describe("the last step of a case: what next", () => {
  it("tells the stage case who does what: the six open questions in plain words, the three specialists with what to ask, and the advisor's list", async () => {
    const next = await nextOf(await reviewedStage());
    expect(next.brings).toEqual([
      "What are each owner’s shares worth today, and who put the figure on them?",
      "Which Act is the company incorporated under: Ontario or federal?",
      "What are the company’s debts, its bank’s loan conditions and its working capital?",
      "What do the company’s articles say about buying its shares back, and what are the paid-up capital and the stated capital of each class?",
      "What is the balance of the company’s capital dividend account, and what is it made of, as your accountant has it?",
      "What is the adjusted cost base of each owner’s shares, the figure your accountant keeps for tax?",
    ].map((question) => ({ question, plain: true })));
    expect(next.asks).toEqual([
      { role: "CPA", who: "Your accountant", recorded: null, ask: [
        "Work out how the buy-back is taxed for the family, and what the company’s accounts allow.",
        "Give the balance of the capital dividend account, and work out what the insurance money does to it.",
      ] },
      { role: "CORPORATE_LAWYER", who: "Your lawyer", recorded: null, ask: ["Read the agreement and the company’s articles: can these shares be bought back, and how."] },
      { role: "CARRIER", who: "The insurer", recorded: null, ask: ["Confirm the adjusted cost basis of each policy and the date of the figure."] },
    ]);
    // The page for the accountant, the illustration the insured options need, the reviews, the recommendation.
    expect(next.does).toEqual(["PAGE", "ILLUSTRATION", "REVIEWS", "RECOMMEND"]);
    // The step counts what the second step counts.
    const { counters } = (await casePath(db, await reviewedStage(), WORK))!.review!;
    expect([next.brings.length, next.asks.length]).toEqual([counters.questions, counters.specialists]);
  });

  it("follows a review recorded for the case: the specialist is marked with its day, and the recommendation of the third step waits for one review fewer", async () => {
    const id = await reviewedStage();
    // The reviews of the accountant, the tax lawyer, the corporate lawyer, the insurance specialist and the
    // insurer: those of the three the case is sent to, and those the options need beyond them.
    expect((await nextOf(id)).waitsFor).toEqual(["CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "MGA_SPECIALIST", "CARRIER"]);
    const byAccountant = await recorded(id, "CPA");
    const path = (await casePath(db, id, WORK))!;
    expect(path.next!.asks.map((a) => [a.role, a.recorded])).toEqual([["CPA", TODAY], ["CORPORATE_LAWYER", null], ["CARRIER", null]]);
    expect(path.next!.waitsFor).toEqual(["TAX_LAWYER", "CORPORATE_LAWYER", "MGA_SPECIALIST", "CARRIER"]);
    expect(path.next!.recorded).toEqual([{ role: "CPA", on: TODAY }]);
    expect(path.options![0].recommendation.missing).toEqual({ answers: 6, reviews: 4 });
    // Taken back, it is outstanding again.
    await removeReview(db, id, byAccountant);
    expect((await nextOf(id)).asks[0]).toMatchObject({ role: "CPA", recorded: null });
    expect((await nextOf(id)).waitsFor).toContain("CPA");
    // A review of the case as it was does not stand for the case as it is now.
    await recorded(id, "CPA");
    await addFact(db, lib.models(), id, known("OpCo moved to a new office this year."));
    await review(db, lib.models(STAGE), id);
    const changed = await nextOf(id);
    expect(changed.asks[0]).toMatchObject({ role: "CPA", recorded: null });
    expect(changed.waitsFor).toContain("CPA");
    expect(changed.recorded).toEqual([]);
  });

  it("keeps the advisor's list to the state of the case: each thing stands until it is done", async () => {
    const { id } = await twoPartners(SETTLED);
    // Nothing for the client to bring and nobody the review sends the case to; the options still wait for reviews.
    expect(await nextOf(id)).toEqual({ brings: [], asks: [], does: ["PAGE", "ILLUSTRATION", "REVIEWS", "RECOMMEND"], waitsFor: NEEDED, recorded: [] });
    for (const role of NEEDED) await recorded(id, role);
    expect(await nextOf(id)).toMatchObject({ does: ["PAGE", "ILLUSTRATION", "RECOMMEND"], waitsFor: [], recorded: NEEDED.map((role) => ({ role, on: TODAY })) });
    // The advisor writes his recommendation: the page and the illustration are left.
    await recommend(db, lib.models(), id, "buy-sell", { alternative: "cross-purchase", reasons: "Shareholder B has the means to carry a policy personally." });
    expect((await nextOf(id)).does).toEqual(["PAGE", "ILLUSTRATION"]);
  });

  it("asks for an illustration as long as an option that needs one is compared: the app keeps none, so a review by the insurer does not end it", async () => {
    const { id } = await twoPartners(SETTLED);
    await recorded(id, "CARRIER");
    expect((await nextOf(id)).does).toContain("ILLUSTRATION");
    // Every option that buys a policy is taken out of the comparison: there is nothing to illustrate.
    for (const insured of CROSS.alternatives.filter((a) => a.illustration)) await takeOut(db, id, "buy-sell", insured.id);
    expect((await nextOf(id)).does).not.toContain("ILLUSTRATION");
  });

  it("waits for a recommendation until every comparison of the case has one", async () => {
    // Issues of two topics: the purchase by the survivors with nothing missing, and the tax at an owner's
    // death, which nobody has answered a question about.
    const { id } = await twoPartners({ ...SETTLED, issues: [...SETTLED.issues, [BARE.title, [A]]] });
    for (const role of NEEDED) await recorded(id, role);
    await recommend(db, lib.models(), id, "buy-sell", { alternative: "cross-purchase", reasons: "Shareholder B has the means to carry a policy personally." });
    const path = (await casePath(db, id, WORK))!;
    expect(path.options!.map((x) => [x.topic, x.recommendation.made !== null])).toEqual([["buy-sell", true], ["estate-liquidity", false]]);
    expect(path.next!.does).toContain("RECOMMEND");
  });

  it("says the same in Russian, and the same to a client", async () => {
    const id = await reviewedStage();
    const [en, ru] = [await nextOf(id), await nextOf(id, RUSSIAN)];
    expect(ru.brings).toHaveLength(6);
    expect(ru.brings[0]).toEqual({ question: "Сколько сегодня стоит доля каждого владельца и кто её оценивал?", plain: true });
    expect(ru.asks.map((a) => [a.role, a.who, a.ask.length])).toEqual([["CPA", "Ваш бухгалтер", 2], ["CORPORATE_LAWYER", "Ваш юрист", 1], ["CARRIER", "Страховая компания", 1]]);
    expect(ru.asks[2].ask).toEqual(["Подтвердить налоговую стоимость каждого полиса (adjusted cost basis) и дату, на которую она посчитана."]);
    expect([ru.does, ru.waitsFor]).toEqual([en.does, en.waitsFor]);
    for (const said of [...ru.brings.map((b) => b.question), ...ru.asks.flatMap((a) => [a.who!, ...a.ask])]) expect(said).toMatch(/[а-яё]/i);
    // Nothing of the step is the advisor's alone.
    expect(await nextOf(id, PRESENTING)).toEqual(en);
  });

  it("asks in the template's own English where nobody has written plain words, and names such a specialist by the role alone", async () => {
    const read: Reading = { issues: [[BARE.title, [A]]], flags: [], facts: [], rules: BARE.escalations.slice(0, 1).map((e): Reading["rules"][number] => [e.when, [A], []]) };
    const { id } = await lib.analysed("A sole owner", ["SHAREHOLDER", "OPCO"], () => [], [known("Shareholder A owns OpCo alone.")], read);
    const next = await nextOf(id, RUSSIAN);
    expect(next.brings).toEqual(BARE.required_facts.filter((f) => f.critical).map((f) => ({ question: f.fact, plain: false })));
    expect(next.asks).toEqual([{ role: BARE.escalations[0].role, who: null, ask: [], recorded: null }]);
  });

  it("has nothing to say while the case has no review of what it holds, and opens with the review", async () => {
    const id = (await enter(db, lib.models(), stage)).case;
    expect(await casePath(db, id, WORK)).toMatchObject({ next: null, reach: 2 });
    await review(db, lib.models(STAGE), id);
    expect(await casePath(db, id, WORK)).toMatchObject({ next: { does: ["PAGE", "ILLUSTRATION", "REVIEWS", "RECOMMEND"] }, reach: 4 });
  });

  it("leaves every list empty for a case the review finds nothing in", async () => {
    const { id } = await twoPartners({ issues: [], flags: [], facts: [], rules: [] });
    expect(await nextOf(id)).toEqual({ brings: [], asks: [], does: [], waitsFor: [], recorded: [] });
  });
});
