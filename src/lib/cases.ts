// Cases module: the advisor's working notes on a business, kept de-identified. A case has a working title, the
// people, corporations and trusts in it, and facts in plain words. Nobody in it has a name: a party is a role
// and a number, and the label ("Shareholder A", "OpCo") is made from the two here. No function of this module
// takes a name, and no column stores one. How the parties hold the business is in src/lib/structure.ts. The free text of a case (its title, its facts) passes the check
// for identifying data before it is stored (src/lib/identifying.ts). Every change writes a line in the history
// of the case in the same statement as the change, so the two are stored together or not at all.
import { isDay, outside } from "./checks.ts";
import type { Db } from "./db.ts";
import type { Gateway } from "./gateway.ts";
import { IdentifyingData, identifyingIn } from "./identifying.ts";
import { decimal, hundredths, money } from "./money.ts";

// Who can be in a case, with the wording the screens use. The checks in supabase/migrations repeat the codes.
export const PEOPLE = { SHAREHOLDER: "Shareholder", KEY_PERSON: "Key person", SPOUSE: "Spouse", CHILD: "Child", OTHER_PERSON: "Other person" } as const;
// A lender is a corporation from outside the business, such as a bank.
export const CORPORATIONS = { OPCO: "Operating company", HOLDCO: "Holding company", OTHER_CORPORATION: "Other corporation", LENDER: "Outside lender" } as const;
export const TRUSTS = { TRUST: "Trust" } as const;
export const ROLES = { ...PEOPLE, ...CORPORATIONS, ...TRUSTS } as const;
export type Role = keyof typeof ROLES;
// What the label of each role opens with.
const STEMS: Record<Role, string> = { ...PEOPLE, OTHER_PERSON: "Person", OPCO: "OpCo", HOLDCO: "HoldCo", OTHER_CORPORATION: "OtherCo", LENDER: "Lender", ...TRUSTS };
// A case holds this many of one role: a person's number shows as a letter.
const MOST_OF_A_ROLE = 26;

// The label of a party: its role and its number among those of that role in the case. A person carries a
// letter (Shareholder A, Shareholder B). The first corporation or trust of a role carries none (OpCo, Trust),
// the next ones a number (OpCo 2, Trust 2).
export function labelOf(role: Role, ordinal: number): string {
  if (Object.hasOwn(PEOPLE, role)) return `${STEMS[role]} ${String.fromCharCode(64 + ordinal)}`;
  return ordinal === 1 ? STEMS[role] : `${STEMS[role]} ${ordinal}`;
}

// The label of a policy: its number in the case.
export const policyLabel = (ordinal: number) => `Policy ${ordinal}`;

// Any label the app can give, with or without a possessive: the one thing in a case that reads like a name
// and is none.
const stems = (roles: object) => Object.keys(roles).map((role) => STEMS[role as Role]).join("|");
const LABEL = new RegExp(`^(?:(?:${stems(PEOPLE)}) [A-Z]|(?:${stems({ ...CORPORATIONS, ...TRUSTS })})(?: \\d+)?|Policy \\d+)(?:['’]s)?$`);

// In place of the models, where a text is checked before it is stored: the words are the app's own. The
// interview writes such words (src/lib/interview.ts): fixed sentences and a title made from the topic and the
// day. Nobody typed them, so there is nothing to check and no model is asked.
export const OWN_WORDS: unique symbol = Symbol("the app’s own words");
// Who reads a text before it is stored: the models, or nobody when the words are the app's own.
export type Reader = Gateway | typeof OWN_WORDS;

// The one gate every free text of a case passes before it is stored. It throws IdentifyingData when the text
// holds what reads as identifying data, and another error when the check could not be made; either way the
// caller stores nothing. A model now and then takes a label of the app for a name; that is no hit.
export async function refuseIdentifying(models: Reader, text: string): Promise<void> {
  if (models === OWN_WORDS) return;
  const hits = (await identifyingIn(models, text)).filter((hit) => !LABEL.test(hit.words));
  if (hits.length > 0) throw new IdentifyingData(hits);
}

// How sure a fact is, and where it comes from.
export const FACT_STATES = { KNOWN: "Known", UNKNOWN: "Unknown", ASSUMED: "Assumed" } as const;
export const FACT_ORIGINS = { CLIENT_SAID: "Client said", DOCUMENT_SEEN: "Document seen", ADVISOR_ASSUMPTION: "Advisor’s assumption" } as const;
export type FactState = keyof typeof FACT_STATES;
export type FactOrigin = keyof typeof FACT_ORIGINS;

// The figures a fact may give the calculators that are run in a case (src/lib/case-calculations.ts): a day or
// an amount that stands in the words of the fact. The fact says which figure it gives; the figure itself is read
// from its words each time and stored nowhere else. One fact of a case gives a figure. The check in
// supabase/migrations repeats the codes.
export const FIGURES = {
  TAXATION_YEAR_END: { label: "Last day of the taxation year", is: "DAY" },
  DEATH: { label: "Day of death the case is worked out for", is: "DAY" },
  INVESTMENT_INCOME: { label: "Adjusted aggregate investment income of the corporation", is: "AMOUNT" },
  ASSOCIATED_INVESTMENT_INCOME: { label: "Adjusted aggregate investment income of the associated corporations, in total", is: "AMOUNT" },
  BUSINESS_LIMIT: { label: "Business limit before the reduction, as assigned to the corporation", is: "AMOUNT" },
} as const;
export type Figure = keyof typeof FIGURES;
// A figure by its name inside a sentence: "the last day of the taxation year".
export const figureNamed = (figure: Figure) => `the ${FIGURES[figure].label[0].toLowerCase()}${FIGURES[figure].label.slice(1)}`;

// What a case is about: the four situations a case is started from. A case started before these existed has
// none. The words here are the back office's; the plain layer has its own in both languages (src/lib/words.ts).
export const TOPICS = { PARTNERS: "Business partners", KEY_PERSON: "A key person", SURPLUS: "Money left in the company", ESTATE: "After an owner’s death" } as const;
export type Topic = keyof typeof TOPICS;
// How a review ended, as the history of the case says it.
export const OUTCOMES = { IN_WORK: "In work", WENT_ON: "Went on", CLOSED: "Closed without a sale" } as const;
export type Outcome = keyof typeof OUTCOMES;

export const LONGEST_TITLE = 120;
export const LONGEST_FACT = 1000;

export type Party = { id: number; role: Role; label: string };
// A fact that is not known yet has no origin. `gives`: the figure it gives the calculators; left out, none.
export type NewFact = { text: string; state: FactState; origin: FactOrigin | null; gives?: Figure | null };
export type Fact = Required<NewFact> & { id: number };
export type CaseEvent = { id: number; at: Date; what: string };
// A case by its number and its title.
export type Named = { id: number; title: string };
// `copiedFrom`: the case this one was copied from (src/lib/copies.ts); null for a case that is no copy, and for
// a copy whose original has been deleted. `copies`: the cases copied from this one, in the order they were made.
// `example`: an example or a reference case, not a case of the advisor's own.
export type Case = Named & { createdAt: Date; topic: Topic | null; outcome: Outcome; example: boolean; copiedFrom: Named | null; copies: Named[]; people: Party[]; corporations: Party[]; trusts: Party[]; facts: Fact[]; history: CaseEvent[] };

// The state and the origin of a fact on one line: "Known · Client said", "Unknown".
export const standingOf = (fact: Pick<NewFact, "state" | "origin">) => [FACT_STATES[fact.state], fact.origin && FACT_ORIGINS[fact.origin]].filter(Boolean).join(" · ");
// The same for the history of a case, with the figure the fact gives the calculators.
const standingAndFigure = (fact: Pick<NewFact, "state" | "origin" | "gives">) => `${standingOf(fact)}${fact.gives ? `; gives the calculators ${figureNamed(fact.gives)}` : ""}`;

// A day as a fact writes it for a calculator, and an amount: a dollar sign, then digits, with commas between
// the thousands or none, and cents after a point.
const DAY = /(?<![\d-])\d{4}-\d{2}-\d{2}(?![\d-])/g;
const AMOUNT = /\$\s?\d(?:[\d,]*\d)?(?:\.\d+)?(?!\d)/g;
// What the app does not read as an amount in Canadian dollars written out in full, by what stands right after
// the digits or right before the dollar sign: more digits (the rest of the amount, or another thing), a word
// that cuts it short (a calculator would read it a thousand times too small), or another currency.
const NOT_IN_FULL = /^\s*(?:\d|thousand|million|billion|mil\b|mm\b|[kmb]\b|mln|bn|usd\b)/i;
// Capitals only: "told us $80,000" is no amount in US dollars.
const US_AFTER = /^\s*(?:US\b|U\.S\.)/;
const US_BEFORE = /(?:US|U\.S\.)\s?$/;
// The figures of one kind that stand in a text, each as a calculator takes it: a day as 2026-12-31, an amount
// as a decimal written out ("120500.50"). An amount the app cannot read to the cent is null.
function figuresIn(text: string, is: "DAY" | "AMOUNT"): { words: string; value: string | null }[] {
  if (is === "DAY") return [...text.matchAll(DAY)].map(([words]) => ({ words, value: words })).filter((day) => isDay(day.value));
  return [...text.matchAll(AMOUNT)].map((found) => {
    const [before, after] = [text.slice(0, found.index), text.slice(found.index + found[0].length)];
    const inFull = !NOT_IN_FULL.test(after) && !US_AFTER.test(after) && !US_BEFORE.test(before);
    const read = inFull ? hundredths(found[0]) : null;
    return { words: found[0], value: read === null ? null : decimal(read) };
  });
}
// The figure a fact gives the calculators, read from its words; null for a fact that gives none.
export function figureOf(fact: Pick<NewFact, "text" | "gives">): string | null {
  if (!fact.gives) return null;
  const found = figuresIn(fact.text, FIGURES[fact.gives].is);
  return found.length === 1 ? found[0].value : null;
}

// A title as it is stored, or the reason it cannot be.
function titled(title: unknown): string {
  const named = typeof title === "string" ? title.trim() : "";
  if (!named) throw new Error("A case needs a working title");
  if (named.length > LONGEST_TITLE) throw new Error(`A title runs to ${LONGEST_TITLE} characters at most`);
  return named;
}

// A fact as it is stored, or the reason it cannot be.
function factOf(fact: NewFact): Required<NewFact> {
  const text = typeof fact.text === "string" ? fact.text.trim() : "";
  if (!text) throw new Error("A fact cannot be empty");
  if (text.length > LONGEST_FACT) throw new Error(`A fact runs to ${LONGEST_FACT} characters at most; split it in two`);
  if (!Object.hasOwn(FACT_STATES, fact.state)) throw new Error(outside("state", fact.state, FACT_STATES));
  const gives = fact.gives || null;
  if (gives !== null) {
    if (!Object.hasOwn(FIGURES, gives)) throw new Error(outside("gives", gives, FIGURES));
    if (fact.state === "UNKNOWN") throw new Error("A fact that is not known gives the calculators nothing: say what is known or assumed, or let it give nothing");
    // The calculators read the figure from the words, so the words hold it once and in full.
    const { is } = FIGURES[gives];
    const found = figuresIn(text, is);
    const one = is === "DAY" ? "one day, written as 2025-12-31" : "one amount in dollars, written with a dollar sign, such as $120,000";
    if (found.some((f) => f.value === null)) throw new Error(`A fact that gives the calculators ${figureNamed(gives)} states ${one}: write the amount out in full, such as $1,200,000, in Canadian dollars`);
    if (found.length !== 1) throw new Error(`A fact that gives the calculators ${figureNamed(gives)} states ${one}; this one states ${found.length === 0 ? "none" : `${found.length} (${found.map((f) => (is === "DAY" ? f.value : money(f.value!))).join(" and ")}): keep one in it`}`);
  }
  // What is not known comes from nowhere: whatever origin was sent with it is dropped.
  if (fact.state === "UNKNOWN") return { text, state: "UNKNOWN", origin: null, gives };
  if (!fact.origin || !Object.hasOwn(FACT_ORIGINS, fact.origin)) throw new Error(outside("origin", fact.origin, FACT_ORIGINS));
  if (fact.state === "KNOWN" && fact.origin === "ADVISOR_ASSUMPTION") throw new Error("A fact that rests on your own assumption is assumed, not known");
  return { text, state: fact.state, origin: fact.origin, gives };
}

// One fact of a case gives a figure: refuses a fact that gives one another fact of the case already gives.
async function refuseSecondToGive(db: Db, caseId: number, gives: Figure | null, but?: number): Promise<void> {
  if (gives === null || !isId(caseId)) return;
  const other = (await db.query<{ text: string }>(`select text from case_facts where case_id = $1 and gives = $2 and id is distinct from $3`, [caseId, gives, but ?? null])).rows[0];
  if (other) throw new Error(`The case already has a fact that gives the calculators ${figureNamed(gives)}. Change that fact, or say that it gives nothing: “${other.text}”`);
}

export const isId = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;
export const noCase = (id: unknown) => new Error(`There is no case ${id}`);
// The database refuses to remove what something else still refers to. This is that refusal.
export const stillReferredTo = (e: unknown) => (e as { code?: string }).code === "23503";
// Somebody of a case was not removed: a part of its structure still refers to them.
export class PartOfTheStructure extends Error {}

// Makes one change to a case and writes its line in the history, both or neither. The statement speaks of the
// case as $1 and takes its own values from $3 on; the line is written when the statement touched a row. Gives
// the id of that row, or null when there was none to touch. What else the change brings with it is written
// after it, as further parts of the same statement that read the row from "changed".
export async function change(db: Db, caseId: number, what: string, statement: string, values: unknown[], also = ""): Promise<number | null> {
  if (!isId(caseId)) return null;
  const { rows } = await db.query<{ id: number }>(
    `with changed as (${statement} returning id),
          noted as (insert into case_events (case_id, what) select $1::bigint, $2::text from changed returning 1)${also}
     select id::int as id from changed`,
    [caseId, what, ...values],
  );
  return rows[0]?.id ?? null;
}

// Starts a case under a working title. The title is free text, so it is checked first. What the case is about
// and whether it is an example are said here and cannot be changed afterwards.
export async function createCase(db: Db, models: Reader, title: string, as: { topic?: Topic; example?: boolean } = {}): Promise<number> {
  const named = titled(title);
  if (as.topic !== undefined && !Object.hasOwn(TOPICS, as.topic)) throw new Error(outside("topic", as.topic, TOPICS));
  await refuseIdentifying(models, named);
  const { rows } = await db.query<{ id: number }>(
    `with made as (insert into cases (title, topic, example) values ($1, $3, $4) returning id),
          noted as (insert into case_events (case_id, what) select id, $2::text from made returning 1)
     select id::int as id from made`,
    [named, `Case started as “${named}”`, as.topic ?? null, as.example === true],
  );
  return rows[0].id;
}

// Says how the review of a case ended, or that it is in work again. The same outcome a second time changes
// nothing and writes nothing.
export async function setOutcome(db: Db, id: number, outcome: Outcome): Promise<void> {
  if (!Object.hasOwn(OUTCOMES, outcome)) throw new Error(outside("outcome", outcome, OUTCOMES));
  const before = isId(id) ? (await db.query<{ outcome: Outcome }>(`select outcome from cases where id = $1`, [id])).rows[0] : undefined;
  if (!before) throw noCase(id);
  if (before.outcome === outcome) return;
  // The outcome is changed as it was read: the line in the history says what it was.
  const changed = await change(db, id, `Outcome changed from “${OUTCOMES[before.outcome]}” to “${OUTCOMES[outcome]}”`, `update cases set outcome = $3, outcome_at = now() where id = $1 and outcome = $4`, [outcome, before.outcome]);
  if (changed !== null) return;
  // Somebody else set an outcome in the meantime. When it is this one (the same button tapped twice), all is
  // as asked for.
  const now = (await db.query<{ outcome: Outcome }>(`select outcome from cases where id = $1`, [id])).rows[0];
  if (now?.outcome !== outcome) throw new Error("The outcome was changed elsewhere in the meantime; open the case again");
}

export async function renameCase(db: Db, models: Gateway, id: number, title: string): Promise<void> {
  const named = titled(title);
  const before = isId(id) ? (await db.query<{ title: string }>(`select title from cases where id = $1`, [id])).rows[0] : undefined;
  if (!before) throw noCase(id);
  if (before.title === named) return;
  await refuseIdentifying(models, named);
  // The title is changed as it was read: the line in the history says what it was.
  const changed = await change(db, id, `Title changed from “${before.title}” to “${named}”`, `update cases set title = $3 where id = $1 and title = $4`, [named, before.title]);
  if (changed === null) throw new Error("The title was changed elsewhere in the meantime; open the case again");
}

// Removes a case with everyone in it, its facts and its history.
export async function deleteCase(db: Db, id: number): Promise<void> {
  const removed = isId(id) ? (await db.query(`delete from cases where id = $1 returning id`, [id])).rows : [];
  if (removed.length === 0) throw noCase(id);
}

// Adds a person, a corporation or a trust to a case. Only the role is chosen: the label is the first of that role's
// labels the case does not use.
export async function addParty(db: Db, caseId: number, role: Role): Promise<Party> {
  if (!Object.hasOwn(ROLES, role)) throw new Error(outside("role", role, ROLES));
  const taken = isId(caseId) ? (await db.query<{ ordinal: number }>(`select ordinal from case_parties where case_id = $1 and role = $2`, [caseId, role])).rows.map((r) => r.ordinal) : [];
  let ordinal = 1;
  while (taken.includes(ordinal)) ordinal++;
  if (ordinal > MOST_OF_A_ROLE) throw new Error(`A case holds ${MOST_OF_A_ROLE} of a role at most`);
  const label = labelOf(role, ordinal);
  const id = await change(db, caseId, `${label} added`, `insert into case_parties (case_id, role, ordinal) select c.id, $3, $4 from cases c where c.id = $1`, [role, ordinal]);
  if (id === null) throw noCase(caseId);
  return { id, role, label };
}

export async function removeParty(db: Db, caseId: number, partyId: number): Promise<void> {
  const party = isId(caseId) && isId(partyId) ? (await db.query<{ role: Role; ordinal: number }>(`select role, ordinal from case_parties where id = $2 and case_id = $1`, [caseId, partyId])).rows[0] : undefined;
  if (!party) throw new Error(`Case ${caseId} has nobody of that number`);
  const label = labelOf(party.role, party.ordinal);
  await change(db, caseId, `${label} removed`, `delete from case_parties where id = $3 and case_id = $1`, [partyId]).catch((e) => {
    throw stillReferredTo(e) ? new PartOfTheStructure(`${label} is part of the structure of the case; remove what refers to ${label} first`) : e;
  });
}

// Adds a fact to a case. Its words are checked for identifying data first.
export async function addFact(db: Db, models: Reader, caseId: number, fact: NewFact): Promise<number> {
  const now = factOf(fact);
  await refuseSecondToGive(db, caseId, now.gives);
  await refuseIdentifying(models, now.text);
  const id = await change(db, caseId, `Fact added: “${now.text}” (${standingAndFigure(now)})`,
    `insert into case_facts (case_id, text, state, origin, gives) select c.id, $3, $4, $5, $6 from cases c where c.id = $1`, [now.text, now.state, now.origin, now.gives]);
  if (id === null) throw noCase(caseId);
  return id;
}

const FACT = `id::int as id, text, state, origin, gives`;
const factNamed = async (db: Db, caseId: number, factId: number) => {
  const fact = isId(caseId) && isId(factId) ? (await db.query<Fact>(`select ${FACT} from case_facts where id = $2 and case_id = $1`, [caseId, factId])).rows[0] : undefined;
  if (!fact) throw new Error(`Case ${caseId} has no such fact`);
  return fact;
};

// Changes the words of a fact, its state, its origin or the figure it gives the calculators. New words are
// checked as the words of a new fact are; words that stay were checked when they were saved.
export async function changeFact(db: Db, models: Gateway, caseId: number, factId: number, fact: NewFact): Promise<void> {
  const now = factOf(fact);
  const before = await factNamed(db, caseId, factId);
  const reworded = before.text !== now.text;
  if (!reworded && before.state === now.state && before.origin === now.origin && before.gives === now.gives) return;
  await refuseSecondToGive(db, caseId, now.gives, factId);
  if (reworded) await refuseIdentifying(models, now.text);
  const what = reworded
    ? `Fact changed: “${before.text}” (${standingAndFigure(before)}) became “${now.text}” (${standingAndFigure(now)})`
    : `Fact “${now.text}” changed from ${standingAndFigure(before)} to ${standingAndFigure(now)}`;
  // The fact is changed as it was read: the line in the history says what it was.
  const changed = await change(db, caseId, what,
    `update case_facts set text = $4, state = $5, origin = $6, gives = $7
     where id = $3 and case_id = $1 and text = $8 and state = $9 and origin is not distinct from $10 and gives is not distinct from $11`,
    [factId, now.text, now.state, now.origin, now.gives, before.text, before.state, before.origin, before.gives]);
  if (changed === null) throw new Error("The fact was changed elsewhere in the meantime; open the case again");
}

export async function removeFact(db: Db, caseId: number, factId: number): Promise<void> {
  const fact = await factNamed(db, caseId, factId);
  await change(db, caseId, `Fact removed: “${fact.text}” (${standingAndFigure(fact)})`, `delete from case_facts where id = $3 and case_id = $1`, [factId]);
}

// Everyone in a case with their labels, in the order the app names roles and by number within a role.
export async function partiesOf(db: Db, caseId: number): Promise<Party[]> {
  const { rows } = await db.query<{ id: number; role: Role; ordinal: number }>(`select id::int as id, role, ordinal from case_parties where case_id = $1`, [caseId]);
  const order = Object.keys(ROLES);
  return rows
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || a.ordinal - b.ordinal)
    .map((p) => ({ id: p.id, role: p.role, label: labelOf(p.role, p.ordinal) }));
}

// One case with everyone in it, its facts in the order they were added and its history, newest first. Null when
// there is no such case.
export async function getCase(db: Db, id: number): Promise<Case | null> {
  if (!isId(id)) return null;
  const [found, parties, facts, history] = await Promise.all([
    db.query<Pick<Case, "id" | "title" | "createdAt" | "topic" | "outcome" | "example" | "copiedFrom" | "copies">>(
      `select c.id::int as id, c.title, c.created_at as "createdAt", c.topic, c.outcome, c.example,
              (select jsonb_build_object('id', o.id, 'title', o.title) from cases o where o.id = c.copied_from) as "copiedFrom",
              coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'title', k.title) order by k.id) from cases k where k.copied_from = c.id), '[]') as copies
       from cases c where c.id = $1`, [id]),
    partiesOf(db, id),
    db.query<Fact>(`select ${FACT} from case_facts where case_id = $1 order by id`, [id]),
    db.query<CaseEvent>(`select id::int as id, at, what from case_events where case_id = $1 order by id desc`, [id]),
  ]);
  if (!found.rows[0]) return null;
  const of = (roles: object) => parties.filter((p) => Object.hasOwn(roles, p.role));
  return { ...found.rows[0], people: of(PEOPLE), corporations: of(CORPORATIONS), trusts: of(TRUSTS), facts: facts.rows, history: history.rows };
}
