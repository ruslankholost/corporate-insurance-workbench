"use client";

import { useActionState } from "react";
import { quiet } from "@/app/field";
import { requestSecondOpinion } from "./actions";

// The button that asks the other vendor's model about a claim. The model takes a while and can fail, so the
// button says that it is waiting, and what went wrong when no opinion came back.
export function AskOpinion({ claim, again }: { claim: number; again: boolean }) {
  const [last, ask, pending] = useActionState(requestSecondOpinion, null);
  return (
    <form action={ask}>
      <input type="hidden" name="claim" value={claim} />
      <button type="submit" disabled={pending} className={`${quiet} disabled:opacity-60`}>{pending ? "Asking…" : again ? "Ask again" : "Ask for a second opinion"}</button>
      {pending && <p role="status" className="mt-2 text-sm text-muted">The model is reading the claim against its passages. This can take a minute.</p>}
      {!pending && last && <p role="status" className="mt-2 text-sm text-danger">No opinion was given: {last.failed.replace(/\.+$/, "")}. Nothing has changed; ask again.</p>}
    </form>
  );
}
