// The third step of a case, Options: the alternatives of the existing comparison in the client's words, No
// insurance first, each with the path of its money drawn from the case, the option that is the plan of today,
// and where the recommendation stands. The templates are those of this repo, loaded as they load; the reading
// model is a stand-in that reads a case as test/reader.ts scripts it.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { fact, known, library, rule, template, type Reading } from "./reader";
import { compare, recommend, takeOut } from "@/lib/alternatives";
import { answer, startInterview } from "@/lib/case-interview";
import { casePath, review } from "@/lib/case-path";
import { torontoDay } from "@/lib/checks";
import { recordReview, removeReview } from "@/lib/escalations";
import type { SpecialistRole } from "@/lib/marks";
import { enter, readCases } from "@/lib/reference-cases";
import type { Template } from "@/lib/scenarios";
import type { View } from "@/lib/shell";
import type { Kind, Typed } from "@/lib/structure";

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
// A purchase by the survivors with every critical fact in the case, sent to nobody.
const SETTLED: Reading = { issues: [[CROSS.title, [A]]], flags: [], facts: stated(CROSS, ["ownership", "agreement", "price", "value", "insurance", "payor", "means"]), rules: [] };
// The reviews the alternatives of a purchase by the survivors need between them.
const NEEDED: SpecialistRole[] = ["CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "MGA_SPECIALIST"];
const BUY_BACK: Reading = { issues: [[RED.title, [A]]], flags: [], facts: [], rules: [] };

let db: PGlite;
let lib: Awaited<ReturnType<typeof library>>;
const stage = readCases(readFileSync(join(import.meta.dirname, "..", "evals", "cases.json"), "utf8")).find((c) => c.stage)!;
const reviewedStage = async (read: Reading = STAGE) => {
  const id = (await enter(db, lib.models(), stage)).case;
  await review(db, lib.models(read), id);
  return id;
};
// The one comparison of a case, as the step shows it.
const optionsOf = async (id: number, view = WORK) => (await casePath(db, id, view))!.options![0];
const twoPartners = (read: Reading) => lib.analysed("Two partners", ["SHAREHOLDER", "SHAREHOLDER", "OPCO"], () => [], [known("Shareholder A and Shareholder B run the company together.")], read);
// Two partners asked the six questions, with these answers about the insurance, and reviewed.
async function asked(insurance: string, amount?: string) {
  const id = await startInterview(db, "PARTNERS");
  for (const [question, value] of [["owners", "2"], ["split", "EQUAL"], ["agreement", "OLDER"], ["insurance", insurance], ...(amount ? [["amount", amount]] : []), ["value", "EARLIER"]]) await answer(db, id, question, value);
  await review(db, lib.models(BUY_BACK), id);
  return id;
}
const recorded = (id: number, roles: SpecialistRole[]) => Promise.all(roles.map((role) => recordReview(db, lib.models(), id, { role, reviewedOn: torontoDay(new Date()), note: "Read the case and had nothing to add." })));
const plan = async (id: number) => (await optionsOf(id)).options.filter((o) => o.today).map((o) => o.id);

beforeAll(async () => {
  lib = await library();
  db = lib.db;
}, 120_000);
afterAll(async () => { await db.close(); });

describe("the third step of a case: the options", () => {
  it("gives the stage case the alternatives of its comparison in plain words, No insurance first with every row filled", async () => {
    const id = await reviewedStage();
    const { topic, options } = await optionsOf(id);
    expect(topic).toBe("buy-sell");
    expect(options.map((o) => [o.id, o.name])).toEqual([
      ["no-insurance", "No insurance"],
      ["corporate-redemption", "The company buys the shares"],
      ["cross-purchase", "The owners buy the shares"],
      ["hybrid", "A mix of the two"],
      ["partial-capital-dividend", "The company buys the shares in steps"],
    ]);
    expect(options[0]).toEqual({
      id: "no-insurance", name: "No insurance", text: expect.stringMatching(/^No policy is bought\./),
      rows: { funds: "Savings, a loan or instalments", pays: "Nobody. Nothing is paid now", waits: "The family waits. It depends on what the buyers can pay" },
      // Where the money would have to come from: the case holds no price of the shares, so no figure.
      path: [
        { from: "lender", to: "owner", moves: "price", amounts: [] },
        { from: "owner", to: "family", moves: "price", amounts: [] },
        { from: "family", to: "owner", moves: "shares", amounts: null },
      ],
      today: false, ready: ["0"], illustration: false,
      reviews: [{ role: "CPA", recorded: false }, { role: "CORPORATE_LAWYER", recorded: false }],
    });
    for (const o of options) {
      expect([o.name, o.text, ...Object.values(o.rows!)].every((said) => typeof said === "string" && said.trim().length > 0), o.id).toBe(true);
      expect(o.path.length, o.id).toBeGreaterThan(0);
    }
  });

  it("draws the path of an option from the case: the insurance on record on the step it moves along, nothing for what the case has no figure for", async () => {
    const id = await reviewedStage();
    const byCompany = (await optionsOf(id)).options.find((o) => o.id === "corporate-redemption")!;
    // Each owner of the stage case is insured for $2,000,000.
    expect(byCompany.path).toEqual([
      { from: "insurer", to: "company", moves: "insurance", amounts: ["2000000"] },
      { from: "company", to: "family", moves: "price", amounts: [] },
      { from: "family", to: "company", moves: "shares", amounts: null },
    ]);
    expect(byCompany).toMatchObject({ ready: ["2000000"], illustration: true });
    // A case whose owners are not sure of the amount has no figure for it, on the path or in the row.
    const unsure = (await optionsOf(await asked("COMPANY", "NOT_SURE"))).options;
    expect(unsure.find((o) => o.id === "corporate-redemption")).toMatchObject({ ready: [], path: [{ moves: "insurance", amounts: [] }, { moves: "price", amounts: [] }, { moves: "shares", amounts: null }] });
    expect(unsure[0]).toMatchObject({ id: "no-insurance", ready: ["0"] });
    // Neither has a case with no policy at all: how much to insure for is not settled, and it is not zero.
    const uninsured = (await optionsOf(await asked("NONE"))).options;
    expect(uninsured.map((o) => [o.id, o.ready])).toEqual([["no-insurance", ["0"]], ["corporate-redemption", []], ["cross-purchase", []], ["hybrid", []]]);
  });

  it("gives a figure every amount it may be, the lowest first, and marks no plan when the policies are held in more ways than one", async () => {
    const policy = (insured: number, owner: number, amount: string): [Kind, Typed] => ["policy", { type: "WHOLE_LIFE", face_amount: amount, insured_id: insured, owner_id: owner, payor_id: owner, beneficiary_id: owner }];
    const partners = (parts: (ids: number[]) => [Kind, Typed][]) => lib.analysed("Two partners and their policies", ["SHAREHOLDER", "SHAREHOLDER", "OPCO"], parts, [known("Shareholder A and Shareholder B run the company together.")], SETTLED);
    // The company holds one policy and an owner the other: no template names a plan for that.
    const mixed = (await partners(([a, b, opco]) => [policy(a, opco, "2,000,000"), policy(b, a, "500,000")])).id;
    expect((await optionsOf(mixed)).options.map((o) => [o.id, o.ready, o.today])).toEqual([
      ["no-insurance", ["0"], false], ["cross-purchase", ["500000", "2000000"], false], ["corporate-redemption", ["500000", "2000000"], false], ["hybrid", ["500000", "2000000"], false],
    ]);
    // One owner is insured and the other is not: on the day it is that amount, or nothing.
    const one = (await partners(([a, , opco]) => [policy(a, opco, "2,000,000")])).id;
    expect((await optionsOf(one)).options.find((o) => o.id === "corporate-redemption")).toMatchObject({ ready: ["0", "2000000"], today: true, path: [{ amounts: ["0", "2000000"] }, { amounts: [] }, { amounts: null }] });
  });

  it("keeps No insurance in the step whatever is taken out of the comparison", async () => {
    const id = await reviewedStage();
    await expect(takeOut(db, id, "buy-sell", "no-insurance")).rejects.toThrow(/cannot be taken out/);
    await takeOut(db, id, "buy-sell", "hybrid");
    await takeOut(db, id, "buy-sell", "partial-capital-dividend");
    expect((await optionsOf(id)).options.map((o) => o.id)).toEqual(["no-insurance", "corporate-redemption", "cross-purchase"]);
  });

  it("marks the plan of today by who holds the policies: the company, the owners, or nobody", async () => {
    expect(await plan(await asked("COMPANY", "2000000"))).toEqual(["corporate-redemption"]);
    expect(await plan(await asked("OWNERS", "2000000"))).toEqual(["cross-purchase"]);
    expect(await plan(await asked("NONE"))).toEqual(["no-insurance"]);
    // Nobody is sure there is insurance: the case has no plan to mark.
    expect(await plan(await asked("NOT_SURE"))).toEqual([]);
    // The stage case, entered the old way: the company holds both policies.
    expect(await plan(await reviewedStage())).toEqual(["corporate-redemption"]);
  });

  it("gives no recommendation while something is missing, and counts what the existing comparison counts", async () => {
    const id = await reviewedStage();
    const { recommendation } = await optionsOf(id);
    // Six critical facts nobody knows; the reviews of the accountant, the tax lawyer, the corporate lawyer,
    // the insurance specialist and the insurer.
    expect(recommendation).toEqual({ missing: { answers: 6, reviews: 5 }, open: false, made: null });
    const { missing } = (await compare(db, id)).comparisons[0];
    expect(recommendation.missing).toEqual({ answers: missing.facts.length, reviews: missing.reviews.length });
    // One review recorded: one fewer is missing.
    await recorded(id, ["CPA"]);
    expect((await optionsOf(id)).recommendation.missing).toEqual({ answers: 6, reviews: 4 });
    expect((await optionsOf(id)).options[0].reviews).toEqual([{ role: "CPA", recorded: true }, { role: "CORPORATE_LAWYER", recorded: false }]);
  });

  it("opens the recommendation once nothing is missing and takes the advisor’s own: the app picks none", async () => {
    const { id } = await twoPartners(SETTLED);
    expect((await optionsOf(id)).recommendation).toEqual({ missing: { answers: 0, reviews: 4 }, open: false, made: null });
    const [, byTaxLawyer] = await recorded(id, NEEDED);
    expect((await optionsOf(id)).recommendation).toEqual({ missing: null, open: true, made: null });
    await recommend(db, lib.models(), id, "buy-sell", { alternative: "cross-purchase", reasons: "Shareholder B has the means to carry a policy personally." });
    const mine = { option: "cross-purchase", reasons: "Shareholder B has the means to carry a policy personally.", madeAt: expect.any(Date) };
    expect((await optionsOf(id)).recommendation).toEqual({ missing: null, open: true, made: mine });
    // A client is shown the same.
    expect(await optionsOf(id, PRESENTING)).toEqual(await optionsOf(id));
    // A review is taken back: something is missing again, and the recommendation written before is not shown.
    await removeReview(db, id, byTaxLawyer);
    expect((await optionsOf(id)).recommendation).toEqual({ missing: { answers: 0, reviews: 1 }, open: false, made: null });
  });

  it("says the same in Russian: the same options, paths and counts, every word in Russian", async () => {
    const id = await reviewedStage();
    const [en, ru] = [await optionsOf(id), await optionsOf(id, RUSSIAN)];
    const shape = ({ options, recommendation }: typeof en) => [options.map(({ name: _, text: __, rows: ___, ...drawn }) => drawn), recommendation];
    expect(shape(ru)).toEqual(shape(en));
    expect(ru.options.map((o) => o.name)).toEqual(["Без страховки", "Долю выкупает компания", "Долю выкупают владельцы", "Смешанный вариант", "Компания выкупает долю по частям"]);
    for (const said of ru.options.flatMap((o) => [o.name, o.text!, ...Object.values(o.rows!)])) expect(said).toMatch(/[а-яё]/i);
  });

  it("shows the alternatives of a template nobody has written plain words for under their English titles, with no path", async () => {
    const { id } = await lib.analysed("A sole owner", ["SHAREHOLDER", "OPCO"], () => [], [known("Shareholder A owns OpCo alone.")], { issues: [[BARE.title, [A]]], flags: [], facts: [], rules: [] });
    const { options } = await optionsOf(id, RUSSIAN);
    // Nothing says what such an option would have ready on the day: not every one of them is a policy.
    expect(options[0]).toMatchObject({ id: "no-insurance", name: "No insurance", text: null, rows: null, path: [], today: false, ready: null });
    expect(options.slice(1).map((o) => [o.name, o.text, o.path, o.ready])).toEqual(BARE.alternatives.filter((a) => a.id !== "no-insurance").map((a) => [a.title, null, [], null]));
  });

  it("has no options to show while the case has no review of what it holds", async () => {
    const id = (await enter(db, lib.models(), stage)).case;
    expect(await casePath(db, id, WORK)).toMatchObject({ options: null, reach: 2 });
    await review(db, lib.models(STAGE), id);
    expect(await casePath(db, id, WORK)).toMatchObject({ options: [{ topic: "buy-sell" }], reach: 4 });
  });
});
