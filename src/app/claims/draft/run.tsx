"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { draftStep } from "./actions";

// The button that drafts, and the run it starts: one step after another while the page stays open and more
// waits. What keeps a run going is the answer of the step before, held in this page and nowhere else, so a
// reload or a way back through the browser's history starts nothing, and nothing is paid for without a press.
export function Run({ source, topic, begun }: { source?: string; topic?: string; begun: boolean }) {
  const [last, step, pending] = useActionState(draftStep, null);
  const [stopping, setStopping] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (last?.more && !stopping) form.current?.requestSubmit();
    // Only a step that has just answered starts the next one: pressing "Stop" starts nothing by itself.
  }, [last]);

  return (
    <>
      {last && last.failed > 0 && (
        <p className="mt-3 text-sm text-danger" role="status">
          {last.failed === 1 ? "1 request" : `${last.failed} requests`} failed in the last step ({last.why || "no reason given"}). What they covered was not read and waits for the next run.
        </p>
      )}
      <form ref={form} action={step} className="mt-4 flex flex-wrap items-center gap-4">
        {source ? <input type="hidden" name="source" value={source} /> : <input type="hidden" name="topic" value={topic} />}
        <button type="submit" disabled={pending} onClick={() => setStopping(false)} className="rounded-md bg-accent px-4 py-2.5 text-base font-medium text-on-accent hover:opacity-90 disabled:opacity-60">
          {pending ? "Drafting…" : begun ? "Go on drafting" : "Draft claims"}
        </button>
        {pending && (
          <button type="button" disabled={stopping} onClick={() => setStopping(true)} className="text-sm underline underline-offset-4 disabled:no-underline">
            {stopping ? "Stopping after this step" : "Stop after this step"}
          </button>
        )}
      </form>
    </>
  );
}
