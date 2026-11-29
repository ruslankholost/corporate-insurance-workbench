"use client";

import { useActionState, useEffect, useRef } from "react";
import { field } from "@/app/field";
import { askForSeveral, askForSource, type Typed } from "./actions";

type Pairs = [string, string][];
const main = "rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 disabled:opacity-60";

function Text({ name, label, hint, value, required = true, type = "text" }: { name: string; label: string; hint?: string; value: unknown; required?: boolean; type?: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      <span className="text-muted">{label}</span>
      <input type={type} name={name} required={required} defaultValue={typeof value === "string" ? value : ""} className={field} />
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

function Choice({ name, label, options, value }: { name: string; label: string; options: Pairs; value: unknown }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      <span className="text-muted">{label}</span>
      <select name={name} required defaultValue={typeof value === "string" ? value : ""} className={field}>
        <option value="" disabled>Choose</option>
        {options.map(([code, text]) => <option key={code} value={code}>{text}</option>)}
      </select>
    </label>
  );
}

function Boxes({ name, legend, options, value }: { name: string; legend: string; options: Pairs; value: unknown }) {
  const ticked = Array.isArray(value) ? value : [];
  return (
    <fieldset>
      <legend className="text-sm text-muted">{legend}</legend>
      <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
        {options.map(([code, text]) => (
          <label key={code} className="flex items-center gap-2 py-1 text-sm">
            <input type="checkbox" name={name} value={code} defaultChecked={ticked.includes(code)} className="size-4" />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Tick({ name, value, children }: { name: string; value: unknown; children: React.ReactNode }) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={value === true} className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </label>
  );
}

function Problems({ about, problems }: { about: string; problems: string[] }) {
  return (
    <div role="alert" className="text-sm text-danger">
      <p>{about}</p>
      <ul className="mt-1 list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
    </div>
  );
}

// The card of one source. `filled`: the card of a refused request that is being changed, and `request` its
// number. A card that comes back with problems shows what was typed.
export function CardForm({ lists, groups, filled, request }: { lists: { authority: Pairs; status: Pairs; topics: Pairs; jurisdictions: Pairs }; groups: string[]; filled?: Typed; request?: number }) {
  const [said, ask, pending] = useActionState(askForSource, null);
  const v: Typed = said?.typed ?? (said ? {} : filled ?? {});
  const form = useRef<HTMLFormElement>(null);
  // A source has at least one jurisdiction and one topic, and a group of checkboxes cannot be "required" as a
  // whole. So the first box of each group is told whether one is ticked just before the browser checks the
  // form: on the click that sends it (src/app/claims/fields.tsx does the same for a claim's topics).
  useEffect(() => {
    const check = () => {
      for (const [name, words] of [["jurisdiction", "Choose at least one jurisdiction"], ["topics", "Choose at least one topic"]]) {
        const boxes = [...form.current!.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)];
        boxes[0]?.setCustomValidity(boxes.some((box) => box.checked) ? "" : words);
      }
    };
    const el = form.current!;
    el.addEventListener("click", check, true);
    return () => el.removeEventListener("click", check, true);
  }, []);
  return (
    <form ref={form} action={ask} className="mt-4 space-y-4">
      {request !== undefined && <input type="hidden" name="request" value={request} />}
      {/* Remade for every answer, so that each field starts from what the answer carries. */}
      <div key={JSON.stringify(v)} className="space-y-4">
        <Text name="url" type="url" label="Official address" hint="The publisher's own page or file, starting with https://" value={v.url} />
        <Text name="title" label="Title, as the document gives it" value={v.title} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Text name="publisher" label="Publisher" hint="For example: Canada Revenue Agency" value={v.publisher} />
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            <span className="text-muted">Publisher&apos;s short name in the library</span>
            <input name="publisher_group" required list="publisher-groups" defaultValue={typeof v.publisher_group === "string" ? v.publisher_group : ""} className={field} />
            <datalist id="publisher-groups">{groups.map((g) => <option key={g} value={g} />)}</datalist>
            <span className="text-xs text-muted">The filter on the Sources page goes by it. For example: CRA</span>
          </label>
          <Choice name="authority_level" label="Authority level" options={lists.authority} value={v.authority_level} />
          <Choice name="status" label="Status" options={lists.status} value={v.status} />
        </div>
        <Tick name="official_site" value={v.official_site}>
          This address is the publisher&apos;s own site. <span className="text-muted">Needed the first time a site gives a source at this level. An article about a rule by a firm, an association or the press is secondary commentary and goes in at the lowest level.</span>
        </Tick>
        <Boxes name="jurisdiction" legend="Jurisdiction" options={lists.jurisdictions} value={v.jurisdiction} />
        <Boxes name="topics" legend="Topics" options={lists.topics} value={v.topics} />
        <Text name="covers" label="What it covers, in a line" value={v.covers} />
        <Text name="currency_note" required={false} label="The document's own words on its date or status" hint='For example: "Date modified: 2026-10-20". Leave empty when the document gives none.' value={v.currency_note} />
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-muted">Phrases the real document has to contain, one on a line</span>
          <textarea name="must_contain" rows={3} defaultValue={typeof v.must_contain === "string" ? v.must_contain : ""} className={field} />
          <span className="text-xs text-muted">One to three phrases of twelve letters or more, copied from the document. A web page is saved only when every one is found in it, so a block page is never saved in its place. A PDF needs none.</span>
        </label>
        <Tick name="contract_bound" value={v.contract_bound}>Held under an MGA or carrier contract. <span className="text-muted">It stays private.</span></Tick>
        <Tick name="upload" value={v.upload}>
          I downloaded the file in my browser and will upload it. <span className="text-muted">For a site that refuses automated requests. The request then waits below for its file.</span>
        </Tick>
        <Text name="id" required={false} label="Id" hint="Lowercase words joined by hyphens; it becomes the address of the source's page. Leave empty to have it made from the title." value={v.id} />
      </div>
      <button type="submit" disabled={pending} className={main}>{pending ? "Checking…" : request === undefined ? "Add it to the queue" : "Save the change and ask again"}</button>
      {!pending && said && said.answer.problems.length > 0 && <Problems about="Nothing was queued:" problems={said.answer.problems} />}
      {!pending && said && said.answer.problems.length === 0 && <p role="status" className="text-sm">Queued as “{said.answer.name}”. It is in <a href="#requests" className="underline underline-offset-4">the list of requests</a> below.</p>}
    </form>
  );
}

// A prepared list of cards, pasted as JSON. Each card gets its own line in the answer.
export function ListForm() {
  const [said, ask, pending] = useActionState(askForSeveral, null);
  return (
    <form action={ask} className="mt-3 space-y-3">
      <textarea key={said?.text ?? ""} name="list" required rows={8} defaultValue={said?.text ?? ""} aria-label="A JSON list of cards" spellCheck={false} className={`${field} font-mono text-sm`} />
      <button type="submit" disabled={pending} className={main}>{pending ? "Checking…" : "Add the list to the queue"}</button>
      {!pending && said && (
        <ul role="status" className="space-y-1 text-sm">
          {said.answers.map((a, i) => (
            <li key={i} className={a.problems.length > 0 ? "text-danger" : ""}>
              <span className="font-medium">{a.name}</span>: {a.problems.length === 0 ? `queued as request ${a.request}` : `not queued: ${a.problems.join("; ")}`}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
