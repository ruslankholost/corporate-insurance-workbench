// What every screen shares: how it is shown in this browser, and what stands in the bar at its top.
// scripts/ imports this file under plain Node, so it keeps to erasable TypeScript and names local files in full.
import { WORDS, languageOf, type Language } from "./words.ts";

// How the screens are shown in one browser: the language of the plain layer, and whether a client is looking.
// A function that prepares a screen takes this, and while a client is looking it returns nothing that is the
// advisor's alone: no cost, no history, no internal number, no way into the back office.
export type View = { lang: Language; presenting: boolean };

// The cookies the two choices are kept in. The screen check (scripts/screens.ts) sets the same two.
export const KEPT = { lang: "lang", present: "present" } as const;
// What the cookie of the Present switch holds while a client is looking.
export const PRESENTING = "1";

// The view a browser asked for. English and work mode until the advisor chooses otherwise.
export const viewOf = ({ lang, present }: { lang?: string; present?: string }): View => ({ lang: languageOf(lang), presenting: present === PRESENTING });

// A claim the advisor is collecting evidence for, as the strip under the bar names it.
export type Collecting = { id: number; statement: string };

// What the bar at the top of a screen holds beside the name of the firm: the three things in front, the door to
// the Library and the claim evidence is being collected for. The back office is the advisor's: while a client
// is looking there is no door to it and no word of it.
export function bar(view: View, collecting: Collecting | null) {
  const t = WORDS[view.lang];
  return {
    front: [
      // Home is the list of cases.
      { href: "/", label: t.cases, icon: "cases" },
      { href: "/ask", label: t.ask, icon: "ask" },
      { href: "/calculations", label: t.calculations, icon: "calculations" },
    ] as const,
    door: view.presenting ? null : { href: "/library", label: t.library },
    collecting: view.presenting ? null : collecting,
  };
}
export type Bar = ReturnType<typeof bar>;
