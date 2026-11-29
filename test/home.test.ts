import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { freshDb } from "./db";
import { scripted } from "./models";
import { ANALYSING_A_CASE, analyseCase } from "@/lib/analysis";
import { addFact, createCase, deleteCase, getCase, setOutcome, type Outcome } from "@/lib/cases";
import { copyCase } from "@/lib/copies";
import { CHECKING_CASE_TEXT } from "@/lib/identifying";
import { costOfCase, gateway } from "@/lib/gateway";
import { home } from "@/lib/home";
import { BRINGING_THE_LAW } from "@/lib/law";
import { parseTemplate } from "@/lib/scenarios";
import type { View } from "@/lib/shell";

const WORK: View = { lang: "en", presenting: false };
const PRESENTING: View = { lang: "en", presenting: true };

// A made-up template with three critical facts and one flag. The law in it is beside the point here.
const NO_AGREEMENT = "The shareholders have no written agreement.";
const BUY_OUT = {
  id: "made-up-buy-out",
  title: "A made-up buy-out",
  topic: "buy-sell",
  trigger: "A corporation has two or more shareholders, and nothing settles who buys the shares of one who dies.",
  required_facts: [
    { id: "agreement", fact: "Whether an agreement is in place and what it says", critical: true },
    { id: "value", fact: "What the shares are worth today", critical: true },
    { id: "heirs", fact: "Who inherits the shares of each shareholder", critical: true },
    { id: "ages", fact: "The ages of the shareholders", critical: false },
  ],
  red_flags: [{ id: "no-agreement", flag: "There is no written agreement.", law: [] }],
  escalations: [{ id: "tax", role: "CPA", when: "Always before a recommendation: how the buy-out is taxed." }],
  alternatives: [{ id: "no-insurance", title: "No insurance", how: "Whoever buys pays when it happens.", addresses: "Nothing is paid now.", cash: "The whole price at the death.", facts: ["agreement"], reviews: [], illustration: false, law: [] }],
  forbidden: [{ id: "all-counts", statement: "All of the proceeds count.", law: ["basis"] }],
  sources: [{ id: "basis", point: "Proceeds count only above the cost basis of the policy.", passages: [{ source: "made-up-act", place: "1", words: "count only above the cost basis" }] }],
};
// The number a request printed before a line that holds these words.
const numbered = (opens: string, closes: string) => (prompt: string, words: string) => {
  const line = prompt.split("\n").find((l) => l.startsWith(opens) && l.includes(words));
  if (!line) throw new Error(`the request has no line that opens with ${opens} and holds "${words}"`);
  return Number(line.slice(opens.length, line.indexOf(closes)));
};
const [item, template, required, flag] = [numbered("[", "]"), numbered("Template T", ":"), numbered("Q", "."), numbered("R", ".")];
// A model that reads the case well: one issue, raised by the fact that there is no agreement. That fact gives
// one of the three critical facts; nothing in the case gives the other two.
const reading = (p: string) => ({
  issues: [{ template: template(p, BUY_OUT.title), raised_by: [item(p, NO_AGREEMENT)] }],
  red_flags: [{ flag: flag(p, "no written agreement"), matched_by: [item(p, NO_AGREEMENT)] }],
  required_facts: [{ fact: required(p, "Whether an agreement"), stated_by: [item(p, NO_AGREEMENT)], gives: "ALL" }],
  escalations: [],
});

let db: PGlite;
// The models, scripted: the check of free text finds nothing, the law check picks nothing, the analysis reads well.
const models = () => gateway(db, scripted({ answer: (prompt, ask) => (ask.work === "analysing" ? reading(prompt) : ask.work === "grounding" ? { points: [], states_law: [], forbidden: [] } : { hits: [] }) }));
const started = (title: string, as?: Parameters<typeof createCase>[3]) => createCase(db, models(), title, as);
const history = async (id: number) => (await getCase(db, id))!.history.map((e) => e.what);
const logged = async (caseId: number | null) => (await db.query<{ purpose: string }>(`select purpose from model_calls where case_id is not distinct from $1 order by id`, [caseId])).rows.map((r) => r.purpose);

beforeAll(async () => {
  db = await freshDb();
  const t = parseTemplate(structuredClone(BUY_OUT));
  await db.query(`insert into scenario_templates (id, topic, body, sha256) values ($1, $2, $3, $4)`, [t.id, t.topic, JSON.stringify(t), createHash("sha256").update(JSON.stringify(t)).digest("hex")]);
});
afterAll(async () => { await db.close(); });

describe("a case, as the home screen needs it", () => {
  it("starts in work, under the topic it was started for, and is not an example", async () => {
    const id = await started("Two partners, nothing settled", { topic: "PARTNERS" });
    expect(await getCase(db, id)).toMatchObject({ topic: "PARTNERS", outcome: "IN_WORK", example: false });
    expect(await getCase(db, await started("A case with no topic"))).toMatchObject({ topic: null, outcome: "IN_WORK", example: false });
    await expect(started("A case about something else", { topic: "PENSIONS" as never })).rejects.toThrow(/topic "PENSIONS" is not allowed/);
  });

  it("every case that was there before the home screen came is an example; a case started after it is not", async () => {
    const old = await freshDb({ before: "20261115110000", put: (was) => was.exec(`insert into cases (title) values ('A case from before')`) });
    const mine = await createCase(old, gateway(old, scripted({ answer: () => ({ hits: [] }) })), "A case of my own");
    expect((await home(old, WORK, { examples: false })).cards.map((c) => c.title)).toEqual(["A case of my own"]);
    expect((await home(old, WORK, { examples: true })).cards.map((c) => [c.title, c.example])).toEqual([["A case of my own", false], ["A case from before", true]]);
    expect((await getCase(old, mine))!.example).toBe(false);
    await old.close();
  });

  it("a copy of an example is not an example, and is about what the example is about", async () => {
    const example = await started("An example of a key person", { topic: "KEY_PERSON", example: true });
    const copy = await copyCase(db, example);
    expect(await getCase(db, example)).toMatchObject({ example: true });
    expect(await getCase(db, copy)).toMatchObject({ example: false, topic: "KEY_PERSON", outcome: "IN_WORK" });
  });

  it("gets its outcome in one step, and the change is written to its history", async () => {
    const id = await started("A case that went on");
    await setOutcome(db, id, "WENT_ON");
    expect((await getCase(db, id))!.outcome).toBe("WENT_ON");
    expect((await history(id))[0]).toBe("Outcome changed from “In work” to “Went on”");
    await setOutcome(db, id, "CLOSED");
    expect((await history(id))[0]).toBe("Outcome changed from “Went on” to “Closed without a sale”");
    // The same outcome again changes nothing and writes nothing.
    const before = await history(id);
    await setOutcome(db, id, "CLOSED");
    expect(await history(id)).toEqual(before);
  });

  it("takes two taps on the same outcome at once as one: both go through, and the history has one line", async () => {
    const id = await started("A case tapped twice");
    await Promise.all([setOutcome(db, id, "WENT_ON"), setOutcome(db, id, "WENT_ON")]);
    expect((await getCase(db, id))!.outcome).toBe("WENT_ON");
    expect((await history(id)).filter((line) => line.startsWith("Outcome changed"))).toEqual(["Outcome changed from “In work” to “Went on”"]);
    // Two different outcomes at once: one is kept, and the other tap is told so.
    const both = await Promise.allSettled([setOutcome(db, id, "CLOSED"), setOutcome(db, id, "IN_WORK")]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((both.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.message).toMatch(/changed elsewhere/);
  });

  it("is given no outcome outside the three, and a case that is not there gets none", async () => {
    const id = await started("A case with a wrong outcome");
    await expect(setOutcome(db, id, "SOLD" as Outcome)).rejects.toThrow(/outcome "SOLD" is not allowed/);
    await expect(setOutcome(db, 999_999, "WENT_ON")).rejects.toThrow(/There is no case 999999/);
    expect((await getCase(db, id))!.outcome).toBe("IN_WORK");
  });
});

describe("the cards of the home screen", () => {
  it("are the advisor's own cases, newest first, each with its topic, its title, the moment it was opened and its outcome", async () => {
    const other = await freshDb();
    const m = gateway(other, scripted({ answer: () => ({ hits: [] }) }));
    const first = await createCase(other, m, "Two partners", { topic: "PARTNERS" });
    const second = await createCase(other, m, "Money left in the company", { topic: "SURPLUS" });
    await setOutcome(other, first, "WENT_ON");
    await other.exec(`reset role; update cases set created_at = '2026-11-15T15:00:00Z' where id = ${first}; set role app_server`);
    const { cards } = await home(other, WORK, { examples: false });
    expect(cards.map((c) => c.id)).toEqual([second, first]);
    expect(cards[1]).toEqual({ id: first, title: "Two partners", topic: "PARTNERS", opened: new Date("2026-11-15T15:00:00Z"), outcome: "WENT_ON", example: false, review: null, step: 1 });
    expect(cards[0]).toMatchObject({ title: "Money left in the company", topic: "SURPLUS", outcome: "IN_WORK", review: null });
    await other.close();
  });

  it("say that a case is not reviewed yet, and after a review how many problems it found and how many questions it left open", async () => {
    const id = await started("Two partners, to be reviewed", { topic: "PARTNERS" });
    await addFact(db, models(), id, { text: NO_AGREEMENT, state: "KNOWN", origin: "CLIENT_SAID" });
    const card = async () => (await home(db, WORK, { examples: false })).cards.find((c) => c.id === id)!;
    expect((await card()).review).toBeNull();
    await analyseCase(db, models(), id);
    // One issue. Of its three critical facts the case gives one; the worth of the shares and the heirs are open.
    expect((await card()).review).toEqual({ problems: 1, questions: 2 });
  });

  it("open a case at the step it had reached: the first until it is reviewed, the last after", async () => {
    const id = await started("Two partners, opened again", { topic: "PARTNERS" });
    await addFact(db, models(), id, { text: NO_AGREEMENT, state: "KNOWN", origin: "CLIENT_SAID" });
    const card = async (view = WORK) => (await home(db, view, { examples: false })).cards.find((c) => c.id === id)!;
    expect((await card()).step).toBe(1);
    await analyseCase(db, models(), id);
    expect((await card()).step).toBe(4);
    // A client is taken to the same step.
    expect((await card(PRESENTING)).step).toBe(4);
  });

  it("keep the examples away until the filter is turned on, and say how many there are", async () => {
    const other = await freshDb();
    const m = gateway(other, scripted({ answer: () => ({ hits: [] }) }));
    await createCase(other, m, "A reference case", { example: true });
    await createCase(other, m, "A case of my own");
    await createCase(other, m, "Another example", { example: true });
    const shown = async (examples: boolean) => (await home(other, WORK, { examples })).cards.map((c) => c.title);
    expect(await shown(false)).toEqual(["A case of my own"]);
    expect(await shown(true)).toEqual(["Another example", "A case of my own", "A reference case"]);
    expect((await home(other, WORK, { examples: false })).examples).toBe(2);
    await other.close();
  });

  it("hold nothing that is the advisor's alone while a client is looking: no outcome, no example, no month, no cost", async () => {
    const other = await freshDb();
    const m = gateway(other, scripted({ answer: () => ({ hits: [] }) }));
    const mine = await createCase(other, m, "A case of my own", { topic: "ESTATE" });
    await createCase(other, m, "A reference case", { example: true });
    await setOutcome(other, mine, "CLOSED");
    await addFact(other, m.forCase(mine), mine, { text: "The owner has a will.", state: "KNOWN", origin: "CLIENT_SAID" });
    // The filter is a tool: asked for while presenting, it shows no example.
    const shown = await home(other, PRESENTING, { examples: true });
    expect(shown.cards.map((c) => c.title)).toEqual(["A case of my own"]);
    expect(shown.cards[0]).toMatchObject({ outcome: null, example: false });
    expect(shown.month).toBeNull();
    expect(shown.examples).toBeNull();
    expect(JSON.stringify(shown)).not.toMatch(/cost|CLOSED|WENT_ON|IN_WORK/);
    // In work mode the same screen has all of it.
    const work = await home(other, WORK, { examples: true });
    expect(work.cards.map((c) => c.outcome)).toEqual([expect.anything(), "CLOSED"]);
    expect(work.month!.cost).toBeGreaterThan(0);
    await other.close();
  });
});

describe("the line for the month", () => {
  it("counts by the calendar month in Toronto: cases opened, went on and closed without a sale, and what their reviews cost", async () => {
    const other = await freshDb();
    const m = gateway(other, scripted({ answer: () => ({ hits: [] }) }));
    const fact = { text: "The owner has a will.", state: "KNOWN", origin: "CLIENT_SAID" } as const;
    // Moves what the clock wrote: the app cannot, so the owner of the database does.
    const moved = (table: "cases" | "model_calls", column: string, id: number, moment: string) =>
      other.exec(`reset role; update ${table} set ${column} = '${moment}' where ${table === "cases" ? "id" : "case_id"} = ${id}; set role app_server`);
    // In 2026 Toronto is four hours behind the world clock until the morning of November 1 and five after it:
    // November begins at 04:00 by the world clock, December at 05:00.
    const lastOfOctober = await createCase(other, m, "Opened in the last half hour of October");
    await moved("cases", "created_at", lastOfOctober, "2026-11-01T03:30:00Z");
    const firstOfNovember = await createCase(other, m, "Opened at the first moment of November");
    await moved("cases", "created_at", firstOfNovember, "2026-11-01T04:00:00Z");
    const lastOfNovember = await createCase(other, m, "Opened in the last half hour of November");
    await moved("cases", "created_at", lastOfNovember, "2026-12-01T04:30:00Z");
    const firstOfDecember = await createCase(other, m, "Opened at the first moment of December");
    await moved("cases", "created_at", firstOfDecember, "2026-12-01T05:00:00Z");
    // The October case went on in November; one November case was closed in November, the other in December.
    await setOutcome(other, lastOfOctober, "WENT_ON");
    await moved("cases", "outcome_at", lastOfOctober, "2026-11-10T15:00:00Z");
    await setOutcome(other, firstOfNovember, "CLOSED");
    await moved("cases", "outcome_at", firstOfNovember, "2026-11-20T15:00:00Z");
    await setOutcome(other, lastOfNovember, "CLOSED");
    await moved("cases", "outcome_at", lastOfNovember, "2026-12-01T05:00:00Z");
    // A check of free text for each of three cases: one paid for in October, one in November, one in December.
    for (const [id, moment] of [[lastOfOctober, "2026-11-01T03:45:00Z"], [firstOfNovember, "2026-11-15T12:00:00Z"], [lastOfNovember, "2026-12-01T05:15:00Z"]] as const) {
      await addFact(other, m.forCase(id), id, fact);
      await moved("model_calls", "at", id, moment);
    }
    const one = await costOfCase(other, firstOfNovember);
    expect(one).toBeGreaterThan(0);
    // An example opened, closed and paid for in November is on no line.
    const example = await createCase(other, m, "An example", { example: true });
    await moved("cases", "created_at", example, "2026-11-12T12:00:00Z");
    await setOutcome(other, example, "CLOSED");
    await moved("cases", "outcome_at", example, "2026-11-12T13:00:00Z");
    await addFact(other, m.forCase(example), example, fact);
    await moved("model_calls", "at", example, "2026-11-12T12:30:00Z");

    const month = async (now: string) => (await home(other, WORK, { examples: false, now: new Date(now) })).month;
    expect(await month("2026-10-31T12:00:00Z")).toEqual({ opened: 1, wentOn: 0, closed: 0, cost: one });
    expect(await month("2026-11-15T12:00:00Z")).toEqual({ opened: 2, wentOn: 1, closed: 1, cost: one });
    // The last minute of November in Toronto is already December by the world clock.
    expect(await month("2026-12-01T04:59:00Z")).toEqual({ opened: 2, wentOn: 1, closed: 1, cost: one });
    expect(await month("2026-12-01T05:00:00Z")).toEqual({ opened: 1, wentOn: 0, closed: 1, cost: one });
    expect(await month("2027-01-15T12:00:00Z")).toEqual({ opened: 0, wentOn: 0, closed: 0, cost: 0 });
    await other.close();
  });
});

describe("the cost of a case", () => {
  it("is the sum of the calls made for it; a call made for no case carries none", async () => {
    const id = await started("A case with a cost");
    expect(await costOfCase(db, id)).toBe(0);
    const before = (await logged(null)).length;
    await addFact(db, models(), id, { text: "A fact checked for no case.", state: "KNOWN", origin: "CLIENT_SAID" });
    expect((await logged(null)).length).toBe(before + 1);
    expect(await costOfCase(db, id)).toBe(0);
    await addFact(db, models().forCase(id), id, { text: "A fact checked for the case.", state: "KNOWN", origin: "CLIENT_SAID" });
    await addFact(db, models().forCase(id), id, { text: "Another fact checked for the case.", state: "KNOWN", origin: "CLIENT_SAID" });
    expect(await logged(id)).toEqual([CHECKING_CASE_TEXT, CHECKING_CASE_TEXT]);
    const each = (await db.query<{ cost: number }>(`select cost_usd::float8 as cost from model_calls where case_id = $1`, [id])).rows.map((r) => r.cost);
    expect(await costOfCase(db, id)).toBeCloseTo(each[0] + each[1], 6);
    expect(each[0]).toBeGreaterThan(0);
  });

  it("takes in the analysis, its law check and the check of free text, all made through the gateway of the case", async () => {
    const id = await started("A case reviewed for a cost", { topic: "PARTNERS" });
    const forCase = models().forCase(id);
    await addFact(db, forCase, id, { text: NO_AGREEMENT, state: "KNOWN", origin: "CLIENT_SAID" });
    await analyseCase(db, forCase, id);
    // The law check looks for claims by their meaning first: that search is a call for the case too.
    expect(await logged(id)).toEqual([CHECKING_CASE_TEXT, ANALYSING_A_CASE, "search query", BRINGING_THE_LAW]);
  });

  it("a call made for what is not the number of a case is logged all the same, for no case", async () => {
    const id = await started("A case asked for by a broken number");
    for (const broken of [Number("abc"), 1.5, 0, -3]) {
      const before = (await logged(null)).length;
      await addFact(db, models().forCase(broken), id, { text: `A fact checked under the number ${broken}.`, state: "KNOWN", origin: "CLIENT_SAID" });
      expect((await logged(null)).length, String(broken)).toBe(before + 1);
    }
    expect(await logged(id)).toEqual([]);
  });

  it("a call that failed is logged for the case as well", async () => {
    const id = await started("A case with a failed call");
    const down = gateway(db, scripted({ down: "the provider is down" })).forCase(id);
    await expect(addFact(db, down, id, { text: "A fact nobody could check.", state: "KNOWN", origin: "CLIENT_SAID" })).rejects.toThrow();
    expect(await logged(id)).toEqual([CHECKING_CASE_TEXT]);
  });

  it("stays in the log without the case when the case is deleted, and a call for a case that is gone is still logged", async () => {
    const id = await started("A case to be deleted");
    const forCase = models().forCase(id);
    await addFact(db, forCase, id, { text: "A fact of a case that will go.", state: "KNOWN", origin: "CLIENT_SAID" });
    const calls = async () => Number((await db.query<{ n: number }>(`select count(*) as n from model_calls`)).rows[0].n);
    const before = await calls();
    await deleteCase(db, id);
    expect(await calls()).toBe(before);
    expect(await logged(id)).toEqual([]);
    await expect(addFact(db, forCase, id, { text: "A fact for a case that is gone.", state: "KNOWN", origin: "CLIENT_SAID" })).rejects.toThrow();
    expect(await calls()).toBe(before + 1);
  });
});
