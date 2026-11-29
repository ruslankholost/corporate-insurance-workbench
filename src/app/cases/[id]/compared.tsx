import Link from "next/link";
import type { Compared, Comparison } from "@/lib/alternatives";
import { TOPICS } from "@/lib/sources";
import { count, outOfDate } from "./analysed";

// Where the recommendation of a comparison stands, on one line. `stale`: the analysis the comparison is drawn
// from no longer speaks of the case as it is.
export function recommendationOf(c: Comparison, stale: boolean): string {
  const made = c.recommendation;
  if (c.open && made?.current) return `Your recommendation: ${made.title}.`;
  const earlier = !made ? "" : made.current ? " The recommendation on record was written before that." : " The recommendation on record was made on an earlier state of the case.";
  if (c.open) return `Nothing is missing: the recommendation is yours to write.${earlier}`;
  const missing = [
    ...(stale ? ["an analysis of the case as it stands"] : []),
    ...(c.missing.facts.length > 0 ? [count(c.missing.facts.length, "critical fact")] : []),
    ...(c.missing.reviews.length > 0 ? [count(c.missing.reviews.length, "review")] : []),
  ];
  return `No recommendation yet. Missing: ${missing.join(", ")}.${earlier}`;
}

// The comparisons of a case on its screen: what is compared and where the recommendation stands, with the way
// to the comparison itself.
export function ComparedOn({ caseId, compared }: { caseId: number; compared: Compared }) {
  const stale = Boolean(compared.analysis && outOfDate(compared.analysis.outOfDate));
  return (
    <section aria-labelledby="alternatives" className="mt-10">
      <h2 id="alternatives" className="scroll-mt-4 font-semibold text-xl">Alternatives</h2>
      {compared.comparisons.length === 0 && (
        <p className="mt-3 text-muted">
          {compared.analysis ? "The newest analysis has nothing to compare: it names no issue, or it was made before the app compared alternatives." : "Not analysed yet."} The alternatives are those of the scenario templates behind the issues of an analysis, side by side on the same rows, No insurance always among them.
        </p>
      )}
      {compared.comparisons.length > 0 && (
        <ul className="mt-3 border-t border-line">
          {compared.comparisons.map((c) => (
            <li key={c.topic} className="border-b border-line py-3">
              <p><Link href={`/cases/${caseId}/alternatives`} className="font-medium underline underline-offset-4">{TOPICS[c.topic]}: {count(c.alternatives.length, "alternative")} side by side</Link></p>
              <ul className="mt-1 list-disc pl-5 text-sm">{c.alternatives.map((a) => <li key={a.id}>{a.title}</li>)}</ul>
              {c.out.length > 0 && <p className="mt-1 text-sm text-muted">{c.out.length} taken out of the comparison.</p>}
              <p className={`mt-2 text-sm ${c.open ? "" : "text-muted"}`}>{recommendationOf(c, stale)}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
