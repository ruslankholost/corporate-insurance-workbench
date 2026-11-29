"use client";

import { useActionState } from "react";
import { fileWaiting } from "./actions";

// The button that has a model file the claims that wait. The model takes a while and can fail, so the button
// says that it is waiting, and what went wrong when nothing was filed.
export function FileWaiting() {
  const [last, file, pending] = useActionState(fileWaiting, null);
  return (
    <form action={file} className="mt-3">
      <button type="submit" disabled={pending} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 disabled:opacity-60">{pending ? "Filing…" : "File them"}</button>
      {pending && <p role="status" className="mt-2 text-sm text-muted">The model is reading the statements. A press files for up to a minute; press again if some still wait.</p>}
      {!pending && last && <p role="status" className="mt-2 text-sm text-danger">No claim was filed: {last.failed.replace(/\.+$/, "")}. Nothing has changed; try again.</p>}
    </form>
  );
}
