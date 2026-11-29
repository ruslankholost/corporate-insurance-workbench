import Link from "next/link";
import { notFound } from "next/navigation";
import { dayOf, momentAt } from "@/app/day";
import { TakenFrom } from "@/app/cases/[id]/calculations";
import { Help } from "@/app/explain/help";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CALCULATORS, getRun, usedBy, type OntarioPart, type SavedOf, type Stretch } from "@/lib/calculations";
import { calculationsOf } from "@/lib/case-calculations";
import { getClaim } from "@/lib/claims";
import { db } from "@/lib/db";
import { money } from "@/lib/money";
import { ownerOrLogin } from "@/lib/owner";
import { RULES } from "@/lib/rules";
import { Estimate, FederalAmounts, RuleVersion } from "../../version";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Calculation");

const heading = "font-semibold text-xl";
const side = "rounded-md border border-line p-4";

// One line of the arithmetic or of what was entered: what it is, and the figures.
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-b border-line py-2 sm:grid sm:grid-cols-[16rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

// A rate for the year as it is made up of the rates of its days: one rate for all of them, or each rate by its days.
const overTheYear = (stretches: Stretch[], days: number, forYear: string) =>
  stretches.length === 1 ? `${forYear}% on each of the ${days} days`
  : `${stretches.map((s) => `${s.rate}% × ${s.days} days (${dayOf(s.first)} to ${dayOf(s.last)})`).join(" + ")}, over ${days} days = ${forYear}%`;

// The arithmetic of the Ontario side, line by line. `income`: the investment income the run was given, which
// is no part of it.
function OntarioWorking({ ontario, income }: { ontario: OntarioPart; income: string }) {
  const { result, deductionRates: rates, days } = ontario;
  const whole = money(ontario.versions.find((v) => v.rule === "ontario-business-limit")!.figures.limit);
  return (
    <section aria-label="How the Ontario side is worked out" className="mt-8">
      <h2 className={heading}>How the Ontario side is worked out</h2>
      <dl className="mt-2 border-t border-line">
        <Row label="Ontario business limit">{result.share === null ? `${whole}, the whole limit` : `${whole} × ${result.share}% = ${money(result.limit)}`}</Row>
        <Row label="Investment income entered">{money(income)}, not counted: no Ontario rule used here takes it</Row>
        <Row label="Small business deduction rate for the year">{overTheYear(rates, days, result.deductionRate)}</Row>
        <Row label="Basic rate for the year">{overTheYear(ontario.basicRates, days, result.basicRate)}</Row>
        <Row label="Basic rate less the deduction rate">{result.basicRate}% − {result.deductionRate}% = {result.lowerRate}%</Row>
        {/* From the rates of the days themselves, so the amount does not carry the rounding of the rate for the year. */}
        <Row label="The most the deduction can be">
          {money(result.limit)} × {rates.length === 1 ? `${rates[0].rate}%` : `(${rates.map((s) => `${s.rate}% × ${s.days}`).join(" + ")}) ÷ ${days}`} = {money(result.deduction)}
        </Row>
      </dl>
    </section>
  );
}

// The claims behind the versions a run used, in the order of the versions, with the marks they carry now.
type Claims = Awaited<ReturnType<typeof getClaim>>[];
// What a run assumed, as a list.
const Assumptions = ({ assumptions }: { assumptions: string[] }) => <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{assumptions.map((assumed) => <li key={assumed}>{assumed}</li>)}</ul>;

// A run of the business limit: the federal result and Ontario's side by side, the arithmetic of each line by
// line, what Ontario takes from the federal Act, what was entered, what was assumed, and the versions of the
// rules each side used.
function BusinessLimit({ run, claims }: { run: SavedOf<"federal-business-limit">; claims: Claims }) {
  const { inputs, result, ontario } = run;
  const figures = run.versions.find((v) => v.rule === "federal-passive-income-reduction")!.figures;
  const year = `${dayOf(run.yearBegins)} to ${dayOf(inputs.yearEnd)}`;
  return (
    <>
      <section aria-label="Result" className="mt-8">
        <h2 className={heading}>Result</h2>
        <p className="mt-2 text-sm text-muted">For the taxation year {year}</p>
        <div className={`mt-3 grid gap-4 ${ontario ? "sm:grid-cols-2" : ""}`}>
          <div className={side}>
            <h3 className="font-medium">Federal</h3>
            <p className="mt-2 text-sm text-muted">Business limit after the reduction</p>
            <p className="mt-1 break-words font-semibold text-4xl">{money(result.limit)}</p>
            <p className="mt-1 text-sm">{result.reduction === "0.00" ? `Nothing is lost of ${money(result.limitBefore)}.` : `${money(result.reduction)} is lost of ${money(result.limitBefore)}.`}</p>
            <p className="mt-3 text-sm"><a href="#federal-versions" className="underline underline-offset-4">By {run.versions.length} federal rule versions</a></p>
          </div>
          {ontario && (
            <div className={side}>
              <h3 className="font-medium">Ontario</h3>
              <p className="mt-2 text-sm text-muted">Ontario business limit</p>
              <p className="mt-1 break-words font-semibold text-4xl">{money(ontario.result.limit)}</p>
              <p className="mt-1 text-sm">The investment income entered is no part of how it is worked out.</p>
              <p className="mt-1 text-sm">
                On income up to this limit the basic rate of {ontario.result.basicRate}% less the small business deduction rate of {ontario.result.deductionRate}% leaves {ontario.result.lowerRate}%. The deduction is {money(ontario.result.deduction)} at the most.
              </p>
              <p className="mt-3 text-sm"><a href="#ontario-versions" className="underline underline-offset-4">By {ontario.versions.length} Ontario rule versions</a></p>
            </div>
          )}
        </div>
        {!ontario && <p className="mt-3 text-sm text-muted">This run was made before Ontario was worked out here. Run it again to see Ontario next to the federal result.</p>}
      </section>

      <section aria-label="How the federal limit is worked out" className="mt-8">
        <h2 className={heading}>How the federal limit is worked out</h2>
        <dl className="mt-2 border-t border-line">
          <Row label="Business limit before the reduction (D)">{money(result.limitBefore)}</Row>
          <Row label="Investment income counted (E)">
            {inputs.associatedIncome === "0.00" ? money(result.income) : `${money(inputs.ownIncome)} + ${money(inputs.associatedIncome)} = ${money(result.income)}`}
          </Row>
          <Row label={`E above ${money(figures.threshold)}`}>{money(result.excess)}</Row>
          <Row label={`D ÷ ${money(figures.divisor)} × ${figures.multiplier} × (E − ${money(figures.threshold)})`}>
            {money(result.limitBefore)} ÷ {money(figures.divisor)} × {figures.multiplier} × {money(result.excess)} = {money(result.formula)}
          </Row>
          <Row label="Business limit after the reduction">
            {result.reduction === result.formula
              ? `${money(result.limitBefore)} − ${money(result.reduction)} = ${money(result.limit)}`
              : `The formula gives more than the limit of ${money(result.limitBefore)}, so nothing is left: ${money(result.limit)}`}
          </Row>
        </dl>
      </section>

      {ontario && (
        <>
          <OntarioWorking ontario={ontario} income={result.income} />
          <section aria-label="What Ontario takes from the federal Act" className="mt-8">
            <h2 className={heading}>What Ontario takes from the federal Act, and what it leaves out</h2>
            <p className="mt-2 text-sm text-muted">Ontario works its side out by its own Act. These are the amounts of the federal Act that the Ontario rules used here take, and those they leave out, each at its place in both Acts.</p>
            <FederalAmounts amounts={ontario.federal} />
          </section>
        </>
      )}

      <section aria-label="What was entered" className="mt-8">
        <h2 className={heading}>What was entered</h2>
        <dl className="mt-2 border-t border-line">
          <Row label="Taxation year ends on">{dayOf(inputs.yearEnd)}</Row>
          <Row label={`Adjusted aggregate investment income of the corporation, years ended in ${run.countedYear}`}>{money(inputs.ownIncome)}</Row>
          <Row label="The same income of the associated corporations, in total">{money(inputs.associatedIncome)}</Row>
          <Row label="Business limit before this reduction">{inputs.limitBefore === null ? "Not entered: the whole limit" : money(inputs.limitBefore)}</Row>
        </dl>
      </section>

      <section aria-label="Assumptions" className="mt-8">
        <h2 className={heading}>Assumptions</h2>
        {ontario && <h3 className="mt-3 text-sm font-medium">Federal</h3>}
        <Assumptions assumptions={run.assumptions} />
        {ontario && (
          <>
            <h3 className="mt-4 text-sm font-medium">Ontario</h3>
            <Assumptions assumptions={ontario.assumptions} />
          </>
        )}
      </section>

      <section aria-label="Rule versions used" className="mt-8">
        <h2 className={heading}>Rule versions used</h2>
        <p className="mt-2 text-sm text-muted">The figures and the days are those the run used.</p>
        <h3 id="federal-versions" className="mt-4 scroll-mt-4 font-medium">Federal</h3>
        <p className="mt-1 text-sm text-muted">The first day of the taxation year, {dayOf(run.yearBegins)}, decided the versions.</p>
        <ul className="mt-2 border-t border-line">{run.versions.map((v, i) => <RuleVersion key={v.rule} version={v} claim={claims[i]} asUsed />)}</ul>
        {ontario && (
          <>
            <h3 id="ontario-versions" className="mt-6 scroll-mt-4 font-medium">Ontario</h3>
            <p className="mt-1 text-sm text-muted">The first day of the taxation year decided the limit and the rule of the deduction. The two rates were read by the days of the year, {year}.</p>
            <ul className="mt-2 border-t border-line">
              {ontario.versions.map((v, i) => <RuleVersion key={`${v.rule} ${v.version}`} version={v} claim={claims[run.versions.length + i]} asUsed />)}
            </ul>
          </>
        )}
      </section>
    </>
  );
}

// A run of the capital dividend account credit: the credit, the arithmetic, what was entered, what was assumed
// and the version of the rule the day of the death picked.
function CdaCredit({ run, claims }: { run: SavedOf<"cda-life-insurance-proceeds">; claims: Claims }) {
  const { inputs, result } = run;
  const statement = dayOf(inputs.statementDate);
  return (
    <>
      <section aria-label="Result" className="mt-8">
        <h2 className={heading}>Result</h2>
        <p className="mt-2 text-sm text-muted">For a death on {dayOf(inputs.death)}</p>
        <div className={`mt-3 ${side}`}>
          <p className="text-sm text-muted">Credit to the capital dividend account</p>
          <p className="mt-1 break-words font-semibold text-4xl">{money(result.credit)}</p>
          <p className="mt-1 text-sm">
            {result.credit === "0.00" ? `None of the ${money(inputs.proceeds)} received is credited.`
              : result.notCredited === "0.00" ? `All of the ${money(inputs.proceeds)} received is credited.`
              : `Of the ${money(inputs.proceeds)} received, ${money(result.notCredited)} is not credited.`}
          </p>
          <p className="mt-1 text-sm">The adjusted cost basis is the carrier’s figure, from its statement of {statement}. It is not worked out here.</p>
          <p className="mt-3 text-sm"><a href="#versions" className="underline underline-offset-4">By {run.versions.length === 1 ? "1 rule version" : `${run.versions.length} rule versions`}</a></p>
        </div>
        {run.cautions.map((caution) => <p key={caution} role="note" className="mt-3 rounded-md border border-ink px-3 py-2 text-sm">{caution}</p>)}
      </section>

      <section aria-label="How the credit is worked out" className="mt-8">
        <h2 className={heading}>How the credit is worked out</h2>
        <dl className="mt-2 border-t border-line">
          <Row label="Proceeds received by the corporation">{money(inputs.proceeds)}</Row>
          <Row label="Adjusted cost basis, the carrier’s figure">{money(inputs.costBasis)}, from the statement of {statement}</Row>
          <Row label="Proceeds less the cost basis">
            {/* What is not credited is the cost basis, unless the cost basis is above the proceeds. */}
            {result.notCredited === inputs.costBasis
              ? `${money(inputs.proceeds)} − ${money(inputs.costBasis)} = ${money(result.credit)}`
              : `The cost basis is above the proceeds, so nothing is credited: ${money(result.credit)}`}
          </Row>
        </dl>
      </section>

      <section aria-label="What was entered" className="mt-8">
        <h2 className={heading}>What was entered</h2>
        <dl className="mt-2 border-t border-line">
          <Row label="Date of death">{dayOf(inputs.death)}</Row>
          <Row label="Proceeds received by the corporation">{money(inputs.proceeds)}</Row>
          <Row label="Adjusted cost basis of the policy, as the carrier gives it">{money(inputs.costBasis)}</Row>
          <Row label="Date of the carrier’s statement">{statement}</Row>
        </dl>
      </section>

      <section aria-label="Assumptions" className="mt-8">
        <h2 className={heading}>Assumptions</h2>
        <Assumptions assumptions={run.assumptions} />
      </section>

      <section aria-label="Rule versions used" className="mt-8">
        <h2 id="versions" className={`${heading} scroll-mt-4`}>Rule versions used</h2>
        <p className="mt-2 text-sm text-muted">The day of the death, {dayOf(inputs.death)}, decided the version. Its days are those the run used.</p>
        <ul className="mt-2 border-t border-line">{run.versions.map((v, i) => <RuleVersion key={v.rule} version={v} claim={claims[i]} asUsed />)}</ul>
      </section>
    </>
  );
}

// A saved run, as it was made, whichever calculator made it. The claims behind the versions are shown with the
// marks they carry now.
export default async function Run({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const run = await getRun(db(), Number((await params).id));
  if (!run) notFound();
  const used = usedBy(run);
  const claims = await Promise.all(used.map((v) => (v.claimId === null ? null : getClaim(db(), v.claimId))));
  const unverified = used.filter((v) => v.unverified);
  // A run made in a case: whether the case still gives what the run took from it.
  const inCase = run.inCase && (await calculationsOf(db(), run.inCase.caseId)).runs.find((made) => made.id === run.id);
  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/calculations" className="underline underline-offset-4">Calculations</Link></p>
        <h1 className="mt-2 font-semibold text-3xl">{CALCULATORS[run.calculator].title}</h1>
        <p className="mt-2 text-sm text-muted">Run {run.id}, made {momentAt(run.at)} and kept as it was made <Help kind="RUN" id={run.id} /></p>
        <Estimate />
        {inCase && (
          <section aria-label="Made in a case" className="mt-4 rounded-md border border-line p-3">
            <p>
              Made in <Link href={`/cases/${inCase.inCase.caseId}/details`} className="underline underline-offset-4">case {inCase.inCase.caseId}</Link>
              {inCase.inCase.subject && `, for ${inCase.inCase.subject.label}`}. Every input was taken from the case as it stood, and none was typed.
            </p>
            {!inCase.current && <p className="mt-2 text-sm text-danger">Made on an earlier state of the case: something it took from the case has changed since. Run it again under the issue of the case.</p>}
            <TakenFrom taken={inCase.inCase.taken} />
          </section>
        )}
        {unverified.length > 0 && (
          <p role="alert" className="mt-4 rounded-md border border-danger px-3 py-2 text-sm text-danger">
            Unverified. This run used {unverified.length === 1 ? "a rule version" : "rule versions"} that was unverified when it was made: {unverified.map((v) => `${RULES[v.rule].title}, version ${v.version}`).join("; ")}.
          </p>
        )}
        {run.calculator === "federal-business-limit" ? <BusinessLimit run={run} claims={claims} /> : <CdaCredit run={run} claims={claims} />}
        <p className="mt-8 text-sm">
          <Link href={`/calculations/${run.calculator}?run=${run.id}`} className="underline underline-offset-4">{inCase ? "Try other figures on the calculator’s own form, outside the case" : "Run it again with other figures"}</Link>
        </p>
      </Work>
    </>
  );
}
