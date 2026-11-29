"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";

// The keys that pick the answers, top to bottom: a letter of the Latin layout and the letter the same key types
// in the Russian one, so that the advisor need not switch layouts in front of a client.
const KEYS = ["aф", "bи", "cс", "dв", "eу"];

// An answer: a row with a picture, the words and the key that picks it. The one that is given is lit.
const row = "group flex min-h-[54px] w-full items-center gap-3.5 rounded-2xl border-[1.5px] bg-surface px-3 py-1.5 text-left text-[18px] font-medium leading-tight";
const answerLook = `${row} border-line hover:border-accent disabled:opacity-60 aria-pressed:border-accent aria-pressed:bg-selected data-[unsure]:border-dashed`;
const picture = "grid size-10 shrink-0 place-items-center rounded-xl";
const pictureLook = `${picture} bg-selected text-accent group-aria-pressed:bg-accent group-aria-pressed:text-on-accent`;
const keyLook = "ml-auto grid size-[26px] shrink-0 place-items-center rounded-md border border-line font-mono text-[13px] font-medium text-muted max-sm:hidden";
const moveLook = "inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-accent underline-offset-4 hover:underline";

type Option = { value: string; label: string; icon: React.ReactNode; unsure: boolean };

// The answers to the question on the screen, as buttons. A tap gives the answer and the screen moves on; a
// letter key does the same, and the arrow keys move between the questions without answering. Where the
// question takes an amount, one button opens a field for digits. Everything it says and every picture is handed
// to it: the dictionary stays on the server.
// `given`: the answer the question has. `amount`: for a question that takes one, the picture and the words of
// the field. `send`: gives an answer; it comes back only when nothing was saved, with the reason.
export function Answers({ options, given, amount, send, back, forward, t, children }: {
  options: Option[];
  given: string | null;
  amount: { icon: React.ReactNode; label: string; hint: string; ok: string } | null;
  send: (value: string) => Promise<string>;
  back: string;
  forward: string | null;
  t: { back: string; forward: string; notSaved: string; backIcon: React.ReactNode; forwardIcon: React.ReactNode };
  // The question itself, which stands between the way back and the answers.
  children: React.ReactNode;
}) {
  // An amount that is none of the buttons was typed.
  const typed = given !== null && !options.some((o) => o.value === given) ? given : "";
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [typing, setTyping] = useState(typed !== "");
  const [digits, setDigits] = useState(typed);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  const give = (value: string) => {
    if (pending) return;
    setPicked(value);
    setFailed(null);
    start(async () => {
      const why = await send(value);
      // The screen is still here, so nothing was saved.
      setFailed(why);
      setPicked(null);
    });
  };
  const chosen = picked ?? given;
  const typedIsChosen = digits !== "" && chosen === digits;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      // A key typed into a field is what it types there.
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
      const move = { ArrowLeft: "[data-back]", ArrowRight: "[data-forward]" }[e.key];
      const i = KEYS.findIndex((key) => key.includes(e.key.toLowerCase()));
      const pressed = move ? box.current?.querySelector<HTMLElement>(move) : box.current?.querySelectorAll<HTMLElement>("[data-answer]")[i];
      if (!pressed) return;
      e.preventDefault();
      pressed.click();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // The field is where the digits go as soon as it opens.
  useEffect(() => { if (typing && typed === "") field.current?.focus(); }, [typing, typed]);

  // "Not sure" is the last button; the field for another amount stands just before it.
  const [sure, unsure] = [options.slice(0, -1), options.at(-1)!];
  const button = (o: Option, i: number) => (
    <li key={o.value}>
      <button type="button" data-answer data-unsure={o.unsure ? "" : undefined} aria-pressed={chosen === o.value} disabled={pending && picked !== o.value} onClick={() => give(o.value)} className={answerLook}>
        <span className={pictureLook}>{o.icon}</span>
        <span className="min-w-0">{o.label}</span>
        <kbd aria-hidden="true" className={keyLook}>{KEYS[i][0].toUpperCase()}</kbd>
      </button>
    </li>
  );

  return (
    <div ref={box}>
      <div className="flex items-center justify-between gap-4">
        <Link data-back href={back} className={moveLook}>{t.backIcon}{t.back}</Link>
        {forward && <Link data-forward href={forward} className={moveLook}>{t.forward}{t.forwardIcon}</Link>}
      </div>
      {children}
      <ul className="mt-3 grid gap-2">
        {sure.map(button)}
        {amount && (
          <li>
            {typing ? (
              <form onSubmit={(e) => { e.preventDefault(); if (digits) give(digits); }} className={`${row} ${typedIsChosen ? "border-accent bg-selected" : "border-line"}`}>
                <span className={`${picture} ${typedIsChosen ? "bg-accent text-on-accent" : "bg-selected text-accent"}`}>{amount.icon}</span>
                <label className="flex min-w-0 flex-1 items-center gap-1.5">
                  <span aria-hidden="true" className="text-muted">$</span>
                  <input ref={field} inputMode="numeric" autoComplete="off" aria-label={amount.hint} placeholder={amount.hint} value={digits} disabled={pending}
                    onChange={(e) => setDigits(e.target.value.replace(/\D/g, "").replace(/^0+/, "").slice(0, 12))}
                    className="w-full min-w-0 rounded-lg border border-line bg-bg px-2.5 py-1 font-mono text-[18px] placeholder:font-sans placeholder:text-[15px] placeholder:text-muted" />
                </label>
                <button type="submit" disabled={pending || digits === ""} className="min-h-10 shrink-0 rounded-xl bg-accent px-4 text-[16px] font-semibold text-on-accent disabled:opacity-50">{amount.ok}</button>
              </form>
            ) : (
              <button type="button" data-answer disabled={pending} onClick={() => setTyping(true)} className={answerLook}>
                <span className={pictureLook}>{amount.icon}</span>
                <span className="min-w-0">{amount.label}</span>
                <kbd aria-hidden="true" className={keyLook}>{KEYS[sure.length][0].toUpperCase()}</kbd>
              </button>
            )}
          </li>
        )}
        {button(unsure, sure.length + (amount && !typing ? 1 : 0))}
      </ul>
      {/* Why nothing was saved is the back office's own English. */}
      {failed && <p role="alert" className="mt-3 text-[15px] text-danger">{t.notSaved} <span lang="en">{failed}</span></p>}
    </div>
  );
}
