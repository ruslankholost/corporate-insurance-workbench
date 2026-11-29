// Escalations module: the reviews of a case by specialists. An analysis lists who a case goes to and why
// (src/lib/analysis.ts). Here the advisor records that one of them has looked at the case: the role, the day and
// a note in his own words. There is no specialist login and no field for a name; the note passes the check for
// identifying data as every free text of a case does. A review is recorded against the state of the case at
// that moment: once the case changes, the review is of an earlier state, and says so.
// A recorded review is about a case. It is not a mark on a claim of the knowledge base ("specialist-confirmed",
// src/lib/marks.ts), and nothing here writes one.
import { stateOf } from "./analysis.ts";
import { change, isId, noCase, refuseIdentifying } from "./cases.ts";
import { isDay, outside, torontoDay } from "./checks.ts";
import type { Db } from "./db.ts";
import type { Gateway } from "./gateway.ts";
import { SPECIALIST_ROLES, type SpecialistRole } from "./marks.ts";

export const LONGEST_NOTE = 2000;

// What the advisor enters: who looked at the case, on which day (2026-11-12), and what they said.
export type NewReview = { role: SpecialistRole; reviewedOn: string; note: string };
// `current`: the case is still what it was when the review was recorded.
export type Review = NewReview & { id: number; recordedAt: Date; current: boolean };

// Records a review of the case as it stands. The note is free text, so it is checked first.
export async function recordReview(db: Db, models: Gateway, caseId: number, review: NewReview): Promise<number> {
  const note = typeof review.note === "string" ? review.note.trim() : "";
  if (!Object.hasOwn(SPECIALIST_ROLES, review.role)) throw new Error(outside("role", review.role, SPECIALIST_ROLES));
  if (!isDay(review.reviewedOn)) throw new Error("The day of the review must be a day such as 2026-11-12");
  // A review is of a day that has come, as Toronto counts days.
  if (review.reviewedOn > torontoDay(new Date())) throw new Error("The day of a review cannot be later than today");
  if (!note) throw new Error("A review needs a note: what the specialist looked at and what they said");
  if (note.length > LONGEST_NOTE) throw new Error(`A note runs to ${LONGEST_NOTE} characters at most`);
  const state = await stateOf(db, caseId);
  await refuseIdentifying(models, note);
  const id = await change(db, caseId, `Review recorded: ${SPECIALIST_ROLES[review.role]}, ${review.reviewedOn}`,
    `insert into case_reviews (case_id, role, reviewed_on, note, case_state) select c.id, $3, $4::date, $5, $6 from cases c where c.id = $1`,
    [review.role, review.reviewedOn, note, state]);
  if (id === null) throw noCase(caseId);
  return id;
}

// Takes a review back: one recorded by mistake, or under the wrong role. The history of the case keeps both lines.
export async function removeReview(db: Db, caseId: number, reviewId: number): Promise<void> {
  const review = isId(caseId) && isId(reviewId)
    ? (await db.query<{ role: SpecialistRole; reviewedOn: string }>(`select role, to_char(reviewed_on, 'YYYY-MM-DD') as "reviewedOn" from case_reviews where id = $2 and case_id = $1`, [caseId, reviewId])).rows[0]
    : undefined;
  if (!review) throw new Error(`Case ${caseId} has no such review`);
  await change(db, caseId, `Review removed: ${SPECIALIST_ROLES[review.role]}, ${review.reviewedOn}`, `delete from case_reviews where id = $3 and case_id = $1`, [reviewId]);
}

// The reviews recorded for a case, newest first, each with whether the case is still what it was made on.
export async function listReviews(db: Db, caseId: number): Promise<Review[]> {
  if (!isId(caseId)) return [];
  const { rows } = await db.query<Omit<Review, "current"> & { caseState: string }>(
    `select id::int as id, role, to_char(reviewed_on, 'YYYY-MM-DD') as "reviewedOn", note, recorded_at as "recordedAt", case_state as "caseState"
     from case_reviews where case_id = $1 order by id desc`,
    [caseId],
  );
  if (rows.length === 0) return [];
  const now = await stateOf(db, caseId);
  return rows.map(({ caseState, ...review }) => ({ ...review, current: caseState === now }));
}

// The review that stands for a role, out of those of a case (newest first): the newest made on the case as it
// stands, or else the newest. Null when none is recorded: the review is outstanding.
export const reviewBy = (reviews: Review[], role: SpecialistRole): Review | null =>
  reviews.find((r) => r.role === role && r.current) ?? reviews.find((r) => r.role === role) ?? null;
