"use client";

import { useEffect, useRef, useState } from "react";

// A figure the case gives every input for and nobody has worked out yet: the step asks for it by itself,
// once, and draws nothing. When a figure was made the server draws the step anew, with it.
export function WorkingOut({ start }: { start: () => Promise<void> }) {
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    // A request that fails leaves the card as it is; the next time the step is opened it is asked again.
    start().catch(() => {});
  }, [start]);
  return null;
}

// The step while the case has no review of what it holds now. It asks for the review by itself, once, and
// says what is being done while it runs: the two things a review does, and the seconds so far. The seconds
// are counted in words and nothing on the screen moves. When the review is there the server draws the step
// anew and this is gone; when it is not, the screen says so in plain words and offers to try again.
// Everything it says is handed to it: the dictionary stays on the server.
// `start`: makes the review; comes back with null when it is there, and with the reason when it is not. The
// reason is the back office's own English and the advisor's alone: for a client it comes back empty.
export function Reviewing({ start, t, children }: {
  start: () => Promise<string | null>;
  t: { reviewing: string; does: string[]; time: string; soFar: string; failed: string; failedLead: string; tryAgain: string; again: React.ReactNode; doing: React.ReactNode };
  // What stands above it: the name of the step.
  children: React.ReactNode;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);
  const asked = useRef(false);

  const run = () => {
    setFailed(null);
    setSeconds(0);
    // A request that does not come back at all (the network, a deployment in between) is a failure too.
    start().then((why) => { if (why !== null) setFailed(why); }, () => setFailed(""));
  };
  // Once, however often the screen is drawn: a review is paid for.
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    run();
  }, []);
  useEffect(() => {
    if (failed !== null) return;
    const tick = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(tick);
  }, [failed]);

  if (failed !== null) {
    return (
      <div role="alert" className="max-w-[640px]">
        {children}
        <h1 className="mt-1 text-4xl font-semibold leading-tight">{t.failed}</h1>
        <p className="mt-2 text-lg text-muted">{t.failedLead}</p>
        <button type="button" onClick={run} className="mt-5 inline-flex min-h-14 items-center gap-3 rounded-2xl bg-accent px-5 text-lg font-semibold text-on-accent hover:opacity-90">{t.tryAgain}{t.again}</button>
        {failed && <p data-tool lang="en" className="mt-4 text-[15px] text-muted">{failed}</p>}
      </div>
    );
  }
  return (
    <div role="status" className="max-w-[640px]">
      {children}
      <h1 className="mt-1 text-4xl font-semibold leading-tight">{t.reviewing}</h1>
      <ul className="mt-5 grid gap-2.5">
        {t.does.map((what) => (
          <li key={what} className="flex items-center gap-3 rounded-2xl border-[1.5px] border-line bg-surface px-4 py-3 text-[17px]">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-selected text-accent">{t.doing}</span>{what}
          </li>
        ))}
      </ul>
      {/* Read out once with the rest; a new second is not news. */}
      <p className="mt-4 font-mono text-[15px] text-muted tabular-nums">{t.time} <span aria-hidden="true" className="whitespace-nowrap">{t.soFar.replace("{n}", String(seconds))}</span></p>
    </div>
  );
}
