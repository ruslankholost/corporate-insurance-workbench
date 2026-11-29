// Sources module: the fixed lists, the card a collected source arrives with, and the library operations.
// scripts/ imports this file under plain Node (22.18 or newer, which runs TypeScript as it is),
// so it keeps to erasable TypeScript and type-only local imports.
import { createHash } from "node:crypto";
import { outside } from "./checks.ts";
import type { Db } from "./db.ts";

// The fixed lists, with the wording the screens show. The checks in supabase/migrations repeat the codes.
export const AUTHORITY_LEVELS = {
  A1_STATUTE: "Statute or regulation",
  A2_CASELAW: "Case law",
  B1_CRA: "CRA guidance",
  B2_REGULATOR: "Government or regulator guidance",
  C1_INDUSTRY: "Industry guideline",
  C2_CARRIER: "Carrier material",
  D1_MGA: "MGA material",
  D2_SECONDARY: "Secondary commentary",
} as const;
export const STATUSES = {
  CURRENT: "Current",
  PROPOSED: "Proposed",
  ARCHIVED: "Archived",
  REPEALED: "Repealed",
  SUPERSEDED: "Superseded",
  UNKNOWN: "Status not stated",
} as const;
export const TOPICS = {
  "buy-sell": "Buy-sell",
  "key-person": "Key person",
  "corporate-surplus": "Corporate surplus",
  "estate-liquidity": "Estate liquidity",
  "general-tax": "General tax",
  "insurance-law": "Insurance law",
  "licensing-conduct": "Licensing and conduct",
  "privacy-marketing": "Privacy and marketing",
} as const;
export const VISIBILITIES = { PRIVATE: "Private", PUBLIC_ELIGIBLE: "Eligible for public use" } as const;

export type AuthorityLevel = keyof typeof AUTHORITY_LEVELS;
export type Status = keyof typeof STATUSES;
export type Topic = keyof typeof TOPICS;
export type Visibility = keyof typeof VISIBILITIES;

// How a saved copy is known as a PDF, whatever format its card names: by how its file opens. For use inside SQL.
export const OPENS_AS_PDF = `encode(substring(bytes from 1 for 5), 'escape') = '%PDF-'`;

// The card a collected source arrives with: sources/meta/<id>.json.
export type Card = {
  id: string;
  url: string;
  title: string;
  publisher: string;
  publisher_group: string;
  authority_level: AuthorityLevel;
  status: Status;
  jurisdiction: string[];
  topics: Topic[];
  currency_note: string;
  covers: string;
  contract_bound?: boolean;
  // Phrases the real document has to contain: what tells it from a block page when it is fetched.
  must_contain?: string[];
  final_url: string;
  content_type: string;
  last_modified: string | null;
  retrieved_via?: string;
  sha256: string;
  retrieved_at: string;
  file: string;
};

const filled = (v: unknown) => typeof v === "string" && v.trim().length > 0;

// Problems with the fields that describe a source, as written by whoever asks for it to be saved.
// An empty list means the description is acceptable.
export function descriptionProblems(s: Record<string, unknown>): string[] {
  const p: string[] = [];
  if (!filled(s.id) || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.id as string)) p.push("id must be lowercase words joined by hyphens");
  if (!filled(s.url) || !/^https:\/\//.test(s.url as string)) p.push("url must start with https://");
  for (const k of ["title", "publisher", "covers"]) if (!filled(s[k])) p.push(`${k} is required`);
  if (!filled(s.publisher_group)) p.push('publisher_group is required: the short name the library groups this publisher under, e.g. "CRA" or "Manulife"');
  if (!Object.hasOwn(AUTHORITY_LEVELS, s.authority_level as string)) p.push(outside("authority_level", s.authority_level, AUTHORITY_LEVELS));
  if (!Object.hasOwn(STATUSES, s.status as string)) p.push(outside("status", s.status, STATUSES));
  if (!Array.isArray(s.jurisdiction) || s.jurisdiction.length === 0 || !s.jurisdiction.every(filled)) p.push('jurisdiction must be a non-empty list, e.g. ["CA"] or ["CA","ON"]');
  if (!Array.isArray(s.topics) || s.topics.length === 0 || s.topics.some((t) => !Object.hasOwn(TOPICS, t))) p.push(`topics must be a non-empty list from ${Object.keys(TOPICS).join(", ")}`);
  if (typeof s.currency_note !== "string") p.push('currency_note is required (the page\'s own words on its date or status; "" if the page gives none)');
  if (s.contract_bound !== undefined && typeof s.contract_bound !== "boolean") p.push("contract_bound must be true or false (true: held under an MGA or carrier contract)");
  return p;
}

// Accepts a saved card or refuses it with every problem named.
export function parseCard(raw: unknown): Card {
  const c = (raw ?? {}) as Record<string, unknown>;
  const p = descriptionProblems(c);
  if (typeof c.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(c.sha256)) p.push("sha256 must be 64 lowercase hex characters");
  if (typeof c.retrieved_at !== "string" || Number.isNaN(Date.parse(c.retrieved_at))) p.push("retrieved_at must be a date and time");
  for (const k of ["final_url", "file"]) if (!filled(c[k])) p.push(`${k} is required`);
  if (typeof c.content_type !== "string") p.push('content_type is required ("" when the file did not come with one)');
  if (c.last_modified != null && typeof c.last_modified !== "string") p.push("last_modified must be text or null");
  if (c.retrieved_via !== undefined && !filled(c.retrieved_via)) p.push("retrieved_via must be text when given");
  if (p.length) throw new Error(`${filled(c.id) ? c.id : "card without an id"}: ${p.join("; ")}`);
  return c as Card;
}

// The phrases a downloaded text was to contain and does not: it is a block page, or another document. The
// phrases were chosen to stand in the file as it is, so tags are left alone. `json`: the words sit inside
// JSON strings (the e-Laws API).
export function missingPhrases(bytes: Uint8Array, phrases: string[], json: boolean): string[] {
  let body = Buffer.from(bytes).toString("utf8");
  if (json) {
    const strings: string[] = [];
    JSON.parse(body, (_, v) => (typeof v === "string" && strings.push(v), v));
    body = strings.join(" ");
  }
  const text = body.replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").toLowerCase();
  return phrases.filter((phrase) => !text.includes(phrase.replace(/\s+/g, " ").toLowerCase()));
}

// Stores one retrieved copy of a source, creating the source on first sight.
// A source that is already there keeps its fields, with two exceptions: a contract mark on the card always
// reaches it, and so do the card's check phrases. A copy that is already there is not sent again.
export async function addSourceVersion(db: Db, card: Card, bytes: Uint8Array): Promise<{ sourceCreated: boolean; versionCreated: boolean }> {
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  if (sha256 !== card.sha256) throw new Error(`${card.id}: the file does not match the hash on its card (card ${card.sha256}, file ${sha256})`);
  const source = await db.query(
    `insert into sources (id, url, title, publisher, publisher_group, authority_level, status, jurisdiction, topics, collector_note, contract_bound)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict (id) do nothing returning id`,
    [card.id, card.url, card.title, card.publisher, card.publisher_group, card.authority_level, card.status, card.jurisdiction, card.topics, card.covers, card.contract_bound ?? false],
  );
  if (card.contract_bound) await db.query(`update sources set contract_bound = true, visibility = 'PRIVATE' where id = $1 and not contract_bound`, [card.id]);
  if (card.must_contain?.length) await db.query(`update sources set must_contain = $2 where id = $1 and must_contain <> $2`, [card.id, card.must_contain]);
  const saved = await db.query(`select 1 from source_versions where source_id = $1 and sha256 = $2`, [card.id, sha256]);
  if (saved.rows.length === 0) {
    await db.query(
      `insert into source_versions (source_id, sha256, bytes, content_type, final_url, retrieved_at, retrieved_via, currency_note, http_last_modified)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [card.id, sha256, bytes, card.content_type, card.final_url, new Date(card.retrieved_at), card.retrieved_via ?? "script", card.currency_note, card.last_modified],
    );
  }
  return { sourceCreated: source.rows.length === 1, versionCreated: saved.rows.length === 0 };
}

export type SourceVersion = {
  id: string;
  sha256: string;
  byteSize: number;
  contentType: string;
  retrievedAt: Date;
  retrievedVia: string;
  currencyNote: string;
  // The saved file is a PDF, whatever format its card names: the reader can open it at a page.
  isPdf: boolean;
  // How many passages the copy has been cut into; 0 until a splitter for its format has run.
  passages: number;
  // Why the splitter refused the copy, when it did and the copy has no passages.
  refusal: string | null;
};

export type Source = {
  id: string;
  url: string;
  title: string;
  publisher: string;
  publisherGroup: string;
  authorityLevel: AuthorityLevel;
  status: Status;
  jurisdiction: string[];
  topics: Topic[];
  collectorNote: string;
  contractBound: boolean;
  visibility: Visibility;
};

const SOURCE_COLUMNS = `id, url, title, publisher, publisher_group as "publisherGroup", authority_level as "authorityLevel", status,
  jurisdiction, topics, collector_note as "collectorNote", contract_bound as "contractBound", visibility`;

// One source with its saved copies, newest first. The bytes themselves are not read here.
export async function getSource(db: Db, id: string): Promise<(Source & { versions: SourceVersion[] }) | null> {
  const source = (await db.query<Source>(`select ${SOURCE_COLUMNS} from sources where id = $1`, [id])).rows[0];
  if (!source) return null;
  const versions = await db.query<SourceVersion>(
    `select id, sha256, byte_size as "byteSize", content_type as "contentType",
            retrieved_at as "retrievedAt", retrieved_via as "retrievedVia", currency_note as "currencyNote",
            ${OPENS_AS_PDF} as "isPdf",
            (select count(*)::int from passages p where p.source_version_id = v.id) as passages,
            (select r.reason from passage_refusals r where r.source_version_id = v.id
               and not exists (select 1 from passages p where p.source_version_id = v.id)) as refusal
     from source_versions v where source_id = $1 order by retrieved_at desc`,
    [id],
  );
  return { ...source, versions: versions.rows };
}

// A saved copy of a source when it is a PDF: the very file its passages were cut from. The copy is named by how
// its hash begins; with no name, it is the newest.
export async function savedPdf(db: Db, id: string, copy = ""): Promise<Uint8Array | null> {
  const { rows } = await db.query<{ bytes: Uint8Array }>(
    `select bytes from source_versions where source_id = $1 and ${OPENS_AS_PDF} and starts_with(sha256, $2) order by retrieved_at desc limit 1`,
    [id, copy],
  );
  return rows[0]?.bytes ?? null;
}

// Filter values arrive from the address bar, so they are plain text; a value nothing has matches nothing.
export type SourceFilter = { group?: string; authority?: string; status?: string; topic?: string };

// Counts in the order of the fixed list, leaving out the values no source has.
function tally<K extends string>(rows: Source[], field: "authorityLevel" | "status", list: Record<K, string>): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  for (const k of Object.keys(list) as K[]) {
    const n = rows.filter((r) => r[field] === k).length;
    if (n) out[k] = n;
  }
  return out;
}

// The sources that pass every given filter, with counts over that same list.
export async function listSources(db: Db, filter: SourceFilter) {
  const { rows } = await db.query<Source>(
    `select ${SOURCE_COLUMNS} from sources
     where ($1::text is null or publisher_group = $1) and ($2::text is null or authority_level = $2)
       and ($3::text is null or status = $3) and ($4::text is null or $4 = any (topics))
     order by authority_level, title`,
    [filter.group || null, filter.authority || null, filter.status || null, filter.topic || null],
  );
  return { sources: rows, byAuthority: tally(rows, "authorityLevel", AUTHORITY_LEVELS), byStatus: tally(rows, "status", STATUSES) };
}

export async function publisherGroups(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ g: string }>(`select distinct publisher_group as g from sources`);
  return rows.map((r) => r.g).sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
}

// Private or eligible for public use. Material held under an MGA or carrier contract stays private;
// the table carries the same rule as a check, so no other path can break it either.
export async function setVisibility(db: Db, id: string, visibility: Visibility): Promise<void> {
  if (!Object.hasOwn(VISIBILITIES, visibility)) throw new Error(outside("visibility", visibility, VISIBILITIES));
  const found = (await db.query<{ contractBound: boolean }>(`select contract_bound as "contractBound" from sources where id = $1`, [id])).rows[0];
  if (!found) throw new Error(`There is no source "${id}"`);
  if (found.contractBound && visibility === "PUBLIC_ELIGIBLE") throw new Error(`${id} is held under an MGA or carrier contract and stays private`);
  await db.query(`update sources set visibility = $2 where id = $1`, [id, visibility]);
}
