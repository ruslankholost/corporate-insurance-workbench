import Link from "next/link";
import { shownFirm } from "@/app/firm";
import { Header } from "@/app/header";
import { Icon } from "@/app/icons";
import { view } from "@/app/view";
import { WORDS, fill, written, type Language } from "@/lib/words";
import { stepHref } from "./frame";
import { PrintButton } from "./print";

// A block of a sheet that a page break does not cut in two. The screen check holds every such block to the
// height of a sheet (scripts/screens.ts).
export const WHOLE = "break-inside-avoid";
// The heading of a part of a sheet.
export const PART = "text-[13.5px] font-semibold uppercase tracking-wide text-accent";

// A page a client takes away: a white sheet with the name of the firm, what the page is, the day it is made and
// the line that says what a review is and is not. On the screen the bar of the app and a row with the way back
// and the Print button stand above the sheet; on paper there is the sheet alone, on Letter paper
// (src/app/globals.css). `lang`: the language of the sheet, which for the accountant's page is English whatever
// the screen speaks. `tools`: the advisor's own links; the row draws them in work mode only. The sheet is
// marked `data-paper`, which is how the screen check knows to look at it as it prints.
export async function Paper({ caseId, lang, title, about, tools, children }: { caseId: number; lang: Language; title: string; about?: React.ReactNode; tools?: React.ReactNode; children: React.ReactNode }) {
  const [shown, firm] = await Promise.all([view(), shownFirm()]);
  const [t, own] = [WORDS[shown.lang], WORDS[lang]];
  return (
    <>
      <div className="print:hidden"><Header /></div>
      <div className="mx-auto flex w-full max-w-[816px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 pt-5 print:hidden">
        <Link href={stepHref(caseId, 4)} className="inline-flex min-h-11 items-center gap-2 text-[15px] font-medium text-accent underline-offset-4 hover:underline"><Icon name="back" size={18} />{t.backToCase}</Link>
        <PrintButton icon={<Icon name="print" size={18} />}>{t.print}</PrintButton>
        {!shown.presenting && tools && <div data-tool lang="en" className="flex w-full flex-wrap gap-x-5 gap-y-1 text-sm">{tools}</div>}
      </div>
      <main className="mx-auto w-full max-w-[816px] px-4 py-5 print:max-w-none print:p-0">
        <article data-paper lang={lang} className="on-paper rounded-[20px] border border-line bg-surface p-5 text-[13px] leading-[1.35] sm:p-10 print:rounded-none print:border-0 print:p-0">
          <header className={`border-b-2 border-ink pb-2.5 ${WHOLE}`}>
            <p className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 font-mono text-[12px] text-muted">
              {/* The name of the firm is the advisor's own word, whatever the language of the sheet. */}
              <span lang={shown.lang} className="font-semibold text-ink">{firm}</span>
              <span>{fill(own.madeOn, { day: written(lang).day(new Date()) })}</span>
            </p>
            <h1 className="mt-1 text-[24px] font-semibold leading-tight text-balance">{title}</h1>
            {about}
            <p className="mt-1 font-medium">{own.prelim}</p>
          </header>
          {children}
        </article>
      </main>
    </>
  );
}
