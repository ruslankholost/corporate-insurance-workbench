"use client";

import { useId, useState } from "react";

// The options of a comparison as cards, with the one that is picked opened under them. Everything it shows is
// handed to it: the cards and what stands under each are drawn on the server, in the language of the screen.
// A panel that is not picked is not on the screen at all, so the path in it starts to play when it is opened.
// A card says which panel it opens, so a reader of the screen is told, and the screen check opens each in turn
// (scripts/screens.ts). `first`: the option opened when the screen is drawn.
export function Picked({ label, first, options }: { label: string; first: string; options: { id: string; card: React.ReactNode; detail: React.ReactNode }[] }) {
  const [picked, pick] = useState(first);
  const panels = useId();
  return (
    <>
      <div role="group" aria-label={label} className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
        {options.map((o) => (
          <button key={o.id} type="button" aria-pressed={o.id === picked} aria-controls={`${panels}-${o.id}`} onClick={() => pick(o.id)}
            className="flex min-h-[112px] min-w-0 flex-col items-start gap-2.5 rounded-[20px] border-[1.5px] border-line bg-surface p-4 text-left hover:border-accent aria-pressed:border-accent aria-pressed:bg-selected aria-pressed:shadow-[inset_0_0_0_1.5px_var(--accent)]">
            {o.card}
          </button>
        ))}
      </div>
      {options.map((o) => <div key={o.id} id={`${panels}-${o.id}`} hidden={o.id !== picked}>{o.detail}</div>)}
    </>
  );
}

// A path of the money with the button that plays it again. The path plays by itself, once, when it comes onto
// the screen; pressed, the button draws it anew, and so it plays once more. The screen check presses the
// button it finds marked `data-replay`.
export function Replayed({ label, icon, children }: { label: string; icon: React.ReactNode; children: React.ReactNode }) {
  const [played, play] = useState(0);
  return (
    <>
      <div key={played}>{children}</div>
      <p className="mt-3 flex justify-end">
        <button type="button" data-replay onClick={() => play((n) => n + 1)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-band-line px-3.5 text-[15px] hover:border-band-accent hover:text-band-accent">
          {icon}{label}
        </button>
      </p>
    </>
  );
}
