"use client";

import { useId, useState, useTransition } from "react";
import type { Explained } from "@/lib/explanations";
import { explainIt, type Reply } from "./actions";

// The help icon. It stands beside an answer, a claim or a passage and opens the same explanation in English and
// in Russian, written by a model in plain words. The panel says that it is an explanation and not a source.
// Its words are no part of any passage (they carry no data-passage), so the reader cannot take them as a quote.
// The icon and its panel are made of spans, so the icon can stand inside a line of text; the panel sets its own
// type, whatever line it opens in.
export function Help({ kind, id }: { kind: Explained; id: string | number }) {
  const [open, setOpen] = useState(false);
  const [got, setGot] = useState<Reply | null>(null);
  const [pending, start] = useTransition();
  const panel = useId();
  const ask = () => start(async () => setGot(await explainIt(kind, String(id)).catch(() => ({ failed: "the app did not answer" }))));
  const press = () => {
    setOpen(!open);
    // What was written is kept while the page is open. A failure is not: opening the panel again asks again.
    // A panel closed and opened while the model is still writing waits for that answer and asks for no other.
    if (!open && !pending && (!got || "failed" in got)) ask();
  };
  return (
    <>
      <button type="button" onClick={press} aria-expanded={open} aria-controls={open ? panel : undefined} aria-label="Explain in plain words, in English and in Russian" title="Explain in plain words"
        className="mx-1 inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-line align-middle font-sans text-xs font-semibold leading-none text-muted hover:bg-surface hover:text-ink aria-expanded:border-accent aria-expanded:text-accent">
        ?
      </button>
      {open && (
        <span id={panel} role="note" aria-label="Explanation, not a source" className="my-2 block w-full basis-full rounded-md border border-dashed border-line bg-surface p-3 text-left font-sans text-sm font-normal normal-case leading-normal tracking-normal whitespace-normal text-ink">
          <span className="block text-xs font-semibold uppercase tracking-wide text-muted">Explanation, not a source</span>
          {pending || !got ? (
            <span role="status" className="mt-2 block text-muted">A model is writing the explanation. This takes a few seconds.</span>
          ) : "failed" in got ? (
            <span role="status" className="mt-2 block text-danger">
              No explanation was written: {got.failed.replace(/\.+$/, "")}. Nothing was saved.{" "}
              <button type="button" onClick={ask} className="underline underline-offset-4">Try again</button>
            </span>
          ) : (
            <>
              <span className="mt-2 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <span lang="en" className="block whitespace-pre-line"><span className="block text-xs text-muted">English</span>{got.english}</span>
                <span lang="ru" className="block whitespace-pre-line"><span className="block text-xs text-muted">Русский</span>{got.russian}</span>
              </span>
              <span className="mt-3 block text-xs text-muted">
                Written by a model ({got.model}) on {got.writtenAt}, from the text it stands beside. It can be wrong, and it is never evidence for a claim.
              </span>
            </>
          )}
        </span>
      )}
    </>
  );
}
