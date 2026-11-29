// Versions module: a source fetched again. A fetch that brings other text is kept as a new copy beside the old
// one, and the two are compared passage by passage. What was said of the old copy and still holds of the new
// (the quotes of claims, what the embedding model and the drafting model have read) is carried over to it. A
// claim that quotes a passage the new copy no longer holds as it was is left to be verified again.
// scripts/ imports this file under plain Node, so it keeps to erasable TypeScript.
import { createHash } from "node:crypto";
import { noteBacking } from "./claims.ts";
import type { Db } from "./db.ts";
import type { Gateway } from "./gateway.ts";
import { carries } from "./marks.ts";
import { CUT, addMissingPassages, formatOf, splitterFor, storePassages, wholeCopy, type Passage, type Stored } from "./passages.ts";
import { embedPassages, indexPassages, waitingToEmbed } from "./search.ts";
import { missingPhrases } from "./sources.ts";

// What of a passage two copies are compared by: its own words and what the document says of it. Where it stands
// on the page (its number in the order, its address) is not among them: a passage that only moved is the same.
export type Compared = Pick<Passage, "depth" | "kind" | "label" | "note" | "term" | "text" | "table" | "notInForce">;

export type Comparison = {
  // For each passage of the older copy: the passage of the newer one that says the same, under the same words,
  // by its place in the order; -1 when the newer copy has none.
  same: number[];
  // What differs, down the document: a passage and what it became, a passage that is gone, a passage that is new.
  changes: { was: number | null; now: number | null }[];
};

const own = (p: Compared) => JSON.stringify([p.kind, p.label, p.note, p.term, p.text, p.table && [p.table.caption, p.table.title, p.table.head, p.table.body], p.notInForce]);

// How each passage of a copy stands in it. `under`: the place in the order of the passage whose words it stands
// under, -1 at the top. A heading is seen through: what sits inside a headed box stands under whatever the box
// stands under, since a heading names its passages and is not part of their sentence. `chain`: a number that
// stands for the passage's own words together with all the words it stands under, up to the top. Two passages,
// of either copy, get one number exactly when both read the same all the way up.
function standing(copy: Compared[], known: Map<string, number>): { under: number[]; chain: number[] } {
  const open: { depth: number; under: number }[] = [];
  const [under, chain]: [number[], number[]] = [[], []];
  copy.forEach((p, i) => {
    while (open.length > 0 && open.at(-1)!.depth >= p.depth) open.pop();
    const within = open.at(-1)?.under ?? -1;
    const said = `${within < 0 ? "" : chain[within]}|${own(p)}`;
    let number = known.get(said);
    if (number === undefined) known.set(said, (number = known.size));
    under.push(within);
    chain.push(number);
    open.push({ depth: p.depth, under: p.kind === "heading" ? within : i });
  });
  return { under, chain };
}

const wordsOf = (text: string) => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
// How many new passages of a stretch an old one without a number is held against.
const NEARBY = 50;

// Sets two copies of a document side by side. A passage is the same when its own words, its number and its
// standing are, and so are the words it stands under: the paragraphs of a subsection whose opening words changed
// say something else now, word for word though they stand.
export function compare(older: Compared[], newer: Compared[]): Comparison {
  const known = new Map<string, number>();
  const [was, now] = [standing(older, known), standing(newer, known)];
  // Of several passages that say the same under the same words, the first not yet taken answers the next.
  const waiting = new Map<number, number[]>();
  now.chain.forEach((chain, j) => {
    const list = waiting.get(chain);
    if (list) list.push(j);
    else waiting.set(chain, [j]);
  });
  const same = was.chain.map((chain) => waiting.get(chain)?.shift() ?? -1);

  // What is not the same is looked at stretch by stretch: the passages of both copies that follow the same
  // unchanged passage. Within a stretch an old passage is set beside the new one that took its place.
  const stretches = new Map<number, { was: number[]; now: number[] }>();
  const stretch = (after: number) => {
    let s = stretches.get(after);
    if (!s) stretches.set(after, (s = { was: [], now: [] }));
    return s;
  };
  let after = -1;
  same.forEach((j, i) => {
    if (j >= 0) after = j;
    else stretch(after).was.push(i);
  });
  const kept = new Set(same);
  after = -1;
  newer.forEach((_, j) => {
    if (kept.has(j)) after = j;
    else stretch(after).now.push(j);
  });

  // What each old passage became: the same passage, or the one set beside it below; -1 while it has neither.
  const became = [...same];
  // Where the new passage stands that took the place of what an old one stands under: -1 at the top, -2 when
  // nothing took that place, so that what stood under a passage that is gone is not set beside a stranger.
  const underNow = (i: number) => (was.under[i] < 0 ? -1 : became[was.under[i]] < 0 ? -2 : became[was.under[i]]);
  const changes: Comparison["changes"] = [];
  for (const [, s] of [...stretches].sort(([a], [b]) => a - b)) {
    // The new passages of the stretch that nothing is set beside yet, by kind, number and what they stand under.
    const free = new Map<string, number[]>();
    const filed = (p: Compared, under: number) => JSON.stringify([p.kind, p.label, under]);
    for (const j of s.now) {
      const list = free.get(filed(newer[j], now.under[j]));
      if (list) list.push(j);
      else free.set(filed(newer[j], now.under[j]), [j]);
    }
    const taken = new Set<number>();
    for (const i of s.was) {
      const p = older[i];
      const alike = free.get(filed(p, underNow(i))) ?? [];
      // A numbered provision became the provision of that number under the same words. A paragraph without a
      // number became the new one that shares the most words with it, when that is at least half of its own;
      // otherwise it is gone.
      let at = p.label !== null && alike.length > 0 ? 0 : -1;
      if (p.label === null) {
        const said = wordsOf(p.text);
        let most = 0;
        alike.slice(0, NEARBY).forEach((j, k) => {
          const heard = wordsOf(newer[j].text);
          const shared = [...said].filter((word) => heard.has(word)).length;
          if (shared > most && shared * 2 >= said.size) [most, at] = [shared, k];
        });
      }
      if (at >= 0) taken.add((became[i] = alike.splice(at, 1)[0]));
      changes.push({ was: i, now: at >= 0 ? became[i] : null });
    }
    for (const j of s.now) if (!taken.has(j)) changes.push({ was: null, now: j });
  }
  return { same, changes };
}

// What an address answered when it was asked for its document.
export type Fetched = { status: number; contentType: string; finalUrl: string; lastModified: string | null; bytes: Uint8Array };
export type Fetcher = (url: string) => Promise<Fetched>;

// Asks an official address for its document, as scripts/fetch-source.mjs does when a source is first collected.
export const fromTheWeb: Fetcher = async (url) => {
  const res = await fetch(url, {
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15", Accept: "*/*" },
  });
  return {
    status: res.status,
    contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase(),
    finalUrl: res.url,
    lastModified: res.headers.get("last-modified"),
    bytes: new Uint8Array(await res.arrayBuffer()),
  };
};

// How many passages the embedding model is sent in the same stroke as a fetch. More than that waits for
// scripts/embed-passages.ts, which names the cost first.
const EMBED_AT_ONCE = 500;

// The copies of a source that are cut into passages, newest first, each with the day it was saved (as Toronto
// counts days) and the source's title.
async function cutCopies(db: Db, sourceId: string) {
  const { rows } = await db.query<{ id: string; retrievedAt: Date; day: string; title: string }>(
    `select v.id, v.retrieved_at as "retrievedAt", to_char(v.retrieved_at at time zone 'America/Toronto', 'YYYY-MM-DD') as day, s.title
     from source_versions v join sources s on s.id = v.source_id
     where v.source_id = $1 and ${CUT("v.id")} order by v.retrieved_at desc`,
    [sourceId],
  );
  return rows;
}

// What the embedding model read of a passage is kept for the passage of the newer copy that says the same under
// the same words and the same headings: the model read all three.
const carryEmbeddings = (db: Db, older: Stored[], newer: Stored[], same: number[]) =>
  db.query(
    `insert into passage_embeddings (passage_id, source_version_id, not_in_force, model, embedding)
     select x.passage_id, x.source_version_id, x.not_in_force, m.model, m.embedding
     from jsonb_to_recordset($1::jsonb) as pair (was uuid, now uuid)
     join passage_embeddings m on m.passage_id = pair.was join passage_search x on x.passage_id = pair.now
     on conflict do nothing`,
    [
      JSON.stringify(
        older.flatMap((p, i) => {
          const n = newer[same[i]];
          return n && n.headingTrail.join("\n") === p.headingTrail.join("\n") ? [{ was: p.id, now: n.id }] : [];
        }),
      ),
    ],
  );

// A stretch of the older copy that the drafting model has been through counts as read in the newer copy when
// every passage of it stands as it did, and they still stand in a row. A stretch with a changed passage in it
// waits to be read again.
async function carryDrafts(db: Db, older: string, newer: string, same: number[]) {
  const stretches = await db.query<{ id: number; from: number; to: number }>(`select id::int as id, from_ord as "from", to_ord as "to" from claim_drafts where source_version_id = $1`, [older]);
  const whole = stretches.rows
    .filter((d) => same[d.from] >= 0 && same.slice(d.from, d.to + 1).every((j, k) => j === same[d.from] + k))
    .map((d) => ({ id: d.id, from: same[d.from], to: same[d.to] }));
  await db.query(
    `insert into claim_drafts (source_version_id, from_ord, to_ord, topics, model, prompt_version, proposed, kept, unquoted, unbacked, duplicates)
     select $1, w."from", w."to", d.topics, d.model, d.prompt_version, d.proposed, d.kept, d.unquoted, d.unbacked, d.duplicates
     from jsonb_to_recordset($2::jsonb) as w (id bigint, "from" int, "to" int) join claim_drafts d on d.id = w.id
     on conflict do nothing`,
    [newer, JSON.stringify(whole)],
  );
}

// How many quotes were moved to the newest copy, where their passages stand as they did, and how many claims
// were left to be verified again.
export type Carried = { carried: number; reverify: number };

// Takes over to the newest copy of a source what was said of its older copies and still holds. Safe to run again.
// - A quote whose passage stands in the newest copy as it did is moved there, and nothing else about the claim
//   changes. A quote whose passage changed or is gone stays in its copy and names the passage that took its
//   place; its claim loses the marks it carried, each with a line in its history, and waits to be verified again.
// - What the embedding model and the drafting model read of the copy before is kept for the passages that stand
//   as they did (see carryEmbeddings and carryDrafts).
// ponytail: both copies are read whole into memory and compared there, here and again for the page that shows
// the changes. Store the comparison beside the copies if an Act of forty thousand passages makes that slow.
export async function carryOver(db: Db, sourceId: string): Promise<Carried> {
  const [now, before, ...earlier] = await cutCopies(db, sourceId);
  if (!before) return { carried: 0, reverify: 0 };
  // The quotes that stand in an older copy and have not been held against the newest one yet.
  const links = (
    await db.query<{ id: number; claim: number; passage: string; copy: string; outdated: boolean }>(
      `select e.id::int as id, e.claim_id::int as claim, e.passage_id as passage, e.source_version_id as copy, e.outdated_by is not null as outdated
       from claim_evidence e
       where e.source_version_id = any ($1::uuid[]) and e.outdated_by is distinct from $2`,
      [[before, ...earlier].map((c) => c.id), now.id],
    )
  ).rows;
  // What the models read of the copy before waits to be carried while nothing of it has reached the newest copy.
  const waits = (
    await db.query<{ embeddings: boolean; drafts: boolean }>(
      `select exists (select 1 from passage_embeddings where source_version_id = $2) and not exists (select 1 from passage_embeddings where source_version_id = $1) as embeddings,
              exists (select 1 from claim_drafts where source_version_id = $2) and not exists (select 1 from claim_drafts where source_version_id = $1) as drafts`,
      [now.id, before.id],
    )
  ).rows[0];
  if (links.length === 0 && !waits.embeddings && !waits.drafts) return { carried: 0, reverify: 0 };

  const newer = await wholeCopy(db, now.id);
  // An older copy held against the newest one: where each of its passages stands in it, and what each passage
  // that is not the same became.
  type Held = { older: Stored[]; same: number[]; placeOf: Map<string, number>; became: Map<number, number | null> };
  const held = new Map<string, Held>();
  const against = async (copy: string) => {
    let h = held.get(copy);
    if (!h) {
      const older = await wholeCopy(db, copy);
      const found = compare(older, newer);
      h = { older, same: found.same, placeOf: new Map(older.map((p, i) => [p.id, i])), became: new Map(found.changes.flatMap((change) => (change.was === null ? [] : [[change.was, change.now]]))) };
      held.set(copy, h);
    }
    return h;
  };

  if (waits.embeddings) await carryEmbeddings(db, (await against(before.id)).older, newer, (await against(before.id)).same);
  if (waits.drafts) await carryDrafts(db, before.id, now.id, (await against(before.id)).same);
  if (links.length === 0) return { carried: 0, reverify: 0 };

  const plan: { link: number; carried: boolean; passage: string | null }[] = [];
  for (const link of links) {
    const { same, placeOf, became } = await against(link.copy);
    const i = placeOf.get(link.passage)!;
    const successor = became.get(i) ?? null;
    plan.push(same[i] >= 0 ? { link: link.id, carried: true, passage: newer[same[i]].id } : { link: link.id, carried: false, passage: successor === null ? null : newer[successor].id });
  }
  // One statement, so the quotes and the history change together or not at all. The same words quoted twice from
  // one passage are kept once: a quote that would land on another one the claim already has in the newest copy
  // is dropped.
  const twin = `exists (select 1 from claim_evidence twin where twin.id <> e.id and twin.claim_id = e.claim_id and twin.passage_id = plan.passage and twin.quote_sha256 = e.quote_sha256)`;
  const { rows } = await db.query<Carried>(
    `with plan as (
       select * from jsonb_to_recordset($1::jsonb) as plan (link bigint, carried boolean, passage uuid)
     ), moved as (
       update claim_evidence e set source_version_id = $2, passage_id = plan.passage, outdated_by = null, now_passage_id = null
       from plan where e.id = plan.link and plan.carried and not ${twin} returning e.id
     ), dropped as (
       delete from claim_evidence e using plan where e.id = plan.link and plan.carried and ${twin} returning e.id
     ), left_behind as (
       update claim_evidence e set outdated_by = $2, now_passage_id = plan.passage
       from plan where e.id = plan.link and not plan.carried returning e.claim_id
     ), unmarked as (
       insert into claim_events (claim_id, mark, action, who, note)
       select c.id, m.mark, 'REMOVED', 'system', $3
       from claims c cross join (values ('SOURCE_BACKED'), ('READ_BY_ADVISOR'), ('SPECIALIST_CONFIRMED')) as m (mark)
       where c.id in (select claim_id from left_behind) and ${carries("c.id", "m.mark")}
       returning 1
     )
     select (select count(*)::int from moved) as carried, (select count(distinct claim_id)::int from left_behind) as reverify`,
    [JSON.stringify(plan), now.id, `A passage this claim quotes reads differently, or is gone, in the copy of ${now.title} saved on ${now.day}.`],
  );
  // A quote that an earlier copy had left behind and that stands again: the system notes what it now finds
  // about its own mark. The marks of people stay off, since nobody has read the claim since.
  const back = new Set(links.filter((link, k) => link.outdated && plan[k].carried).map((link) => link.claim));
  for (const claim of back) await noteBacking(db, claim);
  return rows[0];
}

// Finishes what a copy of a source needs before the app reads it: its passages cut and made searchable, and
// what was said of the copy before carried over to it. With the models at hand, the few passages no embedding
// model has read are read, so the copy is found by meaning too. Safe to run again: a fetch that was cut short is
// finished by the next one.
export async function settle(db: Db, sourceId: string, models?: Gateway): Promise<Carried & { toEmbed: number }> {
  await addMissingPassages(db, sourceId);
  await indexPassages(db);
  const carried = await carryOver(db, sourceId);
  let toEmbed = (await waitingToEmbed(db)).passages;
  if (models && toEmbed > 0 && toEmbed <= EMBED_AT_ONCE) toEmbed -= await embedPassages(db, models);
  return { ...carried, toEmbed };
}

export type FetchedAgain =
  // The address serves what is saved, or nothing could be saved; either way the library is as it was.
  | { outcome: "UNCHANGED" | "NOT_SAVED"; said: string }
  // A new copy was saved: how many passages changed, came and went, how many claims wait to be verified again,
  // and how many passages are not found by meaning yet.
  | { outcome: "CHANGED"; copy: string; changed: number; added: number; removed: number; reverify: number; toEmbed: number };

// Fetches a source again from its official address. Text that reads the same, passage for passage, makes no new
// copy. Text that differs from the newest copy is saved as a new copy with its own passages, and what was said
// of the copy before is carried over to it (see carryOver); that holds also for a publisher who goes back to an
// earlier text. Nothing is saved of an answer that is not the document: an error, a file of another kind, a page
// without the source's check phrases, a text the splitter refuses.
export async function fetchAgain(db: Db, sourceId: string, fetcher: Fetcher, models?: Gateway): Promise<FetchedAgain> {
  await settle(db, sourceId, models);
  const source = (
    await db.query<{ url: string; mustContain: string[]; copy: string | null; sha256: string; contentType: string; opening: Uint8Array }>(
      `select s.url, s.must_contain as "mustContain", v.id as copy, v.sha256, v.content_type as "contentType", v.opening
       from sources s left join lateral (
         select v.id, v.sha256, v.content_type, substring(v.bytes from 1 for 14) as opening from source_versions v
         where v.source_id = s.id and ${CUT("v.id")} order by v.retrieved_at desc limit 1
       ) v on true
       where s.id = $1`,
      [sourceId],
    )
  ).rows[0];
  if (!source) throw new Error(`There is no source "${sourceId}"`);
  const notSaved = (said: string): FetchedAgain => ({ outcome: "NOT_SAVED", said });
  if (!source.copy) return notSaved("This source has not been cut into passages, so the app cannot tell what changed in it.");

  let got: Fetched;
  try {
    got = await fetcher(source.url);
  } catch (e) {
    return notSaved(`The official address did not answer: ${(e as Error).message}.`);
  }
  if (got.status !== 200) return notSaved(`The official address answered HTTP ${got.status}.`);
  const [format, saved] = [formatOf(got.contentType, got.bytes), formatOf(source.contentType, source.opening)];
  const split = splitterFor(format);
  if (!split || split !== splitterFor(saved)) return notSaved(`The official address now serves ${format || "a file of no stated kind"}; the saved copy is ${saved}.`);

  const sha256 = createHash("sha256").update(got.bytes).digest("hex");
  if (sha256 === source.sha256) return { outcome: "UNCHANGED", said: "The official address serves the very file that is saved." };

  let passages: Passage[];
  try {
    passages = await split(got.bytes);
  } catch (e) {
    return notSaved(`What the official address returned cannot be cut into passages: ${(e as Error).message}.`);
  }
  // A PDF is known by how it opens and by the splitter having read it. Any other file is held against the
  // phrases recorded when the source was collected.
  if (format !== "application/pdf") {
    if (source.mustContain.length === 0) return notSaved("No check phrases are recorded for this source, so a block page could not be told from the document.");
    const missing = missingPhrases(got.bytes, source.mustContain, format === "application/json");
    if (missing.length > 0) return notSaved(`What the official address returned does not contain ${missing.map((m) => `“${m}”`).join(", ")}: it is a block page or another document.`);
  }

  const found = compare(await wholeCopy(db, source.copy), passages);
  if (found.changes.length === 0 && found.same.every((j, i) => j === i)) {
    return { outcome: "UNCHANGED", said: "The file at the official address is not byte for byte the saved one, but its text is the same, passage for passage." };
  }
  const copy = (
    await db.query<{ id: string }>(
      `insert into source_versions (source_id, sha256, bytes, content_type, final_url, retrieved_at, retrieved_via, currency_note, http_last_modified)
       values ($1, $2, $3, $4, $5, now(), 'app', '', $6) returning id`,
      [sourceId, sha256, got.bytes, got.contentType, got.finalUrl, got.lastModified],
    )
  ).rows[0].id;
  await storePassages(db, copy, passages);
  const settled = await settle(db, sourceId, models);
  const count = (which: (c: Comparison["changes"][number]) => boolean) => found.changes.filter(which).length;
  return {
    outcome: "CHANGED",
    copy,
    changed: count((c) => c.was !== null && c.now !== null),
    added: count((c) => c.was === null),
    removed: count((c) => c.now === null),
    reverify: settled.reverify,
    toEmbed: settled.toEmbed,
  };
}

// Two copies of a source set side by side for the page that shows what changed: the copy `to` (the newest when
// not named) against the copy `from` (the one before it when not named). Null when there are no two such copies.
export async function changesBetween(db: Db, sourceId: string, to?: string, from?: string) {
  const copies = await cutCopies(db, sourceId);
  const newer = to ? copies.findIndex((c) => c.id === to) : 0;
  const older = from ? copies.findIndex((c) => c.id === from) : newer + 1;
  if (newer < 0 || older <= newer || !copies[older]) return null;
  const [was, now] = [await wholeCopy(db, copies[older].id), await wholeCopy(db, copies[newer].id)];
  const found = compare(was, now);
  return {
    from: copies[older],
    to: copies[newer],
    same: found.same.filter((j) => j >= 0).length,
    changes: found.changes.map((c) => ({ was: c.was === null ? null : was[c.was], now: c.now === null ? null : now[c.now] })),
  };
}
