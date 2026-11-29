"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { attachFilePart, finishFile } from "./actions";

// A file goes up in parts of this size: the host takes no request larger than a few megabytes, and a saved
// rulebook can be larger than that.
const PART = 700 * 1024;

// Sends a file to a request part by part, then says it is whole, with the hash this browser counted, so the app
// keeps exactly the bytes that were read here. Gives the reason when it could not.
async function sendFile(request: number, file: File, limit: number, told: (sent: number) => void): Promise<string | null> {
  if (file.size === 0) return "The file is empty.";
  if (file.size > limit) return `The file is larger than ${Math.round(limit / 1024 / 1024)} MB.`;
  const bytes = await file.arrayBuffer();
  const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
  for (let at = 0; at < file.size; at += PART) {
    const form = new FormData();
    form.set("request", String(request));
    form.set("at", String(at));
    form.set("part", new Blob([bytes.slice(at, at + PART)]));
    const failed = await attachFilePart(form);
    if (failed) return failed;
    told(Math.min(at + PART, file.size));
  }
  return finishFile(request, sha256);
}

// The control that takes the file the advisor's browser downloaded. Choosing a file sends it.
export function Upload({ request, limit, label }: { request: number; limit: number; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  async function chosen(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setSaid("Sending the file…");
    let failed: string | null;
    try {
      failed = await sendFile(request, file, limit, (sent) => setSaid(`Sending the file: ${Math.round((sent / file.size) * 100)}%`));
    } catch {
      failed = "The connection was lost while the file was on its way. Choose it again.";
    }
    input.value = "";
    setBusy(false);
    setSaid(failed);
    if (!failed) router.refresh();
  }
  return (
    <div className="text-sm">
      <label className="flex flex-col gap-1">
        <span className="text-muted">{label}</span>
        <input type="file" accept=".html,.htm,.pdf,text/html,application/pdf" disabled={busy} onChange={(e) => chosen(e.currentTarget)} className="max-w-full text-sm file:mr-3 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5 file:text-sm" />
      </label>
      {said && <p role="status" className={`mt-1 ${busy ? "text-muted" : "text-danger"}`}>{said}</p>}
    </div>
  );
}

// While a request waits for its run, or is in one, the page asks again every few seconds what came of it.
export function Watch() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
