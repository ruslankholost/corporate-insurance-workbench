// Rules module: the rules the calculators work from, kept as dated data. A rule is a file in the repo
// (rules/<id>.json) with its versions; each version holds its figures, the taxation years it applies to, what
// it is in law, what it takes from the federal Act when it is a rule of a province, and the claim it rests on
// with the words quoted from the saved sources. The loader
// (scripts/load-rules.ts) looks every quote up in the library, files the claim in the base and makes the table
// of versions equal to the files.
// scripts/ imports this file under plain Node, so it keeps to erasable TypeScript and names local files in full.
import { addDays, dayOf, daysIn, isDay, outside } from "./checks.ts";
import { CLAIM_COLUMNS, CLAIM_TYPES, addEvidence, createClaim, quoteIn, worded, type Claim, type ClaimType, type NewEvidence } from "./claims.ts";
import type { Db } from "./db.ts";
import { money } from "./money.ts";
import { lookUp, type Place } from "./scenarios.ts";
import { TOPICS, type Topic } from "./sources.ts";

// The rules there are, each with the figures a calculator takes from it: what a screen calls the figure, and
// whether it is an amount of money. A file gives every figure of its rule and no other.
// A rule is read by taxation years: a version applies to the years that begin within its days. A rule marked
// `read: "day"` is read by the days themselves, as a rate is that the law gives for the days of a year: a year
// that a change of version falls inside takes each version for its own days. A rule marked `read: "death"` is
// read by the day of a death, as a provision is that says which deaths it is for.
export const RULES = {
  "federal-business-limit": {
    title: "Federal business limit",
    figures: { limit: { label: "Business limit", money: true } },
  },
  "federal-passive-income-reduction": {
    title: "Federal reduction of the business limit for passive income",
    figures: {
      divisor: { label: "The amount D is divided by", money: true },
      multiplier: { label: "The multiplier", money: false },
      threshold: { label: "The amount taken off E", money: true },
    },
  },
  "ontario-business-limit": {
    title: "Ontario business limit",
    figures: { limit: { label: "Ontario business limit", money: true } },
  },
  // Who may deduct it and on what income. It has no figure of its own: what it holds is what it takes from the
  // federal Act and what it leaves out.
  "ontario-small-business-deduction": {
    title: "Ontario small business deduction",
    figures: {},
  },
  "ontario-small-business-deduction-rate": {
    title: "Ontario small business deduction rate",
    read: "day",
    figures: { rate: { label: "Rate, per cent", money: false } },
  },
  "ontario-basic-rate": {
    title: "Ontario basic rate of corporate income tax",
    read: "day",
    figures: { rate: { label: "Rate, per cent", money: false } },
  },
  // What the proceeds of life insurance add to the account when a person dies. It has no figure of its own:
  // what it holds is the deaths it is for and the amounts the Act takes off the proceeds, in its claim.
  "federal-cda-life-insurance-proceeds": {
    title: "Capital dividend account: proceeds of life insurance",
    read: "death",
    figures: {},
  },
} as const;
export type RuleId = keyof typeof RULES;
// The figures of a rule, by their names in a file.
export const figuresOf = (rule: RuleId): Record<string, { label: string; money: boolean }> => RULES[rule].figures;
// What the days of a rule's versions are days of: taxation years that begin on them, the days themselves, or deaths.
export type ReadBy = "year" | "day" | "death";
export function readBy(rule: RuleId): ReadBy {
  const about = RULES[rule];
  return "read" in about ? about.read : "year";
}

// What a version is in law. Only an enacted one is ever in effect, and only for its own taxation years.
// The check in supabase/migrations repeats the codes.
export const RULE_STATUSES = { ENACTED: "Enacted", PROPOSED: "Proposed", REPEALED: "Repealed", ABANDONED: "Abandoned" } as const;
export type RuleStatus = keyof typeof RULE_STATUSES;

// A figure is a decimal written out, with two places at most: "500000", "4.5".
export const FIGURE = /^\d{1,12}(\.\d{1,2})?$/;
// A figure as the law prints it: an amount of money with its sign and its commas ("$500,000"), any other number
// as it is written ("5").
const printed = (written: string, isMoney: boolean) => (isMoney ? money(written) : written);
// The figure stands in the words, and is not a part of a longer number there: "$50,000" does not stand in
// "$50,000,000", nor "5" in "$500,000" or in "5.1".
const standsIn = (words: string, figure: string) =>
  new RegExp(`(?<![\\d.,$])${figure.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d|[.,]\\d)`).test(words);

// One version of a rule. `from` and `to` are days (2019-01-01): the version applies to the taxation years that
// begin on or after the first and before the second, or, for a rule read by days or by the day of a death, to
// those days themselves; no second day, no end yet.
export type Version = { rule: RuleId; version: string; status: RuleStatus; from: string; to: string | null; figures: Record<string, string> };
// A place of the library: a source and a passage of it.
export type Pin = { source: string; place: string };
// What a version of a provincial rule does with one amount of the federal Act: takes it, or leaves it out.
// `provision` names the amount as the federal Act numbers it, `how` says in plain words what is done with it,
// `by` is where the province's own Act says so and `at` is where the federal Act has the amount. Both are
// places the version's claim quotes, so each is checked against the library with the claim.
export type FederalAmount<P extends Pin = Pin> = { provision: string; taken: boolean; how: string; by: P; at: P };
// The claim a version rests on, as its file words it, with the places of the library it quotes.
export type Rests = { statement: string; type: ClaimType; topics: Topic[]; asOf: string; passages: Place[] };
export type Written = Version & { federal: FederalAmount[]; claim: Rests };

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
type Raw = Record<string, unknown>;
const isObject = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);
const filled = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const onlyHas = (o: Raw, keys: string[], say: (problem: string) => void) => {
  for (const key of Object.keys(o)) if (!keys.includes(key)) say(`"${key}" is not a part of the form; it has ${keys.join(", ")}`);
};

// The enacted versions of a rule whose taxation years take in the one that begins on a day.
export const inEffect = <V extends Pick<Version, "rule" | "status" | "from" | "to">>(versions: V[], rule: string, day: string): V[] =>
  versions.filter((v) => v.rule === rule && v.status === "ENACTED" && v.from <= day && (v.to === null || day < v.to));

// The one version of a rule for a taxation year that begins on a day, or, for a rule read by days or by the day
// of a death, for the day itself. It refuses when the base has none, and when it has two, which the table rules
// out: a calculation never picks between versions.
export function versionFor<V extends Pick<Version, "rule" | "version" | "status" | "from" | "to">>(versions: V[], rule: RuleId, day: string): V {
  const found = inEffect(versions, rule, day);
  if (found.length === 1) return found[0];
  const title = RULES[rule].title;
  const [what, starts] = ({
    year: [`a taxation year that begins on ${dayOf(day)}`, "with years that begin on"],
    day: [dayOf(day), "on"],
    death: [`a death on ${dayOf(day)}`, "with deaths on"],
  } satisfies Record<ReadBy, string[]>)[readBy(rule)];
  if (found.length > 1) throw new Error(`Two versions of the rule “${title}” are enacted for ${what}: ${found.map((v) => v.version).join(" and ")}`);
  const earliest = versions.filter((v) => v.rule === rule && v.status === "ENACTED").map((v) => v.from).sort()[0];
  throw new Error(`The base has no enacted version of the rule “${title}” for ${what}${earliest && day < earliest ? `; the earliest one on record starts ${starts} ${dayOf(earliest)}` : ""}`);
}

// A rule read by days, over the days from one day to another: each version the days meet, in their order, with
// the days that are its own, from a first day to a last one, both counted. A day no version covers is refused,
// and so is a day two cover.
export function versionsOver<V extends Pick<Version, "rule" | "version" | "status" | "from" | "to">>(versions: V[], rule: RuleId, first: string, last: string): { version: V; first: string; last: string; days: number }[] {
  const met = [];
  for (let day = first; day <= last; ) {
    const version = versionFor(versions, rule, day);
    // The stretch runs to the day before the next day an enacted version begins or ends, so a version that
    // lies over this one is met on its first day and refused there.
    const change = versions.filter((v) => v.rule === rule && v.status === "ENACTED").flatMap((v) => [v.from, v.to ?? ""]).filter((edge) => edge > day).sort()[0];
    const ends = change && change <= last ? addDays(change, -1) : last;
    met.push({ version, first: day, last: ends, days: daysIn(day, ends) });
    day = addDays(ends, 1);
  }
  return met;
}

// Why the enacted versions of one rule do not give exactly one version for every day from the first on: two
// that share a day, or days between two that none covers.
function coverProblems(versions: Pick<Version, "version" | "status" | "from" | "to">[]): string[] {
  const enacted = versions.filter((v) => v.status === "ENACTED" && isDay(v.from) && (v.to === null || isDay(v.to))).sort((a, b) => a.from.localeCompare(b.from));
  return enacted.slice(1).flatMap((next, i) => {
    const before = enacted[i];
    if (before.to === null || next.from < before.to) return [`versions "${before.version}" and "${next.version}" are both enacted for a taxation year that begins on ${next.from}`];
    return next.from > before.to ? [`no enacted version covers the taxation years that begin from ${before.to} up to ${next.from}`] : [];
  });
}

// Accepts what a rule file holds, or refuses it with every problem named.
export function parseRule(raw: unknown): Written[] {
  if (!isObject(raw)) throw new Error("a rule is an object with id and versions");
  const p: string[] = [];
  onlyHas(raw, ["id", "versions"], (problem) => p.push(problem));
  const known = typeof raw.id === "string" && Object.hasOwn(RULES, raw.id);
  if (!known) p.push(raw.id === undefined ? `id is required: one of ${Object.keys(RULES).join(", ")}` : outside("id", raw.id, RULES));
  const rule = raw.id as RuleId;
  const list = Array.isArray(raw.versions) ? raw.versions : [];
  if (list.length === 0) p.push("versions is required: a list with at least one version");

  const versions = list.map((item, i): Written => {
    const v = isObject(item) ? item : {};
    const say = (problem: string) => p.push(`version ${filled(v.id) ? `"${v.id}"` : i + 1}: ${problem}`);
    if (!isObject(item)) say("must be an object with id, status, effective_from, effective_to, figures and claim");
    onlyHas(v, ["id", "status", "effective_from", "effective_to", "figures", "federal", "claim"], say);
    if (!filled(v.id) || !SLUG.test(v.id)) say("id is required: lowercase words joined by hyphens");
    if (typeof v.status !== "string" || !Object.hasOwn(RULE_STATUSES, v.status)) say(outside("status", v.status, RULE_STATUSES));
    if (!isDay(v.effective_from)) say("effective_from is required: the day from which taxation years that begin fall under it, such as 2019-01-01");
    if (v.effective_to !== null && !isDay(v.effective_to)) say("effective_to is required: the day from which taxation years that begin no longer fall under it, or null when it has no end");
    else if (isDay(v.effective_from) && isDay(v.effective_to) && (v.effective_to as string) <= (v.effective_from as string)) say("effective_to must be after effective_from");

    const figures = isObject(v.figures) ? v.figures : {};
    const wanted = Object.keys(known ? figuresOf(rule) : figures);
    if (!isObject(v.figures)) say(`figures is required: ${wanted.join(", ")}`);
    else {
      onlyHas(figures, wanted, say);
      for (const key of wanted) if (typeof figures[key] !== "string" || !FIGURE.test(figures[key])) say(`figures.${key} is required: a number written out as text with two decimal places at most, such as "500000"`);
    }

    const c = isObject(v.claim) ? v.claim : {};
    const about = (problem: string) => say(`claim: ${problem}`);
    if (!isObject(v.claim)) about("is required: the statement the version rests on, with type, topics, as_of and passages");
    onlyHas(c, ["statement", "type", "topics", "as_of", "passages"], about);
    if (!filled(c.statement)) about("statement is required");
    if (typeof c.type !== "string" || !Object.hasOwn(CLAIM_TYPES, c.type)) about(outside("type", c.type, CLAIM_TYPES));
    if (!Array.isArray(c.topics) || c.topics.length === 0 || c.topics.some((t) => typeof t !== "string" || !Object.hasOwn(TOPICS, t))) about(`topics must be a non-empty list from ${Object.keys(TOPICS).join(", ")}`);
    if (!isDay(c.as_of)) about("as_of is required: the day the statement is valid as of, such as 2026-11-14");
    if (!Array.isArray(c.passages)) about("passages is required: where in the saved sources the statement stands, and the words there; [] when nothing is quoted yet");
    const passages = (Array.isArray(c.passages) ? c.passages : []).map((passage, n): Place => {
      const one = isObject(passage) ? passage : {};
      const at = (problem: string) => about(`passage ${n + 1}: ${problem}`);
      onlyHas(one, ["source", "place", "words"], at);
      for (const key of ["source", "place", "words"]) if (!filled(one[key])) at(`${key} is required`);
      return { source: String(one.source ?? "").trim(), place: String(one.place ?? "").trim(), words: String(one.words ?? "").trim() };
    });
    // A figure comes from the words the claim quotes. A claim that quotes nothing yet is let through: its
    // version reads as unverified until it does.
    if (known && passages.length > 0) {
      for (const [key, figure] of Object.entries(figuresOf(rule))) {
        const written = figures[key];
        if (typeof written !== "string" || !FIGURE.test(written) || passages.some((passage) => standsIn(passage.words, printed(written, figure.money)))) continue;
        about(`none of the words it quotes holds figures.${key} as the law prints it, ${printed(written, figure.money)}`);
      }
    }

    // What the version does with amounts of the federal Act. Each place it names is one the claim quotes, so
    // the loader finds it in the library with the claim's words.
    if (v.federal !== undefined && !Array.isArray(v.federal)) say("federal must be a list: the amounts of the federal Act the version takes and those it leaves out");
    const federal = (Array.isArray(v.federal) ? v.federal : []).map((amount, n): FederalAmount => {
      const one = isObject(amount) ? amount : {};
      const at = (problem: string) => say(`federal ${n + 1}: ${problem}`);
      onlyHas(one, ["provision", "taken", "how", "by", "at"], at);
      for (const key of ["provision", "how"]) if (!filled(one[key])) at(`${key} is required`);
      if (typeof one.taken !== "boolean") at("taken is required: true when the version takes the amount, false when it leaves it out");
      const pin = (key: "by" | "at"): Pin => {
        const p = isObject(one[key]) ? (one[key] as Raw) : {};
        const read = { source: String(p.source ?? "").trim(), place: String(p.place ?? "").trim() };
        if (!filled(p.source) || !filled(p.place)) at(`${key} is required: a source and a place in it`);
        else if (!passages.some((quote) => quote.source === read.source && quote.place === read.place)) at(`${key}: the claim quotes nothing at ${read.place} of ${read.source}`);
        return read;
      };
      return { provision: String(one.provision ?? "").trim(), taken: one.taken === true, how: String(one.how ?? "").trim(), by: pin("by"), at: pin("at") };
    });

    return {
      rule, version: String(v.id), status: v.status as RuleStatus, from: v.effective_from as string, to: (v.effective_to ?? null) as string | null,
      figures: Object.fromEntries(wanted.map((key) => [key, String(figures[key])])),
      federal,
      claim: { statement: String(c.statement ?? "").trim(), type: c.type as ClaimType, topics: (Array.isArray(c.topics) ? c.topics : []) as Topic[], asOf: c.as_of as string, passages },
    };
  });

  const ids = versions.map((v) => v.version);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) < i))) p.push(`versions has "${id}" twice`);
  p.push(...coverProblems(versions));
  if (p.length) throw new Error(p.join("; "));
  return versions;
}

// Why the library does not hold what a version's claim quotes; with none, the quotes as evidence for the claim.
async function quoted(db: Db, version: Written): Promise<{ problems: string[]; evidence: NewEvidence[] }> {
  const looked = await lookUp(db, version.claim.passages);
  const problems = version.claim.passages.flatMap((c, i) => {
    const found = looked[i];
    const why =
      found.title === null ? `there is no source "${c.source}" in the library`
      : !found.cut ? `${c.source} has not been cut into passages`
      : found.text === null ? `${c.source} has no place "${c.place}"`
      : quoteIn(found.text, c.words) === null ? `the words "${c.words}" are not at ${c.place} of ${c.source}`
      : null;
    return why ? [`version "${version.version}": ${why}`] : [];
  });
  return { problems, evidence: problems.length ? [] : version.claim.passages.map((c, i) => ({ passageId: looked[i].passageId!, relation: "SUPPORTS", quote: c.words })) };
}

// The claim a version rests on, in the base: the claim that already says these words, with the quotes of the
// file attached to it, or a new one.
async function fileClaim(db: Db, claim: Rests, evidence: NewEvidence[]): Promise<number> {
  const said = (await db.query<{ id: number }>(`select c.id::int as id from claims c where ${worded("c.statement")} = ${worded("$1::text")} order by c.id limit 1`, [claim.statement])).rows[0];
  if (!said) return createClaim(db, { statement: claim.statement, type: claim.type, topics: claim.topics, asOf: claim.asOf }, evidence);
  if (evidence.length > 0) await addEvidence(db, said.id, evidence);
  return said.id;
}

const KEPT = `rule, version, status, to_char(effective_from, 'YYYY-MM-DD') as "from", to_char(effective_to, 'YYYY-MM-DD') as "to", figures, federal`;
type Row = Version & { federal: FederalAmount[]; claimId: number | null };
// Written out with the names of every object in one order: the table keeps them in an order of its own.
const sameAs = (v: Row) => JSON.stringify([v.status, v.from, v.to, v.figures, v.federal, v.claimId], (_, held) => (isObject(held) ? Object.fromEntries(Object.entries(held).sort()) : held));

// Loads rule files into the database. Every file is checked, the form and then each quote against the
// library, before anything is written: one refused file stops the run, and each refused file is named with its
// reasons. Then the table of versions is made equal to the files in one stroke, so a calculation never meets
// half a load: a version whose file no longer has it is removed, and the runs that used it keep what they showed.
// The claims are filed before that, one by one: if the stroke then fails they stay in the base, tied to no
// version, and the next load finds them by their words.
export async function loadRules(db: Db, files: { name: string; raw: unknown }[]) {
  const ready: { version: Written; evidence: NewEvidence[] }[] = [];
  const refused: string[] = [];
  for (const file of files) {
    try {
      const versions = parseRule(file.raw);
      if (file.name !== `${versions[0].rule}.json`) throw new Error(`the file of rule "${versions[0].rule}" is named ${versions[0].rule}.json`);
      const looked = await Promise.all(versions.map((version) => quoted(db, version)));
      const problems = looked.flatMap((l) => l.problems);
      if (problems.length) throw new Error(problems.join("; "));
      ready.push(...versions.map((version, i) => ({ version, evidence: looked[i].evidence })));
    } catch (e) {
      refused.push(`rules/${file.name} refused: ${(e as Error).message}`);
    }
  }
  if (refused.length) throw new Error(refused.join("\n"));

  const rows: Row[] = [];
  for (const { version: { claim, ...version }, evidence } of ready) rows.push({ ...version, claimId: await fileClaim(db, claim, evidence) });
  const before = new Map((await db.query<Row>(`select ${KEPT}, claim_id::int as "claimId" from rule_versions`)).rows.map((v) => [`${v.rule} ${v.version}`, sameAs(v)]));
  await db.query(
    `with files as (
       select * from jsonb_to_recordset($1::jsonb) as f(rule text, version text, status text, "from" date, "to" date, figures jsonb, federal jsonb, "claimId" bigint)
     ), gone as (
       delete from rule_versions r where not exists (select 1 from files f where f.rule = r.rule and f.version = r.version)
     )
     insert into rule_versions (rule, version, status, effective_from, effective_to, figures, federal, claim_id)
     select rule, version, status, "from", "to", figures, federal, "claimId" from files
     on conflict (rule, version) do update set status = excluded.status, effective_from = excluded.effective_from, effective_to = excluded.effective_to,
       figures = excluded.figures, federal = excluded.federal, claim_id = excluded.claim_id, loaded_at = now()
     where (rule_versions.status, rule_versions.effective_from, rule_versions.effective_to, rule_versions.figures, rule_versions.federal, rule_versions.claim_id)
       is distinct from (excluded.status, excluded.effective_from, excluded.effective_to, excluded.figures, excluded.federal, excluded.claim_id)`,
    [JSON.stringify(rows)],
  );
  const named = (v: Version) => `${v.rule} ${v.version}`;
  const loaded = new Set(rows.map(named));
  return {
    read: rows.length,
    created: rows.filter((v) => !before.has(named(v))).map(named),
    changed: rows.filter((v) => before.has(named(v)) && before.get(named(v)) !== sameAs(v)).map(named),
    unchanged: rows.filter((v) => before.get(named(v)) === sameAs(v)).length,
    removed: [...before.keys()].filter((name) => !loaded.has(name)).sort(),
  };
}

// The marks of the claim a version rests on, as they stand now.
export type Resting = Pick<Claim, "id" | "statement" | "sourceBacked" | "readByAdvisor" | "confirmedBy" | "flagged" | "needsReverification">;
// A place as the library holds it now, for a link to its passage: the title of its source, the page of the
// reader it is on, and the place in the document's own terms (31(1)(b)). `unit` is null when the source has no
// such place any more.
export type Pinned = Pin & { title: string | null; unit: string | null; where: string; isPdf: boolean };
// A version as the base holds it, each place it names looked up in the library. `unverified`: the claim it
// rests on is not source-backed now, or the advisor has flagged it for review, or it is gone.
export type Held = Version & { federal: FederalAmount<Pinned>[]; claim: Resting | null; unverified: boolean };

// Every version of every rule, a rule's versions in the order of their years.
export async function listVersions(db: Db): Promise<Held[]> {
  const versions = (await db.query<Row>(`select ${KEPT}, claim_id::int as "claimId" from rule_versions order by rule, effective_from, version`)).rows;
  const pins = versions.flatMap((v) => v.federal.flatMap((amount) => [amount.by, amount.at]));
  const looked = pins.length === 0 ? [] : await lookUp(db, pins.map((pin) => ({ ...pin, words: "" })));
  // By what it names, a source and a place: neither has a space in it.
  const found = new Map(pins.map((pin, i) => [`${pin.source} ${pin.place}`, looked[i]]));
  const pinned = (pin: Pin): Pinned => {
    const { title, unit, where, isPdf } = found.get(`${pin.source} ${pin.place}`)!;
    return { ...pin, title, unit, where, isPdf };
  };
  const ids = versions.flatMap((v) => v.claimId ?? []);
  const claims = ids.length === 0 ? [] : (await db.query<Resting>(
    `select c.id, c.statement, c."sourceBacked", c."readByAdvisor", c."confirmedBy", c.flagged, c."needsReverification"
     from (select ${CLAIM_COLUMNS} from claims c where c.id = any ($1::bigint[])) c`,
    [ids],
  )).rows;
  return versions.map(({ claimId, ...v }) => {
    const claim = claims.find((c) => c.id === claimId) ?? null;
    return { ...v, federal: v.federal.map((amount) => ({ ...amount, by: pinned(amount.by), at: pinned(amount.at) })), claim, unverified: claim === null || !claim.sourceBacked || claim.flagged };
  });
}
