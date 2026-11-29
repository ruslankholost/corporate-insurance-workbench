import Link from "next/link";
import { notFound } from "next/navigation";
import { field, quiet } from "@/app/field";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { db } from "@/lib/db";
import { drafted, waitingToDraft, type Scope } from "@/lib/drafting";
import { readingQueue } from "@/lib/marks";
import { ownerOrLogin } from "@/lib/owner";
import { STATUSES, TOPICS, getSource, type Topic } from "@/lib/sources";
import { first } from "../../sources/filter-select";
import { Run } from "./run";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Draft claims");
// A step of a run waits for the model: up to a round of requests after its forty seconds are over.
export const maxDuration = 300;

const number = (n: number) => n.toLocaleString("en-CA");
const count = (n: number, one: string) => `${number(n)} ${n === 1 ? one : `${one}s`}`;
const dollars = (cost: number) => (cost < 0.01 ? "less than $0.01" : `about $${cost.toFixed(2)}`);

export default async function Draft({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const q = await searchParams;
  const sourceId = first(q.source);
  const topic = Object.hasOwn(TOPICS, first(q.topic) ?? "") ? (first(q.topic) as Topic) : undefined;
  const source = sourceId ? await getSource(db(), sourceId) : null;
  if (sourceId && !source) notFound();
  const scope: Scope | null = source ? { source: source.id } : topic ? { topics: [topic] } : null;
  const [waiting, tally, queue] = scope ? await Promise.all([waitingToDraft(db(), scope), drafted(db(), scope), readingQueue(db())]) : [null, null, null];
  const notCurrent = source && source.status !== "CURRENT" && source.status !== "UNKNOWN";

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/claims" className="underline underline-offset-4">All claims</Link></p>
        <h1 className="mt-3 font-semibold text-3xl">Draft claims</h1>
        <p className="mt-2 text-sm text-muted">
          A model reads a source and proposes statements, each with the exact words it rests on. A proposal is kept only when those words stand in the stored text. What is kept waits in the reading queue: source-backed, and not read by you.
        </p>

        <form method="get" className="mt-6 flex flex-wrap items-end gap-3">
          <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
            <span className="text-muted">Every source filed under a topic</span>
            <select name="topic" defaultValue={topic ?? ""} required className={field}>
              <option value="" disabled>Choose a topic</option>
              {Object.entries(TOPICS).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <button type="submit" className={quiet}>Show what waits</button>
        </form>
        <p className="mt-2 text-sm text-muted">
          For one source, open it in the <Link href="/sources" className="underline underline-offset-4">library</Link> and choose &ldquo;Draft claims from this source&rdquo;.
        </p>

        {scope && waiting && tally && queue && (
          <section aria-label="This run" className="mt-8 border-t border-line pt-6">
            <h2 className="font-semibold text-xl">
              {source ? <Link href={`/sources/${source.id}`} className="underline-offset-4 hover:underline">{source.title}</Link> : `Topic: ${TOPICS[topic!]}`}
            </h2>

            {notCurrent ? (
              <p className="mt-3">
                This source is marked &ldquo;{STATUSES[source.status]}&rdquo;. Claims are drafted only from sources that stand as current; from this one you can still make a claim by hand in the reader.
              </p>
            ) : (
              <>
                {tally.stretches > 0 && (
                  <div className="mt-3 text-sm" role="status">
                    <p className="font-medium">
                      So far the model has answered {count(tally.stretches, "request")}: it proposed {count(tally.proposed, "statement")}, and {number(tally.kept)} {tally.kept === 1 ? "was" : "were"} kept.
                    </p>
                    {tally.proposed > tally.kept && (
                      <p className="mt-1 text-muted">
                        Discarded: {number(tally.unquoted)} whose quote is not in the passage · {number(tally.unbacked)} that would not be source-backed (law or tax quoted from industry material) ·{" "}
                        {number(tally.duplicates)} already there
                        {tally.proposed > tally.kept + tally.unquoted + tally.unbacked + tally.duplicates && ` · ${tally.proposed - tally.kept - tally.unquoted - tally.unbacked - tally.duplicates} with no statement or topic`}
                      </p>
                    )}
                  </div>
                )}
                {waiting.passages === 0 ? (
                  <p className="mt-4">{tally.stretches > 0 ? "Nothing more waits here: the model has been through all of it." : "Nothing here can be drafted from: no current source with passages."}</p>
                ) : (
                  <>
                    <p className="mt-4">
                      Waiting: {count(waiting.passages, "passage")} of {count(waiting.sources, "source")}, about {count(waiting.requests, "request")} to {waiting.model}.
                    </p>
                    <p className="mt-1">Estimated cost of reading all of it: <span className="font-medium">{dollars(waiting.cost)}</span>.</p>
                    <Run source={source?.id} topic={topic} begun={tally.stretches > 0} />
                    <p className="mt-2 text-sm text-muted">
                      The run goes on by itself, a step of about a minute at a time, while this page stays open. What is done is kept; a run that stops is taken up where it stopped.
                    </p>
                  </>
                )}
                <p className="mt-6 text-sm">
                  <Link href="/reading" className="underline underline-offset-4">Reading queue</Link>: {number(queue.left)} left to read.
                </p>
              </>
            )}
          </section>
        )}
      </Work>
    </>
  );
}
