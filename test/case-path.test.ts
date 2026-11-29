import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";
import { scripted } from "./models";
import { answer, startInterview } from "@/lib/case-interview";
import { casePath } from "@/lib/case-path";
import { gateway } from "@/lib/gateway";
import { enter, readCases } from "@/lib/reference-cases";
import type { View } from "@/lib/shell";

// The reference cases of the repo, entered the old way: through the forms' own operations.
const CASES = readCases(readFileSync(join(import.meta.dirname, "..", "evals", "cases.json"), "utf8"));
const NOVEMBER_2026 = new Date("2026-11-15T17:00:00Z");
const WORK: View = { lang: "en", presenting: false };

let db: PGlite;
const entered = async (id: string) => (await enter(db, gateway(db, scripted({ answer: () => ({ hits: [] }) })), CASES.find((c) => c.id === id)!)).case;
const drawn = async (id: string, now = NOVEMBER_2026) => (await casePath(db, await entered(id), WORK, { now }))!.drawing;

beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.close(); });

describe("the first step of a case: the drawing of its situation", () => {
  it("draws the stage case from what the case stores: two owners with half each, one company, an agreement out of date, a policy of the company on each owner, and no price for the shares", async () => {
    const id = await entered("buy-sell-two-shareholders");
    expect(await casePath(db, id, WORK, { now: NOVEMBER_2026 })).toEqual({
      id,
      title: "Reference case: two shareholders, a buy-back by the company paid for with insurance",
      topic: null,
      drawing: {
        owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: 50 } }, { name: "PARTNER", share: { state: "IN_PLACE", percent: 50 } }],
        company: "IN_PLACE",
        agreement: { state: "OUT_OF_DATE", is: "OLD", year: 2022 },
        policies: [{ on: 0, heldBy: "COMPANY", holder: null, amount: "2000000" }, { on: 1, heldBy: "COMPANY", holder: null, amount: "2000000" }],
        insurance: "IN_PLACE",
        price: { state: "MISSING", valued: null },
        key: null, money: null,
        others: [],
      },
      // The company, the shares and the insurance are in place; the agreement is old and nobody gave a price.
      tally: { inPlace: 3, gaps: 2 },
      // A case entered the old way is not asked about, so its second step can be opened; nobody has reviewed
      // it yet, so it has no options to show, and no model was paid for it.
      interview: null,
      reach: 2,
      review: null,
      options: null,
      next: null,
      cost: 0,
    });
  });

  it("counts the age of the agreement in the years of Toronto", async () => {
    // The agreement of the stage case is of 2022. On the last evening of 2024 in Toronto it is two years old;
    // the world clock already shows 2025.
    expect((await drawn("buy-sell-two-shareholders", new Date("2025-01-01T03:00:00Z"))).agreement).toEqual({ state: "IN_PLACE", is: "RECENT", year: 2022 });
    expect((await drawn("buy-sell-two-shareholders", new Date("2025-01-01T06:00:00Z"))).agreement).toEqual({ state: "OUT_OF_DATE", is: "OLD", year: 2022 });
  });

  it("draws three owners with their shares, and lists the lender beside the drawing", async () => {
    expect(await drawn("key-person-three-owners")).toMatchObject({
      owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: 40 } }, { name: "PARTNER_1", share: { state: "IN_PLACE", percent: 30 } }, { name: "PARTNER_2", share: { state: "IN_PLACE", percent: 30 } }],
      agreement: { state: "OUT_OF_DATE", is: "OLD", year: 2019 },
      policies: [{ on: 0, heldBy: "COMPANY", holder: null, amount: "1500000" }],
      others: [{ role: "LENDER", n: null }],
    });
  });

  it("draws a case with nothing settled: no agreement on record, no insurance, no price", async () => {
    expect(await drawn("buy-sell-nothing-settled")).toMatchObject({ agreement: { state: "MISSING", is: "UNSURE" }, policies: [], insurance: "MISSING", price: { state: "MISSING" } });
  });

  it("loses nobody of a case the grammar does not draw: a holding company, a trust and the family are listed", async () => {
    expect(await drawn("surplus-holding-company")).toEqual({
      owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: null } }], company: "IN_PLACE", agreement: null, policies: [], insurance: "MISSING", price: null, key: null, money: null,
      others: [{ role: "HOLDCO", n: null }],
    });
    expect(await drawn("estate-after-the-death")).toMatchObject({
      owners: [{ name: "YOU", share: { state: "IN_PLACE", percent: null } }],
      policies: [{ on: 0, heldBy: "COMPANY", holder: null, amount: "2000000" }],
      others: [{ role: "CHILD", n: null }, { role: "TRUST", n: null }],
    });
  });

  it("opens a case that is entered by questions on a blank sheet and its first question", async () => {
    const id = await startInterview(db, "PARTNERS", NOVEMBER_2026);
    expect(await casePath(db, id, WORK, { now: NOVEMBER_2026 })).toMatchObject({
      title: "Business partners, 15 Nov 2026", topic: "PARTNERS",
      // Nobody is drawn, and nothing is said to be missing: nothing was asked yet.
      drawing: { owners: [], company: "NOT_ASKED", agreement: { state: "NOT_ASKED" }, policies: [], insurance: "NOT_ASKED", price: { state: "NOT_ASKED" } },
      tally: { inPlace: 0, gaps: 0 },
      interview: { answers: {}, question: { id: "owners" }, n: 1, left: 4, back: null, forward: null },
    });
  });

  it("follows the interview: the question that is open, the drawing as far as it was asked about, and the whole drawing at the end", async () => {
    const id = await startInterview(db, "PARTNERS", NOVEMBER_2026);
    for (const [question, value] of [["owners", "2"], ["split", "EQUAL"], ["agreement", "NONE"]]) await answer(db, id, question, value);
    expect(await casePath(db, id, WORK, { now: NOVEMBER_2026 })).toMatchObject({
      drawing: { owners: [{ share: { percent: 50 } }, { share: { percent: 50 } }], company: "IN_PLACE", agreement: { state: "MISSING", is: "NONE" }, insurance: "NOT_ASKED", price: { state: "NOT_ASKED" } },
      // The company and the shares are in place, the agreement is missing; the rest counts for nothing yet.
      tally: { inPlace: 2, gaps: 1 },
      interview: { answers: { owners: "2", split: "EQUAL", agreement: "NONE" }, question: { id: "insurance" }, n: 4, left: 1, back: "agreement", forward: null },
    });
    for (const [question, value] of [["insurance", "COMPANY"], ["amount", "2000000"], ["value", "RECENT"]]) await answer(db, id, question, value);
    const whole = (await casePath(db, id, WORK, { now: NOVEMBER_2026 }))!;
    expect(whole.interview).toMatchObject({ question: null, back: "value", forward: null });
    expect(whole.drawing).toMatchObject({ insurance: "IN_PLACE", price: { state: "IN_PLACE", valued: "RECENT" } });
    expect(whole.tally).toEqual({ inPlace: 4, gaps: 1 });
    // A question that has its answer is shown again when the screen asks for it, and leads on.
    expect((await casePath(db, id, WORK, { now: NOVEMBER_2026, at: "agreement" }))!.interview).toMatchObject({ question: { id: "agreement" }, n: 3, left: 3, back: "split", forward: "insurance" });
    expect((await casePath(db, id, WORK, { now: NOVEMBER_2026, at: "no such question" }))!.interview!.question).toBeNull();
  });

  it("has nothing for a case that is not there", async () => {
    expect(await casePath(db, 999_999, WORK)).toBeNull();
    expect(await casePath(db, Number("x"), WORK)).toBeNull();
  });
});
