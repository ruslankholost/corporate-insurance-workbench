// The home screen's numbers: the state of the knowledge base at one moment. Each is counted the way the list
// behind it is filtered, so a number and the list it opens agree.
import { claimsByMark, type ClaimsByMark } from "./claims.ts";
import type { Db } from "./db.ts";
import { spend } from "./gateway.ts";
import { readingQueue, type ReadingQueue } from "./marks.ts";
import { reviewCount } from "./review.ts";
import type { Status } from "./sources.ts";

export type Dashboard = {
  // All claims, and how many the claims list shows under each value of its mark filter.
  claims: number;
  byMark: Omit<ClaimsByMark, "total">;
  queue: ReadingQueue;
  // Claims in the review queue.
  inReview: number;
  // All sources, and how many have each status. A status no source has is left out.
  sources: number;
  byStatus: Partial<Record<Status, number>>;
  // Calls to a model since the first of the month, and what they cost in US dollars.
  spend: { calls: number; cost: number };
  // All cases.
  cases: number;
};

export async function dashboard(db: Db): Promise<Dashboard> {
  const [{ total, ...byMark }, queue, inReview, statuses, month, cases] = await Promise.all([
    claimsByMark(db),
    readingQueue(db),
    reviewCount(db),
    db.query<{ status: Status; n: number }>(`select status, count(*)::int as n from sources group by status`),
    spend(db),
    db.query<{ n: number }>(`select count(*)::int as n from cases`),
  ]);
  return {
    claims: total,
    byMark,
    queue,
    inReview,
    sources: statuses.rows.reduce((sum, row) => sum + row.n, 0),
    byStatus: Object.fromEntries(statuses.rows.map((row) => [row.status, row.n])),
    spend: { calls: month.calls, cost: month.cost },
    cases: cases.rows[0].n,
  };
}
