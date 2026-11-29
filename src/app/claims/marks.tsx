import { quiet } from "@/app/field";
import { Submit } from "@/app/submit";
import type { Claim } from "@/lib/claims";
import { MARKS, SPECIALIST_ROLES, type Removable } from "@/lib/marks";
import { takeOff } from "./actions";

const badge = "inline-block rounded border px-1.5 py-0.5 font-sans text-xs font-medium";

// How each of the three marks looks, wherever one is shown.
export const MARK_LOOKS = {
  SOURCE_BACKED: `${badge} border-accent text-accent`,
  READ_BY_ADVISOR: `${badge} border-2 border-ink text-ink`,
  SPECIALIST_CONFIRMED: `${badge} border-ink bg-ink text-bg`,
} as const;

// Who has checked a claim, shown wherever a claim is shown. Each mark has its own words and its own outline, so
// the system's check, the advisor's reading and a specialist's confirmation are never taken for one another,
// with colour or without: a thin outline, a heavy outline, a filled label. The flag is a dashed outline.
// A claim that needs re-verification carries none of the three, and says so in their place.
export function MarkBadges({ claim }: { claim: Pick<Claim, "sourceBacked" | "readByAdvisor" | "confirmedBy" | "flagged" | "needsReverification"> }) {
  return (
    <>
      {claim.needsReverification ? <span className={`${badge} border-2 border-dashed border-danger text-danger`}>Needs re-verification</span>
        : claim.sourceBacked ? <span className={MARK_LOOKS.SOURCE_BACKED}>{MARKS.SOURCE_BACKED}</span>
        : <span className={`${badge} border-danger text-danger`}>Unverified</span>}
      {claim.readByAdvisor && <span className={MARK_LOOKS.READ_BY_ADVISOR}>{MARKS.READ_BY_ADVISOR}</span>}
      {claim.confirmedBy.length > 0 && (
        <span className={MARK_LOOKS.SPECIALIST_CONFIRMED}>{MARKS.SPECIALIST_CONFIRMED}: {claim.confirmedBy.map((role) => SPECIALIST_ROLES[role]).join(", ")}</span>
      )}
      {claim.flagged && <span className={`${badge} border-dashed border-danger text-danger`}>{MARKS.FLAGGED}</span>}
    </>
  );
}

// The button that takes a mark off a claim: the read mark, the specialists' confirmations or the flag.
export function TakeOff({ claim, mark, children }: { claim: number; mark: Removable; children: React.ReactNode }) {
  return (
    <form action={takeOff}>
      <input type="hidden" name="claim" value={claim} />
      <input type="hidden" name="mark" value={mark} />
      <Submit className={quiet}>{children}</Submit>
    </form>
  );
}
