"use client";

import { useEffect, useRef } from "react";

// The way from a problem to the rules behind it: a button on the card, and the panel it opens at the side of
// the screen. The panel is the browser's own dialog, so Escape closes it, nothing behind it can be reached
// while it is open, and when it closes the focus goes back to the button it was opened from. It is in English,
// as law is in this app, whatever the language of the card.
// Everything it shows is handed to it: the rules are drawn on the server. `open`: the address asked for this
// panel, so it stands open when the screen is drawn.
export function RulesBehind({ label, icon, title, close, closeIcon, open, children }: {
  label: string;
  icon: React.ReactNode;
  title: string;
  close: string;
  closeIcon: React.ReactNode;
  open: boolean;
  children: React.ReactNode;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open && !panel.current?.open) panel.current?.showModal(); }, [open]);
  return (
    <>
      <button type="button" onClick={() => panel.current?.showModal()} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line px-3.5 text-[15px] font-medium hover:border-accent hover:text-accent">
        {icon}{label}
      </button>
      {/* A press beside the panel closes it, as the button in it does. */}
      <dialog ref={panel} lang="en" aria-label={title} onClick={(e) => { if (e.target === panel.current) panel.current.close(); }}
        className="fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-dvh w-[min(560px,100vw)] max-w-none overflow-y-auto border-l border-line bg-surface p-0 text-ink backdrop:bg-black/50">
        <div className="px-5 pb-8 pt-5 sm:px-7">
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-[27px] font-semibold leading-tight">{title}</h2>
            <form method="dialog"><button aria-label={close} className="grid size-11 shrink-0 place-items-center rounded-full border border-line hover:border-accent hover:text-accent">{closeIcon}</button></form>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}
