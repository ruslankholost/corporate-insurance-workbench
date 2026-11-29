import { notFound, redirect } from "next/navigation";
import { titled } from "@/app/firm";
import { Icon } from "@/app/icons";
import { view } from "@/app/view";
import { casePath } from "@/lib/case-path";
import { db } from "@/lib/db";
import type { Options } from "@/lib/options";
import { ownerOrLogin } from "@/lib/owner";
import { TOPICS } from "@/lib/sources";
import { WORDS, fill, raisedNothing, written } from "@/lib/words";
import { OwnershipDrawing, nothingToDraw } from "../drawing";
import { PART, Paper, WHOLE } from "../paper";
import { SPECIALIST, TASK, TOPIC, figure, type Wording } from "../wording";

export const dynamic = "force-dynamic";
export const generateMetadata = titled((t) => t.pageYou);

// A list of the sheet is plain blocks, so that it can run on from one column into the next.
const LIST = "mt-1.5 space-y-1.5";
// The name of a list stays with the list.
const LISTED = "break-after-avoid font-semibold";
const todo = <span className="mt-px text-muted"><Icon name="square" size={16} /></span>;

// The options of one comparison in short: each by its name with what it would have ready on the day, the plan
// of today marked, and where the recommendation stands. The advisor's reasons stay on the step.
function InShort({ x, t, say }: { x: Options } & Wording) {
  const { missing, made } = x.recommendation;
  const recommended = made && x.options.find((o) => o.id === made.option);
  return (
    <>
      {/* What each would have ready on the day stands in one column, named once above it. */}
      {x.options.some((o) => o.ready) && <p className="mt-1 text-right text-[12px] text-muted">{t.readyOnDay}</p>}
      <ul className="mt-0.5 border-t border-line">
        {x.options.map((o) => (
          <li key={o.id} className="flex items-baseline justify-between gap-x-3 border-b border-line py-1">
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <b lang={o.text === null ? "en" : undefined} className="font-semibold">{o.name}</b>
              {o.today && <em className="whitespace-nowrap rounded-full border border-accent px-2 text-[11.5px] font-semibold not-italic text-accent">{t.planToday}</em>}
            </span>
            {o.ready && <b className={`shrink-0 font-semibold tabular-nums ${o.ready.length === 0 ? "text-missing-ink" : ""}`}>{figure(o.ready, { t, say })}</b>}
          </li>
        ))}
      </ul>
      <p className="mt-1.5">
        {recommended
          ? <>{t.recommendationIs}: <b lang={recommended.text === null ? "en" : undefined} className="font-semibold">{recommended.name}</b> · {say.day(made!.madeAt)}</>
          : <>{t.noRecommendation}{missing && ` ${fill(t.stillMissing, { answers: say.count(missing.answers, t.countAnswers), reviews: say.count(missing.reviews, t.countReviews) })}`}</>}
      </p>
    </>
  );
}

// The summary a client takes away: one page in the language of the screen, with the drawing of who owns what,
// what is not right, the options in short and who does what next. It is made from what the steps of the case
// show (src/lib/case-path.ts), so it says nothing a step does not. It is set to fit one sheet of Letter paper
// in both languages for the fullest case there is so far: the stage case as the reading model left it, with
// six questions and five specialists who are asked ten things. ponytail: nothing holds a longer case to the
// one sheet. It runs on to a second, block by block; cut the lists when a real case needs it.
export default async function Summary({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const [{ id }, shown] = await Promise.all([params, view()]);
  const path = await casePath(db(), Number(id), shown);
  if (!path) notFound();
  const { review, options, next } = path;
  if (!review || !options || !next) redirect(`/cases/${path.id}`);
  const wording: Wording = { t: WORDS[shown.lang], say: written(shown.lang) };
  const { t, say } = wording;
  return (
    <Paper caseId={path.id} lang={shown.lang} title={t.summaryIs}>
      <div className="mt-3 grid gap-x-7 gap-y-4 sm:grid-cols-[228px_minmax(0,1fr)]">
        {!nothingToDraw(path.drawing) && (
          <figure aria-label={t.drawingOf} className={WHOLE}>
            <OwnershipDrawing d={path.drawing} t={t} money={say.money} percent={say.percent} narrow />
          </figure>
        )}
        <div className="grid min-w-0 content-start gap-4">
          <section className={WHOLE}>
            <h2 className={PART}>{t.step2}</h2>
            {review.problems.length === 0
              ? <p className="mt-1.5 text-muted">{raisedNothing(t, path.tally.gaps).lead}</p>
              : <ol className={`${LIST} list-decimal pl-5`}>{review.problems.map((p) => <li key={p.id} lang={p.text === null ? "en" : undefined} className="font-semibold">{p.title}</li>)}</ol>}
          </section>
          {options.map((x) => (
            <section key={x.topic} className={WHOLE}>
              <h2 className={PART}>{t.optionsAre}{options.length > 1 && <span lang={TOPIC[x.topic] ? undefined : "en"}> · {TOPIC[x.topic] ? t[TOPIC[x.topic]!] : TOPICS[x.topic]}</span>}</h2>
              <InShort x={x} {...wording} />
            </section>
          ))}
        </div>
      </div>

      {/* The three lists run on as one text set in three columns, which the browser makes equally long: a case
          with many questions and few specialists fills the sheet as evenly as one with few and many. A list
          that is long goes on at the top of the next column; no item is cut in two. */}
      <section className="mt-3">
        <h2 className={`${PART} border-t-2 border-ink pt-2.5`}>{t.nextIs}</h2>
        <div className="mt-1.5 gap-x-6 text-[12px] leading-[1.32] sm:columns-3">
          <h3 className={LISTED}>{t.colBrings}</h3>
          {next.brings.length === 0 ? <p className="mt-1.5 text-muted">{t.bringsNone}</p> : (
            <ul className={LIST}>{next.brings.map((b) => <li key={b.question} lang={b.plain ? undefined : "en"} className={`flex gap-2 ${WHOLE}`}>{todo}<span className="min-w-0">{b.question}</span></li>)}</ul>
          )}
          <h3 className={`${LISTED} mt-3`}>{t.colAsks}</h3>
          {next.asks.length === 0 ? <p className="mt-1.5 text-muted">{t.asksNone}</p> : (
            <ul className={LIST}>
              {next.asks.map((a) => (
                <li key={a.role} className={WHOLE}>
                  {/* What to ask a specialist runs on as one paragraph: each thing is a sentence of its own. */}
                  <b className="font-semibold text-accent">{a.who ?? t[SPECIALIST[a.role]]}</b>
                  {a.recorded && <span className="text-muted"> · {fill(t.reviewOn, { day: say.day(a.recorded) })}</span>}
                  {a.ask.length > 0 && <p className="mt-0.5">{a.ask.join(" ")}</p>}
                </li>
              ))}
            </ul>
          )}
          <h3 className={`${LISTED} mt-3`}>{t.colDoes}</h3>
          {next.does.length === 0 ? <p className="mt-1.5 text-muted">{t.doesNone}</p> : (
            <ul className={LIST}>{next.does.map((task) => <li key={task} className={`flex gap-2 ${WHOLE}`}>{todo}<span className="min-w-0">{t[TASK[task]]}</span></li>)}</ul>
          )}
        </div>
      </section>
    </Paper>
  );
}
