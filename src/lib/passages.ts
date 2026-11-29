// Passages module: the saved copies of sources cut along their own structure, and the reader's questions about them.
// scripts/ imports this file under plain Node, so it keeps to erasable TypeScript and type-only local imports.
import type { Db } from "./db.ts";
import { splitELaws } from "./elaws.ts";
import { splitFederalXml } from "./federal-xml.ts";
import { splitPdf } from "./pdf.ts";
import { OPENS_AS_PDF } from "./sources.ts";
import { slug } from "./splitting.ts";
import { splitWebPage } from "./web-page.ts";

// The fixed list of what a passage can be. The check in supabase/migrations repeats it.
export type PassageKind =
  | "heading" | "section" | "subsection" | "paragraph" | "subparagraph" | "subsubparagraph" | "subsubsubparagraph"
  | "clause" | "subclause" | "subsubclause"
  | "definition" | "continued" | "formula" | "formula-definition" | "formula-paragraph" | "table"
  | "provision" | "item" | "footnote" | "note" | "history";

export type Table = { caption: string | null; title: string | null; head: string[][]; body: string[][] };

// One unit a document itself marks off, holding that unit's own words and not the words of the units inside it.
export type Passage = {
  // Position in the document, from 0.
  ord: number;
  // The page of the reader the passage is shown on: a section, a schedule, or the opening words.
  unit: string;
  // The passage's address inside its copy, built from the labels above it: 89-1-capital-dividend-account-a-i.
  anchor: string;
  kind: PassageKind;
  // How many passages this one sits inside. Reading upwards, the nearest passage one level up is the one it sits in.
  depth: number;
  label: string | null;
  note: string | null;
  // The term a definition defines, as the document writes it.
  term: string | null;
  text: string;
  headingTrail: string[];
  table: Table | null;
  // The source prints this provision in its text but marks it as enacted and not yet in force.
  notInForce: boolean;
};

const COLUMNS = `ord, unit, anchor, kind, depth, label, note, term, text, heading_trail as "headingTrail", table_data as "table",
  not_in_force as "notInForce"`;

// The splitter for each format a saved copy comes in.
const SPLITTERS: Record<string, (bytes: Uint8Array) => Passage[] | Promise<Passage[]>> = {
  "text/xml": splitFederalXml,
  "application/xml": splitFederalXml,
  "application/json": splitELaws,
  "text/html": splitWebPage,
  "application/pdf": splitPdf,
};

// SQL: a saved copy (its id given as SQL) has been cut into passages.
export const CUT = (copy: string) => `exists (select 1 from passages cut where cut.source_version_id = ${copy})`;

// The format a saved file is in: the one it came with or, for a file the owner's browser saved without one,
// what its opening bytes show, a web page or a PDF.
export function formatOf(contentType: string, opening: Uint8Array): string {
  const head = Buffer.from(opening.subarray(0, 14)).toString("latin1");
  if (contentType === "" && head.toLowerCase() === "<!doctype html") return "text/html";
  if (contentType === "" && head.startsWith("%PDF-")) return "application/pdf";
  return contentType.split(";")[0];
}
// The splitter for a format; none when the app cannot cut it.
export const splitterFor = (format: string): ((bytes: Uint8Array) => Passage[] | Promise<Passage[]>) | undefined => SPLITTERS[format];

// Stores the passages of one copy in a single statement, so a copy is either whole or absent.
export const storePassages = (db: Db, copy: string, passages: Passage[]) =>
  db.query(
    `insert into passages (source_version_id, ord, unit, anchor, kind, depth, label, note, term, text, heading_trail, table_data, not_in_force)
     select $1, ord, unit, anchor, kind, depth, label, note, term, text, "headingTrail", "table", "notInForce"
     from jsonb_to_recordset($2::jsonb) as p(ord int, unit text, anchor text, kind text, depth int, label text, note text,
                                             term text, text text, "headingTrail" text[], "table" jsonb, "notInForce" boolean)`,
    [copy, JSON.stringify(passages)],
  );

// Cuts into passages every saved copy that has none yet and comes in a format there is a splitter for; of one
// source when it is named. Safe to run again. A copy the splitter refuses is reported with the reason and left
// without passages; the reason is kept, so the library can say why the copy cannot be read. The copies after it
// still go through.
// New passages are not searchable until indexPassages (src/lib/search.ts) has run; whoever calls this calls that next.
// They are found by meaning once embedPassages (same file) has run, which costs money and is asked for apart.
// When the source had a copy before, carryOver (src/lib/versions.ts) then takes its claims over to the new one.
export async function addMissingPassages(db: Db, sourceId?: string) {
  const waiting = await db.query<{ id: string; sourceId: string; contentType: string; opening: Uint8Array }>(
    `select v.id, v.source_id as "sourceId", v.content_type as "contentType", substring(v.bytes from 1 for 14) as opening
     from source_versions v where not ${CUT("v.id")} and ($1::text is null or v.source_id = $1)
     order by v.source_id, v.retrieved_at`,
    [sourceId ?? null],
  );
  const added: { sourceId: string; passages: number }[] = [];
  const refused: { sourceId: string; reason: string }[] = [];
  for (const copy of waiting.rows) {
    const split = splitterFor(formatOf(copy.contentType, copy.opening));
    if (!split) continue;
    const { rows } = await db.query<{ bytes: Uint8Array }>(`select bytes from source_versions where id = $1`, [copy.id]);
    let passages: Passage[];
    try {
      passages = await split(rows[0].bytes);
    } catch (e) {
      const reason = (e as Error).message;
      await db.query(
        `insert into passage_refusals (source_version_id, reason) values ($1, $2)
         on conflict (source_version_id) do update set reason = excluded.reason, refused_at = now()`,
        [copy.id, reason],
      );
      refused.push({ sourceId: copy.sourceId, reason });
      continue;
    }
    await storePassages(db, copy.id, passages);
    added.push({ sourceId: copy.sourceId, passages: passages.length });
  }
  return { added, refused };
}

// A passage as it is stored, with where it stands in its document.
export type Stored = Passage & { id: string; place: string };

// Every passage of one copy, in order.
export async function wholeCopy(db: Db, copy: string): Promise<Stored[]> {
  const { rows } = await db.query<Stored>(
    `select id, ${COLUMNS}, coalesce((select x.place from passage_search x where x.passage_id = passages.id), '') as place
     from passages where source_version_id = $1 order by ord`,
    [copy],
  );
  return rows;
}

// What a model is shown of a passage besides its own words: the headings above it, and the words of the passages
// it stands under, outermost first. A paragraph of a provision does not say alone what it is a paragraph of.
export type Setting = { id: string; text: string; headings: string; under: string[] };

// The passages named, each with its setting.
export async function settingsOf(db: Db, passageIds: string[]): Promise<Setting[]> {
  const { rows } = await db.query<Setting>(
    `with recursive up as (
       select p.id as passage, p.source_version_id as copy, p.ord, p.depth, null::text as text from passages p where p.id = any ($1::uuid[])
       union all
       select up.passage, up.copy, a.ord, a.depth, a.text from up cross join lateral (
         select ord, depth, text from passages where source_version_id = up.copy and ord < up.ord and depth < up.depth order by ord desc limit 1
       ) a where up.depth > 0
     )
     select p.id, p.text, array_to_string(p.heading_trail, ' › ') as headings,
            array(select up.text from up where up.passage = p.id and btrim(up.text) <> '' order by up.ord) as under
     from passages p where p.id = any ($1::uuid[])`,
    [passageIds],
  );
  return rows;
}

// The reader shows the newest saved copy of a source that has been cut into passages.
async function newestCopy(db: Db, sourceId: string) {
  const { rows } = await db.query<{ id: string; retrievedAt: Date; isPdf: boolean }>(
    `select v.id, v.retrieved_at as "retrievedAt", ${OPENS_AS_PDF} as "isPdf" from source_versions v
     where v.source_id = $1 and ${CUT("v.id")} order by v.retrieved_at desc limit 1`,
    [sourceId],
  );
  return rows[0];
}

// One page of the reader: a section, a schedule or the opening words, as its passages in order,
// with the pages before and after it.
export async function readUnit(db: Db, sourceId: string, unit: string) {
  const copy = await newestCopy(db, sourceId);
  if (!copy) return null;
  // Each passage comes with its id: what is said about a passage elsewhere (a claim that quotes it) names it by that.
  const { rows } = await db.query<Passage & { id: string }>(`select id, ${COLUMNS} from passages where source_version_id = $1 and unit = $2 order by ord`, [copy.id, unit]);
  if (rows.length === 0) return null;
  const neighbours = await db.query<{ previous: string | null; next: string | null }>(
    `select (select unit from passages where source_version_id = $1 and ord < $2 order by ord desc limit 1) as previous,
            (select unit from passages where source_version_id = $1 and ord > $3 order by ord limit 1) as next`,
    [copy.id, rows[0].ord, rows.at(-1)!.ord],
  );
  return { retrievedAt: copy.retrievedAt, passages: rows, ...neighbours.rows[0] };
}

// A line of the table of contents: a heading, a section, a schedule, or the opening words.
// `level` is how many headings it sits under.
export type TocEntry = Pick<Passage, "unit" | "anchor" | "kind" | "label" | "note" | "text" | "notInForce"> & { level: number };

// The top level of the newest copy, in order. Null when the copy has not been cut into passages.
export async function tableOfContents(db: Db, sourceId: string) {
  const copy = await newestCopy(db, sourceId);
  if (!copy) return null;
  const line = `unit, anchor, kind, label, note, text, not_in_force as "notInForce", cardinality(heading_trail) as level, ord`;
  const { rows } = await db.query<TocEntry & { ord: number }>(
    // An editor's note that stands at the top level (the notice of a revoked regulation) is not a line of the contents.
    `select ${line} from passages where source_version_id = $1 and depth = 0 and kind <> 'note' order by ord`,
    [copy.id],
  );
  // A page of a PDF may hold nothing at the top level (the middle of a long list, a page with no text in it).
  // It is listed by its first passage, so that no page of the reader is missing from the contents. Only a PDF
  // has such pages: a page of a law or of a web page opens with a section or a heading.
  if (copy.isPdf) {
    const firsts = await db.query<{ unit: string; ord: number }>(`select unit, min(ord) as ord from passages where source_version_id = $1 group by unit`, [copy.id]);
    const listed = new Set(rows.map((r) => r.unit));
    const unlisted = firsts.rows.filter((f) => !listed.has(f.unit)).map((f) => f.ord);
    if (unlisted.length > 0) {
      const more = await db.query<TocEntry & { ord: number }>(`select ${line} from passages where source_version_id = $1 and ord = any ($2)`, [copy.id, unlisted]);
      rows.push(...more.rows);
      rows.sort((a, b) => a.ord - b.ord);
    }
  }
  if (rows.length === 0) return null;
  // Opening words (the order that made a regulation, an Act's preamble) have no heading and several paragraphs; they get one line.
  const entries: TocEntry[] = rows.filter((r, i) => r.kind === "heading" || r.kind === "section" || r.unit !== rows[i - 1]?.unit);
  return { retrievedAt: copy.retrievedAt, entries };
}

// Where a typed reference such as "89(1)(a)", "s. 125(5.1)" or "Rule 2.4.1" leads: that provision, or the nearest
// one above it that exists. "p. 57" leads to that page of a PDF. Null when not even the section is there.
export async function findPassage(db: Db, sourceId: string, typed: string): Promise<{ unit: string; anchor: string } | null> {
  const parts = slug(typed.replace(/^\s*(s\.|ss\.|sections?|subsections?|paragraphs?|rules?)\s*/i, "")).split("-");
  const copy = parts[0] && (await newestCopy(db, sourceId));
  if (!copy) return null;
  const page = /^\s*(?:p\.?|page)\s*(\d+)\s*$/i.exec(typed);
  if (page) {
    const found = await db.query<{ unit: string }>(`select unit from passages where source_version_id = $1 and unit = $2 limit 1`, [copy.id, `page-${page[1]}`]);
    // The page itself is what was asked for, so no passage on it is marked. A page that is not there leads nowhere.
    return found.rows[0] ? { unit: found.rows[0].unit, anchor: found.rows[0].unit } : null;
  }
  const { rows } = await db.query<{ unit: string; anchor: string }>(
    `select unit, anchor from passages where source_version_id = $1 and anchor = any ($2) order by length(anchor) desc limit 1`,
    [copy.id, parts.map((_, i) => parts.slice(0, i + 1).join("-"))],
  );
  return rows[0] ?? null;
}
