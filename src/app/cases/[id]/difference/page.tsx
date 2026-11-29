import Link from "next/link";
import { notFound } from "next/navigation";
import { momentAt } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { ESTIMATE } from "@/lib/calculations";
import { differenceOf, type Differing, type Side } from "@/lib/copies";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { outOfDate } from "../analysed";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("A copy beside its original");

const link = "underline underline-offset-4";

// What one case has of a thing that the other has not: its own lines. `absent` when it has no such thing, `bare`
// when it has the thing and there is nothing to say of it; with nothing of its own, only what the two share.
function OwnLines({ lines, shared, absent, bare }: { lines: string[] | null; shared: number; absent: string; bare: string }) {
  if (lines === null) return <p className="text-muted">{absent}</p>;
  if (lines.length === 0) return shared > 0 ? <p className="text-muted">Only what both cases have</p> : <p>{bare}</p>;
  return <>{lines.map((line, i) => <p key={i} className={i > 0 ? "mt-1" : undefined}>{line}</p>)}</>;
}

// One kind of thing the two cases differ in: each thing with what only the original has of it and what only
// the copy has, side by side on a wide screen and one under the other on a phone. What the two share is one
// press away, so that a long list reads by the lines that differ.
function Differs({ id, title, note, rows, same, absent, bare }: { id: string; title: string; note?: string; rows: Differing[]; same: string; absent: string; bare: string }) {
  return (
    <section aria-labelledby={id} className="mt-10">
      <h2 id={id} className="font-semibold text-xl">{rows.length === 0 ? title : `${title} (${rows.length.toLocaleString("en-CA")})`}</h2>
      {note && <p className="mt-1 text-sm text-muted">{note}</p>}
      {rows.length === 0 ? <p className="mt-3 text-muted">{same}</p> : (
        <ul className="mt-3 border-t border-line">
          {rows.map((row) => (
            <li key={row.what} className="border-b border-line py-3">
              <p className="font-medium [overflow-wrap:anywhere]">{row.what}</p>
              <dl className="mt-2 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {([["Original", row.original], ["Copy", row.copy]] as const).map(([name, lines]) => (
                  <div key={name} className="min-w-0">
                    <dt className="text-xs uppercase tracking-wide text-muted">{name}</dt>
                    <dd className="mt-0.5 [overflow-wrap:anywhere]"><OwnLines lines={lines} shared={row.both.length} absent={absent} bare={bare} /></dd>
                  </div>
                ))}
              </dl>
              {row.both.length > 0 && (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer py-1 text-muted">The same in both cases ({row.both.length.toLocaleString("en-CA")})</summary>
                  <ul className="mt-1 list-disc pl-5 text-muted [overflow-wrap:anywhere]">{row.both.map((line, i) => <li key={i} className="mt-1">{line}</li>)}</ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Why the newest analysis of a case no longer speaks of it; null while it does, and for a case with none.
const staleOf = (side: Side) => side.analysis && outOfDate(side.analysis.outOfDate);

// One of the two cases at the top of the page: which it is, and how its newest analysis stands.
function OneCase({ name, side }: { name: string; side: Side }) {
  const stale = staleOf(side);
  return (
    <div className="min-w-0 rounded-md border border-line bg-surface p-3">
      <p className="text-xs uppercase tracking-wide text-muted">{name} · case {side.id}</p>
      <p className="mt-1 font-medium [overflow-wrap:anywhere]"><Link href={`/cases/${side.id}/details`} className={link}>{side.title}</Link></p>
      {!side.analysis && <p className="mt-1 text-sm">Not analysed yet. <Link href={`/cases/${side.id}/details#analysis`} className={link}>Analyse it on its screen</Link></p>}
      {side.analysis && (
        <p className="mt-1 text-sm text-muted">
          <Link href={`/cases/${side.id}/analyses/${side.analysis.id}`} className={link}>Analysed {momentAt(side.analysis.madeAt)}</Link>
        </p>
      )}
      {stale && <p className="mt-1 text-sm text-danger">{stale} <Link href={`/cases/${side.id}/details#analysis`} className={link}>Analyse it again</Link></p>}
    </div>
  );
}

export default async function DifferencePage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const d = await differenceOf(db(), Number((await params).id));
  if (!d) notFound();
  const stale = [d.original, d.copy].some(staleOf);

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href={`/cases/${d.copy.id}/details`} className={link}>Back to the copy</Link>
          <Link href={`/cases/${d.original.id}/details`} className={link}>The original</Link>
        </p>
        <h1 className="mt-3 font-semibold text-3xl">A copy beside its original</h1>
        <p className="mt-2 text-sm text-muted">
          What the two cases hold as they stand, and what the newest analysis of each, its comparison of alternatives and its calculation runs make of it. Only what differs is listed.
          The reviews recorded and the recommendations are left out: a copy starts with none. Law and tax are not restated here: they stand as claims of the knowledge base on the analysis of each case.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <OneCase name="Original" side={d.original} />
          <OneCase name="Copy" side={d.copy} />
        </div>

        <Differs id="held" title="Who is in the case and its structure" note="A part of the structure is told by what it is; what else the cases say of it stands under each." rows={d.held} same="The two cases have the same people, corporations and trusts, and the same structure." absent="Not in this case" bare="In this case" />
        <Differs id="facts" title="Facts" note="A fact is told by its words: a fact that was reworded shows as one fact gone and another come." rows={d.facts} same="The two cases state the same facts, each as sure in one as in the other." absent="Not in this case" bare="In this case" />

        {!d.made && (
          <p className="mt-10 rounded-md border border-line bg-mark/50 p-3 text-sm">
            What the change does to the issues, the critical facts, the escalations, the alternatives and the calculations shows here once both cases are analysed.
            {!d.copy.analysis && <> The copy has not been analysed yet: <Link href={`/cases/${d.copy.id}/details#analysis`} className={link}>analyse it on its screen</Link>.</>}
            {!d.original.analysis && <> The original has not been analysed yet: <Link href={`/cases/${d.original.id}/details#analysis`} className={link}>analyse it on its screen</Link>.</>}
          </p>
        )}
        {d.made && (
          <>
            {/* Said before the first of them: what follows may not be of the cases as they stand. */}
            {stale && (
              <p className="mt-10 rounded-md border-2 border-danger p-3 text-sm text-danger">
                An analysis above is out of date. What follows sets the newest analysis of each case beside the other, and for that case it is not of the case as it stands.
              </p>
            )}
            <p className="mt-10 text-sm text-muted">
              Each analysis is a reading of its case by a model, made at its own moment. A difference below can come from the reading as well as from what you changed: check it against the facts that differ above.
            </p>
            <Differs id="issues" title="Issues" note="An issue is a scenario template the case calls for, with the red flags of the template that the case shows."
              rows={d.made.issues} same="The two analyses name the same issues, with the same red flags." absent="Not an issue of this case" bare="An issue, with no red flag shown" />
            <Differs id="critical" title="Critical facts not known" note="A critical fact of the issues that one of the two cases does not have as known."
              rows={d.made.critical} same="The two cases are as sure of every critical fact." absent="No issue of this case asks for it" bare="Asked for" />
            <Differs id="escalations" title="Who the case goes to" note="Each rule that sends a case to a specialist, with the facts the review waits on."
              rows={d.made.escalations} same="The two cases go to the same specialists, under the same rules and waiting on the same facts." absent="Not sent under this rule" bare="Sent; the review waits on no fact" />
            <Differs id="alternatives" title="Alternatives compared" note="An alternative one case compares and the other does not, and the cells that differ for an alternative both compare. No premium or policy value is shown: those come only from a carrier’s illustration."
              rows={d.made.alternatives} same="The two comparisons hold the same alternatives, with the same cells." absent="Not in the comparison of this case" bare="Nothing" />
            <Differs id="calculations" title="Calculations" note={`The newest run of each calculator the issues name, as each case has it. A copy starts with no run: run the calculator on the screen of the copy to set its result beside the original’s. ${ESTIMATE}`}
              rows={d.made.calculations} same="The calculators the issues name came to the same in both cases." absent="No issue of this case names this calculator" bare="Nothing" />
          </>
        )}
      </Work>
    </>
  );
}
