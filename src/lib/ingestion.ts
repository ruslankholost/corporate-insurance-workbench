// Ingestion module: a source asked for from the app. A request is a card, as the collection writes one, and it
// waits in a queue in the database. A scheduled job of the app takes one request per run: it asks the official
// address for the document, or takes the file the advisor's browser downloaded, holds it against the rules of
// the collection (scripts/fetch-source.mjs), and saves it with its passages or says why it did not.
// It keeps to erasable TypeScript, as the modules it stands on do.
import { createHash } from "node:crypto";
import type { Db } from "./db.ts";
import type { Gateway } from "./gateway.ts";
import { formatOf, splitterFor, storePassages, type Passage } from "./passages.ts";
import { AUTHORITY_LEVELS, descriptionProblems, missingPhrases, type AuthorityLevel, type Status, type Topic } from "./sources.ts";
import { slug } from "./splitting.ts";
import { settle, type Fetched, type Fetcher } from "./versions.ts";

// The card of a request: what the advisor says of the source.
export type Asked = {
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
  // Phrases the real document has to contain: what tells it from a block page.
  must_contain?: string[];
  // The advisor's word that the address is the publisher's own site (see whoPublishes).
  official_site?: boolean;
};

// AWAITING_FILE: the advisor said a file would be uploaded, and it is not there yet. WAITING: for the next run.
// WORKING: a run has taken it. SAVED and REFUSED: what came of it, with the words in `outcome`.
export type RequestState = "AWAITING_FILE" | "WAITING" | "WORKING" | "SAVED" | "REFUSED";

export type SourceRequest = {
  id: number;
  card: Asked;
  state: RequestState;
  // A file downloaded by hand has arrived for it, and how large it is.
  hasFile: boolean;
  fileSize: number;
  askedAt: Date;
  finishedAt: Date | null;
  outcome: string | null;
};

// What asking came to: the number of the request that now waits, or every reason there is none.
export type Answer = { request: number | null; name: string; problems: string[] };

// The largest file the app takes from the advisor's browser.
export const UPLOAD_LIMIT = 40 * 1024 * 1024;
// A file smaller than this is an error message, not a document (the collection's own rule).
const SMALLEST = 1500;
// The longest a run of the scheduled job can last is five minutes. A request taken longer ago was abandoned.
const ABANDONED = "6 minutes";

// SQL: a request the advisor can still change, send a file to, or remove.
const OPEN = `state in ('REFUSED', 'AWAITING_FILE')`;
// SQL: what a request is set to when it goes back to wait for a run.
const BACK_IN_LINE = `outcome = null, started_at = null, finished_at = null`;

const hostOf = (url: string) => new URL(url).hostname.toLowerCase().replace(/^www\./, "");
// SQL: the same of a stored address.
const HOST = (url: string) => `regexp_replace(lower(substring(${url} from '^https://([^/:?#]+)')), '^www\\.', '')`;

// Secondary commentary (an article about a rule by a firm, an association, the press) is accepted only at the
// lowest level. The app cannot read what a page is, so it goes by where the page is published: a source comes
// in above the lowest level only from a site the library already holds a source from at that level or above
// it, or on the advisor's word that the site is the publisher's own. The codes of the levels sort in the order
// of their authority.
async function whoPublishes(db: Db, card: Asked): Promise<string[]> {
  if (card.authority_level === "D2_SECONDARY" || card.official_site === true) return [];
  const host = hostOf(card.url);
  const known = await db.query(`select 1 from sources where authority_level <= $1 and ${HOST("url")} = $2 limit 1`, [card.authority_level, host]);
  if (known.rows.length > 0) return [];
  return [
    `the library holds no source from ${host} at the level "${AUTHORITY_LEVELS[card.authority_level]}" or above. If this is the publisher's own site, say so: tick "This address is the publisher's own site" (in a list: "official_site": true). An article about a rule written by anyone else is secondary commentary and goes in at the level "${AUTHORITY_LEVELS.D2_SECONDARY}" (D2_SECONDARY)`,
  ];
}

// Asks for a source: checks the card and, when nothing is wrong with it, puts it in the queue. With `upload`
// on the card the request waits for a file from the advisor's browser instead of a run. `change`: the number
// of a request that was refused, or still waits for its file, which this card takes the place of.
export async function askFor(db: Db, raw: unknown, change?: number): Promise<Answer> {
  const given = (typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const { upload, ...card } = given;
  // A source goes by the address of its page in the library; the advisor need not make one up.
  if ((card.id ?? "") === "" && typeof card.title === "string") card.id = slug(card.title).replace(/[-.]+$/, "");
  const name = typeof card.id === "string" && card.id !== "" ? card.id : "a card without an id";
  const problems = descriptionProblems(card);
  if (card.must_contain !== undefined && (!Array.isArray(card.must_contain) || card.must_contain.some((m) => typeof m !== "string" || m.trim().length < 12))) {
    problems.push("must_contain must be a list of phrases of 12 or more characters each");
  }
  if (card.official_site !== undefined && typeof card.official_site !== "boolean") problems.push("official_site must be true or false (true: the address is the publisher's own site)");
  if (upload !== undefined && typeof upload !== "boolean") problems.push("upload must be true or false (true: the file was downloaded by hand and will be uploaded)");
  if (typeof card.url === "string" && card.url.startsWith("https://") && !URL.canParse(card.url)) problems.push("url is not an address a browser could open");
  if (problems.length > 0) return { request: null, name, problems };

  const asked = card as Asked;
  const holders = (
    await db.query<{ id: string | null; url: string | null; request: number | null; sameId: boolean }>(
      `select id, url, null::int as request, id = $1 as "sameId" from sources where id = $1 or url = $2
       union all
       select null, null, id::int, card ->> 'id' = $1 from source_requests
       where (card ->> 'id' = $1 or card ->> 'url' = $2) and state <> 'REFUSED' and state <> 'SAVED' and id is distinct from $3`,
      [asked.id, asked.url, change ?? null],
    )
  ).rows;
  for (const h of holders) {
    if (h.request === null) problems.push(h.sameId ? `"${asked.id}" is already in the library` : `this address is already in the library as "${h.id}"`);
    else problems.push(h.sameId ? `"${asked.id}" is already asked for (request ${h.request})` : `this address is already asked for (request ${h.request})`);
  }
  if (problems.length === 0) problems.push(...(await whoPublishes(db, asked)));
  if (problems.length > 0) return { request: null, name, problems };

  // A request that is to have a file keeps the whole file it has when its card is changed, and waits for one
  // when it has none; a request that is to be fetched lets go of its file.
  const queued = await db.query<{ id: number }>(
    change === undefined
      ? `insert into source_requests (card, state) values ($1, case when $2 then 'AWAITING_FILE' else 'WAITING' end) returning id::int as id`
      : `update source_requests set card = $1, ${BACK_IN_LINE},
           uploaded = case when $2 and uploaded_sha256 is not null then uploaded end, uploaded_sha256 = case when $2 then uploaded_sha256 end,
           state = case when $2 and uploaded_sha256 is null then 'AWAITING_FILE' else 'WAITING' end
         where id = $3 and ${OPEN} returning id::int as id`,
    change === undefined ? [JSON.stringify(asked), upload === true] : [JSON.stringify(asked), upload === true, change],
  );
  if (!queued.rows[0]) return { request: null, name, problems: ["this request can no longer be changed"] };
  return { request: queued.rows[0].id, name, problems: [] };
}

// Asks for every source of a prepared list: a JSON list of cards. Each card is answered for by itself, so one
// that is refused does not hold back the others.
export async function askForList(db: Db, text: string): Promise<Answer[]> {
  const unread = (problem: string): Answer[] => [{ request: null, name: "the list", problems: [problem] }];
  let list: unknown;
  try {
    list = JSON.parse(text);
  } catch (e) {
    return unread(`it could not be read as JSON: ${(e as Error).message}`);
  }
  if (!Array.isArray(list)) return unread("it must be a JSON list of cards: [ { … }, { … } ]");
  if (list.length === 0) return unread("it holds no cards");
  const answers: Answer[] = [];
  for (const [i, item] of list.entries()) {
    const answer = await askFor(db, item);
    answers.push(answer.name === "a card without an id" ? { ...answer, name: `item ${i + 1}` } : answer);
  }
  return answers;
}

// Bytes are a file once they have all arrived and their hash is recorded (finishUpload).
const REQUEST = `id::int as id, card, state, uploaded_sha256 is not null as "hasFile", case when uploaded_sha256 is null then 0 else octet_length(uploaded) end as "fileSize",
  asked_at as "askedAt", finished_at as "finishedAt", outcome`;

export const getRequest = async (db: Db, id: number): Promise<SourceRequest | null> =>
  (await db.query<SourceRequest>(`select ${REQUEST} from source_requests where id = $1`, [id])).rows[0] ?? null;

// The latest requests, newest first: what waits, and what came of the rest.
export const listRequests = async (db: Db): Promise<SourceRequest[]> => (await db.query<SourceRequest>(`select ${REQUEST} from source_requests order by id desc limit 50`)).rows;

// Takes the next part of a file the advisor's browser downloaded. The first part (at 0) starts the file over.
// A part is taken only where the file so far ends, so parts cannot arrive twice or out of order. Gives how
// much of the file has arrived.
// ponytail: each part rewrites the bytes that arrived before it, about sixty rewrites for the largest file.
// Keep the parts as rows and join them at the end if files of hundreds of megabytes are ever sent.
export async function attachPart(db: Db, request: number, at: number, part: Uint8Array): Promise<number> {
  const taking = "This request does not take a file now.";
  if (!Number.isSafeInteger(request) || !Number.isSafeInteger(at) || at < 0) throw new Error(taking);
  if (at + part.length > UPLOAD_LIMIT) throw new Error("The file is larger than 40 MB.");
  const { rows } = await db.query<{ size: number }>(
    `update source_requests set uploaded = case when $2::int = 0 then $3::bytea else uploaded || $3::bytea end, uploaded_sha256 = null
     where id = $1 and ${OPEN} and ($2::int = 0 or (uploaded_sha256 is null and octet_length(uploaded) = $2::int)) returning octet_length(uploaded) as size`,
    [request, at, part],
  );
  if (rows[0]) return rows[0].size;
  const there = await db.query(`select 1 from source_requests where id = $1 and ${OPEN}`, [request]);
  throw new Error(there.rows.length > 0 ? "This part does not follow what has arrived of the file. Send the file again." : taking);
}

// The file is all there: what arrived has the hash the browser counted of the file it read. The request now
// waits for its run.
export async function finishUpload(db: Db, request: number, sha256: string): Promise<void> {
  const { rows } =
    Number.isSafeInteger(request) && /^[0-9a-f]{64}$/.test(sha256)
      ? await db.query(`update source_requests set state = 'WAITING', ${BACK_IN_LINE}, uploaded_sha256 = $2 where id = $1 and ${OPEN} and encode(sha256(uploaded), 'hex') = $2 returning 1`, [request, sha256])
      : { rows: [] };
  if (rows.length === 0) throw new Error("The file did not arrive whole. Send it again.");
}

// Puts a refused request back in the queue as it is, with the file it has. One whose new file did not arrive
// whole waits for the file instead.
export async function askAgain(db: Db, request: number): Promise<void> {
  const { rows } = await db.query(
    `update source_requests set ${BACK_IN_LINE}, state = case when uploaded is not null and uploaded_sha256 is null then 'AWAITING_FILE' else 'WAITING' end
     where id = $1 and state = 'REFUSED' returning 1`,
    [request],
  );
  if (rows.length === 0) throw new Error("Only a refused request can be asked again.");
}

export async function dropRequest(db: Db, request: number): Promise<void> {
  const { rows } = await db.query(`delete from source_requests where id = $1 and ${OPEN} returning 1`, [request]);
  if (rows.length === 0) throw new Error("Only a request that is refused, or waits for its file, can be removed.");
}

// Whether the caller may start the scheduled job: it holds the key whose hash the project's owner recorded.
export async function mayWork(db: Db, authorization: string | null): Promise<boolean> {
  const key = /^Bearer (.+)$/.exec(authorization ?? "")?.[1];
  if (!key) return false;
  const { rows } = await db.query(`select 1 from job_keys where job = 'sources' and sha256 = $1`, [createHash("sha256").update(key).digest("hex")]);
  return rows.length > 0;
}

type Done = { state: "SAVED" | "REFUSED"; outcome: string };
const refused = (outcome: string): Done => ({ state: "REFUSED", outcome });
const KINDS: Record<string, string> = { "text/html": "a web page", "text/xml": "an XML file", "application/xml": "an XML file", "application/json": "a JSON file" };

// Brings the document of one request into the library, or says why not. Nothing is saved of an answer that is
// not the document: an error, a block page, a file the app cannot read.
async function bring(db: Db, card: Asked, uploaded: Uint8Array | null, fetcher: Fetcher, models?: Gateway): Promise<Done> {
  const count = async () => (await db.query<{ n: number }>(`select count(*)::int as n from passages p join source_versions v on v.id = p.source_version_id where v.source_id = $1`, [card.id])).rows[0].n;
  const saved = async () => {
    const { toEmbed } = await settle(db, card.id, models);
    return { state: "SAVED" as const, outcome: `Saved with ${(await count()).toLocaleString("en-CA")} passages.${toEmbed > 0 ? ` ${toEmbed.toLocaleString("en-CA")} passages of the library cannot be found by meaning yet, only by words.` : ""}` };
  };
  // An earlier run saved the copy and was stopped before it was done with it: this run finishes it. A source
  // of that name from another address is another document, added since the request was made.
  const there = (await db.query<{ url: string }>(`select url from sources where id = $1`, [card.id])).rows[0];
  if (there) return there.url === card.url ? saved() : refused(`"${card.id}" is already in the library, from another address. Give this source an id of its own.`);

  let got: Fetched;
  if (uploaded) got = { status: 200, contentType: "", finalUrl: card.url, lastModified: null, bytes: uploaded };
  else {
    try {
      got = await fetcher(card.url);
    } catch (e) {
      return refused(`The official address did not answer: ${(e as Error).message}.`);
    }
  }
  // What the document is called in a refusal: a file the advisor sent, or what the address returned.
  const [document, arrival] = uploaded ? ["The file", "The file"] : ["What the official address returned", "What came"];
  if (got.status !== 200) return refused(`The official address answered HTTP ${got.status}. If the page opens in your browser, download it there and upload the file to this request.`);
  if (got.bytes.length < SMALLEST) return refused(`${arrival} is only ${got.bytes.length} bytes: not a document.`);
  const format = formatOf(got.contentType, got.bytes);
  const split = splitterFor(format);
  if (!split) {
    return refused(
      uploaded
        ? "The app cannot tell what kind of file this is. It reads a saved web page (a file that opens with <!doctype html>) and a PDF."
        : `The app cannot read a file of ${format ? `the kind ${format}` : "a kind the address does not name"}. It reads web pages, PDFs, and the XML and JSON of the federal and Ontario law sites.`,
    );
  }
  if (format === "application/pdf") {
    if (Buffer.from(got.bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") return refused("The official address says it serves a PDF, but the file does not open as one: it is a block page or an error page.");
  } else {
    // Any other file is text, and a site's block page is text too. Only the phrases tell them apart.
    if (!card.must_contain?.length) return refused(`This is ${KINDS[format]}, and the request gives no phrases the real document has to contain. Without them a block page could be saved in its place. Give one to three phrases and ask again.`);
    let missing: string[];
    try {
      missing = missingPhrases(got.bytes, card.must_contain, format === "application/json");
    } catch (e) {
      return refused(`${document} cannot be read as ${KINDS[format]}: ${(e as Error).message}.`);
    }
    if (missing.length > 0) return refused(`${document} does not contain ${missing.map((m) => `“${m}”`).join(", ")}: it is a block page or another document.`);
  }
  let passages: Passage[];
  try {
    passages = await split(got.bytes);
  } catch (e) {
    return refused(`The document cannot be cut into passages: ${(e as Error).message}.`);
  }

  // The source and its copy are stored in one statement: there is no source without a copy.
  const copy = await db.query<{ id: string }>(
    `with source as (
       insert into sources (id, url, title, publisher, publisher_group, authority_level, status, jurisdiction, topics, collector_note, contract_bound, must_contain)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id
     )
     insert into source_versions (source_id, sha256, bytes, content_type, final_url, retrieved_at, retrieved_via, currency_note, http_last_modified)
     select id, $13, $14, $15, $16, now(), $17, $18, $19 from source returning id`,
    [
      card.id, card.url, card.title, card.publisher, card.publisher_group, card.authority_level, card.status, card.jurisdiction, card.topics, card.covers, card.contract_bound ?? false, card.must_contain ?? [],
      createHash("sha256").update(got.bytes).digest("hex"), got.bytes, got.contentType, got.finalUrl, uploaded ? "browser download" : "queue", card.currency_note, got.lastModified,
    ],
  );
  await storePassages(db, copy.rows[0].id, passages);
  return saved();
}

// One run of the scheduled job: takes the request that has waited longest and brings its document. Null when
// nothing waits. Two runs at once never take the same request: taking it is a single statement.
export async function workOne(db: Db, fetcher: Fetcher, models?: Gateway): Promise<({ request: number; id: string } & Done) | null> {
  await db.query(
    `update source_requests set state = 'REFUSED', finished_at = now(), outcome = 'The run that took this request was cut short before it finished. Ask again.'
     where state = 'WORKING' and started_at < now() - interval '${ABANDONED}'`,
  );
  const mine = (
    await db.query<{ id: number; card: Asked; uploaded: Uint8Array | null; since: string }>(
      `update source_requests set state = 'WORKING', started_at = now(), finished_at = null, outcome = null
       where id = (select id from source_requests where state = 'WAITING' order by id limit 1 for update skip locked)
       returning id::int as id, card, case when uploaded_sha256 is not null then uploaded end as uploaded, started_at::text as since`,
    )
  ).rows[0];
  if (!mine) return null;
  let done: Done;
  try {
    done = await bring(db, mine.card, mine.uploaded, fetcher, models);
  } catch (e) {
    done = refused(`The app failed while it was saving the document: ${(e as Error).message}. Ask again.`);
  }
  // The copy now holds the bytes of a file that was uploaded; the request lets go of them. The run writes only
  // over its own taking of the request: one that was given up on, and asked again since, belongs to another run.
  await db.query(
    `update source_requests set state = $2, outcome = $3, finished_at = now(),
       uploaded = case when $2 = 'SAVED' then null else uploaded end, uploaded_sha256 = case when $2 = 'SAVED' then null else uploaded_sha256 end
     where id = $1 and state = 'WORKING' and started_at::text = $4`,
    [mine.id, done.state, done.outcome, mine.since],
  );
  return { request: mine.id, id: mine.card.id, ...done };
}
