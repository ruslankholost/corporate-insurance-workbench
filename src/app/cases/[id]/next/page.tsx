import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ReviewForm } from "@/app/cases/forms";
import { titled } from "@/app/firm";
import { Icon, type IconName } from "@/app/icons";
import { view } from "@/app/view";
import { casePath } from "@/lib/case-path";
import { torontoDay } from "@/lib/checks";
import { db } from "@/lib/db";
import { LONGEST_NOTE } from "@/lib/escalations";
import { SPECIALIST_ROLES } from "@/lib/marks";
import type { Next } from "@/lib/next";
import { ownerOrLogin } from "@/lib/owner";
import { WORDS, fill, written } from "@/lib/words";
import { CaseFrame, EYEBROW } from "../frame";
import { SPECIALIST, TASK, type Wording } from "../wording";

export const dynamic = "force-dynamic";
// The note of a review is read by a model before it is saved: a second as a rule, twenty when the model is
// slow and asked twice.
export const maxDuration = 60;
export const generateMetadata = titled((t) => t.step4);

// A thing to do, with the box of a list that is still to be gone through.
const ITEM = "flex gap-2.5 border-t border-line py-3 text-[17px] leading-snug";
const todo = <span className="mt-0.5 text-muted"><Icon name="square" size={22} /></span>;

// One of the three columns: whose it is, how much is in it, and the list; `none` stands in an empty one.
function Column({ icon, title, n, none, children }: { icon: IconName; title: string; n: number; none: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 rounded-[20px] border border-line bg-surface p-5">
      <div className="mb-2 flex items-center gap-3">
        <span className="grid size-[52px] shrink-0 place-items-center rounded-full bg-selected text-accent"><Icon name={icon} size={28} /></span>
        <h2 className="min-w-0 text-[22px] font-semibold leading-tight">{title}</h2>
        <span className="ml-auto grid h-[30px] min-w-[30px] shrink-0 place-items-center rounded-full border-[1.5px] border-line px-1.5 font-mono text-sm font-semibold">{n}</span>
      </div>
      {n === 0 ? <p className="border-t border-line pt-3 text-[17px] leading-snug text-muted">{none}</p> : children}
    </section>
  );
}

// Who does what next: what the client brings, whom we ask, what the advisor does.
function WhoDoesWhat({ next, t, say }: { next: Next } & Wording) {
  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <Column icon="person" title={t.colBrings} n={next.brings.length} none={t.bringsNone}>
        <ul>{next.brings.map((b) => <li key={b.question} lang={b.plain ? undefined : "en"} className={ITEM}>{todo}<span className="min-w-0">{b.question}</span></li>)}</ul>
      </Column>
      <Column icon="users" title={t.colAsks} n={next.asks.length} none={t.asksNone}>
        <ul>
          {next.asks.map((a) => (
            <li key={a.role} className="border-t border-line py-3">
              <h3 className="text-[19px] font-semibold leading-tight">{a.who ?? t[SPECIALIST[a.role]]}</h3>
              {a.recorded && <p className="mt-1 flex items-center gap-1.5 text-[15px] font-medium text-accent"><Icon name="check" size={18} />{fill(t.reviewOn, { day: say.day(a.recorded) })}</p>}
              {a.ask.length === 0 && <p className="mt-1 text-[17px] leading-snug text-muted">{t.noPlainYet}</p>}
              <ul className="mt-1">{a.ask.map((ask) => <li key={ask} className="flex gap-2.5 py-1.5 text-[17px] leading-snug">{todo}<span className="min-w-0">{ask}</span></li>)}</ul>
            </li>
          ))}
        </ul>
      </Column>
      <Column icon="shield" title={t.colDoes} n={next.does.length} none={t.doesNone}>
        <ul>{next.does.map((task) => <li key={task} className={ITEM}>{todo}<span className="min-w-0">{t[TASK[task]]}</span></li>)}</ul>
      </Column>
    </div>
  );
}

// A page to take away, as the button that opens it.
function PageTo({ href, title, sub }: { href: string; title: string; sub: string }) {
  return (
    <Link href={href} className="flex min-h-[76px] min-w-0 items-center gap-3.5 rounded-2xl border border-line bg-surface px-4 py-3 hover:border-accent">
      <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-selected text-accent"><Icon name="doc" size={28} /></span>
      <span className="grid min-w-0 flex-1"><b className="text-[19px] font-semibold leading-tight">{title}</b><small className="text-[15px] text-muted">{sub}</small></span>
      <Icon name="arrow" size={22} />
    </Link>
  );
}

// The last step of a case: who does what next, so that a meeting ends with a next step, and the two pages to
// take away. Nothing here is bought or applied for. In work mode the advisor records, right here, that a
// specialist has looked at the case: the existing operation, with its check of the note for identifying data.
// A case with no review of what it holds now has no next step yet. It goes to its first step, and not to the
// second: that one reviews a case by itself, and this address is where a card of the home screen leads.
export default async function WhatNext({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const [{ id }, shown] = await Promise.all([params, view()]);
  const path = await casePath(db(), Number(id), shown);
  if (!path) notFound();
  const { next } = path;
  if (!next) redirect(`/cases/${path.id}`);
  const wording: Wording = { t: WORDS[shown.lang], say: written(shown.lang) };
  const { t } = wording;
  return (
    <CaseFrame caseId={path.id} step={4} reach={path.reach} presenting={shown.presenting} t={t}>
      <p className={EYEBROW}>4 · {t.step4}</p>
      <h1 className="mt-1 text-4xl font-semibold leading-tight">{t.nextIs}</h1>
      <p className="mt-2 text-lg text-muted">{t.nextLead}</p>
      <div className="mt-6"><WhoDoesWhat next={next} {...wording} /></div>

      <h2 className="mt-8 text-[22px] font-semibold">{t.pagesToTake}</h2>
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <PageTo href={`/cases/${path.id}/summary`} title={t.pageYou} sub={t.pageYouSub} />
        <PageTo href={`/cases/${path.id}/memo`} title={t.pageCpa} sub={t.pageCpaSub} />
      </div>

      {!shown.presenting && (
        <section data-tool aria-labelledby="record" className="mt-8 max-w-[760px] rounded-2xl border border-line bg-surface p-4">
          <h2 id="record" className="text-[19px] font-semibold">{t.recordReview}</h2>
          {/* What is on record already: a review just recorded shows here, whoever it is of. */}
          {next.recorded.length > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[15px] text-muted">
              {t.recordedAlready}:
              {next.recorded.map(({ role, on }) => <span key={role} className="inline-flex items-center gap-1 rounded-full border border-accent px-2.5 py-0.5 text-[13px] text-accent"><Icon name="check" size={14} />{t[SPECIALIST[role]]} · {wording.say.day(on)}</span>)}
            </p>
          )}
          {next.waitsFor.length > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[15px] text-muted">
              {t.stillToRecord}:
              {next.waitsFor.map((role) => <span key={role} className="rounded-full border border-muted px-2.5 py-0.5 text-[13px] text-ink">{t[SPECIALIST[role]]}</span>)}
            </p>
          )}
          <div lang="en" className="mt-3"><ReviewForm caseId={path.id} roles={Object.entries(SPECIALIST_ROLES)} today={torontoDay(new Date())} longest={LONGEST_NOTE} /></div>
          <p className="mt-3 text-[15px] text-muted">{t.reviewsInDetails} <Link href={`/cases/${path.id}/details#reviews`} className="font-medium text-accent underline-offset-4 hover:underline">{t.details}</Link></p>
        </section>
      )}
    </CaseFrame>
  );
}
