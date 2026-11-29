import { dayAt } from "@/app/day";
import { quiet } from "@/app/field";
import { Submit } from "@/app/submit";
import { quoteIn, type Evidence } from "@/lib/claims";
import { changesHref } from "../sources/[id]/read/reader";
import { quoteAnew, removeQuote } from "./actions";

// What a newer copy of a source did to a passage a claim quotes, and the two ways to settle it: quote the same
// words from the new text when they still stand there, or take the quote off. `reading`: shown in the reading
// queue, which stays on this claim afterwards so that it can be read against what it now rests on.
export function LeftBehind({ claim, e, reading = false }: { claim: number; e: Evidence; reading?: boolean }) {
  if (!e.outdatedBy || !e.outdatedOn) return null;
  const which = (
    <>
      <input type="hidden" name="claim" value={claim} />
      <input type="hidden" name="evidence" value={e.id} />
      {reading && <input type="hidden" name="from" value="reading" />}
    </>
  );
  const at = e.nowText === null ? null : quoteIn(e.nowText, e.quote);
  return (
    <div className="mt-3 border-l-2 border-dashed border-danger pl-3">
      <p className="text-sm font-medium text-danger">
        {e.nowText === null ? `This passage is not in the copy saved on ${dayAt(e.outdatedOn)}.`
          : e.nowText === e.passageText ? `In the copy saved on ${dayAt(e.outdatedOn)} its own words are the same, but the words it stands under, its number or its standing changed.`
          : `In the copy saved on ${dayAt(e.outdatedOn)} it reads:`}
      </p>
      {e.nowText !== null && e.nowText !== e.passageText && (
        <p className="mt-2 whitespace-pre-wrap font-semibold text-[1.0625rem] leading-relaxed">
          {at ? <>{at[0]}<mark className="rounded-sm bg-mark text-ink">{at[1]}</mark>{at[2]}</> : e.nowText}
        </p>
      )}
      <p className="mt-2 text-sm"><a href={changesHref(e)} className="underline underline-offset-4">See it among the changes</a></p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {e.standsNow && (
          <form action={quoteAnew}>
            {which}
            <Submit className="rounded-md border border-accent px-3 py-1.5 text-sm font-medium text-accent hover:bg-surface">The new text says this too: quote it from there</Submit>
          </form>
        )}
        <form action={removeQuote}>
          {which}
          <Submit className={quiet}>Remove this quote</Submit>
        </form>
      </div>
      {!e.standsNow && (
        <p className="mt-2 text-sm text-muted">
          The quoted words are not in the new text. If the claim still holds, add the new words as evidence from the claim&rsquo;s page, then remove this quote.
        </p>
      )}
    </div>
  );
}
