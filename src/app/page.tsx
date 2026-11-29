import Link from "next/link";
import { markOutcome } from "@/app/cases/actions";
import { shownFirm } from "@/app/firm";
import { Header } from "@/app/header";
import { Icon, type IconName } from "@/app/icons";
import { view } from "@/app/view";
import { OUTCOMES, type Outcome, type Topic } from "@/lib/cases";
import { db } from "@/lib/db";
import { home, type Card } from "@/lib/home";
import { ownerOrLogin } from "@/lib/owner";
import { WORDS, fill, written, type Words } from "@/lib/words";
import { stepHref } from "./cases/[id]/frame";

export const dynamic = "force-dynamic";
export const generateMetadata = async () => ({ title: await shownFirm() });

// A topic and an outcome as the plain layer names them, and the picture of a topic. A case started before the
// topics existed carries the picture of a case.
const TOPIC: Record<Topic, { word: keyof Words; icon: IconName }> = {
  PARTNERS: { word: "topicPartners", icon: "users" },
  KEY_PERSON: { word: "topicKeyPerson", icon: "key" },
  SURPLUS: { word: "topicSurplus", icon: "coins" },
  ESTATE: { word: "topicEstate", icon: "house" },
};
const OUTCOME: Record<Outcome, keyof Words> = { IN_WORK: "outcomeInWork", WENT_ON: "outcomeWentOn", CLOSED: "outcomeClosed" };

// One case of the list. The whole card opens the case, at the step it had reached. Its outcome is set with one tap on the card itself; the
// three buttons are the advisor's tool and are drawn only when the card is handed an outcome.
function CaseCard({ c, t, day }: { c: Card; t: Words; day: (at: Date) => string }) {
  const topic = c.topic && TOPIC[c.topic];
  return (
    <li className="relative flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl border border-line bg-surface p-4 has-[a:hover]:border-accent">
      <span className="grid size-[52px] shrink-0 place-items-center rounded-xl bg-selected text-accent"><Icon name={topic?.icon ?? "cases"} size={28} /></span>
      <div className="grid min-w-0 flex-1 basis-56 gap-0.5">
        {/* The title of a case is kept in English, as the facts of a case are. */}
        <Link href={stepHref(c.id, c.step)} lang="en" className="text-[19px] font-semibold leading-snug after:absolute after:inset-0 after:rounded-2xl">{c.title}</Link>
        {/* A date and a count stay whole when the line breaks. */}
        <p className="text-[15px] text-muted">
          {topic && <>{t[topic.word]} · </>}
          <span className="whitespace-nowrap">{day(c.opened)}</span>
          {c.example && <span className="ml-2 rounded-full border border-line px-2 py-0.5 text-[13px] font-medium">{t.example}</span>}
        </p>
        <p className="text-[15px] text-muted">
          {c.review
            ? <><span className="whitespace-nowrap">{fill(t.problems, { n: c.review.problems })}</span> · <span className="whitespace-nowrap">{fill(t.openQuestions, { n: c.review.questions })}</span></>
            : t.notReviewed}
        </p>
      </div>
      {c.outcome && (
        <form data-tool action={markOutcome} role="group" aria-label={t.outcome} className="relative grid w-full grid-cols-3 gap-1 rounded-xl border border-line bg-bg p-1 sm:flex sm:w-auto">
          <input type="hidden" name="case" value={c.id} />
          {(Object.keys(OUTCOMES) as Outcome[]).map((outcome) => (
            <button key={outcome} type="submit" name="outcome" value={outcome} aria-pressed={c.outcome === outcome}
              className="min-h-11 rounded-lg px-2.5 text-sm font-medium leading-tight text-muted hover:text-ink aria-pressed:bg-selected aria-pressed:font-semibold aria-pressed:text-ink">
              {t[OUTCOME[outcome]]}
            </button>
          ))}
        </form>
      )}
    </li>
  );
}

// The home screen: the advisor's cases and nothing else. New case is the one main action; under it the cases of
// the advisor's own, newest first. The line for the month, the outcome of a case and the filter that brings
// the examples in are tools: the screen is handed none of them while a client is looking (src/lib/home.ts).
export default async function Home({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const [shown, asked] = await Promise.all([view(), searchParams]);
  const withExamples = asked.examples === "1";
  const { cards, month, examples } = await home(db(), shown, { examples: withExamples });
  const [t, say] = [WORDS[shown.lang], written(shown.lang)];
  return (
    <>
      <Header />
      <main className="mx-auto grid max-w-[980px] gap-7 px-4 py-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h1 className="text-4xl font-semibold leading-none sm:text-5xl">{t.cases}</h1>
          {month && <p data-tool className="text-muted">{fill(t.month, month)} · {fill(t.monthCost, { cost: say.money(month.cost.toFixed(2)) })}</p>}
        </div>

        <Link href="/cases/new" className="flex min-h-[104px] items-center gap-4 rounded-[20px] bg-accent px-5 py-4 text-on-accent hover:brightness-95 sm:gap-5 sm:px-7">
          <span className="grid size-[60px] shrink-0 place-items-center rounded-full bg-white/20"><Icon name="plus" size={32} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[27px] font-semibold leading-tight">{t.homeNew}</span>
            <span className="opacity-90">{t.homeNewSub}</span>
          </span>
          <Icon name="arrow" size={28} />
        </Link>

        <section aria-labelledby="recent">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
            <h2 id="recent" className="text-xl font-semibold">{t.homeRecent}</h2>
            {examples !== null && examples > 0 && (
              <Link data-tool href={withExamples ? "/" : "/?examples=1"} className="inline-flex min-h-11 items-center text-[15px] font-medium text-accent underline-offset-4 hover:underline">
                {withExamples ? t.hideExamples : fill(t.showExamples, { n: examples })}
              </Link>
            )}
          </div>
          {cards.length === 0
            ? <p className="mt-3 rounded-2xl border border-dashed border-line p-6 text-muted">{t.homeEmpty}</p>
            : <ul className="mt-3 grid gap-2.5">{cards.map((c) => <CaseCard key={c.id} c={c} t={t} day={say.day} />)}</ul>}
        </section>
      </main>
    </>
  );
}
