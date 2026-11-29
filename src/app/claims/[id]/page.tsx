import Link from "next/link";
import { notFound } from "next/navigation";
import { dayAt, dayOf, momentAt, torontoDay } from "@/app/day";
import { Help } from "@/app/explain/help";
import { field, quiet } from "@/app/field";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Submit } from "@/app/submit";
import { Work } from "@/app/work";
import { CLAIM_TYPES, RELATIONS, getClaim, whyUnverified, type Evidence } from "@/lib/claims";
import { conceptName, conceptsOf, listConcepts } from "@/lib/concepts";
import { db } from "@/lib/db";
import { MARKS, SPECIALIST_ROLES, markHistory, standing, type MarkEvent } from "@/lib/marks";
import { secondOpinions } from "@/lib/opinions";
import { ownerOrLogin } from "@/lib/owner";
import { AUTHORITY_LEVELS, TOPICS, VISIBILITIES, type Visibility } from "@/lib/sources";
import { Badges } from "../../sources/badges";
import { NotYetInForce, changesHref, passageHref, pinpoint } from "../../sources/[id]/read/reader";
import { changeClaimVisibility, collectEvidence, fileClaimUnder, recordConfirmation, removeClaim, removeQuote, takeClaimFrom } from "../actions";
import { MarkBadges, TakeOff } from "../marks";
import { LeftBehind } from "../outdated";
import { SecondOpinion } from "../opinions";

export const dynamic = "force-dynamic";
// The second opinion is asked for from this page, and the app waits up to 75 seconds for the model.
export const maxDuration = 90;
export const generateMetadata = titled("Claim");

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-2 sm:grid sm:grid-cols-[11rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

// What the system found when it looked for the quote in the stored passage.
function Checked({ e }: { e: Evidence }) {
  if (!e.found) return <p className="text-sm text-danger">These words are not in the stored passage, so they count for nothing.</p>;
  if (e.outdatedBy) return <p className="text-sm text-muted">These words stood in the passage, in the copy saved on {dayAt(e.retrievedAt)}.</p>;
  return (
    <p className="text-sm text-muted">
      These words stand in the passage, in the copy saved on {dayAt(e.retrievedAt)}.
      {e.relation === "SUPPORTS" && !e.backs && ` ${AUTHORITY_LEVELS[e.authorityLevel]} does not make a legal or tax claim source-backed.`}
    </p>
  );
}

// A specialist's confirmation in one line: the role, the name when it was given, the day.
const confirmationLine = (e: MarkEvent) => `${SPECIALIST_ROLES[e.role!]}${e.name ? `, ${e.name}` : ""} · confirmed on ${dayOf(e.confirmedOn!)}`;

export default async function ClaimPage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const id = Number((await params).id);
  const claim = Number.isSafeInteger(id) && id > 0 ? await getClaim(db(), id) : null;
  if (!claim) notFound();
  const why = whyUnverified(claim);
  const history = await markHistory(db(), claim.id);
  const { flag, read, confirmations } = standing(history);
  const opinions = await secondOpinions(db(), claim.id);
  const concepts = await conceptsOf(db(), claim.id);
  const otherConcepts = (await listConcepts(db())).filter((c) => !concepts.some((filed) => filed.id === c.id));
  const today = torontoDay(new Date());
  const onContract = claim.evidence.some((e) => e.contractBound);
  const other: Visibility = claim.visibility === "PRIVATE" ? "PUBLIC_ELIGIBLE" : "PRIVATE";

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/claims" className="underline underline-offset-4">All claims</Link></p>
        <p className="mt-3 text-sm text-muted">Claim {claim.id}</p>
        <h1 className="mt-1 font-semibold text-2xl">{claim.statement}</h1>
        <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
          <MarkBadges claim={claim} />
          {why && <span className="text-sm">{why}</span>}
          <Help kind="CLAIM" id={claim.id} />
        </p>
        {flag && (
          <div className="mt-4 border-l-2 border-danger pl-3">
            <p className="text-sm font-medium">Flagged on {momentAt(flag.at)}: the passage does not say this</p>
            <p className="mt-1">{flag.note}</p>
            <div className="mt-2"><TakeOff claim={claim.id} mark="FLAGGED">Clear the flag</TakeOff></div>
          </div>
        )}

        <dl className="mt-6 divide-y divide-line border-y border-line">
          <Fact label="Type">{CLAIM_TYPES[claim.type]}</Fact>
          <Fact label="Topics">{claim.topics.map((t) => TOPICS[t]).join(", ")}</Fact>
          <Fact label="Concepts">
            {concepts.length === 0 ? <p className="text-muted">Not filed under a concept.</p> : (
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {concepts.map((c) => <li key={c.id}><Link href={`/concepts/${c.id}`} className="underline underline-offset-4">{conceptName(c)}</Link></li>)}
              </ul>
            )}
            <details className="mt-1">
              <summary className="cursor-pointer py-1 text-sm text-muted">Change</summary>
              <ul className="mt-1 space-y-2">
                {concepts.map((c) => (
                  <li key={c.id}>
                    <form action={takeClaimFrom} className="flex items-center justify-between gap-3">
                      <input type="hidden" name="claim" value={claim.id} />
                      <input type="hidden" name="concept" value={c.id} />
                      <span className="min-w-0 text-sm">{conceptName(c)}<span className="text-muted"> · filed by {c.filedBy ? "a model" : "you"}</span></span>
                      <Submit className={`${quiet} shrink-0`}>Remove</Submit>
                    </form>
                  </li>
                ))}
              </ul>
              <form action={fileClaimUnder} className="mt-3 flex items-end gap-3">
                <input type="hidden" name="claim" value={claim.id} />
                <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
                  <span className="text-muted">File under</span>
                  <select name="concept" required defaultValue="" className={field}>
                    <option value="" disabled>Choose a concept</option>
                    {otherConcepts.map((c) => <option key={c.id} value={c.id}>{conceptName(c)}</option>)}
                  </select>
                </label>
                <Submit className={`${quiet} shrink-0`}>Add</Submit>
              </form>
            </details>
          </Fact>
          <Fact label="Valid as of">{dayOf(claim.asOf)}</Fact>
          <Fact label="Saved">{dayAt(claim.createdAt)}</Fact>
          <Fact label="Written by">{claim.draftedBy ? `A model: ${claim.draftedBy}, prompt ${claim.promptVersion}` : "The advisor"}</Fact>
        </dl>

        <h2 className="mt-10 font-semibold text-xl">{claim.evidence.length === 0 ? "Evidence" : `Evidence (${claim.evidence.length})`}</h2>
        {claim.evidence.length === 0 && <p className="mt-3 text-muted">No words from a source are attached to this claim.</p>}
        <ul className="mt-3 space-y-6">
          {claim.evidence.map((e) => (
            <li key={e.id} className="border-t border-line pt-4">
              <p className="text-sm font-semibold">{RELATIONS[e.relation]}</p>
              {/* A plain link, so the browser itself goes to the passage and marks it. A quote that a newer copy left
                  behind leads to the two copies side by side: the reader shows the newer one. */}
              <a href={e.outdatedBy ? changesHref(e) : passageHref(e.sourceId, e.unit, e.anchor)} className="mt-1 block font-medium underline underline-offset-4">
                {e.title}{pinpoint(e) && <span className="font-semibold"> · {pinpoint(e)}</span>}
              </a>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <span>{AUTHORITY_LEVELS[e.authorityLevel]}</span>
                {e.notInForce && <NotYetInForce />}
                <Badges source={e} />
                <Help kind="PASSAGE" id={e.passageId} />
              </p>
              <blockquote className="mt-3 border-l-2 border-accent pl-3 font-semibold text-[1.0625rem] leading-relaxed">{e.quote}</blockquote>
              <div className="mt-2"><Checked e={e} /></div>
              {e.outdatedBy ? <LeftBehind claim={claim.id} e={e} /> : (
                <form action={removeQuote} className="mt-3">
                  <input type="hidden" name="claim" value={claim.id} />
                  <input type="hidden" name="evidence" value={e.id} />
                  <button type="submit" className={quiet}>Remove this quote</button>
                </form>
              )}
            </li>
          ))}
        </ul>
        <form action={collectEvidence} className="mt-6">
          <input type="hidden" name="id" value={claim.id} />
          <button type="submit" className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">Add evidence</button>
          <p className="mt-2 text-sm text-muted">The search opens. Find the passage, open it, select the words to quote and save them for this claim.</p>
        </form>

        <div className="mt-10"><SecondOpinion claim={claim.id} opinions={opinions} canAsk={claim.evidence.length > 0} outdated={claim.needsReverification} earlier /></div>

        <h2 className="mt-10 font-semibold text-xl">Read by advisor</h2>
        {read ? (
          <div className="mt-3 flex flex-wrap items-center gap-4">
            <p>Read on {momentAt(read.at)}</p>
            <TakeOff claim={claim.id} mark="READ_BY_ADVISOR">Remove the read mark</TakeOff>
          </div>
        ) : (
          <p className="mt-3">
            Not read yet.{" "}
            {claim.evidence.length === 0 ? "A claim is read against its passages, and this one has none." : (
              <>The mark is set on the screen that shows the passages: <Link href={`/reading?claim=${claim.id}`} className="underline underline-offset-4">read this claim against its passages</Link>.</>
            )}
          </p>
        )}

        <h2 className="mt-10 font-semibold text-xl">Specialist confirmation</h2>
        {confirmations.length === 0 ? <p className="mt-3">No specialist has confirmed this claim.</p> : (
          <ul className="mt-3 space-y-2">
            {confirmations.map((e) => (
              <li key={e.id}>
                <p>{confirmationLine(e)}</p>
                {e.note && <p className="text-sm">{e.note}</p>}
                <p className="text-sm text-muted">Recorded on {momentAt(e.at)}</p>
              </li>
            ))}
          </ul>
        )}
        {confirmations.length > 0 && (
          <div className="mt-3">
            <TakeOff claim={claim.id} mark="SPECIALIST_CONFIRMED">{confirmations.length === 1 ? "Withdraw the confirmation" : "Withdraw the confirmations"}</TakeOff>
          </div>
        )}
        {claim.needsReverification && <p className="mt-3 text-sm text-muted">A confirmation can be recorded once the passage that changed is settled.</p>}
        <details className="mt-3" hidden={claim.needsReverification}>
          <summary className="cursor-pointer py-1 text-sm font-medium">Record a confirmation</summary>
          <form action={recordConfirmation} className="mt-2 space-y-3">
            <input type="hidden" name="claim" value={claim.id} />
            <p className="text-sm text-muted">Enter what a specialist told you about this claim. A model&rsquo;s answer is not a confirmation.</p>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex min-w-0 flex-col gap-1 text-sm">
                <span className="text-muted">Role</span>
                <select name="role" required defaultValue="" className={field}>
                  <option value="" disabled>Choose</option>
                  {Object.entries(SPECIALIST_ROLES).map(([code, text]) => <option key={code} value={code}>{text}</option>)}
                </select>
              </label>
              <label className="flex min-w-0 flex-col gap-1 text-sm">
                <span className="text-muted">Confirmed on</span>
                <input type="date" name="confirmedOn" required defaultValue={today} max={today} className={field} />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Name (optional)</span>
              <input name="name" maxLength={2000} autoComplete="off" className={field} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">Note (optional)</span>
              <textarea name="note" maxLength={2000} rows={2} className={field} />
            </label>
            <Submit className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">Record confirmation</Submit>
          </form>
        </details>

        <h2 className="mt-10 font-semibold text-xl">Visibility</h2>
        {onContract ? (
          <p className="mt-3">Private. This claim quotes material held under an MGA or carrier contract, so it cannot be marked for public use.</p>
        ) : (
          <form action={changeClaimVisibility} className="mt-3 flex flex-wrap items-center gap-4">
            <p>{VISIBILITIES[claim.visibility]}</p>
            <input type="hidden" name="id" value={claim.id} />
            <input type="hidden" name="visibility" value={other} />
            <button type="submit" className={quiet}>{other === "PRIVATE" ? "Make private" : "Mark as eligible for public use"}</button>
          </form>
        )}

        <h2 className="mt-10 font-semibold text-xl">History of the marks</h2>
        {history.length === 0 ? <p className="mt-3 text-muted">No mark has been set on this claim.</p> : (
          <ol className="mt-3 divide-y divide-line border-y border-line text-sm">
            {history.map((e) => (
              <li key={e.id} className="py-2">
                <p><span className="font-medium">{MARKS[e.mark]}</span>: {e.action === "SET" ? "set" : "removed"} · {momentAt(e.at)} · by {e.who === "system" ? "the system" : e.who}</p>
                {e.role && <p className="text-muted">{confirmationLine(e)}</p>}
                {e.note && <p className="text-muted">{e.note}</p>}
              </li>
            ))}
          </ol>
        )}

        {/* Two steps, so that one stray tap deletes nothing. */}
        <details className="mt-10 border-t border-line pt-4 text-sm">
          <summary className="cursor-pointer text-muted">Delete this claim</summary>
          <form action={removeClaim} className="mt-3">
            <input type="hidden" name="id" value={claim.id} />
            <p>The claim, its {claim.evidence.length === 1 ? "quote" : "quotes"}, its second opinions and the history of its marks are removed for good. The sources stay as they are.</p>
            <button type="submit" className="mt-3 rounded-md border border-danger px-3 py-1.5 text-danger hover:bg-surface">Delete claim {claim.id}</button>
          </form>
        </details>
      </Work>
    </>
  );
}
