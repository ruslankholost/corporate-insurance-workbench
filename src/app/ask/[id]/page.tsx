import Link from "next/link";
import { notFound } from "next/navigation";
import { dayOf, momentAt } from "@/app/day";
import { Help } from "@/app/explain/help";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CONFIDENCE, KINDS, getAnswer, type Answer, type Cited, type Retrieved, type Sentence } from "@/lib/answers";
import { db } from "@/lib/db";
import { SPECIALIST_ROLES } from "@/lib/marks";
import { ownerOrLogin } from "@/lib/owner";
import { STANDINGS } from "@/lib/search";
import { AUTHORITY_LEVELS } from "@/lib/sources";
import { MarkBadges } from "../../claims/marks";
import { Badges } from "../../sources/badges";
import { NotYetInForce, passageHref, pinpoint } from "../../sources/[id]/read/reader";

export const dynamic = "force-dynamic";
// The help icon asks a model for an explanation from this page, and the app waits up to a minute for it.
export const maxDuration = 75;
export const generateMetadata = titled("Answer");

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

// A passage that was read for the answer: the link opens it in the reader, and what kind of source it is and
// how that source stands is said in words beside it.
function Passage({ passage }: { passage: Retrieved }) {
  const place = pinpoint(passage);
  // A page of guidance has no numbers to stand by: the headings it stands under say where in the document it is.
  const trail = passage.headingTrail.slice(-2).join(" › ");
  return (
    <>
      <a href={passageHref(passage.sourceId, passage.unit, passage.anchor)} className="font-medium underline underline-offset-4">
        {passage.title}{place && <span className="font-semibold"> · {place}</span>}
      </a>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        <span>{[trail, AUTHORITY_LEVELS[passage.authorityLevel]].filter(Boolean).join(" · ")}</span>
        {passage.standing === "NOT_IN_FORCE" && <NotYetInForce />}
        <Badges source={passage} />
        <Help kind="PASSAGE" id={passage.passageId} />
      </span>
    </>
  );
}

// Words the model quoted for a sentence, with what the check found.
function Quote({ cited, passage }: { cited: Cited; passage?: Retrieved }) {
  return (
    <li className="mt-3">
      <blockquote className={`border-l-2 pl-3 font-semibold leading-relaxed ${cited.found ? "border-accent" : "border-dashed border-danger"}`}>{cited.quote}</blockquote>
      <p className="mt-1 pl-3 text-sm">
        {passage ? <Passage passage={passage} /> : <span className="text-danger">The model named a passage that was not among those it was given.</span>}
      </p>
      {passage && !cited.found && <p className="mt-1 pl-3 text-sm text-danger">These words are not in the stored text of this passage, nor in the rest of its provision.</p>}
    </li>
  );
}

// Why a sentence the model gave as law or interpretation is shown as unverified.
const unverified = (s: Sentence) =>
  `The model gave this as ${KINDS[s.said].toLowerCase()}, ${s.evidence.length === 0 ? "with no passage behind it" : "but the words it quoted were not found in the stored text"}. Do not rely on it.`;

// One sentence of the answer: what kind of statement it is, the words it rests on, and the claims it repeats.
function SentenceLine({ sentence: s, answer }: { sentence: Sentence; answer: Answer }) {
  return (
    <li className="border-t border-line py-4">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold uppercase tracking-wide">
        <span className={s.kind === "UNVERIFIED" ? "text-danger" : s.kind === "LAW" ? "text-accent" : "text-muted"}>{KINDS[s.kind]}</span>
        {s.notInForce && <span className="rounded border border-danger px-1.5 py-0.5 normal-case tracking-normal text-danger">{STANDINGS[s.notInForce]}: not the law in force</span>}
      </p>
      <p className="mt-1 font-semibold text-[1.0625rem] leading-relaxed">{s.text}</p>
      {s.kind === "UNVERIFIED" && <p className="mt-1 text-sm text-danger">{unverified(s)}</p>}
      {s.evidence.length > 0 && <ul>{s.evidence.map((e, i) => <Quote key={i} cited={e} passage={answer.retrieved[e.passage - 1]} />)}</ul>}
      {/* A claim is named only under a sentence that quotes a passage the claim rests on. */}
      {s.claims.map((id) => {
        const claim = answer.claims.find((c) => c.id === id);
        return (
          <p key={id} className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            {claim ? <><Link href={`/claims/${id}`} className="underline underline-offset-4">Claim {id}</Link><MarkBadges claim={claim} /></> : <span className="text-muted">Claim {id}, deleted since</span>}
          </p>
        );
      })}
    </li>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section className="mt-8">
      <h2 className="font-semibold text-xl">{title}</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">{items.map((item, i) => <li key={i}>{item}</li>)}</ul>
    </section>
  );
}

export default async function AnswerPage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const answer = await getAnswer(db(), Number((await params).id));
  if (!answer) notFound();
  const answered = answer.outcome === "ANSWERED";
  const { checked, downgraded } = answer.check;
  // What the search found. Each was read with the rest of its provision; the passages that only came along are not listed.
  const found = answer.retrieved.filter((passage) => !passage.around);

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/ask" className="underline underline-offset-4">All questions</Link></p>
        <h1 className="mt-3 font-semibold text-2xl">{answer.question}</h1>
        <p className="mt-2 text-sm text-muted">Asked on {momentAt(answer.askedAt)} · Law as of {dayOf(answer.asOf)}, from the copies of the sources saved by then</p>

        <section aria-label={answered ? "Answer" : "No answer"} className="mt-6 rounded-md border border-line bg-surface p-4">
          {answered ? (
            <>
              {/* Said before the answer, not after it: what follows is not the law in force. */}
              {answer.notInForce && (
                <p className="mb-3 font-medium text-danger">This answer rests only on material that is not the law in force: {STANDINGS[answer.notInForce].toLowerCase()}.</p>
              )}
              <p className="font-semibold text-lg leading-relaxed sm:text-xl">{answer.direct}<Help kind="ANSWER" id={answer.id} /></p>
              {downgraded === 0 ? (
                <p className="mt-3 text-sm">
                  {answer.confidence && <>Confidence: <span className="font-medium">{CONFIDENCE[answer.confidence].toLowerCase()}</span>, in the model&rsquo;s own estimate.{" "}</>}
                  Each of its {count(checked, "sentence")} about the law quotes words that stand in a stored passage.
                </p>
              ) : (
                <p className="mt-3 text-sm font-medium text-danger">
                  {downgraded} of its {count(checked, "sentence")} about the law could not be matched to the stored text and {downgraded === 1 ? "is" : "are"} marked unverified below. Read the answer above with that in mind; no confidence is given for it.
                </p>
              )}
            </>
          ) : (
            <>
              <p className="font-semibold text-xl">The saved sources do not establish an answer.</p>
              <p className="mt-2">
                {answer.retrieved.length === 0 ? "No passage of the library holds the words of the question or lies near it in meaning."
                  : answer.direct || "A model wrote an answer, but nothing it said about the law was found in the stored text, so its answer is not shown."}
                <Help kind="ANSWER" id={answer.id} />
              </p>
            </>
          )}
        </section>

        <section className="mt-8">
          <h2 className="font-semibold text-xl">{answered ? "Sentence by sentence" : "What was found"}</h2>
          {answer.sentences.length === 0 && <p className="mt-2 text-muted">Nothing that bears on the question.</p>}
          <ol className="mt-3 border-b border-line">{answer.sentences.map((s, i) => <SentenceLine key={i} sentence={s} answer={answer} />)}</ol>
        </section>

        <List title="What is missing" items={answer.missing} />
        <List title="Assumptions" items={answer.assumptions} />
        <List title="If the facts are different" items={answer.alternatives} />
        {answer.escalations.length > 0 && (
          <section className="mt-8">
            <h2 className="font-semibold text-xl">Who should confirm this</h2>
            <ul className="mt-2 space-y-2">
              {answer.escalations.map((e, i) => <li key={i}><span className="font-medium">{SPECIALIST_ROLES[e.role]}.</span> {e.reason}</li>)}
            </ul>
          </section>
        )}
        <List title="Do not tell a client" items={answer.forbidden} />

        {answer.retrieved.length > 0 && (
          <details className="mt-8" open={!answered}>
            <summary className="cursor-pointer py-1 font-semibold text-xl">Passages found for this ({found.length})</summary>
            {found.length < answer.retrieved.length && (
              <p className="mt-2 text-sm text-muted">Each was read with the rest of its provision: {answer.retrieved.length} passages in all.</p>
            )}
            <ol className="mt-2 border-t border-line">
              {found.map((passage) => <li key={passage.passageId} className="border-b border-line py-2"><Passage passage={passage} /></li>)}
            </ol>
          </details>
        )}

        <p className="mt-8 text-sm text-muted">
          {answer.model ? `Written by a model (${answer.model}, prompt ${answer.promptVersion}) from the passages above. It is a reading of the sources, not advice from a specialist.` : "No model was asked: there was nothing to read."}{" "}
          <Link href={`/ask?q=${encodeURIComponent(answer.question)}`} className="underline underline-offset-4">Ask this again</Link>
        </p>
      </Work>
    </>
  );
}
