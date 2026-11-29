import Link from "next/link";
import { notFound } from "next/navigation";
import { giveAnswer } from "@/app/cases/actions";
import { titled } from "@/app/firm";
import { Icon } from "@/app/icons";
import { view } from "@/app/view";
import { casePath, type CasePath } from "@/lib/case-path";
import { db } from "@/lib/db";
import type { Drawing } from "@/lib/drawing";
import { askedAbout } from "@/lib/case-interview";
import { NOT_SURE, QUESTIONS, type Asked as Topic, type Question, type QuestionId } from "@/lib/interview";
import { ownerOrLogin } from "@/lib/owner";
import { WORDS, fill, written, type Words } from "@/lib/words";
import { Legend, OwnershipDrawing, nothingToDraw, policiesLeftOut } from "./drawing";
import { CaseFrame, Counters, EYEBROW } from "./frame";
import { Answers } from "./question";
import { ASKS } from "./wording";

export const dynamic = "force-dynamic";
export const generateMetadata = titled((t) => t.step1);

// A party the drawing has no shape for, as the plain layer names its role.
const ROLE: Record<string, keyof Words> = {
  SHAREHOLDER: "roleShareholder", KEY_PERSON: "roleKeyPerson", SPOUSE: "roleSpouse", CHILD: "roleChild", OTHER_PERSON: "roleOtherPerson",
  OPCO: "roleOpco", HOLDCO: "roleHoldco", OTHER_CORPORATION: "roleOtherCorporation", LENDER: "roleLender", TRUST: "roleTrust",
};
const CHIP = "rounded-full border border-line bg-surface px-3 py-1.5 text-[15px]";

// Everybody the drawing leaves out, by role. Two of a role are told apart by the number the drawing gives them.
const others = (d: Drawing, t: Words) => d.others.map((o) => (o.n === null ? t[ROLE[o.role]] : `${t[ROLE[o.role]]} ${o.n}`));
const one = (asked: string | string[] | undefined) => (typeof asked === "string" ? asked : undefined);

// One question of the interview: its number and how many are left, the question, the answers as buttons, and
// why it is asked.
function Asked({ caseId, topic, q, at, t, money }: { caseId: number; topic: Topic; q: Question; at: NonNullable<CasePath["interview"]>; t: Words; money: (amount: string) => string }) {
  const asks = ASKS[topic][q.id]!;
  const to = (question: QuestionId) => `/cases/${caseId}?q=${question}`;
  return (
    <>
      <Answers
        // The answers of one question know nothing of the answers of the one before.
        key={q.id}
        options={q.answers.map((a) => ({ value: a.value, label: a.value === NOT_SURE ? t.notSure : asks.answers[a.value] ? t[asks.answers[a.value]] : money(a.value), icon: <Icon name={a.icon} size={26} />, unsure: a.value === NOT_SURE }))}
        given={at.answers[q.id] ?? null}
        amount={q.digits ? { icon: <Icon name="pencil" size={26} />, label: t.anotherAmount, hint: t.amountDigits, ok: t.amountOk } : null}
        send={giveAnswer.bind(null, caseId, q.id)}
        // Before the first question there is the list of cases.
        back={at.back ? to(at.back) : "/"}
        forward={at.forward === "END" ? `/cases/${caseId}` : at.forward && to(at.forward)}
        t={{ back: t.back, forward: t.forward, notSaved: t.notSaved, backIcon: <Icon name="back" size={18} />, forwardIcon: <Icon name="arrow" size={18} /> }}
      >
        <p className={`mt-1 ${EYEBROW}`}>{fill(t.questionN, { n: at.n })} · {at.left > 0 ? fill(t.questionsLeft, { n: at.left }) : t.lastQuestion}</p>
        {/* Between a tablet and a laptop the question has a narrow column: smaller letters keep it to three lines. */}
        <h1 className="mt-1 text-[27px] font-semibold leading-[1.15] lg:text-[24px] xl:text-[30px]">{t[asks.question]}</h1>
      </Answers>
      <p className="mt-3 text-[15px] text-muted"><b className="font-semibold text-ink">{t.whyWeAsk}.</b> {t[asks.why]}</p>
    </>
  );
}

// The end of the step: the whole drawing, how much of it is in place and how much is not, and the way on to
// the second step, which reviews the case by itself when it has to.
function Whole({ path, topic, t }: { path: CasePath; topic: Topic | null; t: Words }) {
  const chips = others(path.drawing, t);
  // The wide sheet has room for three policies under the company; the narrow one draws them all.
  const leftOut = policiesLeftOut(path.drawing);
  return (
    <>
      <p className={EYEBROW}>1 · {t.step1}</p>
      <h1 className="mt-1 text-4xl font-semibold leading-tight">{t.situationIs}</h1>
      {/* The title of a case is kept in English, as the facts of a case are. */}
      <p lang="en" className="mt-2 text-lg text-muted">{path.title}</p>
      {!nothingToDraw(path.drawing) && (
        <div className="mt-5"><Counters of={[{ n: path.tally.inPlace, label: t.legendInPlace }, { n: path.tally.gaps, label: t.gaps, gap: true }]} /></div>
      )}
      <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2">
        <Link href={`/cases/${path.id}/problems`} className="inline-flex min-h-14 items-center gap-3 rounded-2xl bg-accent px-5 text-lg font-semibold text-on-accent hover:opacity-90">
          {t.step2}<Icon name="arrow" size={22} />
        </Link>
        {topic && (
          <Link href={`/cases/${path.id}?q=${QUESTIONS[topic][0].id}`} className="inline-flex min-h-11 items-center gap-2 text-[15px] font-medium text-accent underline-offset-4 hover:underline">
            <Icon name="pencil" size={18} />{t.changeAnswers}
          </Link>
        )}
      </div>
      {chips.length + leftOut > 0 && (
        <div className={`mt-6 ${chips.length === 0 ? "max-sm:hidden" : ""}`}>
          <h2 className="text-sm font-medium text-muted">{t.alsoInCase}</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {chips.map((chip, i) => <li key={i} className={CHIP}>{chip}</li>)}
            {leftOut > 0 && <li className={`${CHIP} max-sm:hidden`}>{fill(t.morePolicies, { n: leftOut })}</li>}
          </ul>
        </div>
      )}
    </>
  );
}

// A case opens here, on the first of its four steps. A case that is entered by questions shows the question
// that is open, with the drawing growing beside it; once every question has its answer, and for a case entered
// the old way from the start, the step is the whole drawing of who owns what, made from what the case stores.
// Nothing on this screen is the advisor's alone but the way into Details, which the frame draws in work mode only.
export default async function Situation({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const [{ id }, asked, shown] = await Promise.all([params, searchParams, view()]);
  const path = await casePath(db(), Number(id), shown, { at: one(asked.q) });
  if (!path) notFound();
  const [t, say, d] = [WORDS[shown.lang], written(shown.lang), path.drawing];
  // A case that is entered by questions has the questions of its topic.
  const topic = askedAbout(path.topic);
  const question = path.interview?.question;
  // The answer just given, by its question: what it added to the drawing comes in with a short movement.
  const answered = topic && QUESTIONS[topic].find((q) => q.id === one(asked.new));
  return (
    <CaseFrame caseId={path.id} step={1} reach={path.reach} presenting={shown.presenting} t={t}>
      <div className="grid items-start gap-x-8 gap-y-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="min-w-0">
          {/* Who else is in the case is said with the whole drawing, not beside a question. */}
          {question && topic ? <Asked caseId={path.id} topic={topic} q={question} at={path.interview!} t={t} money={say.money} /> : <Whole path={path} topic={topic} t={t} />}
        </div>
        {nothingToDraw(d)
          ? <p className="rounded-[20px] border border-dashed border-line p-6 text-lg text-muted">{t.nothingDrawn}</p>
          : (
            <figure aria-label={t.drawingOf} className="min-w-0 rounded-[20px] bg-band bg-[radial-gradient(rgba(238,242,239,.1)_1px,transparent_1.3px)] bg-[length:22px_22px] p-4 text-band-ink sm:p-5">
              {/* A drawing made anew for each answer, so that its movement starts again. */}
              <OwnershipDrawing key={answered?.id ?? "still"} d={d} t={t} money={say.money} percent={say.percent} fresh={answered?.draws} />
              <Legend t={t} />
            </figure>
          )}
      </div>
    </CaseFrame>
  );
}
