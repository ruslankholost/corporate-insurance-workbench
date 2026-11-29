import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";
import { scripted, type Script } from "./models";
import { addFact, addParty, changeFact, createCase, deleteCase, getCase } from "@/lib/cases";
import { torontoDay } from "@/lib/checks";
import { createClaim } from "@/lib/claims";
import { LONGEST_NOTE, listReviews, recordReview, removeReview, reviewBy, type NewReview } from "@/lib/escalations";
import { gateway, type Ask } from "@/lib/gateway";
import { IdentifyingData } from "@/lib/identifying";
import { SPECIALIST_ROLES, markHistory, standing, type SpecialistRole } from "@/lib/marks";

// What the stand-in model takes for a name: it reports it wherever it stands in a note, and nothing else.
const NAME = "Dana Whitfield";
let db: PGlite;
// Every text the checking model was shown in a test.
let asks: Ask[];
const models = (script: Script = {}) => gateway(db, scripted({
  answer: (prompt, ask) => {
    asks.push(ask);
    return { hits: prompt.includes(NAME) ? [{ words: NAME, kind: "PERSON_NAME" }] : [] };
  },
  ...script,
}));

const NOTE = "Read the memo. Agrees the buy-back is taxed as a dividend in the estate’s hands; wants the paid-up capital of the shares before going further.";
const today = () => torontoDay(new Date());
const cpa = (over: Partial<NewReview> = {}): NewReview => ({ role: "CPA", reviewedOn: today(), note: NOTE, ...over });

// Two shareholders and one known fact.
async function partners() {
  const id = await createCase(db, models(), "Two partners, nothing settled");
  for (const role of ["SHAREHOLDER", "SHAREHOLDER", "OPCO"] as const) await addParty(db, id, role);
  const fact = await addFact(db, models(), id, { text: "The shareholders have no written agreement.", state: "KNOWN", origin: "CLIENT_SAID" });
  const history = async () => (await getCase(db, id))!.history.map((e) => e.what);
  const kept = async () => Number((await db.query<{ n: number }>(`select count(*) as n from case_reviews where case_id = $1`, [id])).rows[0].n);
  return { id, fact, history, kept };
}

beforeAll(async () => { db = await freshDb(); });
beforeEach(() => { asks = []; });
afterAll(async () => { await db.close(); });

describe("a recorded review", () => {
  it("holds the role, the day and a note, and stands in the history of the case", async () => {
    const c = await partners();
    const id = await recordReview(db, models(), c.id, cpa({ reviewedOn: "2026-11-10", note: `  ${NOTE}  ` }));
    expect(await listReviews(db, c.id)).toEqual([{ id, role: "CPA", reviewedOn: "2026-11-10", note: NOTE, recordedAt: expect.any(Date), current: true }]);
    expect((await c.history())[0]).toBe("Review recorded: CPA, 2026-11-10");

    // Another specialist, and the same one again: each is a record of its own, the newest first.
    const lawyer = await recordReview(db, models(), c.id, cpa({ role: "TAX_LAWYER" }));
    const again = await recordReview(db, models(), c.id, cpa());
    expect((await listReviews(db, c.id)).map((r) => [r.id, r.role])).toEqual([[again, "CPA"], [lawyer, "TAX_LAWYER"], [id, "CPA"]]);
    expect((await c.history())[0]).toBe(`Review recorded: CPA, ${today()}`);
  });

  it("is refused when its role, its day or its note is not as it should be, and nothing is stored", async () => {
    const c = await partners();
    const before = await c.history();
    asks = [];
    await expect(recordReview(db, models(), c.id, cpa({ role: "ACTUARY" as SpecialistRole }))).rejects.toThrow(/role "ACTUARY" is not allowed/);
    await expect(recordReview(db, models(), c.id, cpa({ reviewedOn: "2026-02-31" }))).rejects.toThrow(/day of the review/);
    await expect(recordReview(db, models(), c.id, cpa({ reviewedOn: "last week" }))).rejects.toThrow(/day of the review/);
    // A review is of a day that has come, as Toronto counts days.
    await expect(recordReview(db, models(), c.id, cpa({ reviewedOn: torontoDay(new Date(Date.now() + 48 * 3600 * 1000)) }))).rejects.toThrow(/later than today/);
    await expect(recordReview(db, models(), c.id, cpa({ note: "   " }))).rejects.toThrow(/needs a note/);
    await expect(recordReview(db, models(), c.id, cpa({ note: "a".repeat(LONGEST_NOTE + 1) }))).rejects.toThrow(/2000 characters at most/);
    await expect(recordReview(db, models(), 999_999, cpa())).rejects.toThrow(/There is no case 999999/);
    expect(await c.kept()).toBe(0);
    expect(await c.history()).toEqual(before);
    // None of these was sent to a model.
    expect(asks).toEqual([]);
  });

  it("takes a note only when it passes the check for identifying data", async () => {
    const c = await partners();
    await expect(recordReview(db, models(), c.id, cpa({ note: `${NAME} at the accounting firm read the memo.` }))).rejects.toThrow(IdentifyingData);
    await expect(recordReview(db, models(), c.id, cpa({ note: "Reach the CPA at 905-555-0142." }))).rejects.toThrow(/a phone number/);
    // A note that could not be checked is not stored either.
    await expect(recordReview(db, models({ down: "529 overloaded" }), c.id, cpa())).rejects.toThrow(/could not be checked/);
    expect(await c.kept()).toBe(0);

    asks = [];
    await recordReview(db, models(), c.id, cpa());
    expect(asks.map((a) => a.work)).toEqual(["screening"]);
    expect(asks[0].prompt).toContain(NOTE);
  });

  it("is tied to the state of the case it was made on: after a fact changes it is shown as made on an earlier state", async () => {
    const c = await partners();
    const first = await recordReview(db, models(), c.id, cpa());
    expect((await listReviews(db, c.id))[0].current).toBe(true);

    const fact = { text: "The shareholders signed an agreement in 2019.", state: "KNOWN", origin: "DOCUMENT_SEEN" } as const;
    await changeFact(db, models(), c.id, c.fact, fact);
    expect((await listReviews(db, c.id)).map((r) => [r.id, r.current])).toEqual([[first, false]]);

    // A review recorded now is of the case as it stands now; the earlier one stays as it was made.
    const second = await recordReview(db, models(), c.id, cpa());
    expect((await listReviews(db, c.id)).map((r) => [r.id, r.current])).toEqual([[second, true], [first, false]]);
    // Someone added to the case changes it too.
    await addParty(db, c.id, "HOLDCO");
    expect((await listReviews(db, c.id)).map((r) => r.current)).toEqual([false, false]);
  });

  it("the case shows which of the listed reviews are recorded and which are outstanding", async () => {
    const c = await partners();
    const byCpa = await recordReview(db, models(), c.id, cpa());
    const reviews = await listReviews(db, c.id);
    expect(reviewBy(reviews, "CPA")).toMatchObject({ id: byCpa, current: true });
    expect(reviewBy(reviews, "TAX_LAWYER")).toBeNull();
    expect(reviewBy(reviews, "CARRIER")).toBeNull();

    // Once the case changes, the review of a role is the one made on the case as it stands, when there is one.
    await changeFact(db, models(), c.id, c.fact, { text: "The shareholders have no written agreement.", state: "ASSUMED", origin: "CLIENT_SAID" });
    expect(reviewBy(await listReviews(db, c.id), "CPA")).toMatchObject({ id: byCpa, current: false });
    const later = await recordReview(db, models(), c.id, cpa());
    expect(reviewBy(await listReviews(db, c.id), "CPA")).toMatchObject({ id: later, current: true });
    // The case goes back to what the first review was made on: that review speaks of the case again.
    await changeFact(db, models(), c.id, c.fact, { text: "The shareholders have no written agreement.", state: "KNOWN", origin: "CLIENT_SAID" });
    expect(reviewBy(await listReviews(db, c.id), "CPA")).toMatchObject({ id: byCpa, current: true });
  });

  it("is not a mark on a claim and never sets one", async () => {
    const claim = await createClaim(db, { statement: "A buy-back is taxed as a dividend above the paid-up capital.", type: "ASSUMPTION", topics: ["buy-sell"], asOf: "2026-11-14" });
    const c = await partners();
    // Every mark on a claim is a line of claim_events (src/lib/marks.ts): none is written here.
    const marks = async () => Number((await db.query<{ n: number }>(`select count(*) as n from claim_events`)).rows[0].n);
    const recorded: number[] = [];
    for (const role of Object.keys(SPECIALIST_ROLES) as SpecialistRole[]) recorded.push(await recordReview(db, models(), c.id, cpa({ role })));
    expect(await c.kept()).toBe(5);
    expect(standing(await markHistory(db, claim)).confirmations).toEqual([]);
    expect(await marks()).toBe(0);
    // Taking a review back leaves the claims alone too.
    await removeReview(db, c.id, recorded[0]);
    expect(await marks()).toBe(0);
  });

  it("can be taken back, which the history says; it belongs to its case and goes with it", async () => {
    const [c, other] = [await partners(), await partners()];
    const id = await recordReview(db, models(), c.id, cpa({ reviewedOn: "2026-11-10" }));
    await expect(removeReview(db, other.id, id)).rejects.toThrow(/no such review/);
    await expect(removeReview(db, c.id, 999_999)).rejects.toThrow(/no such review/);
    expect(await listReviews(db, other.id)).toEqual([]);
    expect(await c.kept()).toBe(1);

    await removeReview(db, c.id, id);
    expect(await listReviews(db, c.id)).toEqual([]);
    expect((await c.history()).slice(0, 2)).toEqual(["Review removed: CPA, 2026-11-10", "Review recorded: CPA, 2026-11-10"]);

    await recordReview(db, models(), c.id, cpa());
    await deleteCase(db, c.id);
    expect(await c.kept()).toBe(0);
  });
});
