import Link from "next/link";
import { notFound } from "next/navigation";
import { dayAt } from "@/app/day";
import { quiet } from "@/app/field";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Submit } from "@/app/submit";
import { Work } from "@/app/work";
import { LONGEST_REASONS, compare, type Alternative, type Comparison } from "@/lib/alternatives";
import { calculationsOf } from "@/lib/case-calculations";
import { getCase } from "@/lib/cases";
import { db } from "@/lib/db";
import { claimsShown, onPoints } from "@/lib/law";
import { SPECIALIST_ROLES } from "@/lib/marks";
import { ownerOrLogin } from "@/lib/owner";
import { NO_INSURANCE } from "@/lib/scenarios";
import { TOPICS } from "@/lib/sources";
import { bringBackInto, dropRecommendation, takeOutOf } from "../../actions";
import { RecommendForm } from "../../forms";
import { asked, count, outOfDate } from "../analysed";
import { InComparison } from "../calculations";
import { recommendationOf } from "../compared";
import { LawOn } from "../law";
import { ReviewStatus } from "../reviews";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Alternatives of a case");
// The reasons of a recommendation are read by a model before they are saved: a second as a rule, twenty when
// the model is slow and asked twice.
export const maxDuration = 60;

// The label of a row stays in view while the alternatives scroll past it.
// The widths leave the edge of the next alternative in view on a phone, which shows there is more to the side.
const label = "sticky left-0 z-10 w-24 min-w-24 border-t border-line bg-surface p-3 text-left align-top text-sm font-medium";
const column = "min-w-54 border-l border-line p-3 align-top";
const cell = `${column} border-t`;

// One row of the comparison: the same thing said of every alternative.
function Row({ name, alternatives, children }: { name: string; alternatives: Alternative[]; children: (a: Alternative) => React.ReactNode }) {
  return (
    <tr>
      <th scope="row" className={label}>{name}</th>
      {alternatives.map((a) => <td key={a.id} className={cell}>{children(a)}</td>)}
    </tr>
  );
}

// The fields every form of a comparison carries: the case, the topic of the comparison and, when the form is
// about one, the alternative.
function Fields({ caseId, topic, alternative }: { caseId: number; topic: string; alternative?: string }) {
  return (
    <>
      <input type="hidden" name="case" value={caseId} />
      <input type="hidden" name="topic" value={topic} />
      {alternative && <input type="hidden" name="alternative" value={alternative} />}
    </>
  );
}

// Under a comparison: what a recommendation still waits for, or the advisor's own recommendation and the form
// that records one. `stale`: why the analysis no longer speaks of the case as it is, when it does not.
function Recommended({ caseId, c, stale }: { caseId: number; c: Comparison; stale: string | null }) {
  const made = c.recommendation;
  const stands = c.open && made?.current;
  const choices = c.alternatives.map((a): [string, string] => [a.id, a.title]);
  const takeBack = (
    <details className="mt-2">
      <summary className="cursor-pointer py-1 text-sm text-muted">Take back</summary>
      <form action={dropRecommendation} className="mt-2">
        <Fields caseId={caseId} topic={c.topic} />
        <p className="text-sm text-muted">The comparison is left with no recommendation. The history of the case keeps both lines.</p>
        <Submit className="mt-2 rounded-md border border-danger px-3 py-1.5 text-sm text-danger hover:bg-bg">Take this recommendation back</Submit>
      </form>
    </details>
  );
  return (
    <div id={`recommendation-${c.topic}`} className="mt-8 max-w-3xl scroll-mt-4">
      <h3 className="font-semibold text-lg">{c.open ? "Your recommendation" : "No recommendation yet"}</h3>

      {!c.open && (
        <>
          <p className="mt-2 text-sm text-muted">
            A recommendation is written once the analysis speaks of the case as it stands, every critical fact is known and every review listed here is recorded on the case as it stands. Still missing:
          </p>
          {stale && <p className="mt-3 border-l-2 border-danger pl-3 text-sm">An analysis of the case as it stands. <Link href={`/cases/${caseId}/details#analysis`} className="underline underline-offset-4">Analyse the case again</Link></p>}
          {c.missing.facts.length > 0 && (
            <>
              <h4 className="mt-4 text-sm font-medium">Critical facts ({c.missing.facts.length})</h4>
              <ul className="mt-1 space-y-2 border-l-2 border-danger pl-3 text-sm">{c.missing.facts.map((f) => <li key={f.fact}>{asked({ ...f, critical: false })}</li>)}</ul>
            </>
          )}
          {c.missing.reviews.length > 0 && (
            <>
              <h4 className="mt-4 text-sm font-medium">Reviews ({c.missing.reviews.length})</h4>
              <ul className="mt-1 border-l-2 border-danger pl-3 text-sm">
                {c.missing.reviews.map(({ role, review }) => (
                  <li key={role} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-1"><span className="font-medium">{SPECIALIST_ROLES[role]}</span><ReviewStatus review={review} /></li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-muted">
                Listed by the analysis or needed by an alternative in the comparison. A review made on an earlier state of the case is recorded again once the specialist has seen the case as it stands. <Link href={`/cases/${caseId}/details#reviews`} className="underline underline-offset-4">Record a review on the screen of the case</Link>
              </p>
            </>
          )}
        </>
      )}

      {made && (
        <div className={`mt-4 rounded-md border p-4 ${stands ? "border-ink bg-surface" : "border-line bg-mark/50"}`}>
          {!stands && <p className="mb-2 text-sm text-danger">{made.current ? "Written before something went missing again." : "Made on an earlier state of the case: the case has changed since."}</p>}
          <p><span className="font-medium">{made.title}</span> <span className="text-sm text-muted">· {dayAt(made.madeAt)}</span></p>
          <p className="mt-2 whitespace-pre-line break-words">{made.reasons}</p>
          {takeBack}
        </div>
      )}

      {c.open && !stands && (
        <div className="mt-4 rounded-md border border-line bg-surface p-4">
          <p className="mb-3 text-sm text-muted">Nothing is missing. Which alternative to recommend, and why, is yours to say: the app proposes none.</p>
          {/* The form opens empty even when a recommendation is on record: that one was made of another state. */}
          <RecommendForm caseId={caseId} topic={c.topic} alternatives={choices} longest={LONGEST_REASONS} />
        </div>
      )}
      {stands && (
        <details className="mt-3">
          <summary className="cursor-pointer py-1 text-sm text-muted">Change it</summary>
          <div className="mt-2 rounded-md border border-line bg-surface p-4">
            <p className="mb-3 text-sm text-muted">Record it again: the new one takes the place of the last.</p>
            <RecommendForm caseId={caseId} topic={c.topic} alternatives={choices} made={made} longest={LONGEST_REASONS} />
          </div>
        </details>
      )}
    </div>
  );
}

export default async function AlternativesPage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const c = await getCase(db(), Number((await params).id));
  if (!c) notFound();
  const [{ analysis, comparisons }, calculations] = await Promise.all([compare(db(), c.id), calculationsOf(db(), c.id)]);
  const stale = analysis && outOfDate(analysis.outOfDate);
  // The claims of the base behind the alternatives, with the marks they carry now.
  const shown = await claimsShown(db(), comparisons.flatMap((x) => x.alternatives.flatMap((a) => a.law.flatMap((p) => p.claims))));

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-6xl px-4 py-8">
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href={`/cases/${c.id}/details`} className="underline underline-offset-4">Back to the case</Link>
          {analysis && <Link href={`/cases/${c.id}/analyses/${analysis.id}`} className="underline underline-offset-4">The analysis behind this</Link>}
          <Link href={`/cases/${c.id}/memo`} className="underline underline-offset-4">Page for the accountant</Link>
        </p>
        <p className="mt-3 text-sm text-muted">Case {c.id} · alternatives</p>
        <h1 className="mt-1 font-semibold text-3xl">{c.title}</h1>
        <p className="mt-3 max-w-3xl text-sm text-muted">
          The alternatives of the scenario templates behind the issues of the newest analysis, on the same rows. No insurance is always one of them. The app marks none as better. It shows no premium and no policy value: those come only from a carrier’s illustration. An amount of tax stands here only as a calculation run made in the case, labelled an educational estimate. Law and tax stand only as claims of the knowledge base, with their marks and sources.
        </p>

        {!analysis && <p className="mt-6 max-w-3xl">The case has not been analysed yet. <Link href={`/cases/${c.id}/details#analysis`} className="underline underline-offset-4">Analyse it on the screen of the case</Link>: the issues an analysis names bring their alternatives with them.</p>}
        {stale && (
          <p className="mt-4 max-w-3xl rounded-md border border-danger p-3 text-sm text-danger">
            {stale} What is compared here is drawn from that analysis. <Link href={`/cases/${c.id}/details#analysis`} className="underline underline-offset-4">Analyse the case again</Link>
          </p>
        )}
        {analysis && comparisons.length === 0 && <p className="mt-6 max-w-3xl">The newest analysis has nothing to compare: it names no issue, or it was made before the app compared alternatives.</p>}

        {comparisons.map((x) => {
          const stands = x.open && x.recommendation?.current ? x.recommendation : null;
          return (
            <section key={x.topic} aria-labelledby={`compare-${x.topic}`} className="mt-10">
              <h2 id={`compare-${x.topic}`} className="font-semibold text-xl">{TOPICS[x.topic]}: {count(x.alternatives.length, "alternative")}</h2>
              <p className="mt-1 max-w-3xl text-sm text-muted">For {x.issues.length === 1 ? "the issue" : "the issues"} {x.issues.map((title) => `“${title}”`).join(" and ")}.</p>
              <p className="mt-2 max-w-3xl text-sm"><a href={`#recommendation-${x.topic}`} className="underline underline-offset-4">{recommendationOf(x, Boolean(stale))}</a></p>
              <p className="mt-2 text-xs text-muted">On a narrow screen the table scrolls sideways.</p>

              {/* The comparison scrolls inside this frame, so the page itself never grows wider than the screen. The
                  frame is `relative` so that the words kept for screen readers scroll with it too. */}
              <div role="region" aria-labelledby={`compare-${x.topic}`} tabIndex={0} className="relative mt-1 overflow-x-auto rounded-md border border-line bg-surface">
                <table className="w-full border-separate border-spacing-0 text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className="sticky left-0 z-10 w-24 min-w-24 bg-surface p-3"><span className="sr-only">What is compared</span></th>
                      {x.alternatives.map((a) => (
                        <th key={a.id} scope="col" className={`${column} text-left font-normal`}>
                          <p className="text-base font-semibold">{a.title}</p>
                          {a.issues.length < x.issues.length && <p className="mt-1 text-xs text-muted">Listed for “{a.issues.join("” and “")}”</p>}
                          {a.id === NO_INSURANCE ? <p className="mt-2 text-xs text-muted">Always in the comparison</p> : a.id === x.recommendation?.alternative ? <p className="mt-2 text-xs text-muted">Named by the recommendation on record</p> : (
                            <form action={takeOutOf} className="mt-2">
                              <Fields caseId={c.id} topic={x.topic} alternative={a.id} />
                              <Submit className={quiet}>Take out<span className="sr-only"> {a.title}</span></Submit>
                            </form>
                          )}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <Row name="How it works" alternatives={x.alternatives}>{(a) => a.how}</Row>
                    <Row name="What it addresses" alternatives={x.alternatives}>{(a) => a.addresses}</Row>
                    <Row name="Cash it needs" alternatives={x.alternatives}>
                      {(a) => <>{a.cash}{a.illustration && <p className="mt-2 text-xs text-muted">No figure is shown: the premium comes only from a carrier’s illustration.</p>}</>}
                    </Row>
                    {x.alternatives.some((a) => a.calculators.length > 0) && (
                      <Row name="Calculations" alternatives={x.alternatives}>
                        {(a) => <InComparison calculators={a.calculators} calculations={calculations} under={`/cases/${c.id}/analyses/${analysis!.id}#issues`} />}
                      </Row>
                    )}
                    {/* The cell counts; the claims themselves stand under the table, where there is room to read them. */}
                    <Row name="Law and tax" alternatives={x.alternatives}>
                      {(a) => {
                        const said = onPoints(a.law, shown);
                        return a.law.length === 0 ? <span className="text-muted">{analysis?.outOfDate.reading ? "Not brought under the alternatives by this analysis." : "The templates name no point of law or tax for it."}</span> : (
                          <a href={`#law-${x.topic}-${a.id}`} className="underline underline-offset-4">
                            {count(said.claims.length, "claim")} of the base{said.open.length > 0 && <span className="text-danger">, {count(said.open.length, "point")} not established</span>}
                          </a>
                        );
                      }}
                    </Row>
                    <Row name="What must still be known" alternatives={x.alternatives}>
                      {(a) => a.toKnow.length === 0 ? `Nothing: the case has ${a.turnsOn === 1 ? "the one fact" : `all ${a.turnsOn} facts`} it turns on as known.` : (
                        <>
                          <ul className="space-y-2">{a.toKnow.map((f) => <li key={f.fact}>{asked(f)}</li>)}</ul>
                          <p className="mt-2 text-xs text-muted">{a.turnsOn - a.toKnow.length} of the {count(a.turnsOn, "fact")} it turns on {a.turnsOn - a.toKnow.length === 1 ? "is" : "are"} known.</p>
                        </>
                      )}
                    </Row>
                    <Row name="Reviews it needs" alternatives={x.alternatives}>
                      {(a) => a.reviews.length === 0 ? "None: it needs no specialist’s review." : (
                        <ul className="space-y-2">
                          {a.reviews.map(({ role, review }) => <li key={role}><p className="font-medium">{SPECIALIST_ROLES[role]}</p><ReviewStatus review={review} /></li>)}
                        </ul>
                      )}
                    </Row>
                    <Row name="Carrier illustration" alternatives={x.alternatives}>
                      {(a) => a.illustration ? "Needed: the premium and any policy values come from the carrier’s illustration and from nowhere else. This app shows and projects none." : "Not needed: no policy is bought."}
                    </Row>
                    {stands && (
                      <Row name="Your recommendation" alternatives={x.alternatives}>
                        {(a) => a.id === stands.alternative
                          ? <span className="inline-block rounded border-2 border-ink px-1.5 py-0.5 text-xs font-medium">Recommended by you</span>
                          : <span className="text-muted" aria-label="Not the one you recommend">–</span>}
                      </Row>
                    )}
                  </tbody>
                </table>
              </div>

              {x.alternatives.some((a) => a.law.length > 0) && (
                <div className="mt-6 max-w-3xl">
                  <h3 className="font-semibold text-lg">Law and tax behind each alternative</h3>
                  <p className="mt-1 text-sm text-muted">Claims of the knowledge base on the points the templates name for each alternative, with the marks they carry now. A point with no claim is said as not established.</p>
                  {x.alternatives.filter((a) => a.law.length > 0).map((a) => (
                    <div key={a.id} id={`law-${x.topic}-${a.id}`} className="mt-3 scroll-mt-4 border-t border-line pt-3">
                      <h4 className="font-medium">{a.title}</h4>
                      <LawOn points={a.law} shown={shown} />
                    </div>
                  ))}
                </div>
              )}

              {x.out.length > 0 && (
                <div className="mt-4 max-w-3xl">
                  <h3 className="text-sm text-muted">Taken out of the comparison ({x.out.length})</h3>
                  <ul className="mt-1 border-t border-line">
                    {x.out.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2">
                        <span className="min-w-0">{a.title}</span>
                        <form action={bringBackInto}>
                          <Fields caseId={c.id} topic={x.topic} alternative={a.id} />
                          <Submit className={quiet}>Bring back<span className="sr-only"> {a.title}</span></Submit>
                        </form>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <Recommended caseId={c.id} c={x} stale={stale} />
            </section>
          );
        })}
      </Work>
    </>
  );
}
