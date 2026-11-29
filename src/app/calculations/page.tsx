import Link from "next/link";
import { dayAt, dayOf } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CALCULATORS, RUNS_LISTED, listRuns, type Calculator, type Saved } from "@/lib/calculations";
import { db } from "@/lib/db";
import { money } from "@/lib/money";
import { ownerOrLogin } from "@/lib/owner";
import { listVersions } from "@/lib/rules";
import { Estimate, badge } from "./version";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Calculations");

// A run in one line: what it was given and what came out.
const inOneLine = (run: Saved) =>
  run.calculator === "federal-business-limit"
    ? `Year ending ${dayOf(run.inputs.yearEnd)} · investment income ${money(run.result.income)} · federal business limit ${money(run.result.limitBefore)}, after the reduction ${money(run.result.limit)}${run.ontario ? ` · Ontario business limit ${money(run.ontario.result.limit)}` : ""}`
    : `Death on ${dayOf(run.inputs.death)} · proceeds ${money(run.inputs.proceeds)} · adjusted cost basis ${money(run.inputs.costBasis)}, the carrier’s figure of ${dayOf(run.inputs.statementDate)} · credit to the capital dividend account ${money(run.result.credit)}`;

// The calculators, the runs that were made, and the way to the rules behind them.
export default async function Calculations() {
  await ownerOrLogin();
  const [runs, versions] = await Promise.all([listRuns(db()), listVersions(db())]);
  const unverified = versions.filter((v) => v.unverified).length;
  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-3xl">Calculations</h1>
        <p className="mt-2 text-sm text-muted">
          Arithmetic by fixed formulas. No model works a number out here. Every figure comes from a dated version of a rule, and each version rests on a claim of the base that quotes the law.
          No value of a policy is worked out or projected: a cost basis is entered as the carrier gives it.
        </p>
        <Estimate />

        <section aria-label="Calculators" className="mt-8">
          <h2 className="font-semibold text-xl">Calculators</h2>
          <ul className="mt-2 border-t border-line">
            {(Object.keys(CALCULATORS) as Calculator[]).map((id) => (
              <li key={id} className="border-b border-line py-3">
                <Link href={`/calculations/${id}`} className="font-medium underline-offset-4 hover:underline">{CALCULATORS[id].title}</Link>
                <p className="mt-1 text-sm">{CALCULATORS[id].does}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm">
            <Link href="/calculations/rules" className="underline underline-offset-4">The rule versions the calculators work from ({versions.length})</Link>
            {unverified > 0 && <span className="text-danger"> · {unverified} unverified</span>}
          </p>
        </section>

        <section aria-label="Saved runs" className="mt-8">
          <h2 className="font-semibold text-xl">Saved runs</h2>
          {runs.length === 0 ? <p className="mt-2 text-sm text-muted">No calculation has been run yet.</p> : (
            <ul className="mt-2 border-t border-line">
              {runs.map((run) => (
                <li key={run.id} className="border-b border-line py-3 text-sm">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Link href={`/calculations/runs/${run.id}`} className="font-medium underline-offset-4 hover:underline">Run {run.id}: {CALCULATORS[run.calculator].title}</Link>
                    {(run.unverified || (run.calculator === "federal-business-limit" && run.ontario?.unverified)) && <span className={`${badge} border-danger text-danger`}>Unverified</span>}
                  </p>
                  <p className="mt-1 break-words">{inOneLine(run)}</p>
                  <p className="mt-1 text-muted">
                    Made {dayAt(run.at)}
                    {run.inCase && <> · in <Link href={`/cases/${run.inCase.caseId}/details`} className="underline underline-offset-4">case {run.inCase.caseId}</Link>{run.inCase.subject && `, for ${run.inCase.subject.label}`}</>}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {runs.length === RUNS_LISTED && <p className="mt-2 text-sm text-muted">The newest {RUNS_LISTED} runs are listed.</p>}
        </section>
      </Work>
    </>
  );
}
