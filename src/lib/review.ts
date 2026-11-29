// The review queue: where a claim waits when something says its passages do not bear it out. Two things send a
// claim here: the advisor's flag "the passage does not say this" (src/lib/marks.ts), and a second opinion that
// disagrees or is unsure (src/lib/opinions.ts). Nothing is stored for the queue itself: who waits is read off
// the flags and the opinions every time.
import { CLAIM_COLUMNS, type Claim } from "./claims.ts";
import type { Db } from "./db.ts";
import { stands } from "./marks.ts";
import { DOUBTS, OPINION_COLUMNS, type Opinion } from "./opinions.ts";

// A claim that waits for review, with why: the advisor's flag (the note, when it was set and under which
// address), the other model's doubt, or both.
export type Waiting = Claim & { flag: { note: string; at: Date; who: string } | null; doubt: Opinion | null };

// SQL: the claims in the review queue, each once, with the flag (flag) and the doubting opinion (o) it carries.
const IN_REVIEW = `claims c
  left join claim_events flag on flag.claim_id = c.id and flag.mark = 'FLAGGED' and ${stands("flag")}
  left join second_opinions o on o.claim_id = c.id and ${DOUBTS}
  where flag.id is not null or o.id is not null`;

// How many claims a page of the review queue shows.
export const REVIEW_PER_PAGE = 50;

// The review queue, a page at a time. The claims the advisor flagged come first, the one flagged first on top:
// that is the advisor's own word. Then the claims only the other model doubts: those it disagrees with before
// those it is unsure of, the oldest opinion first.
export async function reviewQueue(db: Db, page = 1): Promise<Waiting[]> {
  const from = (Number.isSafeInteger(page) && page > 0 ? page - 1 : 0) * REVIEW_PER_PAGE;
  const { rows } = await db.query<Claim & { flagNote: string | null; flaggedAt: Date; flaggedBy: string; doubt: number | null }>(
    `select ${CLAIM_COLUMNS}, flag.note as "flagNote", flag.at as "flaggedAt", flag.who as "flaggedBy", o.id::int as doubt
     from ${IN_REVIEW}
     order by case when flag.id is not null then 0 when o.verdict = 'DISAGREE' then 1 else 2 end, coalesce(flag.id, o.id)
     limit ${REVIEW_PER_PAGE} offset $1`,
    [from],
  );
  // A claim and an opinion have columns of the same name, so the opinions are read on their own.
  const doubts = await db.query<Opinion>(`select ${OPINION_COLUMNS} from second_opinions o where o.id = any ($1::bigint[])`, [rows.map((row) => row.doubt).filter((id) => id !== null)]);
  return rows.map(({ flagNote, flaggedAt, flaggedBy, doubt, ...claim }) => ({
    ...claim,
    flag: flagNote === null ? null : { note: flagNote, at: flaggedAt, who: flaggedBy },
    doubt: doubts.rows.find((opinion) => opinion.id === doubt) ?? null,
  }));
}

// How many claims wait in the review queue.
export async function reviewCount(db: Db): Promise<number> {
  return (await db.query<{ n: number }>(`select count(*)::int as n from ${IN_REVIEW}`)).rows[0].n;
}
