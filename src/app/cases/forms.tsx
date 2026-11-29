"use client";

import { useActionState } from "react";
import { field, quiet } from "@/app/field";
import { analyse, retitle, runHere, saveFact, savePartOf, saveRecommendation, saveReview, type Refused } from "./actions";

const main = "rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 disabled:opacity-60";

// Why nothing was saved, under the form that was refused: the reason, and the words that read as identifying
// data with what each reads as.
function Why({ refused }: { refused: NonNullable<Refused> }) {
  return (
    <div role="alert" className="mt-2 text-sm text-danger">
      <p>{refused.failed}</p>
      {refused.found.length > 0 && (
        <>
          <ul className="mt-1 list-disc pl-5">
            {refused.found.map((hit, i) => <li key={i}><span className="font-medium">{hit.words}</span>: {hit.reason}</li>)}
          </ul>
          <p className="mt-1">Say it with the labels of the case and without the detail. What you typed is still in the field.</p>
        </>
      )}
    </div>
  );
}

export function Retitle({ caseId, title, longest }: { caseId: number; title: string; longest: number }) {
  const [last, send, pending] = useActionState(retitle, null);
  return (
    <form action={send} className="mt-2">
      <input type="hidden" name="case" value={caseId} />
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">Working title</span>
        <input name="title" required maxLength={longest} defaultValue={last?.typed.title ?? title} key={last?.typed.title ?? title} className={field} />
      </label>
      <button type="submit" disabled={pending} className={`mt-2 ${quiet} disabled:opacity-60`}>{pending ? "Checking…" : "Save title"}</button>
      {!pending && last && <Why refused={last} />}
    </form>
  );
}

// The button that analyses a case, with what one analysis costs. The model takes a while and can fail, so the
// button says that it is waiting, and what went wrong when no analysis came back.
export function Analyse({ caseId, again, model, cost }: { caseId: number; again: boolean; model: string; cost: string }) {
  const [failed, send, pending] = useActionState(analyse, null);
  return (
    <form action={send}>
      <input type="hidden" name="case" value={caseId} />
      <button type="submit" disabled={pending} className={main}>{pending ? "Reading the case…" : again ? "Analyse again" : "Analyse"}</button>
      <p role="status" className="mt-2 text-sm text-muted">
        {pending ? "A model is reading the case against the scenario templates, and a second brings the law behind the issues from the knowledge base. This takes up to a minute."
          : `A model (${model}) reads the case against the scenario templates, and a second brings the law behind the issues from the knowledge base. One analysis costs about ${cost}.`}
      </p>
      {!pending && failed && <p role="alert" className="mt-2 text-sm text-danger">No analysis was made: {failed.replace(/\.+$/, "")}. Nothing was saved.</p>}
    </form>
  );
}

// The button that runs a calculator on what the case gives now. Nothing is typed: the server reads every input
// from the case. When nothing was worked out, it says why.
export function RunHere({ caseId, calculator, subject, again }: { caseId: number; calculator: string; subject: number | null; again: boolean }) {
  const [failed, send, pending] = useActionState(runHere, null);
  return (
    <form action={send}>
      <input type="hidden" name="case" value={caseId} />
      <input type="hidden" name="calculator" value={calculator} />
      {subject !== null && <input type="hidden" name="subject" value={subject} />}
      <button type="submit" disabled={pending} className={again ? `${quiet} disabled:opacity-60` : main}>{pending ? "Working it out…" : again ? "Run it again on the case as it stands" : "Run it on these figures"}</button>
      {!pending && failed && <p role="alert" className="mt-2 text-sm text-danger">{failed.replace(/\.+$/, "")}.</p>}
    </form>
  );
}

// The form of a fact: a new one, or one of the case to change. The choices come from the server, as pairs of
// code and wording. `figures`: what a fact may give the calculators.
export function FactForm({ caseId, fact, standings, figures, longest }: { caseId: number; fact?: { id: number; text: string; standing: string; gives: string }; standings: [string, string][]; figures: [string, string][]; longest: number }) {
  const [last, send, pending] = useActionState(saveFact, null);
  const text = last?.typed.text ?? fact?.text;
  const standing = last?.typed.standing ?? fact?.standing ?? "";
  const gives = last?.typed.gives ?? fact?.gives ?? "";
  return (
    <form action={send} className="space-y-3">
      <input type="hidden" name="case" value={caseId} />
      {fact && <input type="hidden" name="fact" value={fact.id} />}
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">{fact ? "The fact" : "One fact, in plain words, with the labels of the case"}</span>
        <textarea name="text" required maxLength={longest} rows={3} defaultValue={text} key={text} placeholder={fact ? undefined : "Shareholder A and Shareholder B each hold half of OpCo."} className={field} />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">How sure it is, and where it comes from</span>
        <select name="standing" required defaultValue={standing} key={standing} className={field}>
          <option value="" disabled>Choose</option>
          {standings.map(([code, wording]) => <option key={code} value={code}>{wording}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">A figure it gives the calculators, if it gives one</span>
        <select name="gives" defaultValue={gives} key={gives} className={field}>
          <option value="">None</option>
          {figures.map(([code, wording]) => <option key={code} value={code}>{wording}</option>)}
        </select>
        <span className="text-muted">The figure is read from the words of the fact: one day written as 2025-12-31, or one amount written with a dollar sign, such as $120,000.</span>
      </label>
      <button type="submit" disabled={pending} className={fact ? `${quiet} disabled:opacity-60` : main}>{pending ? "Checking the text…" : fact ? "Save fact" : "Add fact"}</button>
      {!pending && last && <Why refused={last} />}
    </form>
  );
}

// The form that records a review by a specialist: who, on which day, and what they said. The roles come from
// the server as pairs of code and wording; `today` is the latest day a review can be of.
export function ReviewForm({ caseId, roles, today, longest }: { caseId: number; roles: [string, string][]; today: string; longest: number }) {
  const [last, send, pending] = useActionState(saveReview, null);
  const [role, on, note] = [last?.typed.role ?? "", last?.typed.on ?? today, last?.typed.note];
  return (
    <form action={send} className="space-y-3">
      <input type="hidden" name="case" value={caseId} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="text-muted">Who looked at the case</span>
          <select name="role" required defaultValue={role} key={role} className={field}>
            <option value="" disabled>Choose a role</option>
            {roles.map(([code, wording]) => <option key={code} value={code}>{wording}</option>)}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="text-muted">On which day</span>
          <input name="on" type="date" required max={today} defaultValue={on} key={on} className={field} />
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">What they looked at and what they said, with the labels of the case and no name</span>
        <textarea name="note" required maxLength={longest} rows={3} defaultValue={note} key={note} placeholder="Read the case memo. Agrees with the buy-back; wants the paid-up capital of the shares first." className={field} />
      </label>
      <button type="submit" disabled={pending} className={main}>{pending ? "Checking the note…" : "Record the review"}</button>
      {!pending && last && <Why refused={last} />}
    </form>
  );
}

// The form of a recommendation: the alternative the advisor chooses among those compared, as pairs of id and
// title, and his reasons. The app chooses none: the choice opens empty, or on the recommendation he is changing.
export function RecommendForm({ caseId, topic, alternatives, made, longest }: { caseId: number; topic: string; alternatives: [string, string][]; made?: { alternative: string; reasons: string }; longest: number }) {
  const [last, send, pending] = useActionState(saveRecommendation, null);
  const [alternative, reasons] = [last?.typed.alternative ?? made?.alternative ?? "", last?.typed.reasons ?? made?.reasons];
  return (
    <form action={send} className="space-y-3">
      <input type="hidden" name="case" value={caseId} />
      <input type="hidden" name="topic" value={topic} />
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">The alternative you recommend</span>
        <select name="alternative" required defaultValue={alternative} key={alternative} className={field}>
          <option value="" disabled>Choose</option>
          {alternatives.map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">Your reasons, with the labels of the case and no name</span>
        <textarea name="reasons" required maxLength={longest} rows={4} defaultValue={reasons} key={reasons} className={field} />
      </label>
      <button type="submit" disabled={pending} className={main}>{pending ? "Checking the text…" : "Record the recommendation"}</button>
      {!pending && last && <Why refused={last} />}
    </form>
  );
}

// One field of a part of the structure, as the server describes it. Its name is the column it fills.
export type Field = { name: string; label: string; required?: boolean; placeholder?: string } & (
  // One of a list. With `open`, the choice can be left open, and that is its wording.
  | { as: "choice"; options: [string, string][]; open?: string }
  | { as: "several"; options: [string, string][] }
  | { as: "text"; longest: number }
  | { as: "amount" }
  | { as: "percent" }
  // A year or a day that has come: the server says which is the latest.
  | { as: "year" | "day"; latest: string }
);

function Control({ f, value }: { f: Exclude<Field, { as: "several" }>; value: string }) {
  const common = { name: f.name, required: f.required, placeholder: f.placeholder, defaultValue: value, className: field };
  if (f.as === "choice") {
    return (
      <select {...common} required={!f.open}>
        <option value="" disabled={!f.open}>{f.open ?? "Choose"}</option>
        {f.options.map(([code, wording]) => <option key={code} value={code}>{wording}</option>)}
      </select>
    );
  }
  if (f.as === "text") return f.longest > 100 ? <textarea {...common} maxLength={f.longest} rows={2} /> : <input {...common} maxLength={f.longest} />;
  // An amount is typed as it is written, with commas or a dollar sign.
  if (f.as === "amount") return <input {...common} inputMode="numeric" maxLength={20} />;
  if (f.as === "percent") return <input {...common} type="number" min="0.01" max="100" step="0.01" />;
  if (f.as === "year") return <input {...common} type="number" min="1900" max={f.latest} step="1" />;
  return <input {...common} type="date" max={f.latest} />;
}

// The form of a part of the structure: a new one, or a part of the case to change. The server says which
// fields it has; what was typed stays in them when the save is refused.
export function PartForm({ caseId, kind, part, fields, add }: { caseId: number; kind: string; part?: { id: number; typed: Record<string, string> }; fields: Field[]; add?: string }) {
  const [last, send, pending] = useActionState(savePartOf, null);
  const typed = last?.typed ?? part?.typed ?? {};
  return (
    <form action={send} className="space-y-3">
      <input type="hidden" name="case" value={caseId} />
      <input type="hidden" name="what" value={kind} />
      {part && <input type="hidden" name="part" value={part.id} />}
      {fields.map((f) => {
        const value = typed[f.name] ?? "";
        if (f.as !== "several") {
          return (
            <label key={`${f.name}=${value}`} className="flex flex-col gap-1 text-sm">
              <span className="text-muted">{f.label}</span>
              <Control f={f} value={value} />
            </label>
          );
        }
        const chosen = value.split(",");
        return (
          <fieldset key={`${f.name}=${value}`} className="text-sm">
            <legend className="text-muted">{f.label}</legend>
            <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
              {f.options.map(([code, wording]) => (
                <label key={code} className="flex items-center gap-2 py-1 text-base">
                  <input type="checkbox" name={f.name} value={code} defaultChecked={chosen.includes(code)} className="size-4" />
                  {wording}
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      <button type="submit" disabled={pending} className={part ? `${quiet} disabled:opacity-60` : main}>{pending ? "Saving…" : part ? "Save" : add}</button>
      {!pending && last && <Why refused={last} />}
    </form>
  );
}
