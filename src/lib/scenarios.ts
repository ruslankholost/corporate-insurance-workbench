// Scenarios module: the library of scenario templates, the checklist behind a kind of case. A template is a file
// in the repo (scenarios/<id>.json) and is loaded into the database on demand (scripts/load-scenarios.ts).
// A point of law or tax is written in one place of a template only, its list of sources, and there it names the
// passage of a saved primary source it rests on and the words in that passage. A red flag, an alternative and a
// forbidden statement refer to those points. The loader looks every one up in the library and stores nothing
// unless all are found.
// scripts/ imports this file under plain Node, so it keeps to erasable TypeScript and names local files in full.
// It takes the list of calculators from src/lib/calculations.ts, which reaches back here through the rules
// (src/lib/rules.ts looks places up with lookUp). Each of the three uses the others only inside its functions,
// so the order they load in does not matter; keep it so.
import { createHash } from "node:crypto";
import { CALCULATORS, type Calculator } from "./calculations.ts";
import { outside } from "./checks.ts";
import { claimsCiting, quoteIn, type Citing } from "./claims.ts";
import type { Db } from "./db.ts";
import { SPECIALIST_ROLES, type SpecialistRole } from "./marks.ts";
import { CUT } from "./passages.ts";
import { AUTHORITY_LEVELS, OPENS_AS_PDF, TOPICS, type AuthorityLevel, type Status, type Topic } from "./sources.ts";
import { LANGUAGES, type Language } from "./words.ts";

// The alternative every template has. The table repeats the rule (supabase/migrations).
export const NO_INSURANCE = "no-insurance";
// What a point of law or tax may rest on: the law itself, a court, CRA or a government body. The same levels
// give a legal or a tax claim its source-backed mark (src/lib/claims.ts).
export const PRIMARY: AuthorityLevel[] = ["A1_STATUTE", "A2_CASELAW", "B1_CRA", "B2_REGULATOR"];

// The pictures a problem can carry on the screen a client sees: the insurance against the price of the shares,
// the questions nobody has answered, an amount cut in two, or none.
export const PICTURES = { bar: "A bar", questions: "A list of open questions", split: "A split", none: "None" } as const;
export type PictureKind = keyof typeof PICTURES;
// The path of the money of an alternative, as ordered steps from one station to another: what happens on the
// day an owner dies or, for money a business does not need, where that money goes. The stations: the insurer,
// the company, the owner who stays, the family of the owner who died, where money that is not insurance would
// have to come from, a lender the company owes, what the company has set aside itself, the investments the
// company holds in its own name, its owners in person, and a holding company.
export const STATIONS = {
  insurer: "The insurer", company: "The company", owner: "The owner who stays", family: "The family of the owner who died", lender: "A loan or savings", bank: "A lender the company owes", reserve: "The reserve of the company",
  investments: "The investments of the company", shareholders: "The owners in person", holding: "A holding company",
} as const;
export type Station = keyof typeof STATIONS;
// What a step moves. Its amount is the figure a case holds for that: the insurance on an owner for the
// insurance money, what the client said is there for the money a business does not need, and nothing yet for
// a price, for what a business loses with its key person, for what it owes or for a premium, which only a
// carrier's illustration gives (src/lib/options.ts).
export const MOVES = {
  insurance: "The insurance money", price: "The price of the shares", "part-of-price": "A part of the price of the shares", shares: "The shares", loss: "What the business loses", debt: "What the company owes",
  surplus: "The money the business does not need", premiums: "The premiums",
} as const;
export type Move = keyof typeof MOVES;
// When an alternative is the plan a case has today, by who holds the policies on its owners.
export const TODAY = { company: "The company holds the policies", owners: "The owners hold them themselves", nobody: "There is no policy on an owner", never: "Who holds the policies never tells" } as const;
export type Holder = keyof typeof TODAY;
// The rows of a comparison a client reads: the same thing said of every alternative. `waits`: how soon the
// money is with whoever it is for, which is the family among partners and the business with a key person.
// For money a business does not need the three read: where the money ends up, what it costs, and how soon it
// can be had back.
export const ROWS = { funds: "Where the money comes from", pays: "Who pays now", waits: "How soon the money is there" } as const;
export type Row = keyof typeof ROWS;
type InBoth<T> = Record<Language, T>;
// The plain layer of a template: what a client reads of it, written by hand in every language of the plain
// layer (src/lib/words.ts). It states no law and no tax: a problem that rests on law points, through the red
// flags it shows on, to the points of the template, and the claims behind those come from the base.
export type Plain = {
  // What is not right, in the client's words. `shows`: the problem is there when one of these red flags was
  // matched or one of these required facts is not known. `order`: where it stands among the problems of a
  // case, the lowest first; two templates that share a problem give it the same id, order and words. `asks`:
  // the required facts it wants answered. `who`: the escalations that say who can answer.
  problems: ({ id: string; order: number; shows: { red_flags: string[]; facts: string[] }; picture: PictureKind; asks: string[]; who: string[]; calculator?: Calculator } & InBoth<{ title: string; text: string }>)[];
  // The question behind every required fact.
  questions: ({ id: string } & InBoth<string>)[];
  // For every escalation: the specialist as a client would call them, and what to ask them.
  escalations: ({ id: string } & InBoth<{ who: string; ask: string }>)[];
  // For every alternative: its plain name, one sentence and its rows of the comparison. `today`: the holder of
  // the policies with whom it is the plan a case has today. `path`: the path of the money. Two templates that
  // share an alternative say it alike.
  alternatives: ({ id: string; today: Holder; path: { from: Station; to: Station; moves: Move }[] } & InBoth<{ name: string; text: string } & Record<Row, string>>)[];
};

// Words of a saved source: the source, the address of the passage in its newest copy, and the words there.
export type Place = { source: string; place: string; words: string };
// A template as its file gives it.
export type Template = {
  id: string;
  title: string;
  topic: Topic;
  // The shape of a case this template is the checklist for.
  trigger: string;
  // What has to be known about such a case. A case is not ready for a recommendation while a critical one is missing.
  required_facts: { id: string; fact: string; critical: boolean }[];
  // What to look out for in the facts. `law` names the points, among the sources below, that make it matter;
  // it is empty for a flag that is a matter of fact and states no law or tax.
  red_flags: { id: string; flag: string; law: string[] }[];
  // The ways to deal with it, "No insurance" always among them. Each says what a comparison shows for it: what it
  // addresses, the cash it needs, the required facts it turns on (by their ids), the roles whose review it needs
  // and whether it waits for a carrier illustration.
  alternatives: { id: string; title: string; how: string; addresses: string; cash: string; facts: string[]; reviews: SpecialistRole[]; illustration: boolean; law: string[] }[];
  // Who the case goes to, and when.
  escalations: { id: string; role: SpecialistRole; when: string }[];
  // What is never said about such a case, each with the points of law it goes against.
  forbidden: { id: string; statement: string; law: string[] }[];
  // The points of law and tax the template rests on, each with its passages.
  sources: { id: string; point: string; passages: Place[] }[];
  // Points the saved sources do not cover yet. They are listed, and nothing rests on them.
  waiting: { point: string; needs: string }[];
  // The calculators that apply to such a case, each with the alternatives (by their ids) whose row of a
  // comparison its result belongs to. A case offers them under the issue (src/lib/case-calculations.ts).
  calculators: { id: Calculator; alternatives: string[] }[];
  // Left out while nobody has written it: an issue of such a template is shown under its English title.
  plain?: Plain;
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
type Raw = Record<string, unknown>;
type Say = (problem: string) => void;
const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const filled = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

// The readers of one field each. A field that is not as it should be is said, and read as empty.
function text(o: Raw, key: string, say: Say): string {
  if (!filled(o[key])) say(`${key} is required`);
  return filled(o[key]) ? o[key].trim() : "";
}
function yesOrNo(o: Raw, key: string, say: Say): boolean {
  if (typeof o[key] !== "boolean") say(`${key} must be true or false`);
  return o[key] === true;
}
// A value from a fixed list is that very text: a list holding it is not it.
const oneOf = (list: object, v: unknown) => typeof v === "string" && Object.hasOwn(list, v);
function role(v: unknown, key: string, say: Say): SpecialistRole {
  if (!oneOf(SPECIALIST_ROLES, v)) say(outside(key, v, SPECIALIST_ROLES));
  return v as SpecialistRole;
}
// The points of law or tax a part rests on, by their ids among the sources. The list is always written out: an
// empty one says the part states no law or tax, so that is said by whoever writes the template and seen by
// whoever reviews it. `needed`: the part cannot go without a point.
function law(o: Raw, say: Say, needed = false): string[] {
  const named = o.law;
  if (!Array.isArray(named) || !named.every(filled)) say("law is required: the ids of the points of law or tax it rests on, among the sources of the template; [] when it states none");
  else if (needed && named.length === 0) say("law is required: the points of law or tax, among the sources of the template, that it goes against");
  else if (new Set(named).size < named.length) say("law names a point twice");
  return Array.isArray(named) ? [...new Set(named.filter(filled))] : [];
}
// The required facts an alternative turns on, by their ids. It names one at least: an alternative that turns on
// nothing of a case is no alternative for one.
function turnsOn(o: Raw, say: Say): string[] {
  const named = o.facts;
  if (!Array.isArray(named) || named.length === 0 || !named.every(filled)) say("facts is required: the ids of the required facts of the template that it turns on, one at least");
  else if (new Set(named).size < named.length) say("facts names a fact twice");
  return Array.isArray(named) ? [...new Set(named.filter(filled))] : [];
}
function onlyHas(o: Raw, keys: string[], say: Say) {
  for (const key of Object.keys(o)) if (!keys.includes(key)) say(`"${key}" is not a part of the form; it has ${keys.join(", ")}`);
}

// One part of a template: a list that cannot be empty, of items that each have an id of their own.
function part<T extends { id: string }>(p: string[], t: Raw, name: string, keys: string[], read: (item: Raw, say: Say) => Omit<T, "id">): T[] {
  const list = t[name];
  if (!Array.isArray(list) || list.length === 0) {
    p.push(`${name} is required: a list with at least one item`);
    return [];
  }
  const items = list.map((item, i) => {
    const say: Say = (problem) => p.push(`${name} ${isObject(item) && filled(item.id) ? `"${item.id}"` : `item ${i + 1}`}: ${problem}`);
    if (!isObject(item)) {
      say(`must be an object with ${keys.join(", ")}`);
      return null;
    }
    onlyHas(item, ["id", ...keys], say);
    if (!filled(item.id) || !SLUG.test(item.id)) say("id is required: lowercase words joined by hyphens");
    return { id: String(item.id), ...read(item, say) } as T;
  });
  const ids = items.flatMap((item) => item?.id ?? []);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) < i))) p.push(`${name} has "${id}" twice`);
  return items.flatMap((item) => item ?? []);
}

// Ids of a part of the template, named by a part of the plain layer: a list, each id once.
function ids(o: Raw, key: string, say: Say): string[] {
  const named = o[key];
  if (!Array.isArray(named) || !named.every(filled)) say(`${key} must be a list of ids`);
  else if (new Set(named).size < named.length) say(`${key} names an id twice`);
  return Array.isArray(named) ? [...new Set(named.filter(filled))] : [];
}
// Something said in every language of the plain layer, each read by `read`.
function inBoth<T>(o: Raw, say: Say, read: (said: Raw, key: string, say: Say) => T): InBoth<T> {
  return Object.fromEntries(LANGUAGES.map((lang) => [lang, read(o, lang, say)])) as InBoth<T>;
}
// Several texts in one language: the title and the text of a problem, the name of a specialist and what to ask.
const texts = <K extends string>(...keys: K[]) => (o: Raw, lang: string, say: Say): Record<K, string> => {
  const said = o[lang];
  if (!isObject(said)) say(`${lang} is required: an object with ${keys.join(" and ")}`);
  const at: Say = (problem) => say(`${lang}: ${problem}`);
  if (isObject(said)) onlyHas(said, keys, at);
  return Object.fromEntries(keys.map((key) => [key, isObject(said) ? text(said, key, at) : ""])) as Record<K, string>;
};

// The path of the money of an alternative: steps there are, each between two stations there are.
function path(o: Raw, say: Say): Plain["alternatives"][number]["path"] {
  const steps = Array.isArray(o.path) ? o.path : [];
  if (steps.length === 0) say("path is required: the steps of the money, each with from, to and moves");
  return steps.map((step, i) => {
    const at: Say = (problem) => say(`path step ${i + 1}: ${problem}`);
    const one = isObject(step) ? step : {};
    onlyHas(one, ["from", "to", "moves"], at);
    for (const end of ["from", "to"]) if (!oneOf(STATIONS, one[end])) at(outside(end, one[end], STATIONS));
    if (oneOf(STATIONS, one.from) && one.from === one.to) at("a step goes from one station to another");
    if (!oneOf(MOVES, one.moves)) at(outside("moves", one.moves, MOVES));
    return { from: one.from as Station, to: one.to as Station, moves: one.moves as Move };
  });
}

// The plain layer of a template, checked against the template it belongs to: it is whole or it is refused.
// Every required fact has its question, every escalation its plain name and every alternative its plain words
// and its path, in every language; a problem names only what the template has; and every red flag is shown by
// a problem, so that nothing a review matches is left without words.
function plainLayer(p: string[], raw: unknown, t: Template): Plain | undefined {
  if (!isObject(raw)) {
    p.push("plain must be an object with problems, questions, escalations and alternatives");
    return undefined;
  }
  onlyHas(raw, ["problems", "questions", "escalations", "alternatives"], (problem) => p.push(`plain: ${problem}`));
  const has = (part: { id: string }[]) => new Set(part.map((item) => item.id));
  const [facts, flags, rules, calculators, compared] = [has(t.required_facts), has(t.red_flags), has(t.escalations), has(t.calculators), has(t.alternatives)];
  const plain: Plain = {
    problems: part(p, raw, "problems", ["order", "shows", "picture", "asks", "who", "calculator", ...LANGUAGES], (o, say) => {
      if (!Number.isSafeInteger(o.order) || (o.order as number) < 1) say("order is required: a whole number above zero");
      const shows = isObject(o.shows) ? o.shows : {};
      const on = { red_flags: ids(shows, "red_flags", say), facts: ids(shows, "facts", say) };
      if (on.red_flags.length + on.facts.length === 0) say("shows is required: the red flags (red_flags) or the required facts (facts) of the template that bring the problem up, one at least");
      if (!oneOf(PICTURES, o.picture)) say(outside("picture", o.picture, PICTURES));
      const [asks, who] = [ids(o, "asks", say), ids(o, "who", say)];
      if (who.length === 0) say("who is required: the escalations of the template that say who can answer, one at least");
      if (o.picture === "questions" && asks.length === 0) say(`asks is required for the picture "questions": the required facts the list is made of`);
      const names = (what: string, named: string[], among: Set<string>, kind: string) => {
        for (const id of named) if (!among.has(id)) say(`${what} names the ${kind} "${id}", which the template does not have`);
      };
      names("shows", on.red_flags, flags, "red flag");
      names("shows", on.facts, facts, "required fact");
      names("asks", asks, facts, "required fact");
      names("who", who, rules, "escalation");
      if (o.calculator !== undefined && !(filled(o.calculator) && calculators.has(o.calculator))) say(`calculator ${JSON.stringify(o.calculator)} is not among the calculators of the template`);
      return { order: Number(o.order), shows: on, picture: o.picture as PictureKind, asks, who, ...(o.calculator !== undefined && { calculator: o.calculator as Calculator }), ...inBoth(o, say, texts("title", "text")) };
    }),
    questions: part(p, raw, "questions", [...LANGUAGES], (o, say) => inBoth(o, say, text)),
    escalations: part(p, raw, "escalations", [...LANGUAGES], (o, say) => inBoth(o, say, texts("who", "ask"))),
    alternatives: part(p, raw, "alternatives", ["today", "path", ...LANGUAGES], (o, say) => {
      if (!oneOf(TODAY, o.today)) say(outside("today", o.today, TODAY));
      // No insurance is the plan of today when nobody holds a policy, and nothing else is.
      else if (o.id === NO_INSURANCE && o.today !== "nobody") say(`today must be "nobody": no insurance is the plan of today when there is no policy`);
      else if (o.id !== NO_INSURANCE && o.today === "nobody") say(`today must not be "nobody": with no policy the plan of today is no insurance`);
      const steps = path(o, say);
      if (o.id === NO_INSURANCE && steps.some((step) => step.moves === "insurance")) say("path moves insurance money: with no insurance there is none");
      return { today: o.today as Holder, path: steps, ...inBoth(o, say, texts("name", "text", ...(Object.keys(ROWS) as Row[]))) };
    }),
  };
  // One holder of the policies makes one alternative the plan of today.
  const plans = new Map<Holder, string>();
  for (const a of plain.alternatives.filter((a) => a.today !== "never")) {
    if (plans.has(a.today)) p.push(`alternatives "${a.id}": today is "${a.today}", as it is for "${plans.get(a.today)}": one holder of the policies makes one alternative the plan of today`);
    else plans.set(a.today, a.id);
  }
  // Each required fact, each escalation and each alternative once, and nothing the template does not have.
  for (const [name, among, kind] of [["questions", facts, "required fact"], ["escalations", rules, "escalation"], ["alternatives", compared, "alternative"]] as const) {
    const said = has(plain[name]);
    for (const id of said) if (!among.has(id)) p.push(`${name} "${id}": the template has no such ${kind}`);
    for (const id of among) if (!said.has(id)) p.push(`${name} has none for "${id}": every ${kind} of the template is said in plain words`);
  }
  const shown = new Set(plain.problems.flatMap((problem) => problem.shows.red_flags));
  for (const id of flags) if (!shown.has(id)) p.push(`the red flag "${id}" is shown by no problem of the plain layer`);
  return plain;
}

// Accepts what a template file holds, or refuses it with every problem named. What comes back has its parts in
// one fixed order, so the same template always gives the same hash, however its file is laid out.
export function parseTemplate(raw: unknown): Template {
  if (!isObject(raw)) throw new Error("a template is an object with id, title, topic, trigger, required_facts, red_flags, alternatives, escalations, forbidden and sources");
  const p: string[] = [];
  const top: Say = (problem) => p.push(problem);
  onlyHas(raw, ["id", "title", "topic", "trigger", "required_facts", "red_flags", "alternatives", "escalations", "forbidden", "sources", "waiting", "calculators", "plain"], top);
  if (!filled(raw.id) || !SLUG.test(raw.id)) p.push("id is required: lowercase words joined by hyphens");
  const title = text(raw, "title", top);
  if (raw.topic === undefined) p.push(`topic is required: one of ${Object.keys(TOPICS).join(", ")}`);
  else if (!oneOf(TOPICS, raw.topic)) p.push(outside("topic", raw.topic, TOPICS));
  const trigger = text(raw, "trigger", top);

  const template: Template = {
    id: String(raw.id),
    title,
    topic: raw.topic as Topic,
    trigger,
    required_facts: part(p, raw, "required_facts", ["fact", "critical"], (o, say) => ({ fact: text(o, "fact", say), critical: yesOrNo(o, "critical", say) })),
    red_flags: part(p, raw, "red_flags", ["flag", "law"], (o, say) => ({ flag: text(o, "flag", say), law: law(o, say) })),
    alternatives: part(p, raw, "alternatives", ["title", "how", "addresses", "cash", "facts", "reviews", "illustration", "law"], (o, say) => {
      if (!Array.isArray(o.reviews)) say("reviews is required: the roles whose review it needs, [] when it needs none");
      const reviews = Array.isArray(o.reviews) ? o.reviews.map((r) => role(r, "reviews", say)) : [];
      const illustration = yesOrNo(o, "illustration", say);
      if (o.id === NO_INSURANCE && illustration) say("illustration must be false: no insurance waits for no carrier illustration");
      return { title: text(o, "title", say), how: text(o, "how", say), addresses: text(o, "addresses", say), cash: text(o, "cash", say), facts: turnsOn(o, say), reviews, illustration, law: law(o, say) };
    }),
    escalations: part(p, raw, "escalations", ["role", "when"], (o, say) => ({ role: role(o.role, "role", say), when: text(o, "when", say) })),
    forbidden: part(p, raw, "forbidden", ["statement", "law"], (o, say) => ({ statement: text(o, "statement", say), law: law(o, say, true) })),
    sources: part(p, raw, "sources", ["point", "passages"], (o, say) => {
      const passages = Array.isArray(o.passages) ? o.passages : [];
      if (passages.length === 0) say("passages is required: where in a saved primary source the point stands, and the words there");
      return {
        point: text(o, "point", say),
        passages: passages.map((passage, i) => {
          const at: Say = (problem) => say(`passage ${i + 1}: ${problem}`);
          const one = isObject(passage) ? passage : {};
          onlyHas(one, ["source", "place", "words"], at);
          return { source: text(one, "source", at), place: text(one, "place", at), words: text(one, "words", at) };
        }),
      };
    }),
    waiting: [],
    calculators: [],
  };
  // A template that names no calculator leaves the list out or empty.
  if (raw.calculators !== undefined && !Array.isArray(raw.calculators)) p.push("calculators must be a list of the calculators that apply, each with the alternatives it belongs to");
  else if (Array.isArray(raw.calculators) && raw.calculators.length > 0) {
    template.calculators = part(p, raw, "calculators", ["alternatives"], (o, say) => {
      if (!oneOf(CALCULATORS, o.id)) say(outside("id", o.id, CALCULATORS));
      const named = o.alternatives;
      if (!Array.isArray(named) || named.length === 0 || !named.every(filled)) say("alternatives is required: the ids of the alternatives of the template it belongs to, one at least");
      else if (new Set(named).size < named.length) say("alternatives names an alternative twice");
      return { alternatives: Array.isArray(named) ? [...new Set(named.filter(filled))] : [] };
    });
  }
  if (raw.waiting !== undefined && !Array.isArray(raw.waiting)) p.push("waiting must be a list of points that wait for a source");
  else template.waiting = ((raw.waiting ?? []) as unknown[]).map((item, i) => {
    const say: Say = (problem) => p.push(`waiting item ${i + 1}: ${problem}`);
    const one = isObject(item) ? item : {};
    onlyHas(one, ["point", "needs"], say);
    return { point: text(one, "point", say), needs: text(one, "needs", say) };
  });

  if (template.required_facts.length > 0 && !template.required_facts.some((f) => f.critical)) p.push("required_facts must mark at least one fact as critical");
  if (template.alternatives.length > 0 && !template.alternatives.some((a) => a.id === NO_INSURANCE)) p.push(`alternatives must include "${NO_INSURANCE}": No insurance is an alternative of every template`);
  const asked = new Set(template.required_facts.map((f) => f.id));
  for (const a of template.alternatives) {
    for (const id of a.facts) if (!asked.has(id)) p.push(`alternatives "${a.id}": facts names "${id}", which is not among the required facts of the template`);
  }
  const compared = new Set(template.alternatives.map((a) => a.id));
  for (const c of template.calculators) {
    for (const id of c.alternatives) if (!compared.has(id)) p.push(`calculators "${c.id}": alternatives names "${id}", which is not among the alternatives of the template`);
  }
  const points = new Set(template.sources.map((s) => s.id));
  for (const name of ["red_flags", "alternatives", "forbidden"] as const) {
    for (const item of template[name]) {
      for (const id of item.law) if (!points.has(id)) p.push(`${name} "${item.id}": law names "${id}", which is not among the sources of the template`);
    }
  }
  // The plain layer comes last, so that a template without one is kept, and hashed, as it was before.
  if (raw.plain !== undefined) template.plain = plainLayer(p, raw.plain, template);
  if (p.length) throw new Error(p.join("; "));
  return template;
}

// What the library holds at a place a template names: nothing of the source, or the source with no such passage,
// or the passage. `cut`: the source has a copy that has been cut into passages.
export type Looked = {
  title: string | null; authorityLevel: AuthorityLevel | null; status: Status | null; cut: boolean;
  passageId: string | null; unit: string | null; text: string | null; where: string; isPdf: boolean; notInForce: boolean;
};

// Looks places up in the newest cut copy of each source, in the order given.
export async function lookUp(db: Db, places: Place[]): Promise<Looked[]> {
  const { rows } = await db.query<Looked>(
    `select s.title, s.authority_level as "authorityLevel", s.status, c.id is not null as cut, p.id as "passageId", p.unit, p.text,
            coalesce(x.place, '') as "where", coalesce(c.pdf, false) as "isPdf", coalesce(x.not_in_force, p.not_in_force, false) as "notInForce"
     from jsonb_to_recordset($1::jsonb) as q(n int, source text, place text)
     left join sources s on s.id = q.source
     left join lateral (select v.id, ${OPENS_AS_PDF} as pdf from source_versions v where v.source_id = s.id and ${CUT("v.id")}
                        order by v.retrieved_at desc limit 1) c on true
     left join passages p on p.source_version_id = c.id and p.anchor = q.place
     left join passage_search x on x.passage_id = p.id
     order by q.n`,
    [JSON.stringify(places.map((place, n) => ({ n, source: place.source, place: place.place })))],
  );
  return rows;
}

// Why the library does not bear a template out, point by point. An empty list means every place and every
// word was found.
async function libraryProblems(db: Db, template: Template): Promise<string[]> {
  const cited = template.sources.flatMap((s) => s.passages.map((passage) => ({ point: s.id, ...passage })));
  const looked = await lookUp(db, cited);
  return cited.flatMap((c, i) => {
    const found = looked[i];
    const why =
      found.authorityLevel === null ? `there is no source "${c.source}" in the library`
      : !PRIMARY.includes(found.authorityLevel) ? `${c.source} is ${AUTHORITY_LEVELS[found.authorityLevel]}, not a primary source: a point of law or tax rests on the law, a court, CRA or a government body`
      : !found.cut ? `${c.source} has not been cut into passages`
      : found.text === null ? `${c.source} has no place "${c.place}"`
      : quoteIn(found.text, c.words) === null ? `the words "${c.words}" are not at ${c.place} of ${c.source}`
      : null;
    return why ? [`sources "${c.point}": ${why}`] : [];
  });
}

// Loads template files into the database. Every file is checked, the form and then each point against the
// library, before anything is written: one refused file stops the run, and each refused file is named with its
// reasons. A template that has not changed keeps its row as it is. A template whose file is gone is left in
// place and named.
export async function loadTemplates(db: Db, files: { name: string; raw: unknown }[]) {
  const templates: Template[] = [];
  const refused: string[] = [];
  for (const file of files) {
    try {
      const template = parseTemplate(file.raw);
      if (file.name !== `${template.id}.json`) throw new Error(`the file of template "${template.id}" is named ${template.id}.json`);
      const problems = await libraryProblems(db, template);
      if (problems.length) throw new Error(problems.join("; "));
      templates.push(template);
    } catch (e) {
      refused.push(`scenarios/${file.name} refused: ${(e as Error).message}`);
    }
  }
  if (refused.length) throw new Error(refused.join("\n"));

  const rows = templates.map((t) => ({ id: t.id, topic: t.topic, body: t, sha256: createHash("sha256").update(JSON.stringify(t)).digest("hex") }));
  const before = new Map((await db.query<{ id: string; sha256: string }>(`select id, sha256 from scenario_templates`)).rows.map((r) => [r.id, r.sha256]));
  // One statement, so the templates of a run are stored together or not at all.
  await db.query(
    `insert into scenario_templates (id, topic, body, sha256)
     select id, topic, body, sha256 from jsonb_to_recordset($1::jsonb) as t(id text, topic text, body jsonb, sha256 text)
     on conflict (id) do update set topic = excluded.topic, body = excluded.body, sha256 = excluded.sha256, loaded_at = now()
     where scenario_templates.sha256 <> excluded.sha256`,
    [JSON.stringify(rows)],
  );
  const loaded = new Set(rows.map((r) => r.id));
  return {
    read: rows.length,
    created: rows.filter((r) => !before.has(r.id)).map((r) => r.id),
    changed: rows.filter((r) => before.has(r.id) && before.get(r.id) !== r.sha256).map((r) => r.id),
    unchanged: rows.filter((r) => before.get(r.id) === r.sha256).length,
    notInRepo: [...before.keys()].filter((id) => !loaded.has(id)).sort(),
  };
}

// The plain layers of the library as it stands, by template: each with the red flags of its template, which a
// problem names its law by. A template nobody has written a layer for is not among them.
export async function plainLayers(db: Db): Promise<Map<string, Pick<Template, "red_flags" | "plain">>> {
  const { rows } = await db.query<{ id: string; red_flags: Template["red_flags"]; plain: Plain }>(`select id, body->'red_flags' as red_flags, body->'plain' as plain from scenario_templates where body->'plain' is not null`);
  return new Map(rows.map(({ id, ...layered }) => [id, layered]));
}

// A line of the library's list: a template, and how much it holds.
export type Listed = Pick<Template, "id" | "title" | "topic" | "trigger"> & { facts: number; critical: number; redFlags: number; alternatives: number; forbidden: number };

export async function listTemplates(db: Db): Promise<Listed[]> {
  const { rows } = await db.query<Listed>(
    `select id, body->>'title' as title, topic, body->>'trigger' as trigger, jsonb_array_length(body->'required_facts') as facts,
            (select count(*)::int from jsonb_array_elements(body->'required_facts') f where (f->>'critical')::boolean) as critical,
            jsonb_array_length(body->'red_flags') as "redFlags", jsonb_array_length(body->'alternatives') as alternatives,
            jsonb_array_length(body->'forbidden') as forbidden
     from scenario_templates order by id`,
  );
  return rows;
}

// A passage a point rests on, as the library holds it now. `found`: the words stand at the place in the newest
// copy of the source. It is worked out each time the template is opened, as a claim's source-backed mark is, so
// a template never points at words that a newer copy no longer holds. `where` is the place in the document's
// own terms. `unit` is null when the source has no such place any more, and `title` when the library has no
// such source.
export type Cited = Place & {
  found: boolean;
  title: string | null; authorityLevel: AuthorityLevel | null; status: Status | null;
  unit: string | null; where: string; isPdf: boolean; notInForce: boolean;
  // The claims of the base that rest on this passage, with their marks.
  claims: Citing[];
};
export type Opened = Omit<Template, "sources"> & { loadedAt: Date; sources: { id: string; point: string; passages: Cited[] }[] };

// One template with every part, its passages looked up in the library as it stands. Null when there is no such template.
export async function getTemplate(db: Db, id: string): Promise<Opened | null> {
  const row = (await db.query<{ body: Template; loadedAt: Date }>(`select body, loaded_at as "loadedAt" from scenario_templates where id = $1`, [id])).rows[0];
  if (!row) return null;
  const looked = await lookUp(db, row.body.sources.flatMap((s) => s.passages));
  const citing = await claimsCiting(db, looked.flatMap((l) => l.passageId ?? []));
  let n = 0;
  const sources = row.body.sources.map((s) => ({
    ...s,
    passages: s.passages.map((passage): Cited => {
      const { text, passageId, cut: _, ...held } = looked[n++];
      return { ...passage, ...held, found: text !== null && quoteIn(text, passage.words) !== null, claims: citing.filter((c) => c.passageId === passageId) };
    }),
  }));
  // A template loaded before templates named calculators has no such list.
  return { ...row.body, calculators: row.body.calculators ?? [], sources, loadedAt: row.loadedAt };
}
