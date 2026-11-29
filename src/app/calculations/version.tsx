import Link from "next/link";
import { MarkBadges } from "@/app/claims/marks";
import { dayAt, dayOf } from "@/app/day";
import { passageHref, pinpoint } from "@/app/sources/[id]/read/reader";
import { ESTIMATE } from "@/lib/calculations";
import type { Claim, Evidence } from "@/lib/claims";
import { money } from "@/lib/money";
import { RULES, RULE_STATUSES, figuresOf, readBy, type FederalAmount, type Pinned, type ReadBy, type Version } from "@/lib/rules";
import { STATUSES } from "@/lib/sources";

export const badge = "inline-block rounded border px-1.5 py-0.5 font-sans text-xs font-medium";

// What every screen with a result on it says of the result.
export function Estimate() {
  return <p className="mt-4 rounded-md border border-line bg-mark/50 px-3 py-2 text-sm font-medium">{ESTIMATE}</p>;
}

// What a version applies to, in words: the taxation years that begin within its days, or, for a rule read by
// days or by the day of a death, the days or the deaths themselves.
const APPLIES_TO: Record<ReadBy, string> = { year: "Taxation years that begin", day: "Days", death: "Deaths" };
export const yearsOf = (v: Pick<Version, "rule" | "from" | "to">) =>
  `${APPLIES_TO[readBy(v.rule)]} on or after ${dayOf(v.from)}${v.to ? ` and before ${dayOf(v.to)}` : ""}`;

// A place of the library, one press from its passage: the source, and the place in the document's own terms.
function Pinpoint({ pin }: { pin: Pinned }) {
  const where = pin.unit ? pinpoint({ ...pin, unit: pin.unit, place: pin.where }) || "the passage" : null;
  return (
    <span>
      {pin.title ?? pin.source}{" · "}
      {where && pin.unit ? <a href={passageHref(pin.source, pin.unit, pin.place)} className="underline underline-offset-4">{where}</a> : <span className="text-danger">the library no longer has this place</span>}
    </span>
  );
}

// The amounts of the federal Act that rules of a province take and those they leave out: what is done with
// each, where the province's own Act says so, and where the federal Act has the amount.
export function FederalAmounts({ amounts }: { amounts: FederalAmount<Pinned>[] }) {
  return (
    <ul className="mt-2 border-t border-line">
      {amounts.map((amount) => (
        <li key={`${amount.provision} ${amount.by.place}`} className="border-b border-line py-3 text-sm">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className={`${badge} ${amount.taken ? "border-line text-muted" : "border-ink"}`}>{amount.taken ? "Takes" : "Leaves out"}</span>
            <span className="font-medium">{amount.provision} of the federal Act</span>
          </p>
          <p className="mt-1 break-words">{amount.how}</p>
          <p className="mt-1 break-words text-muted">Said at <Pinpoint pin={amount.by} />. The federal amount: <Pinpoint pin={amount.at} />.</p>
        </li>
      ))}
    </ul>
  );
}

// A version of a rule: its figures, the taxation years it applies to, what it is in law, and the claim it
// rests on with the marks that claim carries now and the words it quotes, each one press from its passage.
// `asUsed`: the version is shown as a run used it, and `unverified` is what was so when the run was made.
export function RuleVersion({ version, claim, asUsed }: { version: Version & { unverified: boolean; federal?: FederalAmount<Pinned>[] }; claim: (Claim & { evidence: Evidence[] }) | null; asUsed?: boolean }) {
  const figures = figuresOf(version.rule);
  return (
    <li className="border-b border-line py-4">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">{RULES[version.rule].title}</span>
        <span className={`${badge} ${version.status === "ENACTED" ? "border-line text-muted" : "border-danger text-danger"}`}>{RULE_STATUSES[version.status]}</span>
        {version.unverified && <span className={`${badge} border-danger text-danger`}>Unverified</span>}
      </p>
      <dl className="mt-2 text-sm">
        {/* In the order the rule names its figures: the table keeps them in an order of its own. */}
        {Object.entries(figures).map(([key, about]) => (
          <div key={key} className="flex flex-wrap gap-x-2">
            <dt className="text-muted">{about.label}:</dt>
            <dd className="font-medium">{version.figures[key] === undefined ? "not given" : about.money ? money(version.figures[key]) : version.figures[key]}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-1 text-sm text-muted">{yearsOf(version)} · version {version.version}</p>
      {version.federal && version.federal.length > 0 && <FederalAmounts amounts={version.federal} />}
      {version.unverified && (
        <p className="mt-2 text-sm text-danger">
          {asUsed ? "When this run was made, the claim behind this version was not source-backed, or was flagged for review."
            : claim?.flagged ? "The claim this version rests on is flagged for review. A run that uses the version says it is unverified."
            : "The claim this version rests on is not source-backed. A run that uses the version says it is unverified."}
        </p>
      )}

      {claim === null ? <p className="mt-2 text-sm text-danger">The claim this version rested on is no longer in the base.</p> : (
        <div className="mt-3 border-l-2 border-line pl-3 text-sm">
          <p className="text-muted">Rests on claim {claim.id}{asUsed ? ", with the marks it carries now" : ""}:</p>
          <Link href={`/claims/${claim.id}`} className="mt-1 block underline-offset-4 hover:underline">{claim.statement}</Link>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"><MarkBadges claim={claim} /></p>
          {claim.evidence.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer py-1 text-muted">The words it quotes ({claim.evidence.length})</summary>
              <ul className="mt-1 space-y-3">
                {claim.evidence.map((e) => (
                  <li key={e.id} className="break-words">
                    <q>{e.quote}</q>
                    {!e.found && <span className="text-danger"> Not found in the stored passage.</span>}
                    <span className="mt-0.5 block text-muted">
                      {e.title}{" · "}
                      {/* A plain link, so the browser itself goes to the passage and marks it. */}
                      <a href={passageHref(e.sourceId, e.unit, e.anchor)} className="underline underline-offset-4">{pinpoint(e) || "the passage"}</a>
                      {" · "}<span className={e.status === "CURRENT" ? "" : "text-danger"}>{STATUSES[e.status]}</span> · copy saved {dayAt(e.retrievedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </li>
  );
}
