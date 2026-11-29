import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { readRule, startReview, workOutFigures } from "@/app/cases/actions";
import { MarkBadges } from "@/app/claims/marks";
import { dayOf } from "@/app/day";
import { titled } from "@/app/firm";
import { Icon } from "@/app/icons";
import { pinpoint } from "@/app/sources/[id]/read/reader";
import { Submit } from "@/app/submit";
import { view } from "@/app/view";
import type { Lack } from "@/lib/case-calculations";
import { casePath, type CasePath } from "@/lib/case-path";
import { RELATIONS } from "@/lib/claims";
import { db } from "@/lib/db";
import type { RuleBehind } from "@/lib/law";
import { ownerOrLogin } from "@/lib/owner";
import type { Calculation, Owner, Picture, Problem } from "@/lib/problems";
import { STANDINGS } from "@/lib/search";
import { WORDS, fill, raisedNothing, written, type Words } from "@/lib/words";
import { CaseFrame, Counters, EYEBROW } from "../frame";
import { Reviewing, WorkingOut } from "./reviewing";
import { RulesBehind } from "./rules";

export const dynamic = "force-dynamic";
// The review this screen asks for reads the case and then brings the law: about half a minute, at times more.
export const maxDuration = 150;
export const generateMetadata = titled((t) => t.step2);

// How many problems stand on the screen at once; the rest are one tap away.
const AT_ONCE = 3;
// The insurance on one owner, as the drawing of the first step calls a policy on them.
const insuredAs = (on: Owner, t: Words) => (on === "YOU" ? t.policyYou : on === "PARTNER" ? t.policyPartner : fill(t.policyPartnerN, { n: on.slice(-1) }));
const HATCHED = "bg-[repeating-linear-gradient(135deg,var(--missing-ink)_0_2px,transparent_2px_9px)] opacity-55";
// What a calculator can lack, as a client is told it.
const LACKS: Record<Lack, keyof Words> = { DEATH: "lackDeath", TAXATION_YEAR_END: "lackYearEnd", INVESTMENT_INCOME: "lackIncome", PAID_POLICY: "lackPaidPolicy", FACE_AMOUNT: "lackFaceAmount", COST_BASIS: "lackCostBasis" };
type Say = ReturnType<typeof written>;

// A row of the bar: what it measures, how far it reaches, and the figure. With no figure it is drawn dashed
// and reads as a question.
function Bar({ label, width, figure, note }: { label: string; width: number; figure: string | null; note?: string }) {
  const known = figure !== null;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5">
      <span className="col-span-2 text-[15px] text-muted">{label}</span>
      <div className={`h-[22px] overflow-hidden rounded-md ${known ? "bg-line/60" : "outline-dashed outline-[1.5px] -outline-offset-[1.5px] outline-missing-ink"}`}>
        <i style={{ width: `${width}%` }} className={`block h-full rounded-[inherit] ${known ? "bg-accent" : HATCHED}`} />
      </div>
      <b className={`whitespace-nowrap text-xl font-semibold tabular-nums ${known ? "" : "text-missing-ink"}`}>{figure ?? "?"}{note && <small className="ml-1.5 text-sm font-normal text-muted">{note}</small>}</b>
    </div>
  );
}

// The picture of a problem, drawn from what the case gives it.
function Pictured({ picture, t, money }: { picture: Picture; t: Words; money: (amount: string) => string }) {
  if (picture.kind === "questions" && picture.open.length > 0) {
    return (
      <ul className="grid gap-2">
        {picture.open.map((question) => (
          <li key={question} className="flex items-start gap-2.5 rounded-xl border-[1.5px] border-dashed border-missing-ink px-3 py-2 text-[15.5px] leading-snug">
            <span className="mt-px text-missing-ink"><Icon name="question" size={20} /></span>{question}
          </li>
        ))}
      </ul>
    );
  }
  if (picture.kind === "bar") {
    // The price of the shares has no figure in a case, so it is drawn longer than anything that is ready: it
    // may be more. What is ready is drawn against the largest amount there is.
    const most = Math.max(...picture.ready.map((r) => Number(r.amount ?? 0)));
    return (
      <div className="grid gap-3">
        {picture.ready.map((r) => (
          <Bar key={r.on} label={r.on === "EACH" ? t.barEach : insuredAs(r.on, t)} width={r.amount === null ? 58 : most === 0 ? 0 : (58 * Number(r.amount)) / most} figure={r.amount === null ? null : money(r.amount)} />
        ))}
        <Bar label={t.barPrice} width={92} figure={null} note={t.noFigure} />
      </div>
    );
  }
  if (picture.kind === "split") {
    return (
      <div>
        <div className="flex h-[68px] gap-[3px]">
          <div className="flex min-w-0 flex-1 flex-col justify-center rounded-l-[10px] rounded-r-[3px] bg-accent px-3.5 py-2 text-on-accent">
            <b className="text-[23px] font-semibold leading-tight tabular-nums">{picture.whole === null ? "?" : money(picture.whole)}</b>
            <span className="text-sm">{t.splitIn}</span>
          </div>
          <div aria-hidden="true" className="grid w-14 shrink-0 place-items-center rounded-l-[3px] rounded-r-[10px] text-2xl font-semibold text-missing-ink outline-dashed outline-[1.5px] -outline-offset-[1.5px] outline-missing-ink">?</div>
        </div>
        <p className="mt-2 text-[15px] text-muted"><b className="font-semibold text-missing-ink">?</b> {t.splitOut}</p>
      </div>
    );
  }
  return null;
}

// The business limit a calculator of the case worked out for a problem: the limit of the year as one bar,
// filled as far as what is left of it reaches, the figures under it, and the label every such figure carries.
// The bar is filled in the proportion of the two figures, whatever they are: a limit with nothing left is all
// hatched, one that lost nothing all filled. Every figure is the run's own.
function Limit({ worked, t, say }: { worked: Extract<NonNullable<Calculation["worked"]>, { calculator: "federal-business-limit" }>; t: Words; say: Say }) {
  const [before, left] = [Number(worked.before), Number(worked.left)];
  const kept = before > 0 ? (left / before) * 100 : 0;
  return (
    <div>
      <p className="text-[15px] text-muted"><b className="font-semibold text-ink">{t.calcLimit}</b> · {fill(t.calcLimitYear, { amount: say.money(worked.before), date: say.day(worked.yearEnd) })}</p>
      <div aria-hidden="true" className="mt-2 flex h-[26px] overflow-hidden rounded-lg outline outline-[1.5px] -outline-offset-[1.5px] outline-missing-ink">
        <i style={{ width: `${kept}%` }} className="block h-full bg-accent" />
        <i className={`block h-full flex-1 ${HATCHED}`} />
      </div>
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2"><b className="text-[23px] font-semibold leading-tight tabular-nums">{say.money(worked.left)}</b><span className="text-[15px] text-muted">{t.calcLimitLeft}</span></p>
      <p className="mt-1 text-[15px] text-muted"><b className="font-semibold tabular-nums text-missing-ink">{say.money(worked.lost)}</b> {fill(t.calcLimitLost, { income: say.money(worked.income) })}</p>
      <p className="mt-1.5 font-mono text-[13px] text-muted">{t.estimate}</p>
    </div>
  );
}

// The figure a calculator of the case worked out for a problem. For the credit to the capital dividend
// account: what the policy pays the company as one bar, cut where the part that is added to the account ends,
// with the part that is not added named under it and the label every such figure carries. Every figure is
// the run's own.
function Figure({ worked, t, say }: { worked: NonNullable<Calculation["worked"]>; t: Words; say: Say }) {
  if (worked.calculator === "federal-business-limit") return <Limit worked={worked} t={t} say={say} />;
  return (
    <div>
      <p className="text-[15px] text-muted"><b className="font-semibold text-ink">{worked.on ? insuredAs(worked.on, t) : t.policyOne}</b> · {fill(t.calcPaid, { amount: say.money(worked.proceeds) })}</p>
      <div className="mt-2 flex h-[68px] gap-[3px]">
        <div className="flex min-w-0 flex-1 flex-col justify-center rounded-l-[10px] rounded-r-[3px] bg-accent px-3.5 py-2 text-on-accent">
          <b className="text-[23px] font-semibold leading-tight tabular-nums">{say.money(worked.added)}</b>
          <span className="text-sm leading-tight">{t.calcAdded}</span>
        </div>
        <div aria-hidden="true" className={`w-3.5 shrink-0 rounded-l-[3px] rounded-r-[10px] outline outline-[1.5px] -outline-offset-[1.5px] outline-missing-ink ${HATCHED}`} />
      </div>
      <p className="mt-2 text-[15px] text-muted"><b className="font-semibold tabular-nums text-missing-ink">{say.money(worked.notAdded)}</b> {fill(t.calcNotAdded, { date: say.day(worked.statement) })}</p>
      <p className="mt-1.5 font-mono text-[13px] text-muted">{t.estimate}</p>
    </div>
  );
}

// What the case still has to give before the figure of a problem can be worked out.
function Lacking({ lacking, t }: { lacking: Lack[]; t: Words }) {
  return (
    <div className="text-[15px]">
      <p className="text-muted">{t.calcNeeds}</p>
      <ul className="mt-1.5 grid gap-1.5">
        {lacking.map((lack) => <li key={lack} className="flex items-start gap-2.5"><span className="mt-px text-missing-ink"><Icon name="question" size={20} /></span>{t[LACKS[lack]]}</li>)}
      </ul>
    </div>
  );
}

// A problem whose calculator has every input from the case and no figure yet.
const owed = (p: Problem) => p.calculation !== null && p.calculation.worked === null && p.calculation.lacking.length === 0;
const NOT_YET = "inline-block rounded border border-dashed border-line px-1.5 py-0.5 text-xs font-medium text-muted";
const QUIET = "text-sm text-muted";

// A rule behind a problem, in the panel: the claim in its own words, the day it is valid as of, the three
// marks apart (the one the system sets, the advisor's and a specialist's, each said also when it is not there),
// and every quote it rests on with its source, the place and what that source is in law today. The advisor's
// button sends back the quotes shown here, so the mark is for what was read. All of it is in English.
function Rule({ rule }: { rule: RuleBehind }) {
  return (
    <article className="mt-5 border-t border-line pt-5">
      <p className="text-[17px] font-medium leading-snug">{rule.statement}</p>
      <p className={`mt-1.5 ${QUIET}`}>Valid as of {dayOf(rule.asOf)}</p>
      {/* Said before the marks: a claim that rests on nothing in force is never read as the law of today. */}
      {rule.notInForce && <p className="mt-2 inline-block rounded border border-danger px-1.5 py-0.5 text-xs font-medium text-danger">{STANDINGS[rule.notInForce]}: not the law in force</p>}
      <p className="mt-3 flex flex-wrap items-center gap-2">
        <MarkBadges claim={{ ...rule.marks, flagged: false, needsReverification: false }} />
        {!rule.marks.readByAdvisor && <span className={NOT_YET}>Not read by the advisor yet</span>}
        {rule.marks.confirmedBy.length === 0 && <span className={NOT_YET}>No specialist has confirmed it</span>}
      </p>
      {rule.quotes.map((q, i) => (
        <figure key={i} className="mt-4">
          <figcaption className="text-[15px]"><b className="font-semibold">{q.source}</b> · {pinpoint(q) || "the passage"}{q.relation !== "SUPPORTS" && <span className="text-muted"> · {RELATIONS[q.relation]}</span>}</figcaption>
          <blockquote className="mt-1.5 rounded-xl border border-line bg-bg px-4 py-3 font-mono text-[14.5px] leading-relaxed">{q.words}</blockquote>
          <p className={`mt-1 ${QUIET}`}>{STANDINGS[q.standing]} · copy saved {dayOf(q.saved)}</p>
        </figure>
      ))}
      {rule.tool && !rule.marks.readByAdvisor && (
        <form data-tool action={readRule.bind(null, rule.tool.claim, rule.tool.shown)} className="mt-4">
          <Submit className="inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-ink px-4 text-[15px] font-semibold hover:bg-ink hover:text-bg"><Icon name="eye" size={18} />I have read this</Submit>
        </form>
      )}
    </article>
  );
}

// A problem as a card: its number, what is not right in plain words, its picture or the figure worked out for
// it, who can answer and, where it rests on law, the way to the rules behind it. An issue nobody has written
// plain words for is a card too, under the English title of its template; the way from it into Details is the
// advisor's. `opened`: the address asked for the rules of this problem.
function Card({ p, n, caseId, presenting, opened, t, say }: { p: Problem; n: number; caseId: number; presenting: boolean; opened: boolean; t: Words; say: Say }) {
  const bare = p.text === null;
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-[20px] border border-line bg-surface p-5">
      <span aria-hidden="true" className="grid size-9 place-items-center rounded-full border-[1.5px] border-accent font-mono text-base font-medium text-accent">{n}</span>
      <h2 lang={bare ? "en" : undefined} className="text-2xl font-semibold leading-[1.15] text-balance">{p.title}</h2>
      <p className="text-muted">{p.text ?? t.noPlainYet}</p>
      {p.calculation?.worked && <Figure worked={p.calculation.worked} t={t} say={say} />}
      {/* A figure stands in the place of a drawn picture; the questions a case still leaves open stay under it. */}
      {(!p.calculation?.worked || p.picture.kind === "questions") && <Pictured picture={p.picture} t={t} money={say.money} />}
      {p.calculation && p.calculation.lacking.length > 0 && <Lacking lacking={p.calculation.lacking} t={t} />}
      {owed(p) && <p className="text-[15px] text-muted">{t.calcNotYet}</p>}
      {(p.who.length > 0 || p.rules.length > 0 || (bare && !presenting)) && (
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3.5 text-[15px] text-muted">
          {p.who.length > 0 && <span className="inline-flex items-start gap-2"><Icon name="person" size={20} /><span>{t.whoCanAnswer}: <b className="font-semibold text-ink">{p.who.join(" · ")}</b></span></span>}
          {p.rules.length > 0 && (
            <RulesBehind label={t.ruleBehind} icon={<Icon name="library" size={18} />} title={WORDS.en.ruleBehind} close="Close" closeIcon={<Icon name="close" size={20} />} open={opened}>
              {p.rules.map((rule, i) => <Rule key={i} rule={rule} />)}
            </RulesBehind>
          )}
          {bare && !presenting && <Link data-tool href={`/cases/${caseId}/details`} className="inline-flex min-h-11 items-center font-medium text-accent underline-offset-4 hover:underline">{t.details}</Link>}
        </div>
      )}
    </li>
  );
}

// What the review found: the counters, then the problems, three at once and the rest one tap away.
function Found({ path, found, presenting, opened, t, say }: { path: CasePath; found: NonNullable<CasePath["review"]>; presenting: boolean; opened: string | undefined; t: Words; say: Say }) {
  const { problems, counters } = found;
  const nothing = raisedNothing(t, path.tally.gaps);
  const cards = (some: Problem[], from: number) => some.map((p, i) => <Card key={p.id} p={p} n={from + i} caseId={path.id} presenting={presenting} opened={opened === p.id} t={t} say={say} />);
  const grid = "grid gap-5 md:grid-cols-2 lg:grid-cols-3";
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <div className="min-w-0">
          <p className={EYEBROW}>2 · {t.step2}</p>
          <h1 className="mt-1 text-4xl font-semibold leading-tight">{problems.length > 0 ? t.notSettled : nothing.title}</h1>
          {problems.length === 0 && <p className="mt-2 max-w-[40em] text-lg text-muted">{nothing.lead}</p>}
        </div>
        <Counters of={[{ n: counters.problems, label: t.countProblems, gap: true }, { n: counters.questions, label: t.countQuestions }, { n: counters.specialists, label: t.countSpecialists }]} />
      </div>
      {path.cost !== null && <p data-tool className="mt-3 text-sm text-muted">{fill(t.caseCost, { cost: say.money(path.cost.toFixed(2)) })}</p>}
      {problems.some(owed) && <WorkingOut start={workOutFigures.bind(null, path.id)} />}
      {problems.length > 0 && <ol className={`mt-6 ${grid}`}>{cards(problems.slice(0, AT_ONCE), 1)}</ol>}
      {problems.length > AT_ONCE && (
        <details open={problems.slice(AT_ONCE).some((p) => p.id === opened)} className="group mt-5">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-full border border-line bg-surface px-4 text-[15px] font-medium text-accent hover:border-accent group-open:hidden [&::-webkit-details-marker]:hidden">
            <Icon name="plus" size={18} />{fill(t.moreProblems, { n: problems.length - AT_ONCE })}
          </summary>
          <ol start={AT_ONCE + 1} className={grid}>{cards(problems.slice(AT_ONCE), AT_ONCE + 1)}</ol>
        </details>
      )}
      <p className="mt-8">
        <Link href={`/cases/${path.id}/options`} className="inline-flex min-h-14 items-center gap-3 rounded-2xl bg-accent px-5 text-lg font-semibold text-on-accent hover:opacity-90">
          {t.step3}<Icon name="arrow" size={22} />
        </Link>
      </p>
    </>
  );
}

// The second step of a case. It shows what the review of the case found; when the case has no review of what
// it holds now, the screen asks for one by itself and says what is being done. A case that is still being
// asked about has no second step yet: it goes back to its question. `rule` in the address names a problem
// whose rules stand open.
export default async function NotRight({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const [{ id }, { rule }, shown] = await Promise.all([params, searchParams, view()]);
  const path = await casePath(db(), Number(id), shown);
  if (!path) notFound();
  if (path.reach < 2) redirect(`/cases/${path.id}`);
  const [t, say] = [WORDS[shown.lang], written(shown.lang)];
  return (
    <CaseFrame caseId={path.id} step={2} reach={path.reach} presenting={shown.presenting} t={t}>
      {path.review
        ? <Found path={path} found={path.review} presenting={shown.presenting} opened={typeof rule === "string" ? rule : undefined} t={t} say={say} />
        : (
          <Reviewing
            start={startReview.bind(null, path.id)}
            t={{ reviewing: t.reviewing, does: [t.reviewingReads, t.reviewingRules], time: t.reviewingTime, soFar: t.reviewingSoFar, failed: t.reviewFailed, failedLead: t.reviewFailedLead, tryAgain: t.tryAgain, again: <Icon name="arrow" size={22} />, doing: <Icon name="search" size={20} /> }}
          >
            <p className={EYEBROW}>2 · {t.step2}</p>
          </Reviewing>
        )}
    </CaseFrame>
  );
}
