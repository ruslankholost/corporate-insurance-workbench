// Copies module: the advisor copies a case, changes a fact in the copy and sees what the change does. A copy is
// a case of its own. It carries everyone in the original, its structure and its facts, each as a row of its
// own, so nothing done to the copy reaches the original. What was made of the original is not copied: its
// analyses, its calculation runs, the reviews recorded for it, what was taken out of its comparisons and its
// recommendations. They speak of the original; the copy is analysed, run and reviewed on its own.
// Copying asks no model: every text a copy carries was checked when it was saved in the original.
// Once the copy is analysed, the two cases are set side by side (differenceOf): what they hold that differs, and
// what differs in what their newest analyses, their comparisons and their runs make of them. That reads what
// the memo of each case reads (src/lib/memo.ts), and asks no model either.
import type { Analysis } from "./analysis.ts";
import { CALCULATORS, outcome } from "./calculations.ts";
import { FACT_STATES, LONGEST_TITLE, ROLES, figureNamed, isId, noCase, standingOf, type FactState, type Named } from "./cases.ts";
import type { Db } from "./db.ts";
import { SPECIALIST_ROLES } from "./marks.ts";
import { memoOf, type Memo } from "./memo.ts";
import { TOPICS } from "./sources.ts";
import { partsOf } from "./structure.ts";

// What a copy carries of a case, table by table, in the order the rows are written. `same`: the columns copied
// as they are. `names`: the columns that name a row of another table of the case; the copy names its own row
// there. A table added to a case, or a column added to one of these, is carried only once it is listed here
// (test/copies.test.ts holds this list against the tables of the database).
export const CARRIED: { table: string; same: string[]; names?: Record<string, string> }[] = [
  { table: "case_parties", same: ["role", "ordinal"] },
  { table: "case_facts", same: ["text", "state", "origin", "gives"] },
  { table: "case_share_classes", same: ["name"], names: { corporation_id: "case_parties" } },
  { table: "case_holdings", same: ["percent"], names: { class_id: "case_share_classes", holder_id: "case_parties" } },
  { table: "case_trust_beneficiaries", same: [], names: { trust_id: "case_parties", beneficiary_id: "case_parties" } },
  { table: "case_policies", same: ["ordinal", "type", "face_amount", "cash_value", "acb", "statement_date", "note"], names: { insured_id: "case_parties", owner_id: "case_parties", payor_id: "case_parties", beneficiary_id: "case_parties" } },
  { table: "case_loans", same: ["amount", "note"], names: { lender_id: "case_parties", borrower_id: "case_parties", collateral_policy_id: "case_policies" } },
  { table: "case_agreements", same: ["kind", "in_place", "updated_year", "funding", "note"] },
  { table: "case_agreement_parties", same: [], names: { agreement_id: "case_agreements", party_id: "case_parties" } },
  // The answers of the interview the case was entered by: the copy is asked about from where the original stands.
  { table: "case_answers", same: ["question", "answer"] },
];
// The tables whose rows other rows of a case name.
const NAMED = new Set(CARRIED.flatMap((t) => Object.values(t.names ?? {})));

// The statement that copies case $1 under the title $2 and writes $3 as the first line of the history of the
// copy. It is one statement, so a copy is made whole or not at all, and from the case as it stood at one moment.
// Each table is written in the order of its rows in the original, so the facts of the copy stand in the same
// order. A row that names a row of another table is written with the number that row has in the copy
// (now_<table>). There a row of the copy is paired with the row of the original that says the same in every
// column; of several rows that say the same, the first with the first. Rows that say the same are one as good
// as another, so the pairing does not depend on the order in which the database numbers the new rows.
// The copy is about what the original is about. It is in work, and it is a case of the advisor's own: a copy of
// an example is not an example.
const COPYING = `with made as (insert into cases (title, copied_from, topic) select $2, c.id, c.topic from cases c where c.id = $1 returning id),
     noted as (insert into case_events (case_id, what) select id, $3 from made returning 1),
${CARRIED.map(({ table, same, names = {} }) => {
  const columns = [...same, ...Object.keys(names)];
  // What a row of the original says, as the copy writes it: a row it names, by the number that row has in the copy.
  const written = [...same.map((column) => `w.${column}`), ...Object.entries(names).map(([column, named]) => `(select n.now from now_${named} n where n.was = w.${column})`)];
  // The parties to an agreement have no number of their own; they are told apart by what they name.
  const order = table === "case_agreement_parties" ? Object.keys(names).map((column) => `w.${column}`).join(", ") : "w.id";
  const nth = `row_number() over (partition by ${columns.join(", ")} order by id) as nth`;
  return `     put_${table} as (insert into ${table} (case_id, ${columns.join(", ")}) select made.id, ${written.join(", ")} from ${table} w, made where w.case_id = $1 order by ${order} returning *)${!NAMED.has(table) ? "" : `,
     now_${table} as (select w.id as was, p.id as now
                      from (select *, ${nth} from ${table} where case_id = $1) w
                      join (select *, ${nth} from put_${table}) p
                        on p.nth = w.nth and (${columns.map((column) => `p.${column}`).join(", ")}) is not distinct from (${written.join(", ")}))`}`;
}).join(",\n")}
select id::int as id from made`;

// Copies a case and gives the number of the copy. The copy is titled after the original, and the first line of
// its history names the original.
export async function copyCase(db: Db, caseId: number): Promise<number> {
  const original = isId(caseId) ? (await db.query<{ title: string }>(`select title from cases where id = $1`, [caseId])).rows[0] : undefined;
  if (!original) throw noCase(caseId);
  const title = `Copy of ${original.title}`;
  const what = `Case started as a copy of case ${caseId}, “${original.title}”, with everyone in it, its structure and its facts. Its analyses, its calculation runs, its reviews and its recommendations stay with the original`;
  // A title too long to say so is kept as it is: the case itself says what it was copied from.
  const { rows } = await db.query<{ id: number }>(COPYING, [caseId, title.length > LONGEST_TITLE ? original.title : title, what]);
  if (!rows[0]) throw noCase(caseId);
  return rows[0].id;
}

// One thing two cases are set side by side on, in lines a screen shows. `original`, `copy`: the lines only that
// case has of it; null when the case has no such thing. `both`: the lines the two cases share. A case that has
// the thing with no line of its own and none shared has it with nothing more to say.
export type Differing = { what: string; original: string[] | null; copy: string[] | null; both: string[] };
// A case in a difference, with its newest analysis: null when it has not been analysed.
export type Side = Named & { analysis: Pick<Analysis, "id" | "madeAt" | "outOfDate"> | null };
// A copy set beside its original. Every list holds only what differs between the two.
// `held`: who is in each case and the parts of its structure, as each stands; a part is told by what it is (a
// policy by its number, type, amount and life insured) and its lines are what else is known of it. `facts`: the
// facts, each told by its words: a fact reworded is one fact gone and another come.
// `made`: what the newest analysis of each case, its comparisons and its runs make of it; null until both cases
// are analysed. `critical`: the critical facts either case does not have as known. `escalations`: the rules
// that send a case to a specialist, with the facts the review waits on. `alternatives`: what each comparison
// compares or has taken out, and the cells of what both compare. `calculations`: the newest run of each
// calculator the issues name. The reviews recorded and the recommendations are not set side by side: a copy
// starts with none.
export type Difference = {
  original: Side; copy: Side;
  held: Differing[]; facts: Differing[];
  made: { issues: Differing[]; critical: Differing[]; escalations: Differing[]; alternatives: Differing[]; calculations: Differing[] } | null;
};

// What a case has of one kind: each thing with its lines, in the order of the case.
type Has = [what: string, lines: string[]][];

// What differs between two cases in the things of one kind: those of the original in its order, then those only
// the copy has. A thing a case has twice in the same words is counted, so that two are not taken for one.
function differing(original: Has, copy: Has): Differing[] {
  const counted = (has: Has) => new Map(has.map(([what, lines], i) => {
    const earlier = has.slice(0, i).filter(([same]) => same === what).length;
    return [earlier > 0 ? `${what} (${earlier + 1})` : what, lines];
  }));
  const [a, b] = [counted(original), counted(copy)];
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((what): Differing[] => {
    const [was, now] = [a.get(what) ?? null, b.get(what) ?? null];
    if (was === null || now === null) return [{ what, original: was, copy: now, both: [] }];
    const [onlyWas, onlyNow] = [was.filter((line) => !now.includes(line)), now.filter((line) => !was.includes(line))];
    return onlyWas.length + onlyNow.length === 0 ? [] : [{ what, original: onlyWas, copy: onlyNow, both: was.filter((line) => now.includes(line)) }];
  });
}

const sure = (r: { fact: string; state: FactState }) => `${r.fact} · ${FACT_STATES[r.state]}`;
// What a case has of each kind, read from its memo. The words name everyone by label, so two cases that hold
// the same read the same, whatever numbers their rows carry.
const HAS = {
  held: (m: Memo): Has => [
    ...[...m.theCase.people, ...m.theCase.corporations, ...m.theCase.trusts].map((p): Has[number] => [`${p.label} · ${ROLES[p.role]}`, []]),
    ...partsOf(m.structure).map(([, part]): Has[number] => [part.words[0], part.words.slice(1)]),
  ],
  facts: (m: Memo): Has => m.theCase.facts.map((f) => [f.text, [standingOf(f), ...(f.gives ? [`Gives the calculators ${figureNamed(f.gives)}`] : [])]]),
  issues: (m: Memo): Has => (m.analysis?.issues ?? []).map((i) => [i.title, i.redFlags.map((f) => `Red flag: ${f.flag}`)]),
  // A fact two issues ask for in the same words is one fact.
  critical: (m: Memo): Has => [...new Map((m.analysis?.issues ?? []).flatMap((i) => i.required.filter((r) => r.critical).map((r) => [r.fact, [FACT_STATES[r.state]]])))],
  escalations: (m: Memo): Has => m.sent.flatMap((to) => to.why.map((w): Has[number] => [`${SPECIALIST_ROLES[to.role]}: ${w.when}`, w.waitsOn.map((f) => `Waits on: ${sure(f)}`)])),
  // The cells of an alternative are set side by side only where the other case compares it too: an alternative
  // one case alone compares is one line, not one for each cell.
  alternatives: (m: Memo, other: Memo): Has => {
    const compares = new Set(other.comparisons.flatMap((c) => c.alternatives.map((alt) => `${c.topic} ${alt.id}`)));
    return m.comparisons.flatMap((c): Has => [
      ...c.alternatives.flatMap((alt): Has => {
        const name = `${TOPICS[c.topic]} · ${alt.title}`;
        return [[name, ["Compared"]], ...(!compares.has(`${c.topic} ${alt.id}`) ? [] : [
          [`${name} · How it works`, [alt.how]], [`${name} · What it addresses`, [alt.addresses]], [`${name} · Cash it needs`, [alt.cash]],
          [`${name} · Still to know`, alt.toKnow.map(sure)],
          [`${name} · Carrier illustration`, [alt.illustration ? "Needed" : "Not needed"]],
          [`${name} · Reviews it needs`, alt.reviews.map((r) => SPECIALIST_ROLES[r.role])],
        ] satisfies Has)];
      }),
      ...c.out.map((alt): Has[number] => [`${TOPICS[c.topic]} · ${alt.title}`, ["Taken out of the comparison"]]),
    ]);
  },
  calculations: (m: Memo): Has => m.calculations.map((w) => [`${CALCULATORS[w.calculator].title}${w.subject ? ` · ${w.subject.label}` : ""}`, [
    ...(w.run ? [outcome(w.run), ...(w.run.current ? [] : ["Run on an earlier state of the case"])] : ["Not run"]),
    ...(w.lacking.length > 0 ? [`The case does not give: ${w.lacking.join(" ")}`] : []),
  ]]),
};

// A copy set beside the case it was copied from. Null when there is no such case, when it is no copy, and when
// its original has been deleted.
export async function differenceOf(db: Db, caseId: number): Promise<Difference | null> {
  const copy = await memoOf(db, caseId);
  const original = copy?.theCase.copiedFrom ? await memoOf(db, copy.theCase.copiedFrom.id) : null;
  if (!copy || !original) return null;
  const side = (m: Memo): Side => ({ id: m.theCase.id, title: m.theCase.title, analysis: m.analysis && { id: m.analysis.id, madeAt: m.analysis.madeAt, outOfDate: m.analysis.outOfDate } });
  const between = (has: (m: Memo, other: Memo) => Has) => differing(has(original, copy), has(copy, original));
  // A critical fact both cases have as known, or that one has as known and the other is not asked for, is open
  // in neither.
  const open = (lines: string[] | null) => lines !== null && lines[0] !== FACT_STATES.KNOWN;
  return {
    original: side(original), copy: side(copy),
    held: between(HAS.held), facts: between(HAS.facts),
    made: !original.analysis || !copy.analysis ? null : {
      issues: between(HAS.issues),
      critical: between(HAS.critical).filter((d) => open(d.original) || open(d.copy)),
      escalations: between(HAS.escalations),
      alternatives: between(HAS.alternatives),
      calculations: between(HAS.calculations),
    },
  };
}
