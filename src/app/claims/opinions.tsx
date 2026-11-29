import { momentAt } from "@/app/day";
import { quiet } from "@/app/field";
import { Submit } from "@/app/submit";
import { SECOND_OPINION_MODEL } from "@/lib/gateway";
import { VERDICTS, type Opinion, type Verdict } from "@/lib/opinions";
import { setOpinionAside } from "./actions";
import { AskOpinion } from "./ask-opinion";

// What each verdict says about the claim.
const MEANS: Record<Verdict, string> = {
  AGREE: "the passages support the claim as it is worded",
  DISAGREE: "the passages do not support the claim as it is worded",
  UNSURE: "the passages shown are not enough to tell",
};

// One opinion as the model gave it. It is drawn as a note in the margin, with a rule down its side, and never
// as one of the labels that show who has checked a claim: an opinion is not a mark.
export function OpinionNote({ opinion: o }: { opinion: Opinion }) {
  return (
    <div className={`border-l-2 pl-3 ${o.doubts ? "border-dashed border-danger" : "border-line"}`}>
      <p className="text-sm font-medium">{VERDICTS[o.verdict]}: {MEANS[o.verdict]}</p>
      <p className="mt-1 whitespace-pre-wrap">{o.reasoning}</p>
      <p className="mt-1 text-sm text-muted">{o.model} · {momentAt(o.at)}</p>
      {o.evidenceChanged && <p className="mt-1 text-sm">The claim&rsquo;s evidence has changed since this opinion was given.</p>}
      {o.setAsideAt && <p className="mt-1 text-sm text-muted">Set aside on {momentAt(o.setAsideAt)} by {o.setAsideBy}.</p>}
    </div>
  );
}

// The button that sets aside an opinion that doubts a claim.
export function SetAside({ opinion }: { opinion: Opinion }) {
  return (
    <form action={setOpinionAside}>
      <input type="hidden" name="claim" value={opinion.claimId} />
      <input type="hidden" name="opinion" value={opinion.id} />
      <Submit className={quiet}>Set this opinion aside</Submit>
    </form>
  );
}

// The second opinions of a claim, newest first, with the button that asks for one. `earlier` also lists the
// opinions before the newest. A claim with no passage has nothing to be judged against, so it has no button.
export function SecondOpinion({ claim, opinions, canAsk, outdated = false, earlier = false }: { claim: number; opinions: Opinion[]; canAsk: boolean; outdated?: boolean; earlier?: boolean }) {
  const [newest, ...older] = opinions;
  // The opinion that keeps the claim in the review queue. It is the newest, unless the model was asked again
  // about the same evidence and agreed: then the doubt before that still stands, and is shown with it.
  const standing = opinions.find((o) => o.doubts);
  const before = older.filter((o) => o !== standing);
  return (
    <section aria-label="Second opinion" className="space-y-3">
      <h2 className="font-semibold text-xl">Second opinion</h2>
      <p className="text-sm text-muted">
        A model from another vendor ({SECOND_OPINION_MODEL}) reads the claim against its passages and says whether they support it. That is a model&rsquo;s reading and not a mark: it sets none and takes none off. An opinion costs a cent or two.
      </p>
      {newest && <OpinionNote opinion={newest} />}
      {standing && standing !== newest && (
        <>
          <p className="text-sm">Asked before about the same evidence, the model did not agree. It has answered both ways, so the earlier opinion still stands:</p>
          <OpinionNote opinion={standing} />
        </>
      )}
      {standing && (
        <div className="flex flex-wrap items-center gap-3">
          <SetAside opinion={standing} />
          <p className="text-sm text-muted">Until then the claim waits in the review queue.</p>
        </div>
      )}
      {/* A model is not asked about a passage that a newer copy of its source has changed: it would judge the old text. */}
      {outdated ? <p>A second opinion can be asked for once the passage that changed is settled.</p>
        : canAsk ? <AskOpinion claim={claim} again={Boolean(newest)} />
        : <p>A second opinion needs a passage to judge the claim against.</p>}
      {earlier && before.length > 0 && (
        <details>
          <summary className="cursor-pointer py-1 text-sm font-medium">Earlier opinions ({before.length})</summary>
          <div className="mt-2 space-y-4">{before.map((o) => <OpinionNote key={o.id} opinion={o} />)}</div>
        </details>
      )}
    </section>
  );
}
