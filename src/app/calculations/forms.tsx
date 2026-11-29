"use client";

import { useActionState } from "react";
import { field } from "@/app/field";
import type { BusinessLimitEntered, CdaEntered } from "@/lib/calculations";
import { workOutBusinessLimit, workOutCdaCredit, type Refused } from "./actions";

const main = "rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 disabled:opacity-60";

// One field of a calculator: what to enter, the field, and a line on what belongs in it.
function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="font-medium">{label}</span>
      {children}
      <span className="text-muted">{hint}</span>
    </label>
  );
}

// The form of the business limit, federal and Ontario. `start`: what the fields hold when the screen opens, the figures of
// an earlier run when it is run again. `whole`: the whole limit as the rule in effect today has it, and
// `unverified`: that version of the rule is unverified.
export function BusinessLimitForm({ start, whole, unverified }: { start: BusinessLimitEntered; whole: string | null; unverified: boolean }) {
  const [last, send, pending] = useActionState(workOutBusinessLimit, null);
  const typed = last?.typed ?? start;
  const held = (name: keyof BusinessLimitEntered) => ({ name, defaultValue: typed[name], className: field });
  return (
    // After a refusal the fields take back what was typed: the key has React set them again.
    <form action={send} key={JSON.stringify(typed)} className="mt-6 space-y-5">
      <Field label="Taxation year ends on" hint="The last day of the corporation’s taxation year. The year is taken as a full one; its first day decides which versions of the rules apply, and a rate of Ontario’s that changes inside the year is applied by its days.">
        <input type="date" required {...held("yearEnd")} />
      </Field>
      <Field label="Adjusted aggregate investment income of the corporation" hint="In dollars, for its taxation year that ended in the calendar year before the one this year ends in. Enter 0 when there is none.">
        <input inputMode="decimal" required placeholder="80,000" {...held("ownIncome")} />
      </Field>
      <Field label="The same income of the corporations associated with it, in total" hint="For their taxation years that ended in that same calendar year. Leave empty when no corporation is associated with it.">
        <input inputMode="decimal" placeholder="0" {...held("associatedIncome")} />
      </Field>
      <Field label="Business limit before this reduction" hint={`Leave empty for the whole limit${whole ? ` (${whole} for a year that begins today${unverified ? ", a figure that is unverified" : ""})` : ""}. Enter the corporation’s share when the limit is divided among associated corporations; the Ontario side is worked out on the same percentage of Ontario’s own limit.`}>
        <input inputMode="decimal" placeholder={whole ?? ""} {...held("limitBefore")} />
      </Field>
      <WorkItOut pending={pending} last={last} />
    </form>
  );
}

// The button of a calculator's form, and under it why nothing was worked out the last time.
function WorkItOut({ pending, last }: { pending: boolean; last: Refused<unknown> }) {
  return (
    <>
      <button type="submit" disabled={pending} className={main}>{pending ? "Working it out…" : "Work it out"}</button>
      {!pending && last && <p role="alert" className="text-sm text-danger">Nothing was worked out. {last.failed.replace(/\.+$/, "")}.</p>}
    </>
  );
}

// The form of the capital dividend account credit. `start`: what the fields hold when the screen opens, the
// figures of an earlier run when it is run again. The cost basis and the date of the carrier's statement are
// not marked as required: sent empty, they bring back what to ask the carrier.
export function CdaForm({ start }: { start: CdaEntered }) {
  const [last, send, pending] = useActionState(workOutCdaCredit, null);
  const typed = last?.typed ?? start;
  const held = (name: keyof CdaEntered) => ({ name, defaultValue: typed[name], className: field });
  return (
    <form action={send} key={JSON.stringify(typed)} className="mt-6 space-y-5">
      <Field label="Date of death" hint="The day the person whose life was insured died. It decides which version of the rule applies.">
        <input type="date" required {...held("death")} />
      </Field>
      <Field label="Proceeds received by the corporation" hint="In dollars: what the corporation received under the policy, as a beneficiary of it, in consequence of the death.">
        <input inputMode="decimal" required placeholder="1,000,000" {...held("proceeds")} />
      </Field>
      <Field label="Adjusted cost basis of the policy, as the carrier gives it" hint="In dollars: the adjusted cost basis of the policyholder’s interest in the policy immediately before the death, taken from the carrier’s statement. Enter 0 only when 0 is the carrier’s figure.">
        <input inputMode="decimal" placeholder="150,000" {...held("costBasis")} />
      </Field>
      <Field label="Date of the carrier’s statement" hint="The date of the statement the cost basis comes from. The run keeps it next to the figure.">
        <input type="date" {...held("statementDate")} />
      </Field>
      <WorkItOut pending={pending} last={last} />
    </form>
  );
}
