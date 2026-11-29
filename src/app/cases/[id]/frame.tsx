import Link from "next/link";
import { Header } from "@/app/header";
import type { Words } from "@/lib/words";

const STEPS = ["step1", "step2", "step3", "step4"] as const satisfies readonly (keyof Words)[];

// The line above the heading of a step: its number and its name.
export const EYEBROW = "font-mono text-[13px] font-medium text-muted";

// The counters of a step: a figure before the words. One that counts what is missing is outlined so.
export function Counters({ of }: { of: { n: number; label: string; gap?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap gap-3">
      {of.map(({ n, label, gap }) => (
        <li key={label} className={`grid min-w-[128px] flex-1 gap-0.5 rounded-2xl border-[1.5px] bg-surface px-4 py-3 ${gap ? "border-missing" : "border-line"}`}>
          <b className="text-4xl font-semibold leading-none">{n}</b><span className="text-[15px] text-muted">{label}</span>
        </li>
      ))}
    </ul>
  );
}

// Where each step of a case is opened.
const AT = ["", "/problems", "/options", "/next"];
export const stepHref = (caseId: number, step: 1 | 2 | 3 | 4) => `/cases/${caseId}${AT[step - 1]}`;

// The frame a case is gone through in: the four steps under the header, the screen of the step, and under it
// the line that says what a review is and is not. `reach`: how far the path can be opened; a step within it is
// a link, and one beyond it is named and cannot be opened.
// Details, the old screen of the case with its forms and its history, is the advisor's: no link to it is drawn
// while a client is looking.
export function CaseFrame({ caseId, step, reach, presenting, t, children }: { caseId: number; step: 1 | 2 | 3 | 4; reach: number; presenting: boolean; t: Words; children: React.ReactNode }) {
  return (
    <>
      <Header />
      <nav aria-label={t.steps} className="border-b border-line">
        <ol className="mx-auto flex max-w-[1360px] items-center gap-x-1 px-4 py-2 font-mono text-[12.5px] uppercase tracking-wider sm:gap-x-3">
          {STEPS.map((word, i) => {
            const now = i + 1 === step;
            const open = !now && i < reach;
            const named = (
              <>
                <span className={`grid size-[26px] shrink-0 place-items-center rounded-full border-[1.5px] font-semibold ${now ? "border-accent bg-accent text-on-accent" : "border-current"}`}>{i + 1}</span>
                {/* On a phone only the step one is on carries its word; the others are numbers there. */}
                <span className={now ? "" : "max-sm:sr-only"}>{t[word]}</span>
              </>
            );
            const look = "flex min-h-9 items-center gap-2 rounded-full px-2";
            return (
              <li key={word} aria-current={now ? "step" : undefined} aria-disabled={now || open ? undefined : true} className={now ? "text-ink" : open ? "text-muted" : "text-muted/70"}>
                {open ? <Link href={`/cases/${caseId}${AT[i]}`} className={`${look} hover:text-accent`}>{named}</Link> : <span className={look}>{named}</span>}
              </li>
            );
          })}
        </ol>
      </nav>
      <main className="mx-auto w-full max-w-[1360px] px-4 py-6">{children}</main>
      <footer className="mx-auto flex w-full max-w-[1360px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pb-6 text-sm text-muted">
        <p>{t.prelim}</p>
        {!presenting && <Link data-tool href={`/cases/${caseId}/details`} className="inline-flex min-h-11 items-center font-medium text-accent underline-offset-4 hover:underline">{t.details}</Link>}
      </footer>
    </>
  );
}
