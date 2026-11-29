import Link from "next/link";
import { bar } from "@/lib/shell";
import { NAMES, WORDS } from "@/lib/words";
import { present, speak } from "./choices";
import { stopCollecting } from "./claims/actions";
import { collectingFor } from "./claims/collecting";
import { shownFirm } from "./firm";
import { Nav } from "./nav";
import { Switches } from "./switches";
import { view } from "./view";

// The bar at the top of every signed-in page: the mark and the name of the firm, which lead home, the three
// things in front, the door to the Library, and the two switches: the language of the plain layer, and Present,
// which takes the advisor's tools off the screen. While evidence is being looked for, a strip under the bar
// says for which claim. What of this a client may see is decided in one place (bar, src/lib/shell.ts).
export async function Header() {
  const shown = await view();
  const [firm, { front, door, collecting }] = await Promise.all([shownFirm(), collectingFor().then((claim) => bar(shown, claim))]);
  const t = WORDS[shown.lang];
  const other = shown.lang === "en" ? "ru" : "en";
  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 sm:py-3">
          <Link href="/" className="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 text-[17px] font-semibold leading-tight sm:flex-none">
            <span aria-hidden="true" className="relative size-[26px] shrink-0 rounded-[7px] bg-accent after:absolute after:right-[7px] after:top-[7px] after:size-[7px] after:rounded-full after:bg-bg" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{firm}</span>
          </Link>
          <Nav label={t.menu} front={front} door={door} />
          <Switches
            other={{ lang: other, name: NAMES[other] }}
            speakOther={speak.bind(null, other)}
            presenting={shown.presenting}
            togglePresenting={present.bind(null, !shown.presenting)}
            t={{ present: t.present, presenting: t.presenting, presentHint: t.presentHint }}
          />
        </div>
      </header>
      {collecting && (
        // The back office speaks English, whatever the language of the plain layer.
        <div data-tool lang="en" className="border-b border-line bg-mark/50">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 text-sm">
            <p className="min-w-0 flex-1">
              Adding evidence to <Link href={`/claims/${collecting.id}`} className="font-medium underline underline-offset-4">claim {collecting.id}</Link>
              <span className="line-clamp-1 text-muted">{collecting.statement}</span>
              Open a passage and select the words to quote.
            </p>
            <form action={stopCollecting} className="shrink-0">
              <button type="submit" className="rounded-md border border-line bg-surface px-3 py-1 hover:opacity-90">Stop</button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
