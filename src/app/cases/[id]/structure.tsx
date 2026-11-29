import { quiet } from "@/app/field";
import { Submit } from "@/app/submit";
import type { Case, Party } from "@/lib/cases";
import { torontoDay } from "@/lib/checks";
import { AGREEMENT_KINDS, IN_PLACE, LONGEST_CLASS, LONGEST_FUNDING, LONGEST_NOTE, POLICY_TYPES, type Kind, type Part, type Structure } from "@/lib/structure";
import { dropPart } from "../actions";
import { PartForm, type Field } from "../forms";

const choices = (parties: Party[]): [string, string][] => parties.map((p) => [String(p.id), p.label]);
const listed = (list: object) => Object.entries(list) as [string, string][];
const capital = (words: string) => words[0].toUpperCase() + words.slice(1);
// How much of a share class the case accounts for.
const recorded = (held: number) => (held === 100 ? "all of it recorded" : held === 0 ? "no holder recorded yet" : `${held}% recorded, ${Math.round((100 - held) * 100) / 100}% not recorded`);

const danger = "rounded-md border border-danger px-3 py-1.5 text-sm text-danger hover:bg-bg";

// The button that removes a part.
function Remove({ caseId, kind, part, className, children }: { caseId: number; kind: Kind; part: Part; className: string; children: React.ReactNode }) {
  return (
    <form action={dropPart}>
      <input type="hidden" name="case" value={caseId} />
      <input type="hidden" name="what" value={kind} />
      <input type="hidden" name="part" value={part.id} />
      <Submit className={className}>{children}</Submit>
    </form>
  );
}

// Under a part, folded away: the form that changes it and the button that removes it. A part that something
// else refers to says so in place of the button.
function Edit({ caseId, kind, part, fields, what, held }: { caseId: number; kind: Kind; part: Part; fields: Field[]; what: string; held?: string }) {
  return (
    <details className="mt-1">
      <summary className="cursor-pointer py-1 text-sm text-muted">Change or remove<span className="sr-only"> {what}</span></summary>
      <div className="mt-2 rounded-md border border-line bg-surface p-3">
        <PartForm caseId={caseId} kind={kind} part={part} fields={fields} />
        <div className="mt-3 border-t border-line pt-3">
          {part.bound ? <p className="text-sm text-muted">{held}</p> : <Remove caseId={caseId} kind={kind} part={part} className={danger}>Remove {what}</Remove>}
        </div>
      </div>
    </details>
  );
}

// The form that adds a part, folded away under its list.
function Add({ caseId, kind, fields, title }: { caseId: number; kind: Kind; fields: Field[]; title: string }) {
  return (
    <details className="mt-2">
      <summary className="cursor-pointer py-1 text-sm underline underline-offset-4">{title}</summary>
      <div className="mt-2 rounded-md border border-line bg-surface p-4">
        <PartForm caseId={caseId} kind={kind} fields={fields} add={title} />
      </div>
    </details>
  );
}

// A list of policies, loans or agreements: each in words, what it is first and then what else is known of it.
function Parts({ caseId, kind, parts, fields, what, held }: { caseId: number; kind: Kind; parts: Part[]; fields: Field[]; what: string; held?: string }) {
  if (parts.length === 0) return null;
  return (
    <ul className="mt-2 border-t border-line">
      {parts.map((part) => (
        <li key={part.id} className="border-b border-line py-3">
          <p>{part.words[0]}</p>
          {part.words.slice(1).map((more, i) => <p key={i} className="text-sm text-muted">{capital(more)}</p>)}
          <Edit caseId={caseId} kind={kind} part={part} fields={fields} what={what} held={held} />
        </li>
      ))}
    </ul>
  );
}

// The structure of a case in one view: ownership, trusts, policies, loans and agreements, each with the forms
// that add to it and change it.
export function StructureOf({ c, s }: { c: Case; s: Structure }) {
  const today = torontoDay(new Date());
  const anyone = choices([...c.people, ...c.corporations, ...c.trusts]);
  const classes = s.ownership.flatMap((o) => o.classes.map((k): [string, string] => [String(k.id), k.words[0]]));
  const open = "Not known yet";
  const note: Field = { name: "note", label: "Note, with the labels of the case and no name", as: "text", longest: LONGEST_NOTE };
  const fields: Record<Kind, Field[]> = {
    class: [
      { name: "corporation_id", label: "Corporation", as: "choice", options: choices(c.corporations) },
      { name: "name", label: "Share class, in a word or two", as: "text", longest: LONGEST_CLASS, required: true, placeholder: "Common" },
    ],
    holding: [
      { name: "class_id", label: "Share class", as: "choice", options: classes },
      { name: "holder_id", label: "Held by", as: "choice", options: anyone },
      { name: "percent", label: "Percent of the class", as: "percent", required: true, placeholder: "50" },
    ],
    beneficiary: [
      { name: "trust_id", label: "Trust", as: "choice", options: choices(c.trusts) },
      { name: "beneficiary_id", label: "Beneficiary", as: "choice", options: anyone },
    ],
    policy: [
      { name: "type", label: "Type", as: "choice", options: listed(POLICY_TYPES) },
      { name: "face_amount", label: "Face amount, in dollars", as: "amount", placeholder: "2,000,000" },
      { name: "insured_id", label: "Life insured", as: "choice", options: choices(c.people) },
      { name: "owner_id", label: "Owner", as: "choice", options: anyone, open },
      { name: "payor_id", label: "Payor", as: "choice", options: anyone, open },
      { name: "beneficiary_id", label: "Beneficiary", as: "choice", options: anyone, open },
      { name: "cash_value", label: "Cash value, as the carrier’s statement gives it, in dollars", as: "amount" },
      { name: "acb", label: "Adjusted cost basis, as the carrier’s statement gives it, in dollars", as: "amount" },
      { name: "statement_date", label: "Date of that statement", as: "day", latest: today },
      note,
    ],
    loan: [
      { name: "lender_id", label: "Lender", as: "choice", options: anyone },
      { name: "borrower_id", label: "Borrower", as: "choice", options: anyone },
      { name: "amount", label: "Amount, in dollars", as: "amount", placeholder: "500,000" },
      { name: "collateral_policy_id", label: "Policy assigned as collateral", as: "choice", options: s.policies.map((p) => [String(p.id), p.words[0]]), open: "No policy is assigned" },
      note,
    ],
    agreement: [
      { name: "kind", label: "Kind", as: "choice", options: listed(AGREEMENT_KINDS) },
      { name: "parties", label: "Parties to it", as: "several", options: anyone },
      { name: "in_place", label: "Is there one?", as: "choice", options: listed(IN_PLACE) },
      { name: "updated_year", label: "If it is in place: the year it was last updated", as: "year", latest: today.slice(0, 4), placeholder: "2014" },
      { name: "funding", label: "If it is in place: how it says a buy-out is funded", as: "text", longest: LONGEST_FUNDING },
      note,
    ],
  };
  const heading = "mt-8 font-medium";

  return (
    <section aria-labelledby="structure" className="mt-10">
      <h2 id="structure" className="font-semibold text-xl">Structure</h2>
      <p className="mt-2 text-sm text-muted">How the business is held and what is in place, by the labels of the case. The values of a policy are never worked out here: a cash value or an adjusted cost basis is entered only as the carrier wrote it, with the date of the carrier’s statement.</p>

      <h3 className="mt-6 font-medium">Ownership</h3>
      {s.ownership.length === 0 && <p className="mt-2 text-muted">{c.corporations.length === 0 ? "No corporation yet. Add one above, then its share classes and who holds them." : "No share class yet. Add a class of a corporation, then who holds it."}</p>}
      {s.ownership.map((o) => (
        <div key={o.corporation.id} className="mt-3">
          <h4>{o.corporation.label}</h4>
          {o.classes.map((k) => (
            <div key={k.id} className="mt-2 border-l-2 border-line pl-3">
              <p>{k.name} shares <span className="text-sm text-muted">· {recorded(k.held)}</span></p>
              <ul>
                {k.holdings.map((h) => (
                  <li key={h.id} className="mt-2">
                    <p className="flex justify-between gap-4"><span className="min-w-0">{h.holder}</span><span className="tabular-nums">{h.percent}%</span></p>
                    <Edit caseId={c.id} kind="holding" part={h} fields={fields.holding} what="this holding" />
                  </li>
                ))}
              </ul>
              <details className="mt-1">
                <summary className="cursor-pointer py-1 text-sm text-muted">Rename or remove the class</summary>
                <div className="mt-2 rounded-md border border-line bg-surface p-3">
                  <PartForm caseId={c.id} kind="class" part={k} fields={fields.class} />
                  <div className="mt-3 border-t border-line pt-3">
                    {k.bound ? <p className="text-sm text-muted">The class can be removed once nobody holds it.</p> : <Remove caseId={c.id} kind="class" part={k} className={danger}>Remove this class</Remove>}
                  </div>
                </div>
              </details>
            </div>
          ))}
        </div>
      ))}
      {c.corporations.length > 0 && <Add caseId={c.id} kind="class" fields={fields.class} title="Add a share class" />}
      {classes.length > 0 && <Add caseId={c.id} kind="holding" fields={fields.holding} title="Add a holding" />}

      <h3 className={heading}>Trusts</h3>
      {c.trusts.length === 0 && <p className="mt-2 text-muted">No trust in the case. A trust is added above, by its role.</p>}
      {s.trusts.map((t) => (
        <div key={t.trust.id} className="mt-3">
          <h4>{t.trust.label}</h4>
          <p className="text-sm text-muted">{t.holds.length > 0 ? `Holds ${t.holds.join("; ")}` : "Nothing it holds is recorded yet"}</p>
          <p className="mt-1 text-sm text-muted">{t.beneficiaries.length > 0 ? "Beneficiaries" : "No beneficiary recorded yet"}</p>
          <ul>
            {t.beneficiaries.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-line py-2">
                <span className="min-w-0">{b.label}</span>
                <Remove caseId={c.id} kind="beneficiary" part={b} className={quiet}>Remove<span className="sr-only"> {b.label} as a beneficiary</span></Remove>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {c.trusts.length > 0 && <Add caseId={c.id} kind="beneficiary" fields={fields.beneficiary} title="Add a beneficiary" />}

      <h3 className={heading}>Policies</h3>
      {s.policies.length === 0 && <p className="mt-2 text-muted">No policy recorded.{c.people.length === 0 && " Add above the person whose life is insured first."}</p>}
      <Parts caseId={c.id} kind="policy" parts={s.policies} fields={fields.policy} what="this policy" held="The policy can be removed once no loan names it as collateral." />
      {c.people.length > 0 && <Add caseId={c.id} kind="policy" fields={fields.policy} title="Add a policy" />}

      <h3 className={heading}>Loans</h3>
      {s.loans.length === 0 && <p className="mt-2 text-muted">No loan recorded.</p>}
      <Parts caseId={c.id} kind="loan" parts={s.loans} fields={fields.loan} what="this loan" />
      {anyone.length > 1 && <Add caseId={c.id} kind="loan" fields={fields.loan} title="Add a loan" />}

      <h3 className={heading}>Agreements</h3>
      {s.agreements.length === 0 && <p className="mt-2 text-muted">No agreement recorded. One that should exist and does not is recorded too.</p>}
      <Parts caseId={c.id} kind="agreement" parts={s.agreements} fields={fields.agreement} what="this agreement" />
      <Add caseId={c.id} kind="agreement" fields={fields.agreement} title="Add an agreement" />
    </section>
  );
}
