import Link from "next/link";
import { notFound } from "next/navigation";
import { MarkBadges, TakeOff } from "@/app/claims/marks";
import { LeftBehind } from "@/app/claims/outdated";
import { SecondOpinion } from "@/app/claims/opinions";
import { dayAt, dayOf, momentAt } from "@/app/day";
import { Help } from "@/app/explain/help";
import { field, quiet } from "@/app/field";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Submit } from "@/app/submit";
import { Work } from "@/app/work";
import { CLAIM_TYPES, RELATIONS, getClaim, quoteIn, type Evidence } from "@/lib/claims";
import { db } from "@/lib/db";
import { markHistory, readingQueue, standing } from "@/lib/marks";
import { secondOpinions } from "@/lib/opinions";
import { reviewCount } from "@/lib/review";
import { ownerOrLogin } from "@/lib/owner";
import { AUTHORITY_LEVELS, TOPICS } from "@/lib/sources";
import { Badges } from "../sources/badges";
import { first } from "../sources/filter-select";
import { NotYetInForce, changesHref, passageHref, pinpoint } from "../sources/[id]/read/reader";
import { flagAsNotSaid, recordRead, skipForNow } from "./actions";

export const dynamic = "force-dynamic";
// The second opinion is asked for from this screen, and the app waits up to 75 seconds for the model.
export const maxDuration = 90;
export const generateMetadata = titled("Reading queue");

const primary = "w-full rounded-md bg-accent px-4 py-3 text-base font-medium text-on-accent hover:opacity-90 sm:w-auto";

// One passage a claim rests on: where it stands, its own words as stored, and the quoted words marked in them.
// When a newer copy of the source left the quote behind, what that copy has in the passage's place comes with it.
function Passage({ claim, e }: { claim: number; e: Evidence }) {
  const at = quoteIn(e.passageText, e.quote);
  return (
    <li className="border-t border-line pt-4">
      <p className="text-sm font-semibold">{RELATIONS[e.relation]}</p>
      {/* A plain link, so the browser itself goes to the passage in the reader and marks it. */}
      <a href={e.outdatedBy ? changesHref(e) : passageHref(e.sourceId, e.unit, e.anchor)} className="mt-1 block font-medium underline underline-offset-4">
        {e.title}{pinpoint(e) && <span className="font-semibold"> · {pinpoint(e)}</span>}
      </a>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        <span>{AUTHORITY_LEVELS[e.authorityLevel]}</span>
        {e.notInForce && <NotYetInForce />}
        <Badges source={e} />
        <Help kind="PASSAGE" id={e.passageId} />
      </p>
      <p className="mt-3 whitespace-pre-wrap font-semibold text-[1.0625rem] leading-relaxed">
        {at ? <>{at[0]}<mark className="rounded-sm bg-mark text-ink">{at[1]}</mark>{at[2]}</> : e.passageText}
      </p>
      {!e.found && (
        <div className="mt-3 text-sm">
          <p className="text-danger">The saved quote is not in this passage:</p>
          <blockquote className="mt-1 border-l-2 border-danger pl-3 font-semibold">{e.quote}</blockquote>
        </div>
      )}
      <p className="mt-2 text-sm text-muted">Text of the copy saved on {dayAt(e.retrievedAt)}.</p>
      <LeftBehind claim={claim} e={e} reading />
    </li>
  );
}

// The screen that shows a claim with its passages: the only place the read mark is set from. Without a claim in
// the address it is the reading queue, and shows the claim whose turn it is.
export default async function Reading({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const named = first((await searchParams).claim);
  const queue = await readingQueue(db());
  const id = named ? Number(named) : queue.next;
  const claim = id !== null && Number.isSafeInteger(id) && id > 0 ? await getClaim(db(), id) : null;
  if (named && !claim) notFound();
  const { flag, read } = standing(claim ? await markHistory(db(), claim.id) : []);
  const opinions = claim ? await secondOpinions(db(), claim.id) : [];
  const inReview = await reviewCount(db());
  const doubted = opinions.some((o) => o.doubts);
  const secondOpinion = claim && <div className="mt-8 border-t border-line pt-6"><SecondOpinion claim={claim.id} opinions={opinions} canAsk outdated={claim.needsReverification} /></div>;

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm text-muted">{named ? <Link href="/reading" className="underline underline-offset-4">Reading queue</Link> : "Reading queue"}</p>
        <p className="mt-1 text-sm">
          <span className="font-medium">{queue.left.toLocaleString("en-CA")} left to read</span>{queue.reverify > 0 && `, ${queue.reverify} of them to verify again`} · {queue.readToday} read today ·{" "}
          <Link href="/review" className="underline underline-offset-4">{inReview} in the review queue</Link>
        </p>

        {!claim ? (
          <>
            <h1 className="mt-6 font-semibold text-2xl">Nothing is waiting to be read</h1>
            <p className="mt-2 text-muted">
              A claim comes here once it has words quoted from a source. To make one, open a passage in the reader and select the words to quote.
            </p>
            <p className="mt-4"><Link href="/claims" className="underline underline-offset-4">All claims</Link></p>
          </>
        ) : (
          <>
            <p className="mt-6 text-sm text-muted">
              <Link href={`/claims/${claim.id}`} className="underline underline-offset-4">Claim {claim.id}</Link> · {CLAIM_TYPES[claim.type]} · {claim.topics.map((t) => TOPICS[t]).join(", ")} · as of {dayOf(claim.asOf)}
              {claim.draftedBy && " · drafted by a model"}
            </p>
            <h1 className="mt-1 font-semibold text-2xl">{claim.statement}</h1>
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1"><MarkBadges claim={claim} /><Help kind="CLAIM" id={claim.id} /></p>
            {claim.needsReverification && (
              <p className="mt-3 border-l-2 border-dashed border-danger pl-3 text-sm">
                A newer copy of a source changed a passage this claim quotes. The marks it carried came off and are kept in its history.
                Look at what changed below and settle each such quote; then read the claim against the new text.
              </p>
            )}

            {claim.evidence.length === 0 ? (
              <p className="mt-8">
                No passage is attached to this claim, so there is nothing to read it against.{" "}
                <Link href={`/claims/${claim.id}`} className="underline underline-offset-4">Open the claim</Link> to add evidence.
              </p>
            ) : (
              <>
                <h2 className="mt-8 font-semibold text-xl">{claim.evidence.length === 1 ? "The passage it rests on" : `The ${claim.evidence.length} passages it rests on`}</h2>
                <ol className="mt-3 space-y-6">{claim.evidence.map((e) => <Passage key={e.id} claim={claim.id} e={e} />)}</ol>

                {/* What the other model made of the same passages. A doubt that stands is a warning, and comes before the
                    advisor's own buttons. Anything else comes after them: the read mark is the advisor's own reading,
                    and a model's agreement shown first would be read in its place. */}
                {doubted && secondOpinion}

                <section aria-label="Your reading" className="mt-8 space-y-4 border-t border-line pt-6">
                  {flag ? (
                    <>
                      <p className="font-medium">Flagged for review on {momentAt(flag.at)}</p>
                      <blockquote className="border-l-2 border-danger pl-3">{flag.note}</blockquote>
                      <TakeOff claim={claim.id} mark="FLAGGED">Clear the flag</TakeOff>
                      <p className="text-sm text-muted">With the flag cleared, the claim waits to be read again.</p>
                    </>
                  ) : read ? (
                    <>
                      <p className="font-medium">Read by advisor on {momentAt(read.at)}</p>
                      <TakeOff claim={claim.id} mark="READ_BY_ADVISOR">Remove the read mark</TakeOff>
                    </>
                  ) : (
                    <>
                      {/* The form carries the quotes shown above. The mark is refused if the claim's evidence is no longer these. */}
                      {claim.needsReverification ? <p className="font-medium">Settle the passage that changed, above. The claim can be marked as read after that.</p> : (
                        <form action={recordRead}>
                          <input type="hidden" name="claim" value={claim.id} />
                          {claim.evidence.map((e) => <input key={e.id} type="hidden" name="shown" value={e.id} />)}
                          <Submit className={primary}>I have read it: the passage says this</Submit>
                        </form>
                      )}
                      <details>
                        <summary className="cursor-pointer py-1 font-medium">The passage does not say this</summary>
                        <form action={flagAsNotSaid} className="mt-2 space-y-3">
                          <input type="hidden" name="claim" value={claim.id} />
                          <label className="flex flex-col gap-1 text-sm">
                            <span className="text-muted">What the passage says instead, or what is missing</span>
                            <textarea name="note" required maxLength={2000} rows={3} className={field} />
                          </label>
                          <Submit className="rounded-md border border-danger px-3 py-2 text-sm text-danger hover:bg-surface">Flag for review</Submit>
                        </form>
                      </details>
                      {/* Offered in the queue, while another claim waits behind this one. */}
                      {!named && queue.left > 1 && (
                        <form action={skipForNow}>
                          <input type="hidden" name="claim" value={claim.id} />
                          <Submit className={quiet}>Skip for now</Submit>
                        </form>
                      )}
                    </>
                  )}
                </section>
                {!doubted && secondOpinion}
              </>
            )}
          </>
        )}
      </Work>
    </>
  );
}
