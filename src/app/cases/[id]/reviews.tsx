import Link from "next/link";
import { dayOf, torontoDay } from "@/app/day";
import { Submit } from "@/app/submit";
import type { Line } from "@/lib/analysis";
import { LONGEST_NOTE, reviewBy, type Review } from "@/lib/escalations";
import { SPECIALIST_ROLES } from "@/lib/marks";
import { dropReview } from "../actions";
import { ReviewForm } from "../forms";
import { badge, staleNow, type Now } from "./analysed";

// Where the review of a role stands: recorded on the case as it is, recorded on an earlier state of it, or
// outstanding.
export function ReviewStatus({ review }: { review: Review | null }) {
  if (!review) return <span className={`${badge} border-danger text-danger`}>Outstanding</span>;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-muted">
      <span className={`${badge} ${review.current ? "border-line text-muted" : "border-line bg-mark/50 text-ink"}`}>{review.current ? "Recorded" : "Recorded on an earlier state of the case"}</span>
      <span className="whitespace-nowrap">{dayOf(review.reviewedOn)}</span>
    </span>
  );
}

// The reviews of a case on its screen: which of those the newest analysis lists are recorded and which are
// outstanding, every review recorded so far, and the form that records one.
export function Reviewed({ caseId, newest, now, reviews }: { caseId: number; newest: Line | undefined; now: Now; reviews: Review[] }) {
  // The list is the newest analysis's: when that one is out of date, so is the list.
  const stale = newest && staleNow(newest, now);
  return (
    <section aria-labelledby="reviews" className="mt-10">
      <h2 id="reviews" className="scroll-mt-4 font-semibold text-xl">Reviews</h2>
      {!newest && <p className="mt-3 text-muted">An analysis lists who the case goes to: the CPA, the tax lawyer, the corporate lawyer, the MGA, the carrier. The case has not been analysed yet.</p>}
      {newest && newest.sendsTo.length === 0 && <p className="mt-3 text-muted">The newest analysis sends the case to nobody.{stale && " It is out of date: analyse again for the list as the case stands."}</p>}
      {newest && newest.sendsTo.length > 0 && (
        <>
          <p className="mt-3 text-sm text-muted">
            The <Link href={`/cases/${caseId}/analyses/${newest.id}#goes-to`} className="underline underline-offset-4">newest analysis</Link> sends the case to these, each with its reasons there.
            {stale && " It is out of date: analyse again for the list as the case stands."}
          </p>
          <ul className="mt-2 border-t border-line">
            {newest.sendsTo.map((role) => (
              <li key={role} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-line py-2">
                <span className="font-medium">{SPECIALIST_ROLES[role]}</span>
                <ReviewStatus review={reviewBy(reviews, role)} />
              </li>
            ))}
          </ul>
        </>
      )}

      {reviews.length > 0 && (
        <>
          <h3 className="mt-6 font-medium">Recorded ({reviews.length.toLocaleString("en-CA")})</h3>
          <ul className="mt-2 border-t border-line">
            {reviews.map((r) => (
              <li key={r.id} className="border-b border-line py-3">
                <p><span className="font-medium">{SPECIALIST_ROLES[r.role]}</span> <span className="text-sm text-muted">· {dayOf(r.reviewedOn)}</span></p>
                <p className="mt-1 whitespace-pre-line break-words">{r.note}</p>
                {!r.current && <p className="mt-1 text-sm text-danger">Made on an earlier state of the case: the case has changed since.</p>}
                <details className="mt-1">
                  <summary className="cursor-pointer py-1 text-sm text-muted">Take back</summary>
                  <form action={dropReview} className="mt-2">
                    <input type="hidden" name="case" value={caseId} />
                    <input type="hidden" name="review" value={r.id} />
                    <p className="text-sm text-muted">For a review recorded by mistake. The history of the case keeps both lines.</p>
                    <Submit className="mt-2 rounded-md border border-danger px-3 py-1.5 text-sm text-danger hover:bg-bg">Take this review back</Submit>
                  </form>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="mt-4 rounded-md border border-line bg-surface p-4">
        <h3 className="font-medium">Record a review</h3>
        <p className="mb-3 mt-1 text-sm text-muted">
          When a specialist has looked at the case, write down who, when and what they said. There is no specialist login: you record it. It is recorded against the case as it stands now. A review is of this case and puts no mark on a claim of the knowledge base.
        </p>
        <ReviewForm caseId={caseId} roles={Object.entries(SPECIALIST_ROLES)} today={torontoDay(new Date())} longest={LONGEST_NOTE} />
      </div>
    </section>
  );
}
