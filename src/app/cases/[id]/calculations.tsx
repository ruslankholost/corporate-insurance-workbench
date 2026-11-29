import Link from "next/link";
import { dayAt, dayOf } from "@/app/day";
import { Help } from "@/app/explain/help";
import { CALCULATORS, ESTIMATE, assumedBy, inLines, outcome, usedBy, type Calculator, type Taken } from "@/lib/calculations";
import { madeFor, type Calculations, type CaseRun, type Offer } from "@/lib/case-calculations";
import { money } from "@/lib/money";
import { RULES } from "@/lib/rules";
import { RunHere } from "../forms";
import { badge } from "./analysed";

export const capital = (words: string) => words[0].toUpperCase() + words.slice(1);

// The inputs a calculator takes from a case, each with the fact or the part of the structure it comes from.
export function TakenFrom({ taken }: { taken: Taken[] }) {
  return (
    <dl className="mt-1 border-t border-line text-sm">
      {taken.map((t) => (
        <div key={t.input} className="border-b border-line py-1.5">
          <dt className="text-muted">{t.label}</dt>
          <dd className="break-words">
            <span className="font-medium">{t.is === "DAY" ? dayOf(t.value) : money(t.value)}</span>
            <span className="text-muted"> · {t.from.kind === "fact" ? <>from the fact “{t.from.words}” ({t.from.standing})</> : <>from the structure: {t.from.words}</>}</span>
          </dd>
        </div>
      ))}
    </dl>
  );
}

// A run made in the case: what it came to, that it is an estimate, whether the case still gives what it took,
// and under that everything behind it. `explain`: the help icon stands beside it.
export function RunMade({ run, explain }: { run: CaseRun; explain?: boolean }) {
  const used = usedBy(run);
  const flagged = run.calculator === "cda-life-insurance-proceeds" ? run.cautions : [];
  return (
    <div className="text-sm">
      <p className="break-words">
        <span className="font-medium">{capital(outcome(run))}</span>
        {explain && <Help kind="RUN" id={run.id} />}
      </p>
      <p className="mt-1 text-xs text-muted">{ESTIMATE} Run {run.id}, {dayAt(run.at)}.</p>
      {!run.current && <p className="mt-1 text-danger">Made on an earlier state of the case: something it took from the case has changed since.</p>}
      {used.some((v) => v.unverified) && <p className="mt-1"><span className={`${badge} border-danger text-danger`}>Unverified</span> <span className="text-danger">A rule version it used was unverified when it was made.</span></p>}
      {flagged.map((caution) => <p key={caution} role="note" className="mt-2 rounded-md border border-ink px-2 py-1.5">{caution}</p>)}
      <details className="mt-1">
        <summary className="cursor-pointer py-1 text-muted">Inputs, assumptions and rule versions</summary>
        <p className="mt-2 font-medium">What it took from the case, as the case stood</p>
        <TakenFrom taken={run.inCase.taken} />
        <p className="mt-3 font-medium">Result, in the order of the arithmetic</p>
        <dl className="mt-1 border-t border-line">
          {inLines(run).result.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-3 border-b border-line py-1.5"><dt className="text-muted">{label}</dt><dd className="font-medium">{value}</dd></div>
          ))}
        </dl>
        <p className="mt-3 font-medium">Assumptions</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">{assumedBy(run).map((assumed) => <li key={assumed}>{assumed}</li>)}</ul>
        <p className="mt-3 font-medium">Rule versions used</p>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {used.map((v) => (
            <li key={`${v.rule} ${v.version}`} className="break-words">
              {RULES[v.rule].title}, version {v.version}
              {v.unverified && <span className="text-danger"> · unverified</span>}
              {v.claimId !== null && <> · <Link href={`/claims/${v.claimId}`} className="underline underline-offset-4">claim {v.claimId}</Link></>}
            </li>
          ))}
        </ul>
        <p className="mt-3"><Link href={`/calculations/runs/${run.id}`} className="underline underline-offset-4">Open the run with its arithmetic and the words of the law</Link></p>
      </details>
    </div>
  );
}

// A calculator as the case offers it for one policy, or for the case as a whole: what the case gives it, what
// it goes without, the facts to get before it can be run, the button, and the runs made so far.
function Offered({ caseId, offer, runs }: { caseId: number; offer: Offer; runs: CaseRun[] }) {
  const [newest, ...earlier] = runs;
  return (
    <div className="mt-3 rounded-md border border-line p-3">
      {offer.subject && <p className="font-medium">{offer.subject.label}</p>}
      {offer.taken.length > 0 && (
        <>
          <p className="text-sm text-muted">What the case gives it now</p>
          <TakenFrom taken={offer.taken} />
        </>
      )}
      {offer.without.length > 0 && <ul className="mt-2 space-y-1 text-sm text-muted first:mt-0">{offer.without.map((said) => <li key={said}>{said}</li>)}</ul>}
      {offer.lacking.length > 0 ? (
        <>
          <p className="mt-3 text-sm font-medium first:mt-0">{offer.lacking.length === 1 ? "A fact to get before it can be run" : `Facts to get before it can be run (${offer.lacking.length})`}</p>
          <ul className="mt-1 space-y-2 border-l-2 border-danger pl-3 text-sm">{offer.lacking.map((fact) => <li key={fact}>{fact}</li>)}</ul>
          <p className="mt-2 text-sm"><Link href={`/cases/${caseId}/details`} className="underline underline-offset-4">Add what is missing on the screen of the case</Link></p>
        </>
      ) : (
        <div className="mt-3"><RunHere caseId={caseId} calculator={offer.calculator} subject={offer.subject?.id ?? null} again={Boolean(newest)} /></div>
      )}
      {newest && <div className="mt-4 border-t border-line pt-3"><RunMade run={newest} explain /></div>}
      {earlier.length > 0 && <Earlier runs={earlier} />}
    </div>
  );
}

// Runs that are not the newest of their kind, each one press away.
function Earlier({ runs }: { runs: CaseRun[] }) {
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer py-1 text-muted">Earlier runs ({runs.length})</summary>
      <ul className="mt-1 space-y-1">
        {runs.map((run) => (
          <li key={run.id} className="break-words">
            <Link href={`/calculations/runs/${run.id}`} className="underline underline-offset-4">Run {run.id}</Link>
            <span className="text-muted"> · {dayAt(run.at)} · {run.inCase.subject ? `${run.inCase.subject.label}: ` : ""}{outcome(run)}{!run.current && " · an earlier state of the case"}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

// The calculators a scenario template names for an issue, as the case offers them now, with the runs made.
export function UnderIssue({ caseId, calculators, calculations }: { caseId: number; calculators: Calculator[]; calculations: Calculations }) {
  return (
    <>
      <h4 className="mt-5 font-medium">Calculations</h4>
      <p className="mt-1 text-sm text-muted">
        The calculators this template names. Each takes its inputs from the facts and the structure of the case as they stand, and none from a form. No model works a number out. {ESTIMATE}
      </p>
      {calculators.map((id) => {
        const offers = calculations.offers.filter((o) => o.calculator === id);
        const runs = calculations.runs.filter((r) => r.calculator === id);
        // Runs for something the case no longer offers the calculator for, such as a policy that was removed.
        const left = runs.filter((r) => !offers.some((o) => madeFor(r, o)));
        return (
          <div key={id} className="mt-4">
            <p className="text-base font-semibold">{CALCULATORS[id].title}</p>
            <p className="mt-1 text-sm text-muted">{CALCULATORS[id].does}</p>
            {offers.map((offer) => <Offered key={offer.subject?.id ?? 0} caseId={caseId} offer={offer} runs={runs.filter((r) => madeFor(r, offer))} />)}
            {left.length > 0 && <Earlier runs={left} />}
          </div>
        );
      })}
    </>
  );
}

// The cell of a comparison for one alternative: the newest run of each calculator the templates name for it,
// for each policy it is worked out for, or that it has not been run yet. `under`: where the button is.
export function InComparison({ calculators, calculations, under }: { calculators: Calculator[]; calculations: Calculations; under: string }) {
  if (calculators.length === 0) return <span className="text-muted">The templates name no calculator for it.</span>;
  return (
    <ul className="space-y-3">
      {calculators.flatMap((id) => calculations.offers.filter((o) => o.calculator === id).map((offer) => {
        const newest = calculations.runs.find((r) => madeFor(r, offer));
        return (
          <li key={`${id} ${offer.subject?.id ?? 0}`}>
            <p className="text-xs text-muted">{CALCULATORS[id].title}{offer.subject && ` · ${offer.subject.label}`}</p>
            {newest ? <RunMade run={newest} /> : (
              <p>
                Not run yet{offer.lacking.length > 0 && <span className="text-danger">: {offer.lacking.length === 1 ? "one fact" : `${offer.lacking.length} facts`} to get first</span>}.{" "}
                <Link href={under} className="underline underline-offset-4">Under the issue</Link>
              </p>
            )}
          </li>
        );
      }))}
    </ul>
  );
}
