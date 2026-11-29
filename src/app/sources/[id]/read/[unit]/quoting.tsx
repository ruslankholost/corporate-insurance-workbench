"use client";

import { useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { saveQuotes } from "@/app/claims/actions";
import { field } from "@/app/field";

// Words selected in one passage. A selection that runs over several passages gives one of these for each.
type Picked = { passage: string; quote: string };

// More passages than this in one selection is a slip of the hand (the whole page selected), not a quote.
// A rule that runs longer is quoted in two goes.
const MOST = 8;

// What is selected on the page right now, cut to the passages' own words. The page marks those with
// data-passage; a label, a marginal note or a link to the passage is not part of them and is left out.
function selected(): Picked[] {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return [];
  const range = selection.getRangeAt(0);
  const around = range.commonAncestorContainer instanceof Element ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement;
  const inside = around?.closest<HTMLElement>("[data-passage]");
  const picks: Picked[] = [];
  for (const el of inside ? [inside] : (around?.querySelectorAll<HTMLElement>("[data-passage]") ?? [])) {
    if (!range.intersectsNode(el)) continue;
    const own = document.createRange();
    own.selectNodeContents(el);
    if (own.compareBoundaryPoints(Range.START_TO_START, range) < 0) own.setStart(range.startContainer, range.startOffset);
    if (own.compareBoundaryPoints(Range.END_TO_END, range) > 0) own.setEnd(range.endContainer, range.endOffset);
    const quote = own.toString().trim();
    if (!quote) continue;
    // The parts of one passage (a table's caption, its head, its rows) make one quote.
    const last = picks.at(-1);
    if (last && last.passage === el.dataset.passage) last.quote += `\n${quote}`;
    else picks.push({ passage: el.dataset.passage!, quote });
  }
  return picks;
}

const same = (a: Picked[], b: Picked[]) => a.length === b.length && a.every((p, i) => p.passage === b[i].passage && p.quote === b[i].quote);

function Save() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 disabled:opacity-60">
      {pending ? "Saving…" : "Save"}
    </button>
  );
}

// Lets the advisor turn words selected on a page of the reader into evidence: a bar appears while words are
// selected, and its button opens the form. `collecting` is the claim evidence is being looked for, if any;
// `children` are the fields that describe a new claim.
export function Quoting({ collecting, relations, children }: { collecting: { id: number; statement: string } | null; relations: [string, string][]; children: React.ReactNode }) {
  const [picks, setPicks] = useState<Picked[]>([]);
  // The words the open form is about. They are taken when the form opens, so that typing in it changes nothing.
  const [taken, setTaken] = useState<Picked[] | null>(null);
  const [asNew, setAsNew] = useState(!collecting);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      const now = selected();
      clearTimeout(leaving);
      // A touch on the bar's button can drop the selection before the button hears of the touch. So the bar,
      // and the words it holds, outlive the selection by a moment.
      if (now.length === 0) leaving = setTimeout(() => setPicks([]), 600);
      else setPicks((before) => (same(before, now) ? before : now));
    };
    document.addEventListener("selectionchange", read);
    return () => {
      document.removeEventListener("selectionchange", read);
      clearTimeout(leaving);
    };
  }, []);

  const open = () => {
    if (dialog.current?.open || picks.length === 0) return;
    setTaken(picks);
    dialog.current?.showModal();
  };

  return (
    <>
      {picks.length > 0 && !taken && (
        <div className="fixed inset-x-0 bottom-0 z-10 border-t border-line bg-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-2px_10px_rgb(0_0_0/0.12)]">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            {picks.length > MOST ? (
              <p aria-live="polite" className="text-sm">The selection runs over {picks.length} passages. Select the words of one provision.</p>
            ) : (
              <>
                <p aria-live="polite" className="min-w-0 truncate font-semibold text-sm">
                  {picks.length > 1 && <span className="font-sans text-muted">{picks.length} passages · </span>}“{picks[0].quote}”
                </p>
                {/* A touch that lands on the button would drop the selection before the click arrives, so the
                    words are taken as the finger goes down. The click still serves the keyboard. */}
                <button type="button" onPointerDown={(e) => { e.preventDefault(); open(); }} onClick={open} className="shrink-0 rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">
                  {collecting ? "Use as evidence" : "Make a claim"}
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <dialog ref={dialog} onClose={() => { setTaken(null); setPicks(selected()); }} aria-labelledby="quoting-title" style={{ outline: "none" }} className="m-auto max-h-[calc(100dvh-1rem)] w-[min(42rem,calc(100vw-1rem))] overflow-y-auto rounded-lg border border-line bg-bg p-4 text-ink backdrop:bg-black/50">
        {taken && (
          <form action={saveQuotes} className="space-y-4">
            <input type="hidden" name="picks" value={JSON.stringify(taken)} />
            <h2 id="quoting-title" className="font-semibold text-xl">{taken.length === 1 ? "The words you selected" : `The words you selected, in ${taken.length} passages`}</h2>
            {/* A long quote shows how it begins; it is saved whole. */}
            <ul className="space-y-2">
              {taken.map((p) => <li key={p.passage}><blockquote className="line-clamp-4 border-l-2 border-accent pl-3 font-semibold">{p.quote}</blockquote></li>)}
            </ul>

            {collecting && (
              <fieldset className="space-y-1 text-sm">
                <legend className="text-muted">Save them as</legend>
                <label className="flex items-start gap-2 py-1">
                  <input type="radio" name="claim" value={collecting.id} checked={!asNew} onChange={() => setAsNew(false)} className="mt-1 size-4 shrink-0" />
                  <span>Evidence for claim {collecting.id}: {collecting.statement}</span>
                </label>
                <label className="flex items-start gap-2 py-1">
                  <input type="radio" name="claim" value="" checked={asNew} onChange={() => setAsNew(true)} className="mt-1 size-4 shrink-0" />
                  <span>Evidence for a new claim</span>
                </label>
              </fieldset>
            )}

            <label className="flex flex-col gap-1 text-sm">
              <span className="text-muted">What these words do for the claim</span>
              <select name="relation" defaultValue={relations[0][0]} className={field}>
                {relations.map(([code, text]) => <option key={code} value={code}>{text}</option>)}
              </select>
              <span className="text-muted">Only words that support a claim can make it source-backed.</span>
            </label>

            {asNew && children}

            <div className="flex items-center gap-3">
              <Save />
              <button type="button" onClick={() => dialog.current?.close()} className="rounded-md border border-line px-3 py-2 text-sm hover:bg-surface">Cancel</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}
