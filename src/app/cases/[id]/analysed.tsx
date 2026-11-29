import Link from "next/link";
import { momentAt } from "@/app/day";
import { ANALYSIS_PROMPT, type Analysis, type Line, type RequiredFact, type asItStands } from "@/lib/analysis";
import { FACT_STATES, type FactState } from "@/lib/cases";
import { ANALYSING_MODEL } from "@/lib/gateway";
import { Analyse } from "../forms";

// A small label on a line of a case screen.
export const badge = "inline-block rounded border px-1.5 py-0.5 font-sans text-xs font-medium";
// How a fact reads by how sure it is.
export const SURE: Record<FactState, string> = { UNKNOWN: "border-danger text-danger", ASSUMED: "border-line bg-mark/50", KNOWN: "border-line text-muted" };
// A fact a template requires, with how sure the case is of it.
export const asked = (r: Pick<RequiredFact, "fact" | "critical" | "state">) => (
  <>
    <span className={`${badge} mr-2 ${SURE[r.state]}`}>{FACT_STATES[r.state]}</span>
    {r.critical && <span className={`${badge} mr-2 border-2 border-ink text-ink`}>Critical</span>}
    {r.fact}
  </>
);

export const count = (n: number, one: string) => `${n.toLocaleString("en-CA")} ${one}${n === 1 ? "" : "s"}`;
// What an analysis found, on one line.
export const foundIn = (line: Pick<Line, "issues" | "toAsk" | "notEstablished">) =>
  line.issues === 0 ? "no template of the library matched"
    : `${count(line.issues, "issue")}, ${line.toAsk === 0 ? "every critical fact known" : `${count(line.toAsk, "critical fact")} to ask about`}${line.notEstablished > 0 ? `, ${count(line.notEstablished, "point")} of law the base does not establish` : ""}`;

// What a case is like now, as far as an analysis goes: about what one would cost, why none can be made when
// none can, and the states an analysis made now would carry.
export type Now = Awaited<ReturnType<typeof asItStands>>;

// Why an analysis no longer speaks of the case as it is; null while it does.
export function outOfDate(made: Analysis["outOfDate"]): string | null {
  if (made.theCase) return "The case has changed since this analysis was made, so it is out of date.";
  if (made.library) return "The scenario library has changed since this analysis was made, so it is out of date.";
  if (made.reading) return "The app reads a case for more than it did when this analysis was made, so it is out of date.";
  return null;
}
// The same for a line of the list of analyses, against the case as it stands.
export const staleNow = (line: Line, now: Now) =>
  outOfDate({ theCase: line.caseState !== now.caseState, library: line.libraryState !== now.libraryState, reading: line.promptVersion !== ANALYSIS_PROMPT });

// The button that analyses a case with what it costs, or the reason there is nothing to analyse yet.
export function Run({ caseId, again, now }: { caseId: number; again: boolean; now: Now }) {
  if (now.refusal) return <p className="text-sm text-muted">{now.refusal}.</p>;
  return <Analyse caseId={caseId} again={again} model={ANALYSING_MODEL} cost={`US$${now.cost.toFixed(2)}`} />;
}

// The analyses of a case on the screen of the case: the newest with whether it still fits, the button that
// makes one, and the earlier ones.
export function Analysed({ caseId, lines, now }: { caseId: number; lines: Line[]; now: Now }) {
  const [newest, ...earlier] = lines;
  const stale = newest && staleNow(newest, now);
  return (
    <section aria-labelledby="analysis" className="mt-10">
      <h2 id="analysis" className="scroll-mt-4 font-semibold text-xl">Analysis</h2>
      {!newest && <p className="mt-3 text-muted">Not analysed yet. An analysis names the issues the case raises, each tied to a scenario template, lists the critical facts that are still unknown, and brings the law and tax behind the issues from the knowledge base as claims.</p>}
      {newest && (
        <div className="mt-3 border-y border-line py-3">
          <p><Link href={`/cases/${caseId}/analyses/${newest.id}`} className="font-medium underline underline-offset-4">Analysis of {momentAt(newest.madeAt)}</Link></p>
          <p className="mt-1 text-sm text-muted">{foundIn(newest)}</p>
          {stale && <p className="mt-2 text-sm text-danger">{stale}</p>}
          {newest.notToSay.length > 0 && (
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer py-1 text-muted">What not to say to a client ({newest.notToSay.length})</summary>
              <ul className="mt-1 list-disc space-y-1 pl-5">{newest.notToSay.map((statement) => <li key={statement}>“{statement}”</li>)}</ul>
              <p className="mt-2 text-muted">Simplifications the templates of the issues forbid. The analysis shows what the base says instead.</p>
            </details>
          )}
        </div>
      )}
      <div className="mt-4"><Run caseId={caseId} again={Boolean(newest)} now={now} /></div>
      {earlier.length > 0 && (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer py-1 text-muted">Earlier analyses ({earlier.length.toLocaleString("en-CA")})</summary>
          <ul className="mt-1 border-t border-line">
            {earlier.map((line) => (
              <li key={line.id} className="border-b border-line py-2">
                <Link href={`/cases/${caseId}/analyses/${line.id}`} className="underline underline-offset-4">{momentAt(line.madeAt)}</Link>
                <span className="text-muted"> · {foundIn(line)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
