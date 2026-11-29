import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";
import { collectPage } from "./library";
import { scripted } from "./models";
import { MARK_FILTERS, createClaim, getClaim, listClaims, type NewClaim, type NewEvidence, type Relation } from "@/lib/claims";
import { dashboard } from "@/lib/dashboard";
import { gateway, spend } from "@/lib/gateway";
import { confirmBySpecialist, flagClaim, markRead, readingQueue, removeMark } from "@/lib/marks";
import { SECOND_OPINION, askSecondOpinion } from "@/lib/opinions";
import { addMissingPassages, readUnit } from "@/lib/passages";
import { reviewQueue } from "@/lib/review";
import { STATUSES, listSources } from "@/lib/sources";
import { fetchAgain } from "@/lib/versions";

const ADVISOR = "advisor@example.test";
const LOWER = "The lower rate applies to active business income.";
const GENERAL = "The general rate applies to everything else.";
const act = (...paragraphs: string[]) => `<main><h1>Made-up Act</h1><h2>Rates</h2>${paragraphs.map((p) => `<p>${p}</p>`).join("")}</main>`;
const tax = (statement: string): NewClaim => ({ statement, type: "TAX", topics: ["corporate-surplus"], asOf: "2026-11-12" });

let db: PGlite;

// A made-up Act put into the library under a status, cut into passages.
async function collected(id: string, status: string, ...paragraphs: string[]) {
  await collectPage(db, { id, title: "Made-up Act", authority_level: "A1_STATUTE", status, must_contain: ["Made-up Act"] }, act(...paragraphs));
  await addMissingPassages(db);
}
// Words of the newest copy of a source, as a link a claim can rest on.
async function quoting(source: string, words: string, relation: Relation = "SUPPORTS"): Promise<NewEvidence> {
  const page = (await readUnit(db, source, "made-up-act"))!;
  return { passageId: page.passages.find((p) => p.text.includes(words))!.id, relation, quote: words };
}
const read = async (id: number) => markRead(db, id, ADVISOR, (await getClaim(db, id))!.evidence.map((e) => e.id));
// The other model disagrees with whatever it is shown.
const doubt = (id: number) => askSecondOpinion(db, gateway(db, scripted({ opinion: () => ({ parts: [], verdict: "DISAGREE", reasoning: "The passage speaks of another rate." }) })), id);
// Every line of a list that comes a page at a time.
async function lines<T>(list: (page: number) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; ; page++) {
    const got = await list(page);
    if (got.length === 0) return all;
    all.push(...got);
  }
}

// A knowledge base with a claim, or more, in every state the home screen counts.
beforeAll(async () => {
  db = await freshDb();
  await collected("act", "CURRENT", LOWER, GENERAL);
  await collected("moving-act", "CURRENT", LOWER, GENERAL);
  await collected("bill", "PROPOSED", LOWER);
  await collected("old-act", "ARCHIVED", LOWER);
  await collected("notice", "UNKNOWN", LOWER);

  // Wait to be read: more of them than a page of the claims list holds.
  for (let n = 1; n <= 55; n++) await createClaim(db, tax(`Waiting ${n}.`), [await quoting("act", LOWER)]);
  // Read by the advisor; and read and confirmed by a specialist.
  await read(await createClaim(db, tax("Read."), [await quoting("act", LOWER)]));
  const confirmed = await createClaim(db, tax("Confirmed."), [await quoting("act", GENERAL)]);
  await read(confirmed);
  await confirmBySpecialist(db, confirmed, ADVISOR, { role: "CPA", confirmedOn: "2026-11-12" });
  // Flagged by the advisor, and doubted by the other model as well: it waits for review once.
  const flagged = await createClaim(db, tax("Flagged."), [await quoting("act", LOWER)]);
  await flagClaim(db, flagged, ADVISOR, "The passage says nothing of the kind.");
  await doubt(flagged);
  // Doubted by the other model only: it waits for review, and to be read.
  await doubt(await createClaim(db, tax("Doubted."), [await quoting("act", GENERAL)]));
  // Unverified: one with no passage at all, one whose only passage qualifies it. The second can be read.
  await createClaim(db, tax("Bare."));
  await createClaim(db, tax("Qualified."), [await quoting("act", GENERAL, "QUALIFIES")]);
  // Two whose passage then changed in a newer copy of the source, so they need re-verification. One had been
  // read and goes back to the reading queue. The other is flagged, and a flagged claim is not read.
  await read(await createClaim(db, tax("Moved."), [await quoting("moving-act", GENERAL)]));
  await flagClaim(db, await createClaim(db, tax("Moved and flagged."), [await quoting("moving-act", GENERAL)]), ADVISOR, "Too broad.");
  await fetchAgain(db, "moving-act", async () =>
    ({ status: 200, contentType: "text/html", finalUrl: "https://example.test/act", lastModified: null, bytes: Buffer.from(act(LOWER, "The general rate applies to all other income.")) }));

  // A call to a model this month, and one made before the month began.
  await db.query(`insert into model_calls (model, purpose, input_tokens, output_tokens, latency_ms, cost_usd) values ('a-model', 'drafting', 1000, 100, 900, 1.25)`);
  await db.query(`insert into model_calls (at, model, purpose, input_tokens, output_tokens, latency_ms, cost_usd)
                  values (date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto' - interval '1 hour', 'a-model', 'drafting', 1000, 100, 900, 99)`);
});
afterAll(async () => { await db.close(); });

describe("the home screen", () => {
  it("counts the claims by mark, the two queues, the sources by status and the month's spend", async () => {
    const state = await dashboard(db);
    expect(state.claims).toBe(63);
    expect(state.byMark).toEqual({ "source-backed": 59, unverified: 2, read: 2, unread: 61, "specialist-confirmed": 1, flagged: 2, "needs-reverification": 2 });
    // The 55 that wait, Doubted, Qualified and Moved. Of the two that need re-verification, one is in the queue.
    // Three were read today: the mark of the third came off since.
    expect(state.queue).toMatchObject({ left: 58, reverify: 1, readToday: 3 });
    expect(state.inReview).toBe(3);
    expect(state.sources).toBe(5);
    expect(state.byStatus).toEqual({ CURRENT: 2, PROPOSED: 1, ARCHIVED: 1, UNKNOWN: 1 });
    // The call of this month and the two second opinions, which cost what the settings screen says of them. The
    // call made before the month began is not in it.
    const opinions = (await spend(db)).lines.find((line) => line.purpose === SECOND_OPINION)!;
    expect(opinions.calls).toBe(2);
    expect(opinions.cost).toBeGreaterThan(0);
    expect(state.spend.calls).toBe(3);
    expect(state.spend.cost).toBeCloseTo(1.25 + opinions.cost, 6);
  });

  it("shows of each list the number of lines that list has, over all its pages", async () => {
    const state = await dashboard(db);
    const claims = async (mark?: string) => (await lines(async (page) => (await listClaims(db, { mark }, page)).claims)).length;
    expect(await claims()).toBe(state.claims);
    for (const mark of Object.keys(MARK_FILTERS) as (keyof typeof MARK_FILTERS)[]) expect([mark, await claims(mark)]).toEqual([mark, state.byMark[mark]]);
    expect((await listSources(db, {})).sources).toHaveLength(state.sources);
    for (const status of Object.keys(STATUSES) as (keyof typeof STATUSES)[]) {
      expect([status, (await listSources(db, { status })).sources.length]).toEqual([status, state.byStatus[status] ?? 0]);
    }
    expect(await lines((page) => reviewQueue(db, page))).toHaveLength(state.inReview);
    // The settings screen shows the month's spend with the same two numbers.
    const month = await spend(db);
    expect(state.spend).toEqual({ calls: month.calls, cost: month.cost });
  });

  it("says of the reading queue how many claims it holds", async () => {
    const { queue } = await dashboard(db);
    // The queue shows one claim at a time. A flag takes a claim out of it, so flagging the claim it shows, again
    // and again, walks it to its end.
    const walked: number[] = [];
    for (let next = queue.next; next !== null && walked.length < 1000; next = (await readingQueue(db)).next) {
      await flagClaim(db, next, ADVISOR, "Walked past.");
      walked.push(next);
    }
    expect(walked).toHaveLength(queue.left);
    // With the flags off again the queue is as it was.
    for (const id of walked) await removeMark(db, id, "FLAGGED", ADVISOR);
    expect((await dashboard(db)).queue).toEqual(queue);
  });

  it("shows zeros for a knowledge base with nothing in it", async () => {
    const empty = await freshDb();
    expect(await dashboard(empty)).toEqual({
      claims: 0,
      byMark: { "source-backed": 0, unverified: 0, read: 0, unread: 0, "specialist-confirmed": 0, flagged: 0, "needs-reverification": 0 },
      queue: { next: null, left: 0, reverify: 0, readToday: 0 },
      inReview: 0,
      sources: 0,
      byStatus: {},
      spend: { calls: 0, cost: 0 },
      cases: 0,
    });
    await empty.close();
  });
});
