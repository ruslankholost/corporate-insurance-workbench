import Link from "next/link";
import { notFound } from "next/navigation";
import { momentAt } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { asItStands, getAnalysis, listAnalyses, notEstablished, sentTo, toAsk, type Analysis, type Item, type RequiredFact } from "@/lib/analysis";
import { calculationsOf } from "@/lib/case-calculations";
import { FACT_STATES, getCase, standingOf } from "@/lib/cases";
import { db } from "@/lib/db";
import { listReviews, reviewBy } from "@/lib/escalations";
import { claimsShown } from "@/lib/law";
import { SPECIALIST_ROLES } from "@/lib/marks";
import { ownerOrLogin } from "@/lib/owner";
import { TOPICS } from "@/lib/sources";
import { Run, SURE, asked, badge, count, foundIn, outOfDate } from "../../analysed";
import { UnderIssue } from "../../calculations";
import { LawOn, OpenPoint } from "../../law";
import { ReviewStatus } from "../../reviews";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Analysis of a case");
// A new analysis is made from this page: the app waits for the model up to two minutes.
export const maxDuration = 150;

const heading = "scroll-mt-4 font-semibold text-xl";

// A line of the case as it stood when the analysis was made, a fact with how sure it was.
const said = (item: Item) => <>{item.words}{item.state && <span className="text-muted"> · {standingOf({ state: item.state, origin: item.origin ?? null })}</span>}</>;

// The lines of the case of these numbers.
function Lines({ a, numbers }: { a: Analysis; numbers: number[] }) {
  return <ul className="mt-1 space-y-1 border-l-2 border-line pl-3 text-sm">{numbers.map((n) => <li key={n}>{said(a.items[n - 1])}</li>)}</ul>;
}

// A fact a template requires: how sure the case is of it, and the lines of the case it rests on.
function Needed({ a, r }: { a: Analysis; r: RequiredFact }) {
  return (
    <li className="border-b border-line py-2">
      <p>{asked(r)}</p>
      {r.restsOn.length > 0 && <Lines a={a} numbers={r.restsOn} />}
    </li>
  );
}

export default async function AnalysisPage({ params }: { params: Promise<{ id: string; analysis: string }> }) {
  await ownerOrLogin();
  const { id, analysis } = await params;
  const [c, a] = await Promise.all([getCase(db(), Number(id)), getAnalysis(db(), Number(id), Number(analysis))]);
  if (!c || !a) notFound();
  const picked = [...new Set(a.issues.flatMap((i) => i.law.flatMap((p) => p.claims)))];
  const [now, lines, reviews, shown, calculations] = await Promise.all([asItStands(db(), c.id), listAnalyses(db(), c.id), listReviews(db(), c.id), claimsShown(db(), picked), calculationsOf(db(), c.id)]);
  const open = toAsk(a.issues);
  const sent = sentTo(a.issues);
  const stale = outOfDate(a.outOfDate);
  // The points of law the base has no claim to show for, as the claims stand now, and what is never said of
  // such a case, each statement once with the points it goes against.
  const unestablished = notEstablished(a.issues, shown);
  const neverSaid = [...new Map(a.issues.flatMap((i) => i.forbidden.map((f) => [f.statement, { ...f, law: i.law.filter((p) => p.id !== null && f.law.includes(p.id)) }] as const))).values()];
  const withheld = a.withheld.law + a.withheld.forbidden;
  const gone = picked.filter((id) => !shown.has(id)).length;
  // An analysis made before the app brought the law has none to show.
  const noLaw = a.issues.length > 0 && a.issues.every((i) => i.law.length === 0);

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href={`/cases/${c.id}/details`} className="underline underline-offset-4">Back to the case</Link>
          {a.newest && a.issues.length > 0 && <Link href={`/cases/${c.id}/alternatives`} className="underline underline-offset-4">Compare the alternatives</Link>}
          {a.newest && <Link href={`/cases/${c.id}/memo`} className="underline underline-offset-4">Page for the accountant</Link>}
        </p>
        <p className="mt-3 text-sm text-muted">Case {c.id} · analysis of {momentAt(a.madeAt)}</p>
        <h1 className="mt-1 font-semibold text-3xl">{c.title}</h1>
        <p className="mt-3 text-sm text-muted">
          A model ({a.model}) read the case against the scenario templates of the library and pointed to the lines of the case behind each issue. The required facts and the rules that send a case to a specialist are the templates’ own. A required fact counts as known only when it rests on a known fact or on the structure of the case.
        </p>
        {a.issues.length > 0 && !noLaw && (
          <p className="mt-2 text-sm text-muted">
            Law and tax stand here only as claims of the knowledge base, each in its own words, with the marks it carries now and the sources it rests on. A second model picked them among the claims on the passages the templates name and those a search of the library found, and read the templates’ sentences before they were kept.{" "}
            <span className={withheld > 0 ? "text-ink" : ""}>
              {withheld === 0 ? "No sentence was withheld." : `${count(withheld, "sentence")} ${withheld === 1 ? "was" : "were"} withheld: ${[a.withheld.law > 0 && `${a.withheld.law} for stating law or tax in words that are not a claim`, a.withheld.forbidden > 0 && `${a.withheld.forbidden} for saying what a scenario forbids`].filter(Boolean).join(", ")}. A note stands wherever one stood.`}
            </span>
          </p>
        )}
        {a.withheld.claims.length > 0 && (
          <div className="mt-3 rounded-md border border-line bg-mark/50 p-3 text-sm">
            <p>{count(a.withheld.claims.length, "claim")} of the base {a.withheld.claims.length === 1 ? "was" : "were"} withheld for reading as a statement a scenario forbids. Open {a.withheld.claims.length === 1 ? "it" : "each"} and flag it if the passage does not bear it out.</p>
            <ul className="mt-1 list-disc pl-5">
              {a.withheld.claims.map((w) => <li key={w.claim}><Link href={`/claims/${w.claim}`} className="underline underline-offset-4">Claim {w.claim}</Link> · never said: “{w.statement}”</li>)}
            </ul>
          </div>
        )}
        {gone > 0 && <p className="mt-2 text-sm text-danger">{count(gone, "claim")} this analysis picked {gone === 1 ? "is" : "are"} not shown: flagged for review, awaiting re-verification or removed since.</p>}

        {!a.newest && (
          <p className="mt-4 rounded-md border border-line bg-mark/50 p-3 text-sm">
            This is an earlier analysis of the case. <Link href={`/cases/${c.id}/analyses/${lines[0].id}`} className="underline underline-offset-4">Open the newest</Link>.
          </p>
        )}
        {a.newest && stale && (
          <div className="mt-4 rounded-md border border-danger p-3">
            <p className="text-sm text-danger">{stale}</p>
            <div className="mt-3"><Run caseId={c.id} again now={now} /></div>
          </div>
        )}

        {a.issues.length > 0 && (
          <section aria-labelledby="ask" className="mt-10">
            <h2 id="ask" className={heading}>{open.length === 0 ? "What to ask next" : `What to ask next (${open.length.toLocaleString("en-CA")})`}</h2>
            {open.length === 0 && <p className="mt-3 text-muted">Every critical fact of {a.issues.length === 1 ? "this issue" : "these issues"} rests on something known in the case.</p>}
            {open.length > 0 && <p className="mt-2 text-sm text-muted">The critical facts the case does not have as known, the unknown first.</p>}
            <ul className="mt-3 border-t border-line">
              {open.map((o) => (
                <li key={o.fact} className="border-b border-line py-3">
                  <p><span className={`${badge} mr-2 ${SURE[o.state]}`}>{FACT_STATES[o.state]}</span>{o.fact}</p>
                  {o.restsOn.length > 0 && (
                    <>
                      <p className="mt-2 text-sm text-muted">{o.state === "ASSUMED" ? "The case has it as an assumption:" : "What the case says of it so far:"}</p>
                      <Lines a={a} numbers={o.restsOn} />
                    </>
                  )}
                  <p className="mt-2 text-sm text-muted">
                    Critical to {a.issues.length > 1 && o.issues.length === a.issues.length ? `all ${o.issues.length} issues` : o.issues.join("; ")}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {a.issues.length > 0 && (
          <section aria-labelledby="not-established" className="mt-10">
            <h2 id="not-established" className={heading}>{unestablished.length === 0 ? "What the base does not establish" : `What the base does not establish (${unestablished.length})`}</h2>
            {noLaw ? <p className="mt-3 text-muted">This analysis was made before the app brought the law and tax under the issues.</p>
              : unestablished.length === 0 ? <p className="mt-3 text-muted">The base holds a claim for every point of law and tax {a.issues.length === 1 ? "this template names" : "these templates name"}.</p>
              : <p className="mt-2 text-sm text-muted">Points of law and tax the templates name, for which the base has no claim to show. They are open items of the case. A point is named by where it stands in the law, or by its question when the library has no source for it.</p>}
            <ul className="mt-3 space-y-3 border-l-2 border-danger pl-3 text-sm empty:hidden">
              {unestablished.map((p) => <OpenPoint key={p.point} point={p}>{a.issues.length > 1 && ` Named by ${p.issues.length === a.issues.length ? `all ${p.issues.length} issues` : p.issues.join("; ")}.`}</OpenPoint>)}
            </ul>
          </section>
        )}

        {a.issues.length > 0 && (
          <section aria-labelledby="goes-to" className="mt-10">
            <h2 id="goes-to" className={heading}>{sent.length === 0 ? "Who the case goes to" : `Who the case goes to (${sent.length})`}</h2>
            {sent.length === 0 && (
              <p className="mt-3 text-muted">
                {a.outOfDate.reading ? "This analysis was made before the app read the templates for who a case goes to." : `Nothing in the case brings it under a rule of ${a.issues.length === 1 ? "this template" : "these templates"} that sends it to a specialist. Each template lists its rules.`}
              </p>
            )}
            {sent.length > 0 && <p className="mt-2 text-sm text-muted">Each with the rule of a template that sends the case there and the lines of the case behind it. Whether a review is recorded is said of the case as it stands now.</p>}
            <ul className="mt-3 border-t border-line">
              {sent.map((s) => (
                <li key={s.role} className="border-b border-line py-3">
                  <p className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="font-semibold text-lg">{SPECIALIST_ROLES[s.role]}</span>
                    <ReviewStatus review={reviewBy(reviews, s.role)} />
                  </p>
                  {s.why.map(({ beyond, ...w }) => (
                    <div key={w.when} className="mt-3">
                      <p>{w.when}</p>
                      <p className="mt-2 text-sm text-muted">{a.issues.length > 1 && `A rule of ${w.issues.join("; ")}. `}In this case:</p>
                      {beyond === null ? <Lines a={a} numbers={w.shownBy} /> : (
                        <>
                          {beyond.length > 0 && <Lines a={a} numbers={beyond} />}
                          <details className="mt-1 text-sm">
                            <summary className="cursor-pointer py-1 text-muted">{beyond.length > 0 ? "And what" : "What"} raised the issue ({count(w.shownBy.length - beyond.length, "line")})</summary>
                            <Lines a={a} numbers={w.shownBy.filter((n) => !beyond.includes(n))} />
                          </details>
                        </>
                      )}
                      {w.waitsOn.length > 0 && (
                        <>
                          <p className="mt-2 text-sm text-muted">It waits on what the case does not have as known:</p>
                          <ul className="mt-1 space-y-1 border-l-2 border-danger pl-3 text-sm">{w.waitsOn.map((f) => <li key={f.fact}>{asked(f)}</li>)}</ul>
                        </>
                      )}
                    </div>
                  ))}
                </li>
              ))}
            </ul>
            {sent.length > 0 && <p className="mt-3 text-sm"><Link href={`/cases/${c.id}/details#reviews`} className="underline underline-offset-4">Record a review on the screen of the case</Link></p>}
          </section>
        )}

        <section aria-labelledby="issues" className="mt-10">
          <h2 id="issues" className={heading}>{a.issues.length === 0 ? "Issues" : `Issues (${a.issues.length.toLocaleString("en-CA")})`}</h2>
          {a.issues.length === 0 && (
            <>
              <p className="mt-3">No scenario template of the library matches this case.</p>
              <p className="mt-3 text-sm text-muted">The library covers:</p>
              <ul className="mt-1 list-disc pl-5">
                {a.covered.map((covered) => (
                  <li key={covered.topic}>
                    <Link href={`/scenarios?topic=${covered.topic}`} className="underline underline-offset-4">{TOPICS[covered.topic]}</Link>
                    <span className="text-sm text-muted"> · {count(covered.templates, "template")}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-sm text-muted">A case of another kind has no checklist here yet. If this case is of one of these kinds, add the facts that show it and analyse again.</p>
            </>
          )}
          {a.issues.map((issue) => {
            const notKnown = issue.required.filter((r) => r.state !== "KNOWN");
            const known = issue.required.filter((r) => r.state === "KNOWN");
            return (
              <article key={issue.template} className="mt-4 rounded-md border border-line bg-surface p-4">
                <p className="text-sm text-muted">{TOPICS[issue.topic]}</p>
                <h3 className="mt-1 font-semibold text-lg">{issue.title}</h3>
                <p className="mt-3 text-sm text-muted">When it applies</p>
                <p className="mt-1">{issue.trigger}</p>
                <p className="mt-2 text-sm"><Link href={`/scenarios/${issue.template}`} className="underline underline-offset-4">Open the scenario template</Link></p>

                <h4 className="mt-5 font-medium">What in the case raised it</h4>
                <Lines a={a} numbers={issue.raisedBy} />

                <h4 className="mt-5 font-medium">{issue.redFlags.length === 0 ? "Red flags" : `Red flags the case shows (${issue.redFlags.length})`}</h4>
                {issue.redFlags.length === 0 && <p className="mt-1 text-sm text-muted">No line of the case shows a red flag of this template. The template lists what to look out for.</p>}
                <ul>
                  {issue.redFlags.map((f) => (
                    <li key={f.id} className="mt-2">
                      <p>{f.flag}</p>
                      <Lines a={a} numbers={f.matchedBy} />
                      <LawOn points={issue.law.filter((p) => p.id !== null && f.law.includes(p.id))} shown={shown} />
                    </li>
                  ))}
                </ul>

                <h4 className="mt-5 font-medium">Required facts</h4>
                <p className="mt-1 text-sm text-muted">
                  {(["UNKNOWN", "ASSUMED", "KNOWN"] as const).map((state) => `${issue.required.filter((r) => r.state === state).length} ${FACT_STATES[state].toLowerCase()}`).join(", ")}
                </p>
                {notKnown.length > 0 && <ul className="mt-2 border-t border-line">{notKnown.map((r) => <Needed key={r.id} a={a} r={r} />)}</ul>}
                {known.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer py-1 text-sm text-muted">Known ({known.length})</summary>
                    <ul className="mt-1 border-t border-line">{known.map((r) => <Needed key={r.id} a={a} r={r} />)}</ul>
                  </details>
                )}

                {issue.law.length > 0 && (
                  <>
                    <h4 className="mt-5 font-medium">Law and tax</h4>
                    <p className="mt-1 text-sm text-muted">What the base says on the {count(issue.law.length, "point")} this template names.</p>
                    <LawOn points={issue.law} shown={shown} />
                  </>
                )}

                {issue.calculators.length > 0 && <UnderIssue caseId={c.id} calculators={issue.calculators.map((named) => named.id)} calculations={calculations} />}
              </article>
            );
          })}
        </section>

        {neverSaid.length > 0 && (
          <section aria-labelledby="not-said" className="mt-10">
            <h2 id="not-said" className={heading}>What not to say to a client ({neverSaid.length})</h2>
            <p className="mt-2 text-sm text-muted">Simplifications the templates of these issues forbid. A sentence or a claim the check read as making one was withheld from this analysis.</p>
            <ul className="mt-3 border-t border-line">
              {neverSaid.map((f) => (
                <li key={f.statement} className="border-b border-line py-3">
                  <p><span className={`${badge} mr-2 border-danger text-danger`}>Not said</span>“{f.statement}”</p>
                  {f.law.length > 0 && <div className="mt-1"><p className="text-sm text-muted">What the base says instead:</p><LawOn points={f.law} shown={shown} /></div>}
                </li>
              ))}
            </ul>
          </section>
        )}

        {a.dropped.length > 0 && (
          <details className="mt-10 text-sm">
            <summary className="cursor-pointer py-1 text-muted">Left out of the models’ answers by the check ({a.dropped.length})</summary>
            <ul className="mt-1 list-disc space-y-1 pl-5">{a.dropped.map((why, i) => <li key={i}>{why}</li>)}</ul>
          </details>
        )}

        <details className="mt-10 text-sm">
          <summary className="cursor-pointer py-1 text-muted">The case as it stood ({count(a.items.length, "line")})</summary>
          <ol className="mt-1 list-decimal space-y-1 pl-8">
            {a.items.map((item) => (
              <li key={`${item.kind} ${item.id}`}>{said(item)}</li>
            ))}
          </ol>
        </details>

        <section aria-labelledby="all" className="mt-10">
          <h2 id="all" className={heading}>Analyses of this case</h2>
          <ul className="mt-3 border-t border-line text-sm">
            {lines.map((line) => (
              <li key={line.id} className="border-b border-line py-2">
                {line.id === a.id ? <span className="font-medium">{momentAt(line.madeAt)}</span> : <Link href={`/cases/${c.id}/analyses/${line.id}`} className="underline underline-offset-4">{momentAt(line.madeAt)}</Link>}
                <span className="text-muted"> · {foundIn(line)}{line.id === a.id && " · shown above"}</span>
              </li>
            ))}
          </ul>
          {a.newest && !stale && (
            <details className="mt-4">
              <summary className="cursor-pointer py-1 text-sm text-muted">Analyse again</summary>
              <p className="mt-2 text-sm text-muted">The case and the library are as they were when this analysis was made. A model does not always read the same case the same way twice.</p>
              <div className="mt-3"><Run caseId={c.id} again now={now} /></div>
            </details>
          )}
        </section>
      </Work>
    </>
  );
}
