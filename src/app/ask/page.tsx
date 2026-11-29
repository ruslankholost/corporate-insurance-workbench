import Link from "next/link";
import { momentAt } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { listAnswers } from "@/lib/answers";
import { db } from "@/lib/db";
import { ANSWERING_MODEL } from "@/lib/gateway";
import { ownerOrLogin } from "@/lib/owner";
import { first } from "../sources/filter-select";
import { Question } from "./question";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Ask");
// A question is answered from this page: the search, then the model, which the app waits for up to two minutes.
export const maxDuration = 150;

export default async function Ask({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const typed = first((await searchParams).q);
  const asked = await listAnswers(db());
  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-3xl">Ask a question</h1>
        <p className="mt-2 text-sm text-muted">
          The answer is built from the saved sources and from nothing else. Every sentence about the law comes with the words of the passage it rests on, checked against the stored text. When the sources do not establish an answer, the page says so and shows what was found.
        </p>
        <div className="mt-6"><Question typed={typed} /></div>
        <p className="mt-3 text-sm text-muted">
          Ask about the rule, not about a person: no names, company names or other client details. A model ({ANSWERING_MODEL}) reads the passages; an answer costs {COST}.
        </p>

        <h2 className="mt-10 font-semibold text-xl">Asked before</h2>
        {asked.length === 0 && <p className="mt-3 text-muted">No question has been asked yet.</p>}
        <ul className="mt-3 border-t border-line">
          {asked.map((a) => (
            <li key={a.id} className="border-b border-line py-3">
              <Link href={`/ask/${a.id}`} className="font-medium underline-offset-4 hover:underline">{a.question}</Link>
              <p className="mt-1 text-sm text-muted">{momentAt(a.askedAt)} · {a.outcome === "ANSWERED" ? "Answered" : "No answer in the saved sources"}</p>
            </li>
          ))}
        </ul>
      </Work>
    </>
  );
}

// ponytail: a figure from the trial runs of 2026-11-13 (see WORK.answering in src/lib/gateway.ts), not a count.
const COST = "ten to fifteen cents";
