"use client";

import Link from "next/link";
import { useActionState } from "react";
import { quiet } from "@/app/field";
import { fetchSourceAgain } from "./actions";

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-CA")} ${n === 1 ? one : many}`;

// The button that fetches a source again from its official address. Fetching and comparing a long document
// takes a while and can fail, so the button says that it is waiting, and afterwards what came of it.
export function FetchAgain({ source }: { source: string }) {
  const [done, fetchIt, pending] = useActionState(fetchSourceAgain, null);
  return (
    <form action={fetchIt} className="mt-4">
      <input type="hidden" name="id" value={source} />
      <button type="submit" disabled={pending} className={`${quiet} disabled:opacity-60`}>{pending ? "Fetching…" : "Fetch it again from the official address"}</button>
      {pending && <p role="status" className="mt-2 text-sm text-muted">The app is asking the official address and comparing what it returns with the saved copy. A long Act can take a few minutes.</p>}
      {!pending && done?.outcome === "UNCHANGED" && <p role="status" className="mt-2 text-sm">Nothing changed. {done.said}</p>}
      {!pending && done?.outcome === "NOT_SAVED" && <p role="status" className="mt-2 text-sm text-danger">Nothing was saved. {done.said}</p>}
      {!pending && done?.outcome === "CHANGED" && (
        <p role="status" className="mt-2 text-sm">
          A new copy was saved: {count(done.changed, "passage")} changed, {done.added.toLocaleString("en-CA")} new, {done.removed.toLocaleString("en-CA")} gone.{" "}
          {done.reverify === 0 ? "No claim quotes a passage that changed." : `${count(done.reverify, "claim needs", "claims need")} re-verification and ${done.reverify === 1 ? "stands" : "stand"} first in the reading queue.`}{" "}
          <Link href={`/sources/${source}/changes`} className="underline underline-offset-4">See what changed</Link>
          {done.toEmbed > 0 && <span className="block text-muted">{count(done.toEmbed, "passage")} of the library cannot be found by meaning yet, only by words.</span>}
        </p>
      )}
    </form>
  );
}
