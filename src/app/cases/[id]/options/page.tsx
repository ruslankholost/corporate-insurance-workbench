import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { RecommendForm } from "@/app/cases/forms";
import { titled } from "@/app/firm";
import { Icon, type IconName } from "@/app/icons";
import { view } from "@/app/view";
import { LONGEST_REASONS } from "@/lib/alternatives";
import { casePath } from "@/lib/case-path";
import { db } from "@/lib/db";
import type { Option, Options, Step } from "@/lib/options";
import { ownerOrLogin } from "@/lib/owner";
import { ROWS, type Move, type Row, type Station } from "@/lib/scenarios";
import { TOPICS } from "@/lib/sources";
import { WORDS, fill, raisedNothing, written, type Words } from "@/lib/words";
import { CaseFrame, EYEBROW } from "../frame";
import { SPECIALIST, TOPIC, figure, type Wording } from "../wording";
import { Picked, Replayed } from "./picked";

export const dynamic = "force-dynamic";
// The reasons of a recommendation are read by a model before they are saved: a second as a rule, twenty when
// the model is slow and asked twice.
export const maxDuration = 60;
export const generateMetadata = titled((t) => t.step3);

// How long a path of the money plays, in seconds, however many steps it has. The screen check holds a thing
// marked `data-plays` to three to five seconds (scripts/screens.ts).
const PLAYS = 4;
// A station of a path as the screen draws it. The company is called as the drawing of the first step calls it.
const STATION: Record<Station, { icon: IconName; label: keyof Words; sub?: keyof Words }> = {
  insurer: { icon: "shield", label: "stInsurer" },
  company: { icon: "building", label: "company" },
  owner: { icon: "person", label: "stOwner", sub: "stOwnerSub" },
  family: { icon: "house", label: "stFamily", sub: "stFamilySub" },
  lender: { icon: "coins", label: "stLender", sub: "stLenderSub" },
  bank: { icon: "bank", label: "stBank", sub: "stBankSub" },
  reserve: { icon: "safe", label: "stReserve", sub: "stReserveSub" },
  investments: { icon: "tag", label: "stInvestments", sub: "stInvestmentsSub" },
  shareholders: { icon: "users", label: "stShareholders", sub: "stShareholdersSub" },
  holding: { icon: "bank", label: "stHolding", sub: "stHoldingSub" },
};
const MOVE: Record<Move, keyof Words> = { insurance: "mvInsurance", price: "mvPrice", "part-of-price": "mvPart", shares: "mvShares", loss: "mvLoss", debt: "mvDebt", surplus: "mvSurplus", premiums: "mvPremiums" };
const ROW: Record<Row, keyof Words> = { funds: "rowFunds", pays: "rowPays", waits: "rowWaits" };
// With a key person the money is for the business, not for a family that is bought out. Money a business does
// not need is there already: its rows say where it ends up, what that costs and how soon it can be had back.
const ROW_IN: Partial<Record<Options["topic"], Partial<Record<Row, keyof Words>>>> = {
  "key-person": { waits: "rowWaitsBusiness" },
  "corporate-surplus": { funds: "rowFundsSurplus", pays: "rowPaysSurplus", waits: "rowWaitsSurplus" },
};
const rowOf = (topic: Options["topic"], row: Row): keyof Words => ROW_IN[topic]?.[row] ?? ROW[row];

// A figure the case does not have is written in the colour of what is missing.
const figured = (amounts: string[]) => (amounts.length === 0 ? "text-missing-ink" : "");
// The stations a path passes, each once, in the order it comes to them.
const stationsOf = (path: Step[]) => [...new Set(path.flatMap((step) => [step.from, step.to]))];
// An option nobody has written plain words for is named in English, by its template.
const inEnglish = (o: Option) => (o.text === null ? "en" : undefined);
const CHIP = "inline-block rounded-full border border-current px-2.5 py-0.5 text-xs font-semibold not-italic text-accent";

// The path of the money of an option: its stations side by side, and under them its steps from the first to
// the last, each an arrow from the station it leaves to the station it reaches, with what moves and how much.
// The steps are numbered, so the path reads in its order when nothing moves. For a reader of the screen it is
// a list of sentences; the arrows are for the eye.
function MoneyPath({ path, t, say }: { path: Step[] } & Wording) {
  const stations = stationsOf(path);
  const at = (station: Station) => stations.indexOf(station);
  // Two columns to a station: an arrow runs from the middle of one station to the middle of another.
  const lanes = { gridTemplateColumns: `repeat(${stations.length * 2}, minmax(0, 1fr))` };
  return (
    <div data-plays role="group" aria-label={t.pathOfMoney} style={{ "--each": `${PLAYS / path.length}s` } as React.CSSProperties}>
      <ul aria-hidden="true" className="grid" style={{ gridTemplateColumns: `repeat(${stations.length}, minmax(0, 1fr))` }}>
        {stations.map((station) => (
          <li key={station} className="flex min-w-0 flex-col items-center gap-1 px-0.5 text-center">
            <span className="grid size-12 place-items-center rounded-2xl border border-band-line bg-band-node text-band-accent"><Icon name={STATION[station].icon} size={26} /></span>
            <b className="text-[13px] font-semibold leading-tight sm:text-[15px]">{t[STATION[station].label]}</b>
            {STATION[station].sub && <span className="text-xs leading-tight text-band-muted sm:text-[13px]">{t[STATION[station].sub]}</span>}
          </li>
        ))}
      </ul>
      <div className="relative mt-2 pt-3 pb-1">
        {stations.map((station, i) => <i key={station} aria-hidden="true" className="absolute inset-y-0 border-l border-dashed border-band-line" style={{ left: `${((i + 0.5) / stations.length) * 100}%` }} />)}
        <ol className="relative grid gap-3.5">
          {path.map((step, i) => {
            const [from, to] = [at(step.from), at(step.to)];
            const [first, last] = [Math.min(from, to), Math.max(from, to)];
            const noFigure = step.amounts?.length === 0;
            return (
              <li key={i} className="grid gap-y-1" style={{ ...lanes, "--i": i } as React.CSSProperties}>
                <p className="flow-said text-center leading-tight" style={{ gridColumn: `${2 * first + 1} / ${2 * last + 3}` }}>
                  <span className="sr-only">{t[STATION[step.from].label]} → {t[STATION[step.to].label]}: </span>
                  <span className="inline-block rounded-md bg-band px-1.5 text-[13.5px] text-band-muted">{i + 1}. {t[MOVE[step.moves]]}</span>
                  {step.amounts && <b className={`block text-lg font-semibold tabular-nums ${noFigure ? "text-missing" : ""}`}><span className="rounded-md bg-band px-1.5">{figure(step.amounts, { t, say })}</span></b>}
                </p>
                <span aria-hidden="true" className={`flow ${to < from ? "flow-back" : ""} ${step.moves === "shares" ? "flow-thin" : noFigure ? "flow-gap" : ""}`} style={{ gridColumn: `${2 * first + 2} / ${2 * last + 2}` }}><i /></span>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

// An option on its card: the stations its money passes, its name, and what would be ready on the day.
function CardOf({ o, t, say }: { o: Option } & Wording) {
  return (
    <>
      {o.today && <em className={CHIP}>{t.planToday}</em>}
      {o.path.length > 0 && <span className="flex items-center gap-1.5 text-accent">{stationsOf(o.path).map((station) => <Icon key={station} name={STATION[station].icon} size={22} />)}</span>}
      <b lang={inEnglish(o)} className="text-[19px] font-semibold leading-tight">{o.name}</b>
      {o.ready && (
        <span className="mt-auto grid">
          <small className="text-[13px] text-muted">{t.readyOnDay}</small>
          <strong className={`text-[21px] font-semibold leading-tight tabular-nums ${figured(o.ready)}`}>{figure(o.ready, { t, say })}</strong>
        </span>
      )}
    </>
  );
}

// An option opened: its one sentence and the path of its money, on the dark band the drawings stand on.
function DetailOf({ o, t, say }: { o: Option } & Wording) {
  return (
    <section aria-label={o.name} className="mt-4 rounded-[26px] bg-band p-4 text-band-ink sm:p-6">
      <p className="max-w-[46em] text-lg leading-snug text-pretty sm:text-xl">{o.text ?? t.noPlainYet}</p>
      {o.path.length > 0 && (
        <div className="mx-auto mt-5 max-w-[860px]">
          <Replayed label={t.replay} icon={<Icon name="replay" size={18} />}><MoneyPath path={o.path} t={t} say={say} /></Replayed>
        </div>
      )}
    </section>
  );
}

// All the options of a comparison on the same rows. On a narrow screen the table scrolls inside its own frame.
// No premium and no policy value stands in it: an option that needs them says an illustration is needed.
function SideBySide({ topic, options, t, say }: { topic: Options["topic"]; options: Option[] } & Wording) {
  const HEAD = "border-b border-line p-3.5 text-left align-top";
  const row = (label: string, cell: (o: Option) => React.ReactNode) => (
    <tr key={label} className="[&:last-child>*]:border-b-0">
      <th scope="row" className={`${HEAD} text-[15px] font-medium text-muted`}>{label}</th>
      {options.map((o) => <td key={o.id} className={`${HEAD} leading-snug`}>{cell(o)}</td>)}
    </tr>
  );
  return (
    // The frame is `relative`, so that the words kept for screen readers scroll with the table and not with the page.
    <div role="region" aria-label={t.sideBySide} tabIndex={0} className="relative mt-3 overflow-x-auto rounded-2xl border border-line bg-surface">
      <table className="w-full table-fixed border-separate border-spacing-0" style={{ minWidth: `${150 + options.length * 168}px` }}>
        <thead>
          <tr>
            <td className={`${HEAD} w-[150px]`} />
            {options.map((o) => (
              <th key={o.id} scope="col" lang={inEnglish(o)} className={`${HEAD} text-[17px] font-semibold leading-tight`}>
                {o.name}{o.today && <><br /><em className={`${CHIP} mt-1.5`}>{t.planToday}</em></>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {/* The rows of plain words are left out where nobody has written them for any of the options. */}
          {options.some((o) => o.ready) && row(t.readyOnDay, (o) => (o.ready ? <strong className={`text-xl font-semibold tabular-nums ${figured(o.ready)}`}>{figure(o.ready, { t, say })}</strong> : "–"))}
          {options.some((o) => o.rows) && (Object.keys(ROWS) as Row[]).map((key) => row(t[rowOf(topic, key)], (o) => o.rows?.[key] ?? "–"))}
          {row(t.rowPremium, (o) => (o.illustration ? t.premiumIllustration : t.premiumNone))}
          {row(t.rowWho, (o) => (
            <span className="flex flex-wrap gap-1.5">
              {o.reviews.map(({ role, recorded }) => (
                <span key={role} className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[13px] ${recorded ? "border-accent text-accent" : "border-muted"}`}>
                  {recorded && <><Icon name="check" size={14} /><span className="sr-only">{t.reviewRecorded}: </span></>}{t[SPECIALIST[role]]}
                </span>
              ))}
            </span>
          ))}
        </tbody>
      </table>
    </div>
  );
}
// Where the recommendation of a comparison stands. While something is missing: the line that counts it. Once
// nothing is: the advisor's own recommendation when he has written one, and in work mode the form that
// records it through the comparison's own operation. The app proposes none.
function Advice({ caseId, x, presenting, t, say }: { caseId: number; x: Options; presenting: boolean } & Wording) {
  const { missing, open, made } = x.recommendation;
  const choices = x.options.map((o): [string, string] => [o.id, o.name]);
  const TOOL = "mt-3 max-w-[760px] rounded-2xl border border-line bg-surface p-4";
  if (made) {
    const recommended = x.options.find((o) => o.id === made.option);
    return (
      <div className="max-w-[760px] rounded-2xl border-[1.5px] border-accent bg-selected px-4 py-3.5">
        <p className={EYEBROW}>{t.recommendationIs} · {say.day(made.madeAt)}</p>
        <p lang={recommended && inEnglish(recommended)} className="mt-1 text-2xl font-semibold leading-tight">{recommended?.name}</p>
        <p className="mt-2 whitespace-pre-line text-[17px] leading-snug">{made.reasons}</p>
        {!presenting && (
          <details data-tool className="mt-3">
            <summary className="inline-flex min-h-11 cursor-pointer items-center text-[15px] font-medium text-accent">{t.changeIt}</summary>
            <div lang="en" className={TOOL}><RecommendForm caseId={caseId} topic={x.topic} alternatives={choices} made={{ alternative: made.option, reasons: made.reasons }} longest={LONGEST_REASONS} /></div>
          </details>
        )}
      </div>
    );
  }
  return (
    <>
      <p className="inline-flex max-w-[760px] items-start gap-2.5 rounded-2xl border-[1.5px] border-dashed border-missing-ink px-4 py-3 text-[17px] leading-snug">
        <span className="mt-px text-missing-ink"><Icon name="clock" size={22} /></span>
        <span>{t.noRecommendation}{missing && ` ${fill(t.stillMissing, { answers: say.count(missing.answers, t.countAnswers), reviews: say.count(missing.reviews, t.countReviews) })}`}</span>
      </p>
      {!presenting && open && (
        <div data-tool className={TOOL}>
          <p className="mb-3 text-[15px] text-muted">{t.recommendationYours}</p>
          <div lang="en"><RecommendForm caseId={caseId} topic={x.topic} alternatives={choices} longest={LONGEST_REASONS} /></div>
        </div>
      )}
      {/* Nothing counted is missing and still it cannot be written: the review was made from an earlier library. */}
      {!presenting && !open && !missing && (
        <p data-tool className="mt-3 max-w-[760px] text-[15px] text-muted">
          {t.reviewAgain} <Link href={`/cases/${caseId}/details#analysis`} className="font-medium text-accent underline-offset-4 hover:underline">{t.details}</Link>
        </p>
      )}
    </>
  );
}

// The third step of a case: what can be done about it. The options of the comparison the case has, No
// insurance first, as cards; the one that is picked opened with the path of its money; all of them on the same
// rows; and where the recommendation stands. A case with issues of several topics has a comparison for each.
// A case with no review of what it holds now has no options yet: it goes to the step that makes the review.
export default async function OptionsStep({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const [{ id }, shown] = await Promise.all([params, view()]);
  const path = await casePath(db(), Number(id), shown);
  if (!path) notFound();
  if (path.reach < 2) redirect(`/cases/${path.id}`);
  const compared = path.options;
  if (!compared) redirect(`/cases/${path.id}/problems`);
  const wording: Wording = { t: WORDS[shown.lang], say: written(shown.lang) };
  const { t } = wording;
  return (
    <CaseFrame caseId={path.id} step={3} reach={path.reach} presenting={shown.presenting} t={t}>
      <p className={EYEBROW}>3 · {t.step3}</p>
      <h1 className="mt-1 text-4xl font-semibold leading-tight">{t.optionsAre}</h1>
      {compared.length === 0 && <p className="mt-2 max-w-[40em] text-lg text-muted">{raisedNothing(t, path.tally.gaps).lead}</p>}
      {compared.map((x) => (
        <section key={x.topic} className="mt-5">
          {compared.length > 1 && <h2 lang={TOPIC[x.topic] ? undefined : "en"} className="mb-3 text-2xl font-semibold">{TOPIC[x.topic] ? t[TOPIC[x.topic]!] : TOPICS[x.topic]}</h2>}
          <Advice caseId={path.id} x={x} presenting={shown.presenting} {...wording} />
          <div className="mt-5">
            <Picked
              label={t.step3}
              first={(x.options.find((o) => o.today) ?? x.options[0]).id}
              options={x.options.map((o) => ({ id: o.id, card: <CardOf o={o} {...wording} />, detail: <DetailOf o={o} {...wording} /> }))}
            />
          </div>
          <h2 className="mt-8 text-[22px] font-semibold">{t.sideBySide}</h2>
          <SideBySide topic={x.topic} options={x.options} {...wording} />
        </section>
      ))}
      <p className="mt-8">
        <Link href={`/cases/${path.id}/next`} className="inline-flex min-h-14 items-center gap-3 rounded-2xl bg-accent px-5 text-lg font-semibold text-on-accent hover:opacity-90">
          {t.step4}<Icon name="arrow" size={22} />
        </Link>
      </p>
    </CaseFrame>
  );
}
