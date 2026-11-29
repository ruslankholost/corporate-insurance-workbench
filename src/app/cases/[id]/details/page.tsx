import Link from "next/link";
import { notFound } from "next/navigation";
import { dayAt, dayOf, momentAt } from "@/app/day";
import { field, quiet } from "@/app/field";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Submit } from "@/app/submit";
import { Work } from "@/app/work";
import { compare } from "@/lib/alternatives";
import { asItStands, listAnalyses } from "@/lib/analysis";
import { CORPORATIONS, FIGURES, LONGEST_FACT, LONGEST_TITLE, PEOPLE, ROLES, TRUSTS, figureOf, getCase, standingOf, type Fact, type Figure, type Party } from "@/lib/cases";
import { db } from "@/lib/db";
import { listReviews } from "@/lib/escalations";
import { money } from "@/lib/money";
import { ownerOrLogin } from "@/lib/owner";
import { getStructure } from "@/lib/structure";
import { addSomeone, copyThis, dropFact, dropSomeone, removeCase } from "../../actions";
import { FactForm, Retitle } from "../../forms";
import { STANDING_CHOICES, standingCode } from "../../standing";
import { Analysed } from "../analysed";
import { ComparedOn } from "../compared";
import { Reviewed } from "../reviews";
import { StructureOf } from "../structure";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Case");
// A title, a fact or the note of a review is read by a model before it is saved: a second as a rule, twenty when the model is
// slow and asked twice. An analysis is made from this page too, and the app waits for its model up to two minutes.
export const maxDuration = 150;

// What a fact may give the calculators, as the choices of the form of a fact.
const FIGURE_CHOICES = (Object.keys(FIGURES) as Figure[]).map((code): [string, string] => [code, FIGURES[code].label]);

// The figure a fact gives, as a screen shows it. The app saves no fact whose words do not hold its figure; a row
// written past the app could.
function shownFigure(fact: Fact): string {
  const figure = figureOf(fact);
  if (figure === null || !fact.gives) return "cannot be read from these words";
  return FIGURES[fact.gives].is === "DAY" ? dayOf(figure) : money(figure);
}

// The people of a case, its corporations or its trusts: each with its label, its role and the button that
// removes it. Someone the structure refers to stays until nothing refers to them.
function Parties({ caseId, title, parties, bound }: { caseId: number; title: string; parties: Party[]; bound: number[] }) {
  if (parties.length === 0) return null;
  return (
    <>
      <h3 className="mt-4 text-sm text-muted">{title}</h3>
      <ul className="mt-1 border-t border-line">
        {parties.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2">
            <p className="min-w-0"><span className="font-medium">{p.label}</span> <span className="text-sm text-muted">· {ROLES[p.role]}</span></p>
            {bound.includes(p.id) ? <p className="text-sm text-muted">In the structure</p> : (
              <form action={dropSomeone}>
                <input type="hidden" name="case" value={caseId} />
                <input type="hidden" name="party" value={p.id} />
                <Submit className={quiet}>Remove<span className="sr-only"> {p.label}</span></Submit>
              </form>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

export default async function CasePage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const c = await getCase(db(), Number((await params).id));
  if (!c) notFound();
  const [s, now, analyses, reviews, compared] = await Promise.all([getStructure(db(), c.id), asItStands(db(), c.id), listAnalyses(db(), c.id), listReviews(db(), c.id), compare(db(), c.id)]);
  const nobody = c.people.length + c.corporations.length + c.trusts.length === 0;

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link href="/" className="underline underline-offset-4">All cases</Link>
          <Link href={`/cases/${c.id}`} className="underline underline-offset-4">The four steps of this case</Link>
          {analyses.length > 0 && <a href="#analysis" className="underline underline-offset-4">Analysis of this case</a>}
          {analyses.length > 0 && <a href="#reviews" className="underline underline-offset-4">Reviews</a>}
          {compared.comparisons.length > 0 && <Link href={`/cases/${c.id}/alternatives`} className="underline underline-offset-4">Alternatives side by side</Link>}
          <Link href={`/cases/${c.id}/memo`} className="underline underline-offset-4">Page for the accountant</Link>
          {c.copiedFrom && <Link href={`/cases/${c.id}/difference`} className="underline underline-offset-4">Beside the original</Link>}
        </p>
        <p className="mt-3 text-sm text-muted">Case {c.id} · started {dayAt(c.createdAt)}</p>
        <h1 className="mt-1 font-semibold text-3xl">{c.title}</h1>
        {c.copiedFrom && (
          <p className="mt-2 rounded-md border border-line bg-mark/50 p-3 text-sm [overflow-wrap:anywhere]">
            A copy of <Link href={`/cases/${c.copiedFrom.id}/details`} className="underline underline-offset-4">case {c.copiedFrom.id}, “{c.copiedFrom.title}”</Link>. Change a fact here and analyse the copy,
            then <Link href={`/cases/${c.id}/difference`} className="underline underline-offset-4">set it beside the original</Link> to see what the change does. Nothing done here changes the original.
          </p>
        )}
        {c.copies.length > 0 && (
          <ul className="mt-2 text-sm">
            {c.copies.map((copy) => (
              <li key={copy.id} className="py-0.5 [overflow-wrap:anywhere]">
                <span className="text-muted">Copied as </span>
                <Link href={`/cases/${copy.id}/details`} className="underline underline-offset-4">case {copy.id}, “{copy.title}”</Link>
                <span className="text-muted"> · </span>
                <Link href={`/cases/${copy.id}/difference`} className="underline underline-offset-4">the two side by side</Link>
              </li>
            ))}
          </ul>
        )}
        <details className="mt-1">
          <summary className="cursor-pointer py-1 text-sm text-muted">Change the title</summary>
          <Retitle caseId={c.id} title={c.title} longest={LONGEST_TITLE} />
        </details>
        <details>
          <summary className="cursor-pointer py-1 text-sm text-muted">Copy this case to change a fact</summary>
          <form action={copyThis} className="mt-2 text-sm">
            <input type="hidden" name="case" value={c.id} />
            <p>
              The copy carries everyone in the case, its structure and its facts. Change a fact in the copy and analyse it: one view then sets the two cases side by side.
              The analyses, the calculation runs, the reviews and the recommendations of this case are not copied, and nothing done to the copy changes this case.
            </p>
            <Submit className={`mt-2 ${quiet}`}>Copy this case</Submit>
          </form>
        </details>
        <p className="mt-3 text-sm text-muted">
          Keep it de-identified: no name of a person or a company, no address, no SIN, no health detail. Every text is checked before it is saved. Nothing can be uploaded here.
        </p>

        <section aria-labelledby="who" className="mt-10">
          <h2 id="who" className="font-semibold text-xl">Who is in the case</h2>
          {nobody && <p className="mt-3 text-muted">Nobody yet. Add the people, the corporations and the trusts by their role.</p>}
          <Parties caseId={c.id} title="People" parties={c.people} bound={s.bound} />
          <Parties caseId={c.id} title="Corporations" parties={c.corporations} bound={s.bound} />
          <Parties caseId={c.id} title="Trusts" parties={c.trusts} bound={s.bound} />
          <form action={addSomeone} className="mt-4 flex flex-wrap items-end gap-3">
            <input type="hidden" name="case" value={c.id} />
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              <span className="text-muted">Add by role. The app gives the label; there is no field for a name.</span>
              <select name="role" required defaultValue="" className={field}>
                <option value="" disabled>Choose a role</option>
                <optgroup label="A person">{Object.entries(PEOPLE).map(([code, text]) => <option key={code} value={code}>{text}</option>)}</optgroup>
                <optgroup label="A corporation">{Object.entries(CORPORATIONS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}</optgroup>
                <optgroup label="A trust">{Object.entries(TRUSTS).map(([code, text]) => <option key={code} value={code}>{text}</option>)}</optgroup>
              </select>
            </label>
            <Submit className="rounded-md bg-accent px-4 py-2.5 text-sm font-medium text-on-accent hover:opacity-90">Add</Submit>
          </form>
        </section>

        <StructureOf c={c} s={s} />

        <section aria-labelledby="facts" className="mt-10">
          <h2 id="facts" className="font-semibold text-xl">{c.facts.length === 0 ? "Facts" : `Facts (${c.facts.length.toLocaleString("en-CA")})`}</h2>
          {c.facts.length === 0 && <p className="mt-3 text-muted">No fact yet. Add what the client said, what a document showed, what you assume and what is still unknown.</p>}
          <ul className="mt-3 border-t border-line">
            {c.facts.map((f) => (
              <li key={f.id} className="border-b border-line py-3">
                <p>{f.text}</p>
                <p className={`mt-1 text-sm ${f.state === "UNKNOWN" ? "text-danger" : "text-muted"}`}>{standingOf(f)}</p>
                {f.gives && (
                  <p className="mt-1 text-sm">
                    <span className="text-muted">Gives the calculators · {FIGURES[f.gives].label}:</span>{" "}
                    {/* Read from the words above each time; a fact is not saved with a figure that cannot be read. */}
                    <span className="font-medium">{shownFigure(f)}</span>
                  </p>
                )}
                <details className="mt-1">
                  <summary className="cursor-pointer py-1 text-sm text-muted">Change or remove</summary>
                  <div className="mt-2 rounded-md border border-line bg-surface p-3">
                    <FactForm caseId={c.id} fact={{ id: f.id, text: f.text, standing: standingCode(f), gives: f.gives ?? "" }} standings={STANDING_CHOICES} figures={FIGURE_CHOICES} longest={LONGEST_FACT} />
                    <form action={dropFact} className="mt-3 border-t border-line pt-3">
                      <input type="hidden" name="case" value={c.id} />
                      <input type="hidden" name="fact" value={f.id} />
                      <Submit className="rounded-md border border-danger px-3 py-1.5 text-sm text-danger hover:bg-bg">Remove this fact</Submit>
                    </form>
                  </div>
                </details>
              </li>
            ))}
          </ul>
          <div className="mt-4 rounded-md border border-line bg-surface p-4">
            <h3 className="mb-3 font-medium">Add a fact</h3>
            <FactForm caseId={c.id} standings={STANDING_CHOICES} figures={FIGURE_CHOICES} longest={LONGEST_FACT} />
          </div>
        </section>

        <Analysed caseId={c.id} lines={analyses} now={now} />
        <Reviewed caseId={c.id} newest={analyses[0]} now={now} reviews={reviews} />
        <ComparedOn caseId={c.id} compared={compared} />

        <section aria-labelledby="history" className="mt-10">
          <h2 id="history" className="font-semibold text-xl">History of the case</h2>
          <ol className="mt-3 divide-y divide-line border-y border-line text-sm">
            {c.history.map((e) => (
              <li key={e.id} className="py-2">
                <p>{e.what}</p>
                <p className="text-muted">{momentAt(e.at)}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Two steps, so that one stray tap deletes nothing. */}
        <details className="mt-10 border-t border-line pt-4 text-sm">
          <summary className="cursor-pointer text-muted">Delete this case</summary>
          <form action={removeCase} className="mt-3">
            <input type="hidden" name="case" value={c.id} />
            <p>The case, everyone in it, its structure, its facts and its history are removed for good.</p>
            <button type="submit" className="mt-3 rounded-md border border-danger px-3 py-1.5 text-danger hover:bg-surface">Delete case {c.id}</button>
          </form>
        </details>
      </Work>
    </>
  );
}
