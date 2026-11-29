import Link from "next/link";
import { MarkBadges } from "@/app/claims/marks";
import { passageHref, pinpoint } from "@/app/sources/[id]/read/reader";
import { CLAIM_TYPES } from "@/lib/claims";
import { onPoints, type Point, type Shown } from "@/lib/law";
import { STANDINGS, USUAL_STANDINGS } from "@/lib/search";
import { badge, count } from "./analysed";

// How many passages of one source a screen of a case links to before it sends the reader to the claim itself.
const PLACES_LISTED = 4;

// A claim of the base on a screen of a case: its own words, the marks it carries now, and the sources it rests
// on, each with what it is in law today and the day its copy was saved, one press from the passage.
export function ClaimOfLaw({ claim }: { claim: Shown }) {
  // The passages of one source stand on one line: the source is named once.
  const bySource = new Map<string, Shown["sources"]>();
  for (const s of claim.sources) bySource.set(`${s.sourceId} ${s.standing} ${s.saved}`, [...(bySource.get(`${s.sourceId} ${s.standing} ${s.saved}`) ?? []), s]);
  return (
    <li>
      <Link href={`/claims/${claim.id}`} className="underline-offset-4 hover:underline">{claim.statement}</Link>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
        {/* Said before the marks: a claim that rests on nothing in force is never read as the law of today. */}
        {claim.notInForce && <span className={`${badge} border-danger text-danger`}>{STANDINGS[claim.notInForce]}: not the law in force</span>}
        <span className="text-muted">{CLAIM_TYPES[claim.type]}</span>
        <MarkBadges claim={claim} />
      </span>
      <ul className="mt-1 space-y-0.5 text-muted">
        {[...bySource.values()].map((passages) => {
          const [s] = passages;
          const more = passages.length - PLACES_LISTED;
          return (
            <li key={`${s.sourceId} ${s.standing} ${s.saved}`} className="break-words">
              {s.title}{" · "}
              {/* Plain links, so the browser itself goes to the passage and marks it. */}
              {passages.slice(0, PLACES_LISTED).map((p, i) => (
                <span key={p.anchor}>{i > 0 && "; "}<a href={passageHref(p.sourceId, p.unit, p.anchor)} className="underline underline-offset-4">{pinpoint(p) || "the passage"}</a></span>
              ))}
              {more > 0 && ` and ${count(more, "more passage")}, listed on the claim`}
              {" · "}<span className={USUAL_STANDINGS.includes(s.standing) ? "" : "text-danger"}>{STANDINGS[s.standing]}</span> · copy saved {s.saved}
            </li>
          );
        })}
      </ul>
    </li>
  );
}

// A point of law or tax the base has no claim for. A point that rests on a passage is named by where it stands
// in the law, never by the template's reading of it: that reading is no claim, and it is one press away, on the
// screen of the template. A point that waits for a source is a question, and is asked as one.
export function OpenPoint({ point, children }: { point: Point; children?: React.ReactNode }) {
  if (point.id === null) {
    return (
      <li>
        <p>{point.point}</p>
        <p className="mt-1 text-muted">The library has no source for it yet.{children}</p>
      </li>
    );
  }
  // The passages of one source stand together: the source is named once.
  const bySource = new Map<string, Point["restsOn"]>();
  for (const r of point.restsOn) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r]);
  return (
    <li>
      <p className="break-words">
        {point.restsOn.length === 0 ? "A point whose passage the library no longer holds." : [...bySource.values()].map((passages, n) => (
          <span key={passages[0].source}>
            {n > 0 && "; "}{passages[0].title}{" · "}
            {passages.map((r, i) => <span key={r.place}>{i > 0 && "; "}<a href={passageHref(r.source, r.unit, r.place)} className="underline underline-offset-4">{pinpoint({ ...r, place: r.where }) || "the passage"}</a></span>)}
          </span>
        ))}
      </p>
      <p className="mt-1 text-muted">
        No claim of the base states what the template reads there. <a href={`/scenarios/${point.template}#law-${point.id}`} className="underline underline-offset-4">The template’s reading</a> is no claim, so it is not shown here.{children}
      </p>
    </li>
  );
}

// What the base says on some points of law and tax: its claims, folded away under their count, and the points
// it has no claim for. Nothing when no point is named.
export function LawOn({ points, shown }: { points: Point[]; shown: Map<number, Shown> }) {
  const said = onPoints(points, shown);
  return (
    <div className="text-sm">
      {said.claims.length > 0 && (
        <details>
          <summary className="cursor-pointer py-1 text-muted">{count(said.claims.length, "claim")} of the base</summary>
          <ul className="mt-1 space-y-3 border-l-2 border-line pl-3">{said.claims.map((c) => <ClaimOfLaw key={c.id} claim={c} />)}</ul>
        </details>
      )}
      {said.open.length > 0 && (
        <details>
          <summary className="cursor-pointer py-1 text-danger">Not established by the base: {count(said.open.length, "point")}</summary>
          <ul className="mt-1 space-y-3 border-l-2 border-danger pl-3">{said.open.map((p) => <OpenPoint key={p.point} point={p} />)}</ul>
        </details>
      )}
    </div>
  );
}
