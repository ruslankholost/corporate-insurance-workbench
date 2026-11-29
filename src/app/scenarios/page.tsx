import Link from "next/link";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { listTemplates } from "@/lib/scenarios";
import { TOPICS, type Topic } from "@/lib/sources";
import { first } from "../sources/filter-select";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Scenarios");

const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

// The library of scenario templates, by topic.
export default async function Scenarios({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const topic = first((await searchParams).topic);
  const all = await listTemplates(db());
  // The topics the library has templates for, in the order the app names topics.
  const topics = (Object.keys(TOPICS) as Topic[]).filter((t) => all.some((s) => s.topic === t));
  const shown = topics.filter((t) => !topic || t === topic);
  const chosen = "font-medium";
  const other = "underline underline-offset-4";

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-3xl">Scenarios</h1>
        <p className="mt-2 text-sm text-muted">
          The checklist behind each kind of case: when it applies, what has to be known, what to look out for, the alternatives with no insurance always among them, who the case goes to, what is never said, and
          the passages of the law it rests on.
        </p>

        {all.length === 0 ? <p className="mt-8 text-muted">No template has been loaded yet.</p> : (
          <nav aria-label="Topics" className="mt-6 flex flex-wrap gap-x-4 gap-y-2 text-sm">
            {topic ? <Link href="/scenarios" className={other}>All topics</Link> : <span className={chosen}>All topics</span>}
            {topics.map((t) => (t === topic ? <span key={t} className={chosen}>{TOPICS[t]}</span> : <Link key={t} href={`/scenarios?topic=${t}`} className={other}>{TOPICS[t]}</Link>))}
          </nav>
        )}
        {topic && shown.length === 0 && all.length > 0 && <p className="mt-8 text-muted">The library has no template for this topic.</p>}

        {shown.map((t) => (
          <section key={t} aria-label={TOPICS[t]} className="mt-8">
            <h2 className="font-semibold text-xl">{TOPICS[t]}</h2>
            <ul className="mt-2 border-t border-line">
              {all.filter((s) => s.topic === t).map((s) => (
                <li key={s.id} className="border-b border-line py-3">
                  <Link href={`/scenarios/${s.id}`} className="font-medium underline-offset-4 hover:underline">{s.title}</Link>
                  <p className="mt-1 text-sm">{s.trigger}</p>
                  <p className="mt-1 text-sm text-muted">
                    {count(s.facts, "required fact")}, {s.critical} critical · {count(s.redFlags, "red flag")} · {count(s.alternatives, "alternative")} · {count(s.forbidden, "statement")} never made
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </Work>
    </>
  );
}
