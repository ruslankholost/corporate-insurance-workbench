// Claims module: statements about law, tax, regulation or product mechanics, each tied to the exact words it rests on.
// A claim's "source-backed" mark is never stored. It is read off the saved quotes and the stored passages every
// time a claim is shown, so no path can leave a claim with a mark the texts do not bear out.
import { isDay, outside } from "./checks.ts";
import type { Db } from "./db.ts";
import { carries, outdated, stands, type SpecialistRole } from "./marks.ts";
import { OPENS_AS_PDF, TOPICS, VISIBILITIES, type AuthorityLevel, type Status, type Topic, type Visibility } from "./sources.ts";

// The fixed lists, with the wording the screens show. The checks in supabase/migrations repeat the codes.
export const CLAIM_TYPES = {
  LEGAL: "Legal",
  TAX: "Tax",
  REGULATORY: "Regulatory",
  PRODUCT: "Product",
  CALCULATION: "Calculation",
  ASSUMPTION: "Assumption",
  DESIGN_RECOMMENDATION: "Design recommendation",
} as const;
// What a quoted passage does for a claim.
export const RELATIONS = {
  SUPPORTS: "Supports",
  QUALIFIES: "Qualifies",
  CONTRADICTS: "Contradicts",
  HISTORICAL_CONTEXT: "Historical context",
} as const;
export type ClaimType = keyof typeof CLAIM_TYPES;
export type Relation = keyof typeof RELATIONS;

// The list can be filtered by these: one mark at a time, present or absent.
export const MARK_FILTERS = {
  "source-backed": "Source-backed",
  unverified: "Unverified",
  read: "Read by advisor",
  unread: "Not read by advisor",
  "specialist-confirmed": "Specialist-confirmed",
  flagged: "Flagged for review",
  "needs-reverification": "Needs re-verification",
} as const;
// Each of them as a condition on a claim's columns.
const MARK_CONDITIONS: Record<keyof typeof MARK_FILTERS, string> = {
  "source-backed": `"sourceBacked"`,
  unverified: `not "sourceBacked" and not "needsReverification"`,
  read: `"readByAdvisor"`,
  unread: `not "readByAdvisor"`,
  "specialist-confirmed": `cardinality("confirmedBy") > 0`,
  flagged: `flagged`,
  "needs-reverification": `"needsReverification"`,
};

// Every kind of space counts as one plain space when a quote is compared with a passage: sources print no-break
// and typographic spaces (after a defined term, inside "c. I.8"), and a selection made on screen does not keep them.
// The class names them one by one, so the answer does not depend on the database's locale.
const SPACES = `[\\s\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]+`;
const plainSpaced = (text: string) => `btrim(regexp_replace(${text}, '${SPACES}', ' ', 'g'))`;
// SQL: the words of a statement, for telling whether two statements say the same words. Capitals, spacing and
// a closing full stop do not make a statement another one.
export const worded = (statement: string) => `lower(rtrim(${plainSpaced(statement)}, '. '))`;

// Where a quote stands in a passage's text, for a screen that marks it there: the words before it, the quoted
// words as the passage prints them, and the words after. Null when the quote is not in the text. Spaces are read
// as QUOTE_FOUND below reads them, so a screen marks a quote exactly when the system counts it as found.
export function quoteIn(text: string, quote: string): [string, string, string] | null {
  const words = quote.split(new RegExp(SPACES)).filter(Boolean);
  if (words.length === 0) return null;
  const found = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(SPACES)).exec(text);
  return found ? [text.slice(0, found.index), found[0], text.slice(found.index + found[0].length)] : null;
}

// The SQL below speaks of a claim as c, an evidence link as e, its passage as p, the saved copy as v, the source as s.
const EVIDENCE = `claim_evidence e join passages p on p.id = e.passage_id
  join source_versions v on v.id = e.source_version_id join sources s on s.id = v.source_id`;
// The quote of a link (e) stands in a text, word for word.
const quoteStandsIn = (text: string) => `(${plainSpaced("e.quote")} <> '' and position(${plainSpaced("e.quote")} in ${plainSpaced(text)}) > 0)`;
// It stands in the stored passage it was read in.
export const QUOTE_FOUND = quoteStandsIn("p.text");
// The link carries the source-backed mark: the passage is said to support the claim and the quote stands in it.
// A legal or a tax claim asks for more: the law itself, a court, CRA or a government body. An industry guideline,
// a carrier's or an MGA's article and other commentary lead to the primary source and do not stand in for it.
export const BACKS = `(e.relation = 'SUPPORTS' and ${QUOTE_FOUND}
  and (c.type not in ('LEGAL', 'TAX') or s.authority_level in ('A1_STATUTE', 'A2_CASELAW', 'B1_CRA', 'B2_REGULATOR')))`;
// A claim needs re-verification while a newer copy of a source has left one of its quotes behind (src/lib/versions.ts).
const NEEDS_REVERIFICATION = outdated("c.id");
// While it does, it carries no mark, the system's included, whatever its quotes bear out: the words of one of
// them were read in a text that has moved.
const SOURCE_BACKED = `(not ${NEEDS_REVERIFICATION} and exists (select 1 from ${EVIDENCE} where e.claim_id = c.id and ${BACKS}))`;

// The marks people set, and the advisor's flag, are read off the claim's history (src/lib/marks.ts).
const READ = carries("c.id", "'READ_BY_ADVISOR'");
// SQL: a claim (c) as the screens show it. src/lib/review.ts lists the review queue with it.
export const CLAIM_COLUMNS = `c.id::int as id, c.statement, c.type, c.topics, to_char(c.as_of, 'YYYY-MM-DD') as "asOf", c.visibility,
  c.created_at as "createdAt", c.drafted_by as "draftedBy", c.prompt_version as "promptVersion", ${SOURCE_BACKED} as "sourceBacked", ${READ} as "readByAdvisor",
  array(select distinct m.role from claim_events m where m.claim_id = c.id and m.mark = 'SPECIALIST_CONFIRMED' and ${stands("m")} order by 1) as "confirmedBy",
  ${carries("c.id", "'FLAGGED'")} as flagged, ${NEEDS_REVERIFICATION} as "needsReverification"`;

export type Claim = {
  id: number;
  statement: string;
  type: ClaimType;
  topics: Topic[];
  // The day the statement is valid as of: 2026-11-12.
  asOf: string;
  visibility: Visibility;
  createdAt: Date;
  // The model that drafted the claim and the version of the prompt it was given (src/lib/drafting.ts). Both are
  // null for a claim made by hand.
  draftedBy: string | null;
  promptVersion: string | null;
  // Set by the system and by nothing else: a supporting quote stands in its stored passage.
  sourceBacked: boolean;
  // Set by the advisor, from the screen that shows the claim's passages.
  readByAdvisor: boolean;
  // The specialists who stand behind the claim, by role. Empty when none has confirmed it.
  confirmedBy: SpecialistRole[];
  // The advisor said the passage does not say this; the claim waits in the review queue.
  flagged: boolean;
  // A newer copy of a source changed a passage the claim quotes. Its marks came off, and it waits at the head
  // of the reading queue until that quote is settled.
  needsReverification: boolean;
};

export type Evidence = {
  id: number;
  relation: Relation;
  quote: string;
  quoteSha256: string;
  // The quote stands in the stored passage.
  found: boolean;
  // This link carries the claim's source-backed mark.
  backs: boolean;
  passageId: string;
  // The passage's own words, as stored.
  passageText: string;
  sourceVersionId: string;
  // When the copy the words were read in was saved.
  retrievedAt: Date;
  sourceId: string;
  title: string;
  authorityLevel: AuthorityLevel;
  status: Status;
  contractBound: boolean;
  visibility: Visibility;
  // Where the passage opens in the reader, and where it stands in its document.
  unit: string;
  anchor: string;
  place: string;
  isPdf: boolean;
  notInForce: boolean;
  // A newer copy of the source does not hold the passage as it was: that copy, and when it was saved. Null
  // while the quote stands in the newest copy.
  outdatedBy: string | null;
  outdatedOn: Date | null;
  // The passage that stands in its place in that copy, when one does: its words, and whether the quoted words
  // still stand in them.
  nowPassageId: string | null;
  nowText: string | null;
  standsNow: boolean;
};

export type NewClaim = { statement: string; type: ClaimType; topics: Topic[]; asOf: string };
export type NewEvidence = { passageId: string; relation: Relation; quote: string };

export const LONGEST_STATEMENT = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function refuse(problems: string[]) {
  if (problems.length) throw new Error(problems.join("; "));
}

// What arrives from a form is text; every field is checked before anything is stored.
function claimProblems(c: NewClaim): string[] {
  const p: string[] = [];
  if (typeof c.statement !== "string" || !c.statement.trim()) p.push("a claim needs a statement");
  else if (c.statement.length > LONGEST_STATEMENT) p.push(`a statement is at most ${LONGEST_STATEMENT} characters`);
  if (!Object.hasOwn(CLAIM_TYPES, c.type)) p.push(outside("type", c.type, CLAIM_TYPES));
  if (!Array.isArray(c.topics) || c.topics.length === 0 || c.topics.some((t) => !Object.hasOwn(TOPICS, t))) p.push(`topics must be a non-empty list from ${Object.keys(TOPICS).join(", ")}`);
  if (!isDay(c.asOf)) p.push("the as-of date must be a day such as 2026-11-12");
  return p;
}

async function evidenceProblems(db: Db, evidence: NewEvidence[]): Promise<string[]> {
  const p: string[] = [];
  for (const e of evidence) {
    if (!Object.hasOwn(RELATIONS, e.relation)) p.push(outside("relation", e.relation, RELATIONS));
    if (typeof e.quote !== "string" || !e.quote.trim()) p.push("a quote cannot be empty");
    if (typeof e.passageId !== "string" || !UUID.test(e.passageId)) p.push(`"${e.passageId}" is not a passage`);
  }
  if (p.length) return p;
  const known = await db.query<{ id: string }>(`select id from passages where id = any ($1::uuid[])`, [evidence.map((e) => e.passageId)]);
  const ids = new Set(known.rows.map((r) => r.id));
  return evidence.filter((e) => !ids.has(e.passageId.toLowerCase())).map((e) => `there is no passage ${e.passageId}`);
}

// Stores the links of $1 (a list of passage, relation and quote) for one claim. The copy is the passage's own, and
// the hash is worked out by the database from the very words it stores. The same words of the same passage are
// kept once.
const storeLinks = (claim: string) => `
  insert into claim_evidence (claim_id, source_version_id, passage_id, relation, quote, quote_sha256)
  select ${claim}, p.source_version_id, p.id, q.relation, q.quote, encode(sha256(convert_to(q.quote, 'UTF8')), 'hex')
  from jsonb_to_recordset($1::jsonb) as q("passageId" uuid, relation text, quote text)
  left join passages p on p.id = q."passageId"
  on conflict (claim_id, passage_id, quote_sha256) do nothing`;
const asRows = (evidence: NewEvidence[]) => JSON.stringify(evidence.map((e) => ({ passageId: e.passageId, relation: e.relation, quote: e.quote.trim() })));

// The lines the system itself writes into a claim's history (the people's lines are written in src/lib/marks.ts).
// This one says what the system now finds about the source-backed mark, when that differs from the last word
// there. It is run after every change to a claim's evidence, here and in src/lib/versions.ts. The mark shown on screen never comes from these
// lines: it is worked out from the texts each time.
export const noteBacking = (db: Db, claimId: number) =>
  db.query(
    `insert into claim_events (claim_id, mark, action, who)
     select c.id, 'SOURCE_BACKED', case when ${SOURCE_BACKED} then 'SET' else 'REMOVED' end, 'system'
     from claims c where c.id = $1 and (${SOURCE_BACKED}) <> (${carries("c.id", "'SOURCE_BACKED'")})`,
    [claimId],
  );

// Saves a claim, with the words it rests on when there are any. The claim and its evidence are stored together or not at all.
export async function createClaim(db: Db, claim: NewClaim, evidence: NewEvidence[] = []): Promise<number> {
  refuse([...claimProblems(claim), ...(await evidenceProblems(db, evidence))]);
  const { rows } = await db.query<{ id: number }>(
    `with claim as (
       insert into claims (statement, type, topics, as_of) values ($2, $3, $4, $5::date) returning id
     ), cited as (${storeLinks("(select id from claim)")} returning 1)
     select id::int as id from claim`,
    [asRows(evidence), claim.statement.trim(), claim.type, claim.topics, claim.asOf],
  );
  if (evidence.length > 0) await noteBacking(db, rows[0].id);
  return rows[0].id;
}

// Attaches more quoted words to a claim. The read mark vouches for every passage a claim rests on, so a claim
// the advisor had read loses it when a new passage arrives, in the same stroke, and waits to be read again.
export async function addEvidence(db: Db, claimId: number, evidence: NewEvidence[]): Promise<void> {
  const problems = await evidenceProblems(db, evidence);
  const known = Number.isSafeInteger(claimId) && claimId > 0 && (await db.query(`select 1 from claims where id = $1`, [claimId])).rows.length > 0;
  if (!known) problems.unshift(`There is no claim ${claimId}`);
  refuse(problems);
  await db.query(
    `with stored as (${storeLinks("$2::bigint")} returning 1)
     insert into claim_events (claim_id, mark, action, who, note)
     select c.id, 'READ_BY_ADVISOR', 'REMOVED', 'system', 'A passage was attached after the claim was read.'
     from claims c where c.id = $2::bigint and exists (select 1 from stored) and ${READ}`,
    [asRows(evidence), claimId],
  );
  await noteBacking(db, claimId);
}

// These claims, each with its evidence in the order the evidence was attached. A number the base has no claim
// of is left out.
export async function getClaims(db: Db, ids: number[]): Promise<(Claim & { evidence: Evidence[] })[]> {
  const wanted = [...new Set(ids)].filter(Number.isSafeInteger);
  if (wanted.length === 0) return [];
  const claims = await db.query<Claim>(`select ${CLAIM_COLUMNS} from claims c where c.id = any ($1::bigint[]) order by c.id`, [wanted]);
  const evidence = await db.query<Evidence & { claimId: number }>(
    `select e.claim_id::int as "claimId", e.id::int as id, e.relation, e.quote, e.quote_sha256 as "quoteSha256", ${QUOTE_FOUND} as found, (e.outdated_by is null and ${BACKS}) as backs,
            e.passage_id as "passageId", p.text as "passageText", e.source_version_id as "sourceVersionId", v.retrieved_at as "retrievedAt",
            s.id as "sourceId", s.title, s.authority_level as "authorityLevel", s.status, s.contract_bound as "contractBound", s.visibility,
            p.unit, p.anchor, coalesce(x.place, '') as place, ${OPENS_AS_PDF} as "isPdf", coalesce(x.not_in_force, p.not_in_force) as "notInForce",
            e.outdated_by as "outdatedBy", (select o.retrieved_at from source_versions o where o.id = e.outdated_by) as "outdatedOn",
            e.now_passage_id as "nowPassageId", n.text as "nowText", coalesce(${quoteStandsIn("n.text")}, false) as "standsNow"
     from ${EVIDENCE} join claims c on c.id = e.claim_id left join passage_search x on x.passage_id = e.passage_id
     left join passages n on n.id = e.now_passage_id
     where c.id = any ($1::bigint[]) order by e.id`,
    [wanted],
  );
  return claims.rows.map((claim) => ({ ...claim, evidence: evidence.rows.flatMap(({ claimId, ...e }) => (claimId === claim.id ? [e] : [])) }));
}

// One claim with its evidence. Null when there is no such claim.
export const getClaim = async (db: Db, id: number): Promise<(Claim & { evidence: Evidence[] }) | null> => (await getClaims(db, [id]))[0] ?? null;

// What a claim says, for a line that only has to name it. Null when there is no such claim.
export async function claimStatement(db: Db, id: number): Promise<string | null> {
  return (await db.query<{ statement: string }>(`select statement from claims where id = $1`, [id])).rows[0]?.statement ?? null;
}

// Why a claim has no source-backed mark, in words for the screen. Null when it has the mark.
// The mark itself is decided by BACKS above and by nothing here; this only puts into words which of its
// conditions failed, so the two change together.
export function whyUnverified(claim: Pick<Claim, "sourceBacked" | "needsReverification"> & { evidence: Pick<Evidence, "relation" | "found">[] }): string | null {
  if (claim.sourceBacked) return null;
  if (claim.needsReverification) return "A newer copy of a source changed a passage this claim quotes.";
  if (claim.evidence.length === 0) return "No evidence is attached to this claim.";
  if (!claim.evidence.some((e) => e.found)) return "The saved quote was not found in the stored passage.";
  if (!claim.evidence.some((e) => e.found && e.relation === "SUPPORTS")) return "No quoted passage is marked as supporting this claim.";
  return "A legal or tax claim needs a supporting quote from the law, a court, CRA or a government body. The quotes here come from industry, carrier or other commentary.";
}

// Filter values arrive from the address bar, so they are plain text; a value nothing has matches nothing.
export type ClaimFilter = { type?: string; mark?: string; topic?: string };

// How many claims a page of the list shows.
export const CLAIMS_PER_PAGE = 50;
// How many claims pass the filters, and how many of those carry each mark.
export type ClaimCounts = { total: number; sourceBacked: number; readByAdvisor: number; specialistConfirmed: number; flagged: number; needsReverification: number };

// The claims that pass every given filter, newest first, a page at a time, with the counts over all of them.
// ponytail: the counts work every mark out for every claim on every call. Keep the source-backed mark beside the
// claim when that is felt: it is the costly one, read off the texts.
export async function listClaims(db: Db, filter: ClaimFilter, page = 1): Promise<{ claims: Claim[]; counts: ClaimCounts }> {
  const none = { claims: [], counts: { total: 0, sourceBacked: 0, readByAdvisor: 0, specialistConfirmed: 0, flagged: 0, needsReverification: 0 } };
  if (filter.mark && !Object.hasOwn(MARK_FILTERS, filter.mark)) return none;
  const listed = `(select ${CLAIM_COLUMNS} from claims c) c
    where ($1::text is null or type = $1) and ($2::text is null or $2 = any (topics)) and ${filter.mark ? MARK_CONDITIONS[filter.mark as keyof typeof MARK_FILTERS] : "true"}`;
  const filters = [filter.type || null, filter.topic || null];
  const counts = await db.query<ClaimCounts>(
    `select count(*)::int as total, count(*) filter (where "sourceBacked")::int as "sourceBacked", count(*) filter (where "readByAdvisor")::int as "readByAdvisor",
            count(*) filter (where cardinality("confirmedBy") > 0)::int as "specialistConfirmed", count(*) filter (where flagged)::int as flagged,
            count(*) filter (where "needsReverification")::int as "needsReverification"
     from ${listed}`,
    filters,
  );
  const from = (Number.isSafeInteger(page) && page > 0 ? page - 1 : 0) * CLAIMS_PER_PAGE;
  const { rows } = await db.query<Claim>(`select * from ${listed} order by id desc limit ${CLAIMS_PER_PAGE} offset $3`, [...filters, from]);
  return { claims: rows, counts: counts.rows[0] };
}

export type ClaimsByMark = { total: number } & Record<keyof typeof MARK_FILTERS, number>;

// How many claims there are, and how many the list shows under each value of its mark filter. Each is counted
// with the filter's own condition, so the number on the home screen is the length of the list it opens.
// "offset 0" has every mark worked out once for a claim, however many of the counts read it.
// ponytail: the source-backed mark is still read off the texts for every claim (0.4 s for 2,400 claims), as in
// listClaims above. Keep it beside the claim when the home screen feels slow.
export async function claimsByMark(db: Db): Promise<ClaimsByMark> {
  const counted = Object.entries(MARK_CONDITIONS).map(([mark, holds]) => `count(*) filter (where ${holds})::int as "${mark}"`);
  return (await db.query<ClaimsByMark>(`select count(*)::int as total, ${counted.join(", ")} from (select ${CLAIM_COLUMNS} from claims c offset 0) c`)).rows[0];
}

// A claim as the reader shows it beside a passage it relies on.
export type Citing = Pick<Claim, "id" | "statement" | "sourceBacked" | "readByAdvisor" | "confirmedBy" | "flagged" | "needsReverification"> & { passageId: string; relation: Relation };

// For the passages of a page: every claim that relies on each, oldest first, with what the passage does for it.
export async function claimsCiting(db: Db, passageIds: string[]): Promise<Citing[]> {
  if (passageIds.length === 0) return [];
  const { rows } = await db.query<Citing>(
    `select cited.passage_id as "passageId", cited.relation, c.id, c.statement, c."sourceBacked", c."readByAdvisor", c."confirmedBy", c.flagged, c."needsReverification"
     from (select distinct passage_id, claim_id, relation from claim_evidence where passage_id = any ($1::uuid[])) cited
     join (select ${CLAIM_COLUMNS} from claims c) c on c.id = cited.claim_id
     order by c.id, cited.relation`,
    [passageIds],
  );
  return rows;
}

// Private or eligible for public use. A claim that rests on material held under an MGA or carrier contract stays
// private: the claims table refuses the change itself and says why (see supabase/migrations).
export async function setClaimVisibility(db: Db, id: number, visibility: Visibility): Promise<void> {
  if (!Object.hasOwn(VISIBILITIES, visibility)) throw new Error(outside("visibility", visibility, VISIBILITIES));
  const changed = await db.query(`update claims set visibility = $2 where id = $1 returning id`, [id, visibility]);
  if (changed.rows.length === 0) throw new Error(`There is no claim ${id}`);
}

// Takes one quote off a claim. The claim stays, with whatever mark its other quotes bear out.
export async function removeEvidence(db: Db, claimId: number, evidenceId: number): Promise<void> {
  const removed = await db.query(`delete from claim_evidence where id = $2 and claim_id = $1 returning id`, [claimId, evidenceId]);
  if (removed.rows.length === 0) throw new Error(`Claim ${claimId} has no such quote`);
  await noteBacking(db, claimId);
}

// Quotes anew, from the newer copy, the words of a quote that copy left behind: the same words, doing the same
// for the claim, now read in the passage that took the old one's place. The advisor does this after looking at
// what changed. It is refused when the words do not stand in that passage, or no passage took the place: then
// the new words are quoted in the reader and the old quote is taken off.
export async function requote(db: Db, claimId: number, evidenceId: number): Promise<void> {
  const { rows } = await db.query<{ n: number }>(
    `with gone as (
       delete from claim_evidence e using passages p
       where e.id = $2 and e.claim_id = $1 and p.id = e.now_passage_id and ${QUOTE_FOUND}
       returning e.claim_id, p.source_version_id, p.id as passage_id, e.relation, e.quote, e.quote_sha256
     ), again as (
       insert into claim_evidence (claim_id, source_version_id, passage_id, relation, quote, quote_sha256)
       select claim_id, source_version_id, passage_id, relation, quote, quote_sha256 from gone
       on conflict (claim_id, passage_id, quote_sha256) do nothing returning 1
     )
     select count(*)::int as n from gone`,
    [claimId, evidenceId],
  );
  if (rows[0].n === 0) throw new Error(`Claim ${claimId} has no such quote whose words stand in the newer copy of its source`);
  await noteBacking(db, claimId);
}

// Removes a claim together with its evidence.
export async function deleteClaim(db: Db, id: number): Promise<void> {
  const removed = await db.query(`delete from claims where id = $1 returning id`, [id]);
  if (removed.rows.length === 0) throw new Error(`There is no claim ${id}`);
}
