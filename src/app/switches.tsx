"use client";

import { useEffect, useRef } from "react";
import type { Language } from "@/lib/words";
import { Icon } from "./icons";

const button = "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border px-3 text-[15px] font-medium";

// The two switches of the header. One leads to the other language of the plain layer and is named in that
// language. The other turns the work screen into a screen for a client and back; the key P does the same, also
// while the keyboard is in Russian, where that key types "з". The header hands both their actions, each already
// told where to go.
export function Switches({ other, speakOther, presenting, togglePresenting, t }: {
  other: { lang: Language; name: string };
  speakOther: () => Promise<void>;
  presenting: boolean;
  togglePresenting: () => Promise<void>;
  t: { present: string; presenting: string; presentHint: string };
}) {
  const presentForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!"pPзЗ".includes(e.key) || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      // A letter typed into a field is a letter.
      if (e.target instanceof Element && e.target.closest("input, textarea, select, [contenteditable]")) return;
      presentForm.current?.requestSubmit();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="flex shrink-0 items-center gap-2">
      <form action={speakOther}>
        <button type="submit" lang={other.lang} title={other.name} className={`${button} border-line bg-surface hover:border-accent`}>
          {other.lang.toUpperCase()}
        </button>
      </form>
      <form action={togglePresenting} ref={presentForm}>
        <button type="submit" aria-pressed={presenting} title={t.presentHint} className={`${button} ${presenting ? "border-accent bg-accent text-on-accent" : "border-line bg-surface hover:border-accent"}`}>
          <Icon name="eye" />
          {presenting ? t.presenting : t.present}
        </button>
      </form>
    </div>
  );
}
