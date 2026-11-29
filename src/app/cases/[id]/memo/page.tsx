import Link from "next/link";
import { notFound } from "next/navigation";
import { MARK_LOOKS, MarkBadges } from "@/app/claims/marks";
import { titled } from "@/app/firm";
import { pinpoint } from "@/app/sources/[id]/read/reader";
import type { Unestablished } from "@/lib/analysis";
import { CALCULATORS, ESTIMATE, assumedBy, inLines, outcome, usedBy } from "@/lib/calculations";
import { FACT_STATES, ROLES, standingOf } from "@/lib/cases";
import { CLAIM_TYPES } from "@/lib/claims";
import { db } from "@/lib/db";
import type { Review } from "@/lib/escalations";
import { onPoints, type Rests, type Shown } from "@/lib/law";
import { MARKS, SPECIALIST_ROLES } from "@/lib/marks";
import { memoOf, type Worked } from "@/lib/memo";
import { ownerOrLogin } from "@/lib/owner";
import { RULES } from "@/lib/rules";
import { STANDINGS, USUAL_STANDINGS } from "@/lib/search";
import { TOPICS } from "@/lib/sources";
import type { Part } from "@/lib/structure";
import { written } from "@/lib/words";
import { count, outOfDate } from "../analysed";
import { capital } from "../calculations";
import { recommendationOf } from "../compared";
import { PART, Paper, WHOLE } from "../paper";

export const dynamic = "force-dynamic";
export const generateMetadata = titled((t) => t.pageCpa);

// The page for the client's accountant: what the memo of the case holds (src/lib/memo.ts), in English, as a
// sheet that is printed from the browser. It is dry on purpose: the facts with how sure the case is of each,
// what is open, the issues with the rules behind them, the calculations with the versions of their rules, and
// the reviews on record. A rule is a claim of the base and is numbered on this sheet, so an issue and a run
// name it by that number; the numbers the app keeps of a case, a run or a claim are not printed, and the sheet
// has no link into the back office. It is the same sheet while a client is looking; the advisor's own links
// stand above it in work mode only.

// The sheet is in English, and writes a day and an amount as the plain layer does in English.
const say = written("en");
const section = "mt-5";
// The heading of a part is not left alone at the foot of a sheet.
const heading = `${PART} break-after-avoid border-t-2 border-ink pt-3`;
const sub = "mt-3 break-after-avoid font-semibold";
const lines = "mt-1.5 grid gap-1";
const quiet = "text-muted";
// The line under the heading of a part stays with what it introduces, as the heading does.
const lead = "mt-1.5 break-after-avoid text-muted";
// What the case does not have yet, and what waits for somebody.
const open = "text-missing-ink";
const label = "inline-block rounded border px-1.5 py-0.5 text-xs font-medium";
// A line of a run: what it is on the left, the figure on the right.
const row = "flex flex-wrap justify-between gap-x-3 border-b border-line py-1";

// How sure the case was of a fact, from how the fact stood when a run took it ("Assumed · Advisor’s assumption").
const sureness = (standing: string | null) => Object.values(FACT_STATES).find((state) => standing?.startsWith(state))?.toLowerCase();
// Where the review of a role stands, in a word or two.
const reviewWords = (review: Review | null) => (!review ? "outstanding" : review.current ? "recorded" : "recorded on an earlier state of the case");
// A rule of the sheet by its number there.
const numbered = (n: number) => <span className="font-mono font-semibold">[{n}]</span>;
// The rules behind a thing, by their numbers on the sheet, the lowest first.
const RulesBehind = ({ numbers }: { numbers: number[] }) => (numbers.length === 0 ? "none of the base" : [...numbers].sort((a, b) => a - b).map((n, i) => <span key={n}>{i > 0 && " "}{numbered(n)}</span>));

// A calculator on the sheet, for one policy or for the case as a whole: the newest run with what it took from
// the case, its arithmetic, its assumptions and the versions of the rules it used, or that none has been made.
// A run of the business limit, with Ontario's side and what both assume, is longer than a sheet: what it
// came to and its arithmetic stay together, and after them each line stays whole.
function Calculated({ worked, ruleNo }: { worked: Worked; ruleNo: (claim: number) => number | undefined }) {
  const { run } = worked;
  const title = <p className={quiet}>{CALCULATORS[worked.calculator].title}{worked.subject && ` · ${worked.subject.label}`}</p>;
  if (!run) {
    return (
      <li className={WHOLE}>
        {title}
        <p>Not run yet{worked.lacking.length > 0 && <span className={open}>: the case lacks {worked.lacking.length === 1 ? "one fact" : `${worked.lacking.length} facts`} for it, listed under what is open</span>}.</p>
      </li>
    );
  }
  const used = usedBy(run);
  const assumed = assumedBy(run);
  return (
    <li>
      <div className={WHOLE}>
        {title}
        <p className="break-words text-[17px] font-semibold">{capital(outcome(run))}</p>
        <p className={quiet}>{ESTIMATE} Worked out on {say.day(run.at)}.</p>
        {!run.current && <p className="text-danger">Made on an earlier state of the case: something it took from the case has changed since.</p>}
        {used.some((v) => v.unverified) && <p className="text-danger">A rule version it used was unverified when it was made.</p>}
        {run.calculator === "cda-life-insurance-proceeds" && run.cautions.map((caution) => <p key={caution} role="note" className="mt-1.5 rounded-lg border border-ink px-2.5 py-1.5">{caution}</p>)}
        <p className={sub}>What it took from the case, and what came out</p>
        <dl className="mt-1 border-t border-line">
          {run.inCase.taken.map((t) => (
            <div key={t.input} className={row}>
              <dt className={quiet}>{t.label} ({t.from.kind === "fact" ? ["a fact", sureness(t.from.standing)].filter(Boolean).join(", ") : "the structure"})</dt>
              <dd className="font-semibold tabular-nums">{t.is === "DAY" ? say.day(t.value) : say.money(t.value)}</dd>
            </div>
          ))}
          {inLines(run).result.map(([said, value]) => <div key={said} className={row}><dt>{said}</dt><dd className="font-semibold tabular-nums">{value}</dd></div>)}
        </dl>
      </div>
      <ul className={lines}>
        {used.map((v) => {
          const n = v.claimId === null ? undefined : ruleNo(v.claimId);
          return (
            <li key={`${v.rule} ${v.version}`} className={`break-words ${WHOLE}`}>
              <span className={quiet}>Rule used: </span>{RULES[v.rule].title}, version {v.version}
              {v.unverified && <span className="text-danger"> · unverified</span>}
              {n !== undefined && <> · rule {numbered(n)}</>}
            </li>
          );
        })}
      </ul>
      {assumed.length > 0 && (
        <>
          <p className={`${sub} break-after-avoid`}>What the arithmetic assumes</p>
          <ul className={`${lines} list-disc pl-5`}>{assumed.map((a) => <li key={a} className={WHOLE}>{a}</li>)}</ul>
        </>
      )}
    </li>
  );
}

// The points of law and tax the base has no claim for: the passages the templates rest them on, source by
// source, and the questions that wait for a source. A template's reading of a point is no claim, so a point is
// named by where it stands in the law.
function NotEstablished({ points }: { points: Unestablished[] }) {
  // A passage several points rest on is named once, and so are two passages the reader names alike.
  const named = (r: Rests) => pinpoint({ ...r, place: r.where }) || "the passage";
  const bySource = new Map<string, Map<string, Rests>>();
  for (const r of points.flatMap((p) => p.restsOn)) {
    const places = bySource.get(r.source) ?? new Map<string, Rests>();
    if (!places.has(named(r))) bySource.set(r.source, places.set(named(r), r));
  }
  const lost = points.filter((p) => p.id !== null && p.restsOn.length === 0).length;
  const waiting = points.filter((p) => p.id === null);
  return (
    <ul className={`${lines} border-l-2 border-missing pl-3`}>
      {[...bySource.values()].map((places) => {
        const [first] = places.values();
        return <li key={first.source} className="break-words"><span className="font-semibold">{first.title}</span>: {[...places.keys()].join("; ")}</li>;
      })}
      {lost > 0 && <li>{count(lost, "point")} whose passage the library no longer holds.</li>}
      {waiting.length > 0 && (
        <li>
          <span className={quiet}>{waiting.length === 1 ? "A question" : "Questions"} the library has no source for yet:</span>
          <ul className="list-disc pl-5">{waiting.map((p) => <li key={p.point}>{p.point}</li>)}</ul>
        </li>
      )}
    </ul>
  );
}

// A rule of the sheet: a claim of the base in its own words under its number, the marks it carries today, each
// apart, and the sources it rests on, each with the places in it, what it is in law today and the day its copy
// was saved.
function Rule({ n, claim }: { n: number; claim: Shown }) {
  // The passages of one source stand on one line: the source is named once.
  const bySource = new Map<string, Shown["sources"]>();
  for (const s of claim.sources) bySource.set(`${s.sourceId} ${s.standing} ${s.saved}`, [...(bySource.get(`${s.sourceId} ${s.standing} ${s.saved}`) ?? []), s]);
  return (
    <li className={`flex gap-2.5 ${WHOLE}`}>
      {numbered(n)}
      <div className="min-w-0">
        <p>{claim.statement}</p>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          {/* Said before the marks: a claim that rests on nothing in force is never read as the law of today. */}
          {claim.notInForce && <span className={`${label} border-danger text-danger`}>{STANDINGS[claim.notInForce]}: not the law in force</span>}
          <span className={quiet}>{CLAIM_TYPES[claim.type]}</span>
          <MarkBadges claim={claim} />
        </p>
        <ul className={`mt-1 grid gap-0.5 ${quiet}`}>
          {[...bySource.values()].map((passages) => {
            const [s] = passages;
            return (
              <li key={`${s.sourceId} ${s.standing} ${s.saved}`} className="break-words">
                <span className="font-semibold text-ink">{s.title}</span> · {[...new Set(passages.map((p) => pinpoint(p) || "the passage"))].join("; ")}
                {" · "}<span className={USUAL_STANDINGS.includes(s.standing) ? "" : "text-danger"}>{STANDINGS[s.standing]}</span> · copy saved {say.day(s.saved)}
              </li>
            );
          })}
        </ul>
      </div>
    </li>
  );
}

export default async function AccountantPage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const m = await memoOf(db(), Number((await params).id));
  if (!m) notFound();
  const { theCase: c, structure: s, analysis: a } = m;
  const stale = a && outOfDate(a.outOfDate);
  const shown = new Map(m.claims.map((claim) => [claim.id, claim]));
  // The number of a rule on this sheet, by the claim it is.
  const ruleNo = (claim: number) => { const at = m.claims.findIndex((one) => one.id === claim); return at < 0 ? undefined : at + 1; };
  const everyone = [...c.people, ...c.corporations, ...c.trusts];
  // The structure in the words of the case: who holds what, who each trust is for, then what is in place.
  const held: Part[] = [
    ...s.ownership.flatMap((o) => o.classes.flatMap((k): Part[] => (k.holdings.length > 0 ? k.holdings : [k]))),
    ...s.trusts.flatMap((t) => t.beneficiaries),
    ...s.policies, ...s.loans, ...s.agreements,
  ];
  const notKnown = c.facts.filter((f) => f.state === "UNKNOWN").length;
  const nothingOpen = m.unknowns.facts.length + m.unknowns.toGet.length + m.unknowns.law.length + notKnown === 0;
  const marked = [
    [MARK_LOOKS.SOURCE_BACKED, MARKS.SOURCE_BACKED, m.counts.sourceBacked],
    [MARK_LOOKS.READ_BY_ADVISOR, MARKS.READ_BY_ADVISOR, m.counts.readByAdvisor],
    [MARK_LOOKS.SPECIALIST_CONFIRMED, MARKS.SPECIALIST_CONFIRMED, m.counts.specialistConfirmed],
  ] as const;
  const tool = "underline underline-offset-4";

  return (
    <Paper
      caseId={c.id}
      lang="en"
      title="For the accountant: a preliminary review"
      about={<p className={`mt-0.5 ${quiet}`}>{c.title}</p>}
      tools={(
        <>
          <Link href={`/cases/${c.id}/details`} className={tool}>Details of the case</Link>
          {a && <Link href={`/cases/${c.id}/analyses/${a.id}`} className={tool}>The analysis behind this</Link>}
          {m.comparisons.length > 0 && <Link href={`/cases/${c.id}/alternatives`} className={tool}>Alternatives side by side</Link>}
        </>
      )}
    >
      {/* Said before anything else: what follows may not be of the case as it stands. */}
      {stale && (
        <p className={`mt-3 rounded-lg border-2 border-danger p-3 text-danger ${WHOLE}`}>
          {stale} The issues, the alternatives, the escalations and what is open below are those of that analysis, not of the case as it stands.
        </p>
      )}
      {!a && <p className={`mt-3 rounded-lg border border-line bg-mark/50 p-3 ${WHOLE}`}>The case has not been analysed, so this page has no issue, alternative or escalation yet.</p>}
      <p className={`mt-3 ${quiet}`}>
        Law as of {say.day(m.madeAt)}, from the copies of the sources saved by then: the day each copy was saved stands beside its source.
        {a && <> The analysis of {say.day(a.madeAt)} gives the issues, the alternatives and who the case goes to.</>}
        {" "}This page holds no client identity: people and companies stand under labels the app gives, and every text was checked for a name, an address, a SIN or a health detail before it was saved.
        An amount of tax stands here only as a calculation run. {ESTIMATE}
      </p>

      <section aria-labelledby="the-case" className={section}>
        <h2 id="the-case" className={heading}>The case</h2>
        {everyone.length === 0 ? <p className={`mt-1.5 ${quiet}`}>Nobody is in the case yet.</p> : (
          <p className="mt-1.5">{everyone.map((p) => (p.label.startsWith(ROLES[p.role]) ? p.label : `${p.label} (${ROLES[p.role].toLowerCase()})`)).join(", ")}</p>
        )}
        {held.length === 0 ? <p className={`mt-1.5 ${quiet}`}>No structure is recorded: no share class, policy, loan or agreement.</p> : (
          <ul className={`${lines} list-disc pl-5`}>{held.map((part, i) => <li key={i} className="break-words">{capital(part.words.join("; "))}</li>)}</ul>
        )}
      </section>

      <section aria-labelledby="facts" className={section}>
        <h2 id="facts" className={heading}>Facts{c.facts.length > 0 && ` (${c.facts.length})`}</h2>
        {c.facts.length === 0 && <p className={`mt-1.5 ${quiet}`}>The case has no fact yet.</p>}
        {m.facts.map((group) => (
          <div key={`${group.state} ${group.origin}`}>
            <h3 className={`${sub} ${group.state === "UNKNOWN" ? open : ""}`}>{standingOf(group)} ({group.facts.length})</h3>
            <ul className={`${lines} list-disc pl-5`}>{group.facts.map((f) => <li key={f.id} className="break-words">{f.text}</li>)}</ul>
          </div>
        ))}
      </section>

      <section aria-labelledby="open" className={section}>
        <h2 id="open" className={heading}>Open questions</h2>
        {nothingOpen && <p className="mt-1.5">{a ? "Nothing: every critical fact is known, no calculator waits for a fact, and the base has a claim for every point of law the scenarios name." : "The case has no fact recorded as unknown. What else is open is known once the case is analysed."}</p>}
        {notKnown > 0 && <p className="mt-1.5">{notKnown === 1 ? "One fact is" : `${notKnown} facts are`} recorded as unknown in the case, listed under the facts.</p>}
        {m.unknowns.facts.length > 0 && (
          <>
            <h3 className={sub}>Critical facts the case does not have as known ({m.unknowns.facts.length})</h3>
            <ul className={`${lines} border-l-2 border-missing pl-3`}>
              {m.unknowns.facts.map((f) => <li key={f.fact}><span className={`${label} mr-2 border-missing-ink ${open}`}>{FACT_STATES[f.state]}</span>{f.fact}</li>)}
            </ul>
          </>
        )}
        {m.unknowns.toGet.length > 0 && (
          <>
            <h3 className={sub}>Facts to get before a calculation can be run ({m.unknowns.toGet.length})</h3>
            <ul className={`${lines} border-l-2 border-missing pl-3`}>{m.unknowns.toGet.map((fact) => <li key={fact}>{fact}</li>)}</ul>
          </>
        )}
        {m.unknowns.law.length > 0 && (
          <>
            <h3 className={sub}>Law and tax the base does not establish ({count(m.unknowns.law.length, "point")})</h3>
            <p className={`${lead} mt-1`}>Points the scenarios name with no claim of the base to show. Each is named by where it stands in the law, or by its question: a scenario’s own reading is no claim.</p>
            <NotEstablished points={m.unknowns.law} />
          </>
        )}
      </section>

      {a && (
        <section aria-labelledby="issues" className={section}>
          <h2 id="issues" className={heading}>Issues{a.issues.length > 0 && ` (${a.issues.length})`}</h2>
          {a.issues.length === 0 && <p className="mt-1.5">No scenario template of the library matches this case.</p>}
          {a.issues.map((issue) => {
            const said = onPoints(issue.law, shown);
            return (
              <div key={issue.template} className={`mt-3 ${WHOLE}`}>
                <h3 className="text-[17px] font-semibold leading-snug">{issue.title}<span className={`text-[14px] font-normal ${quiet}`}> · scenario of {TOPICS[issue.topic]}</span></h3>
                <p className="mt-1"><span className={quiet}>When it applies: </span>{issue.trigger}</p>
                {issue.redFlags.length > 0 && (
                  <>
                    <p className={`mt-1 ${quiet}`}>Red flags the case shows ({issue.redFlags.length})</p>
                    <ul className={`${lines} list-disc pl-5`}>{issue.redFlags.map((f) => <li key={f.id}>{f.flag}</li>)}</ul>
                  </>
                )}
                <p className={`mt-1 ${quiet}`}>
                  Facts the scenario requires: {(["UNKNOWN", "ASSUMED", "KNOWN"] as const).map((state) => `${issue.required.filter((r) => r.state === state).length} ${FACT_STATES[state].toLowerCase()}`).join(", ")}.
                </p>
                {issue.law.length > 0 && (
                  <p className="mt-1">
                    <span className={quiet}>Rules behind it: </span>
                    <RulesBehind numbers={said.claims.map((claim) => ruleNo(claim.id)!)} />
                    {said.open.length > 0 && <span className={open}> · {count(said.open.length, "point")} not established by the base</span>}
                  </p>
                )}
              </div>
            );
          })}
        </section>
      )}

      {m.comparisons.map((x) => (
        <section key={x.topic} aria-labelledby={`compared-${x.topic}`} className={section}>
          <h2 id={`compared-${x.topic}`} className={heading}>Alternatives compared: {TOPICS[x.topic]} ({x.alternatives.length})</h2>
          <p className={lead}>No premium or policy value is shown: those come only from a carrier’s illustration.</p>
          {x.alternatives.map((alt) => {
            const said = onPoints(alt.law, shown);
            const runs = m.calculations.filter((w) => alt.calculators.includes(w.calculator));
            return (
              <div key={alt.id} className={`mt-3 ${WHOLE}`}>
                <h3 className="font-semibold">
                  {alt.title}
                  {x.recommendation?.alternative === alt.id && <span className={`${label} ml-2 border-2 border-ink`}>Recommended by the advisor</span>}
                </h3>
                <p>
                  <span className={quiet}>Still to know: </span>
                  {alt.toKnow.length === 0 ? `nothing, ${alt.turnsOn === 1 ? "the one fact" : `all ${alt.turnsOn} facts`} it turns on ${alt.turnsOn === 1 ? "is" : "are"} known` : `${alt.toKnow.length} of the ${count(alt.turnsOn, "fact")} it turns on${alt.toKnow.some((f) => f.critical) ? `, ${alt.toKnow.filter((f) => f.critical).length} critical` : ""}`}
                </p>
                <p><span className={quiet}>Carrier illustration: </span>{alt.illustration ? "needed" : "not needed, no policy is bought"}</p>
                <p>
                  <span className={quiet}>Reviews it needs: </span>
                  {alt.reviews.length === 0 ? "none" : alt.reviews.map(({ role, review }, i) => (
                    <span key={role}>{i > 0 && ", "}{SPECIALIST_ROLES[role]} <span className={review?.current ? quiet : open}>({reviewWords(review)})</span></span>
                  ))}
                </p>
                {runs.length > 0 && (
                  <p><span className={quiet}>Calculations: </span>{runs.map((w) => `${w.subject ? `${w.subject.label}: ` : ""}${w.run ? outcome(w.run) : "not run yet"}`).join("; ")}</p>
                )}
                {alt.law.length > 0 && (
                  <p>
                    <span className={quiet}>Rules behind it: </span>
                    <RulesBehind numbers={said.claims.map((claim) => ruleNo(claim.id)!)} />
                    {said.open.length > 0 && <span className={open}> · {count(said.open.length, "point")} not established</span>}
                  </p>
                )}
              </div>
            );
          })}
          {x.out.length > 0 && <p className={`mt-3 ${quiet}`}>Taken out of the comparison by the advisor: {x.out.map((alt) => alt.title).join("; ")}.</p>}
          {x.recommendation ? (
            <div className={`mt-3 rounded-lg border-2 border-ink p-3 ${WHOLE}`}>
              <p><span className="font-semibold">The advisor’s recommendation: {x.recommendation.title}</span> <span className={quiet}>· {say.day(x.recommendation.madeAt)}</span></p>
              <p className="mt-1 whitespace-pre-line break-words">{x.recommendation.reasons}</p>
            </div>
          ) : (
            <p className="mt-3">
              {!x.open ? recommendationOf(x, Boolean(stale)) : x.setAside ? "No recommendation stands, and nothing one waits for is missing." : "No recommendation is recorded. Nothing it waits for is missing."}
              {x.setAside && " The one on record was made of another state of the case or before something went missing, so it is not shown."}
            </p>
          )}
        </section>
      ))}

      {m.calculations.length > 0 && (
        <section aria-labelledby="calculations" className={section}>
          <h2 id="calculations" className={heading}>Calculations</h2>
          <p className={lead}>Arithmetic by fixed formulas on what the case gives, each rule in the version in force on the day of the case. No model works a number out.</p>
          <ul className="mt-3 grid gap-4">{m.calculations.map((w) => <Calculated key={`${w.calculator} ${w.subject?.id ?? 0}`} worked={w} ruleNo={ruleNo} />)}</ul>
        </section>
      )}

      {a && a.issues.length > 0 && (
        <section aria-labelledby="goes-to" className={section}>
          <h2 id="goes-to" className={heading}>Who the case goes to{m.sent.length > 0 && ` (${m.sent.length})`}</h2>
          {m.sent.length === 0 && <p className="mt-1.5">Nothing in the case brings it under a rule of a scenario that sends it to a specialist.</p>}
          {m.sent.length > 0 && <p className={lead}>Each with the rule of a scenario that sends it there and the review the advisor recorded from what the specialist said. A review is of this case and puts no mark on a rule.</p>}
          <ul className="mt-1.5">
            {m.sent.map((sent) => (
              <li key={sent.role} className={`border-b border-line py-2 ${WHOLE}`}>
                <p className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="font-semibold">{SPECIALIST_ROLES[sent.role]}</span>
                  <span className={sent.review?.current ? quiet : open}>{capital(reviewWords(sent.review))}{sent.review && ` · ${say.day(sent.review.reviewedOn)}`}</span>
                </p>
                {sent.why.map((w) => (
                  <p key={w.when}>{w.when}{w.waitsOn.length > 0 && <span className={quiet}> It waits on: {w.waitsOn.map((f) => `${f.fact} (${FACT_STATES[f.state].toLowerCase()})`).join("; ")}.</span>}</p>
                ))}
                {sent.review && <p className="whitespace-pre-line break-words"><span className={quiet}>Review: </span>{sent.review.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {m.otherReviews.length > 0 && (
        <section aria-labelledby="reviews" className={section}>
          <h2 id="reviews" className={heading}>{a && m.sent.length > 0 ? "Other reviews recorded" : "Reviews recorded"} ({m.otherReviews.length})</h2>
          <ul className="mt-1.5">
            {m.otherReviews.map((r) => (
              <li key={r.id} className={`border-b border-line py-2 ${WHOLE}`}>
                <p><span className="font-semibold">{SPECIALIST_ROLES[r.role]}</span> <span className={quiet}>· {say.day(r.reviewedOn)}</span>{!r.current && <span className={open}> · made on an earlier state of the case</span>}</p>
                <p className="whitespace-pre-line break-words">{r.note}</p>
              </li>
            ))}
          </ul>
        </section>
      )}

      {a && a.issues.length > 0 && (
        <section aria-labelledby="law" className={section}>
          <h2 id="law" className={heading}>Rules the review rests on{m.claims.length > 0 && ` (${m.claims.length})`}</h2>
          <p className="mt-1.5">
            {m.claims.length === 0 ? "The base has no claim to show for the points of law and tax the scenarios name." : `Law and tax stand here only as ${count(m.claims.length, "claim")} of the knowledge base, each tied to the words of a saved source, as they stand on ${say.day(m.madeAt)}. Who has checked them:`}
          </p>
          {m.claims.length > 0 && (
            <>
              <ul className="mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {marked.map(([look, mark, n]) => <li key={mark}><span className={look}>{mark}</span> {n}</li>)}
                {m.counts.unverified > 0 && <li><span className={`${label} border-danger text-danger`}>Unverified</span> {m.counts.unverified}</li>}
              </ul>
              {m.counts.notInForce > 0 && <p className="mt-1.5 text-danger">{count(m.counts.notInForce, "claim")} {m.counts.notInForce === 1 ? "rests" : "rest"} only on material that is not the law in force.</p>}
              <ol className="mt-3 grid gap-3">{m.claims.map((claim, i) => <Rule key={claim.id} n={i + 1} claim={claim} />)}</ol>
              <h3 className={sub}>Sources the rules rest on ({m.sources.length})</h3>
              <ul className={lines}>
                {m.sources.map((source) => (
                  <li key={`${source.sourceId} ${source.standing} ${source.saved}`} className="break-words">
                    <span className="font-semibold">{source.title}</span>
                    <span className={quiet}> · <span className={USUAL_STANDINGS.includes(source.standing) ? "" : "text-danger"}>{STANDINGS[source.standing]}</span> · copy saved <span className="whitespace-nowrap">{say.day(source.saved)}</span> · {count(source.claims, "rule")}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
    </Paper>
  );
}
