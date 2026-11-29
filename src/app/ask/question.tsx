"use client";

import { useActionState } from "react";
import { field } from "@/app/field";
import { LONGEST_QUESTION } from "@/lib/answers";
import { ask } from "./actions";

// The box a question is typed into. The model takes a while and can fail, so the button says that it is
// waiting, and what went wrong when no answer came back.
export function Question({ typed }: { typed?: string }) {
  const [last, send, pending] = useActionState(ask, null);
  return (
    <form action={send}>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">Your question, in plain English</span>
        <textarea
          name="question"
          rows={3}
          required
          maxLength={LONGEST_QUESTION}
          defaultValue={last?.question ?? typed}
          key={last?.question}
          placeholder="Does the lower Ontario rate disappear when passive income passes the federal threshold?"
          className={field}
        />
      </label>
      <button type="submit" disabled={pending} className="mt-3 rounded-md bg-accent px-4 py-2.5 text-base font-medium text-on-accent hover:opacity-90 disabled:opacity-60">
        {pending ? "Reading the sources…" : "Ask"}
      </button>
      {pending && <p role="status" className="mt-2 text-sm text-muted">The passages are being found and read. This takes about half a minute.</p>}
      {!pending && last && <p role="status" className="mt-2 text-sm text-danger">No answer was made: {last.failed.replace(/\.+$/, "")}. Nothing was saved; ask again.</p>}
    </form>
  );
}
