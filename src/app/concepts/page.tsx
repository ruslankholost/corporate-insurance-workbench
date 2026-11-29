import Link from "next/link";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { conceptName, listConcepts, waitingToFile } from "@/lib/concepts";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { TOPICS, type Topic } from "@/lib/sources";
import { first } from "../sources/filter-select";
import { FileWaiting } from "./file-waiting";

export const dynamic = "force-dynamic";
// Filing asks a model from this page: forty seconds of rounds, and the round that is out when they are over.
export const maxDuration = 120;
export const generateMetadata = titled("Concepts");

const count = (n: number, one: string) => `${n.toLocaleString("en-CA")} ${n === 1 ? one : `${one}s`}`;

export default async function Concepts({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const topic = first((await searchParams).topic);
  const all = await listConcepts(db());
  const waiting = await waitingToFile(db());
  // The topics the list has concepts for, in the order the app names topics.
  const topics = (Object.keys(TOPICS) as Topic[]).filter((t) => all.some((c) => c.topics.includes(t)));
  const concepts = topic ? all.filter((c) => (c.topics as string[]).includes(topic)) : all;
  const chosen = "font-medium";
  const other = "underline underline-offset-4";

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-3xl">Concepts</h1>
        <p className="mt-2 text-sm text-muted">One page for each concept: the claims filed under it, the sources they quote and the concepts studied with it.</p>

        <nav aria-label="Topics" className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {topic ? <Link href="/concepts" className={other}>All topics</Link> : <span className={chosen}>All topics</span>}
          {topics.map((t) => (t === topic ? <span key={t} className={chosen}>{TOPICS[t]}</span> : <Link key={t} href={`/concepts?topic=${t}`} className={other}>{TOPICS[t]}</Link>))}
        </nav>

        {waiting.claims > 0 && (
          <section aria-label="Waiting to be filed" className="mt-6 rounded-md border border-line bg-surface p-4">
            <p className="text-sm">
              {waiting.claims === 1 ? "1 claim has" : `${waiting.claims.toLocaleString("en-CA")} claims have`} not been filed under concepts yet. A model ({waiting.model}) reads the statements and files each under the concepts it is about:{" "}
              {count(waiting.requests, "request")}, {waiting.cost < 0.01 ? "less than $0.01" : `about $${waiting.cost.toFixed(2)}`}.
            </p>
            <FileWaiting />
          </section>
        )}

        <p className="mt-6 text-sm font-medium">{count(concepts.length, "concept")}{topic ? " in this topic" : ""}</p>
        <ul className="mt-2 border-t border-line">
          {concepts.map((c) => (
            <li key={c.id} className="border-b border-line py-3">
              <Link href={`/concepts/${c.id}`} className="font-medium underline-offset-4 hover:underline">{conceptName(c)}</Link>
              <p className="mt-1 text-sm text-muted">{count(c.claims, "claim")} · {c.topics.map((t) => TOPICS[t]).join(", ")}</p>
            </li>
          ))}
        </ul>
      </Work>
    </>
  );
}
