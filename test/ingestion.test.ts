import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshDb } from "./db";
import { REPO } from "./library";
import { scripted } from "./models";
import { gateway } from "@/lib/gateway";
import { UPLOAD_LIMIT, askAgain, askFor, askForList, attachPart, dropRequest, finishUpload, getRequest, listRequests, mayWork, workOne } from "@/lib/ingestion";
import { readUnit, tableOfContents } from "@/lib/passages";
import { search } from "@/lib/search";
import { getSource, savedPdf } from "@/lib/sources";
import type { Fetched, Fetcher } from "@/lib/versions";

const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const collected = (file: string) => readFileSync(join(REPO, "sources", "raw", file));

// A made-up page as its publisher serves it: long enough to be a document, with words nothing else here has.
const RATE = "The lower rate applies to active business income of a made-up corporation.";
const page = (title = "Made-up guide", ...paragraphs: string[]) =>
  `<!doctype html><html><body><main><h1>${title}</h1><h2>Rates</h2>${[RATE, ...paragraphs, ...Array.from({ length: 20 }, (_, i) => `Filler paragraph ${i + 1} says nothing of its own and only makes the page as long as a real one.`)].map((p) => `<p>${p}</p>`).join("")}</main></body></html>`;
// What a site sends in place of the document when it takes the request for a robot's.
const BLOCK_PAGE = `<!doctype html><html><body><main><h1>Access denied</h1>${Array.from({ length: 30 }, () => "<p>Your request looks automated. Enable JavaScript and cookies to continue to the site.</p>").join("")}</main></body></html>`;

let db: PGlite;
let made = 0;
// A card as the advisor fills it in. The site is said to be the publisher's own, so that only the tests about
// that rule have to think of it.
const card = (over: Record<string, unknown> = {}) => {
  made++;
  return {
    id: `made-up-${made}`,
    url: `https://www.canada.ca/made-up/${made}.html`,
    title: `Made-up guide ${made}`,
    publisher: "Canada Revenue Agency",
    publisher_group: "CRA",
    authority_level: "B1_CRA",
    status: "CURRENT",
    jurisdiction: ["CA"],
    topics: ["corporate-surplus"],
    currency_note: "Date modified: 2026-10-20",
    covers: "A page used in tests.",
    must_contain: ["Made-up guide"],
    official_site: true,
    ...over,
  };
};

// The web: what each address answers. An address that is not listed does not answer. `asked` keeps the calls.
function web(pages: Record<string, Partial<Fetched> & { body?: string | Uint8Array }> = {}) {
  const asked: string[] = [];
  const fetcher: Fetcher = async (url) => {
    asked.push(url);
    const p = pages[url];
    if (!p) throw new Error("getaddrinfo ENOTFOUND");
    return { status: 200, contentType: "text/html", finalUrl: url, lastModified: null, bytes: Buffer.from(p.body ?? ""), ...p, ...(p.body === undefined ? {} : { bytes: Buffer.from(p.body) }) };
  };
  return { fetcher, asked };
}
// One run of the scheduled job, with the models at hand as they are in production.
const run = (fetcher: Fetcher) => workOne(db, fetcher, gateway(db, scripted()));
// Asks for a source and has the scheduled job run once. Gives what the run said.
async function added(over: Record<string, unknown>, answer: Partial<Fetched> & { body?: string | Uint8Array }) {
  const c = card(over);
  const asked = await askFor(db, c);
  expect(asked.problems).toEqual([]);
  const done = await run(web({ [c.url]: answer }).fetcher);
  return { card: c, request: asked.request!, done: done! };
}
const stateOf = async (request: number) => (await getRequest(db, request))!.state;

beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.close(); });
// Each test starts with nothing waiting, so a run takes that test's own request. What was saved stays.
beforeEach(async () => { await db.query(`delete from source_requests where state <> 'SAVED'`); });

describe("asking for a source", () => {
  it("puts a whole card in the queue, where it waits for the next run", async () => {
    const c = card();
    const asked = await askFor(db, c);

    expect(asked).toMatchObject({ name: c.id, problems: [] });
    expect(await getRequest(db, asked.request!)).toMatchObject({ state: "WAITING", card: { id: c.id, url: c.url, title: c.title, authority_level: "B1_CRA" }, outcome: null });
    // Nothing is in the library until a run has brought the document.
    expect(await getSource(db, c.id)).toBeNull();
  });

  it("refuses a card with a field missing or outside the fixed lists, and names every problem", async () => {
    const asked = await askFor(db, card({ title: " ", publisher: undefined, authority_level: "BLOG", status: "PROBABLY_CURRENT", topics: ["sales-tips"], jurisdiction: [], url: "http://example.com/a.html", must_contain: ["cda"] }));

    expect(asked.request).toBeNull();
    expect(asked.problems).toEqual([
      "url must start with https://",
      "title is required",
      "publisher is required",
      'authority_level "BLOG" is not allowed; use one of A1_STATUTE, A2_CASELAW, B1_CRA, B2_REGULATOR, C1_INDUSTRY, C2_CARRIER, D1_MGA, D2_SECONDARY',
      'status "PROBABLY_CURRENT" is not allowed; use one of CURRENT, PROPOSED, ARCHIVED, REPEALED, SUPERSEDED, UNKNOWN',
      'jurisdiction must be a non-empty list, e.g. ["CA"] or ["CA","ON"]',
      "topics must be a non-empty list from buy-sell, key-person, corporate-surplus, estate-liquidity, general-tax, insurance-law, licensing-conduct, privacy-marketing",
      "must_contain must be a list of phrases of 12 or more characters each",
    ]);
    expect(await listRequests(db)).toEqual([]);
    // What is not a card at all is refused the same way, not with a crash.
    expect((await askFor(db, "https://www.canada.ca/a.html")).problems.length).toBeGreaterThan(5);
    expect((await askFor(db, null)).request).toBeNull();
  });

  it("makes the id from the title when none is given", async () => {
    const asked = await askFor(db, card({ id: "", title: "T2 Schedule 53: General Rate Income Pool (GRIP) Calculation" }));

    expect(asked).toMatchObject({ name: "t2-schedule-53-general-rate-income-pool-grip-calculation", problems: [] });
  });

  it("refuses a source the library already holds, by id or by address, and one that is already asked for", async () => {
    const { card: saved } = await added({}, { body: page() });
    expect((await getSource(db, saved.id))!.versions).toHaveLength(1);

    expect((await askFor(db, card({ id: saved.id }))).problems).toEqual([`"${saved.id}" is already in the library`]);
    expect((await askFor(db, card({ url: saved.url }))).problems).toEqual([`this address is already in the library as "${saved.id}"`]);

    const waiting = card();
    const first = await askFor(db, waiting);
    expect((await askFor(db, card({ id: waiting.id }))).problems).toEqual([`"${waiting.id}" is already asked for (request ${first.request})`]);
    expect((await askFor(db, card({ url: waiting.url }))).problems).toEqual([`this address is already asked for (request ${first.request})`]);
  });

  it("takes a site the library does not know only as secondary commentary, unless the advisor says it is the publisher's own", async () => {
    // The library holds a source from www.canada.ca at the level of CRA guidance (the test above saved it).
    const from = (host: string, authority_level: string, official_site?: boolean) => askFor(db, card({ url: `https://${host}/made-up/${made + 1}.html`, authority_level, official_site }));
    const unknown = (host: string, level: string) =>
      `the library holds no source from ${host} at the level "${level}" or above. If this is the publisher's own site, say so: tick "This address is the publisher's own site" (in a list: "official_site": true). An article about a rule written by anyone else is secondary commentary and goes in at the level "Secondary commentary" (D2_SECONDARY)`;

    // A law firm's article cannot come in as CRA guidance or as carrier material; it can as commentary.
    expect((await from("www.made-up-law-firm.example", "B1_CRA")).problems).toEqual([unknown("made-up-law-firm.example", "CRA guidance")]);
    expect((await from("www.made-up-law-firm.example", "C2_CARRIER")).problems).toEqual([unknown("made-up-law-firm.example", "Carrier material")]);
    expect((await from("www.made-up-law-firm.example", "D2_SECONDARY")).problems).toEqual([]);

    // A site the library knows at a level gives sources at that level and below it, with or without "www."...
    expect((await from("www.canada.ca", "B1_CRA")).problems).toEqual([]);
    expect((await from("canada.ca", "B2_REGULATOR")).problems).toEqual([]);
    expect((await from("www.canada.ca", "C2_CARRIER")).problems).toEqual([]);
    // ...and not above it: CRA's site is not where statutes are published.
    expect((await from("www.canada.ca", "A1_STATUTE")).problems).toEqual([unknown("canada.ca", "Statute or regulation")]);

    // The first source of a new carrier comes in on the advisor's word.
    expect((await from("www.made-up-carrier.example", "C2_CARRIER", true)).problems).toEqual([]);
  });
});

describe("the scheduled job", () => {
  it("takes one request per run, in the order asked, and saves the document byte for byte with its hash", async () => {
    const [first, second] = [card(), card({ status: "ARCHIVED", contract_bound: true })];
    // The bytes are kept as they came, whatever they are: here a page with a byte order mark and odd spaces.
    const served = Buffer.from(`﻿${page()} \r\n`);
    await askFor(db, first);
    const later = await askFor(db, second);
    const net = web({ [first.url]: { body: served, lastModified: "Tue, 20 Oct 2026 14:00:00 GMT" }, [second.url]: { body: page() } });

    const done = await run(net.fetcher);
    expect(done).toMatchObject({ id: first.id, state: "SAVED", outcome: "Saved with 23 passages." });
    expect(net.asked).toEqual([first.url]);
    expect(await stateOf(later.request!)).toBe("WAITING");

    const source = (await getSource(db, first.id))!;
    expect(source).toMatchObject({ url: first.url, title: first.title, publisher: "Canada Revenue Agency", publisherGroup: "CRA", authorityLevel: "B1_CRA", status: "CURRENT", jurisdiction: ["CA"], topics: ["corporate-surplus"], collectorNote: "A page used in tests.", contractBound: false, visibility: "PRIVATE" });
    expect(source.versions).toHaveLength(1);
    expect(source.versions[0]).toMatchObject({ sha256: sha(served), byteSize: served.length, contentType: "text/html", retrievedVia: "queue", currencyNote: "Date modified: 2026-10-20" });

    expect(await run(net.fetcher)).toMatchObject({ id: second.id, state: "SAVED" });
    expect(await getSource(db, second.id)).toMatchObject({ status: "ARCHIVED", contractBound: true });
    // With nothing waiting a run does nothing, and asks no address.
    expect(await run(net.fetcher)).toBeNull();
    expect(net.asked).toEqual([first.url, second.url]);
  });

  it("cuts the new source into passages, so it can be read and searched at once", async () => {
    const { card: c, request } = await added({}, { body: page("Made-up guide", "A dividend refund is paid from the made-up refundable pool.") });

    expect((await getSource(db, c.id))!.versions[0].passages).toBe(24);
    expect((await tableOfContents(db, c.id))!.entries.map((e) => e.text)).toEqual(["Made-up guide", "Rates"]);
    expect((await readUnit(db, c.id, "made-up-guide"))!.passages.map((p) => p.text)).toContain(RATE);
    expect((await search(db, '"made-up refundable pool"')).hits.map((h) => h.sourceId)).toEqual([c.id]);
    // The queue says what came of the request, and keeps saying it.
    expect(await getRequest(db, request)).toMatchObject({ state: "SAVED", outcome: "Saved with 24 passages.", hasFile: false });
  });

  it("has the embedding model read the new passages when it is at hand, so the source is found by meaning too", async () => {
    const c = card();
    await askFor(db, c);
    const models = gateway(db, scripted({ alike: [["made-up surplus stripping", "taking money out of the made-up company"]] }));

    expect(await workOne(db, web({ [c.url]: { body: page("Made-up guide", "Taking money out of the made-up company is taxed as a dividend.") } }).fetcher, models)).toMatchObject({ state: "SAVED" });
    expect((await search(db, "made-up surplus stripping", {}, models)).hits.map((h) => h.sourceId)).toContain(c.id);
  });

  it("refuses a web page or an XML file without check phrases, or with a phrase missing: a block page is not saved", async () => {
    const refused = async (over: Record<string, unknown>, answer: Parameters<typeof added>[1], why: string) => {
      const { card: c, done } = await added(over, answer);
      expect(done).toMatchObject({ id: c.id, state: "REFUSED", outcome: why });
      expect(await getSource(db, c.id)).toBeNull();
    };

    await refused({ must_contain: [] }, { body: page() }, "This is a web page, and the request gives no phrases the real document has to contain. Without them a block page could be saved in its place. Give one to three phrases and ask again.");
    await refused({ must_contain: undefined }, { body: page() }, expect.stringContaining("gives no phrases") as unknown as string);
    await refused({}, { body: BLOCK_PAGE }, "What the official address returned does not contain “Made-up guide”: it is a block page or another document.");
    await refused({ must_contain: ["Made-up guide", "capital dividend account"] }, { body: page() }, "What the official address returned does not contain “capital dividend account”: it is a block page or another document.");

    // A federal regulation as Justice Laws serves it.
    const regulation = collected("ca-casl-reg-gic.xml");
    const law = { url: "https://laws-lois.justice.gc.ca/eng/XML/SOR-2013-221.xml", authority_level: "A1_STATUTE", title: "Electronic Commerce Protection Regulations" };
    await refused({ ...law, must_contain: [] }, { body: regulation, contentType: "text/xml" }, expect.stringContaining("This is an XML file, and the request gives no phrases") as unknown as string);
    await refused({ ...law, must_contain: ["Income Tax Regulations"] }, { body: regulation, contentType: "text/xml" }, expect.stringContaining("does not contain “Income Tax Regulations”") as unknown as string);

    const { card: c, done } = await added({ ...law, must_contain: ["Electronic Commerce Protection Regulations"] }, { body: regulation, contentType: "text/xml" });
    expect(done).toMatchObject({ state: "SAVED", outcome: "Saved with 169 passages." });
    expect((await getSource(db, c.id))!.versions[0]).toMatchObject({ sha256: sha(regulation), byteSize: regulation.length, contentType: "text/xml" });
  });

  it("saves a PDF without phrases, and refuses a file that only claims to be one", async () => {
    const pdf = collected("car-empire-capital-dividend-account.pdf");
    const { card: c, done } = await added({ must_contain: undefined, url: "https://www.canada.ca/made-up/form.pdf" }, { body: pdf, contentType: "application/pdf" });

    expect(done).toMatchObject({ state: "SAVED" });
    expect(Buffer.from((await savedPdf(db, c.id))!).equals(pdf)).toBe(true);
    expect((await getSource(db, c.id))!.versions[0]).toMatchObject({ sha256: sha(pdf), isPdf: true });

    const fake = await added({ must_contain: undefined }, { body: BLOCK_PAGE, contentType: "application/pdf" });
    expect(fake.done).toMatchObject({ state: "REFUSED", outcome: "The official address says it serves a PDF, but the file does not open as one: it is a block page or an error page." });
    expect(await getSource(db, fake.card.id)).toBeNull();
  });

  it("saves nothing of an answer that is not a document the app can read, and goes on to the next request", async () => {
    const outcomes: string[] = [];
    for (const answer of [
      { body: page(), status: 403 },
      undefined,
      { body: "<main><h1>Made-up guide</h1></main>" },
      { body: page(), contentType: "application/msword" },
      { body: page().replace("<main>", "<div>").replace("</main>", "</div>") },
      { body: `<!doctype html><html><head><title>Made-up guide</title></head><body><nav>${"<a href='/'>Home</a>".repeat(100)}</nav><main> </main></body></html>` },
    ]) {
      const c = card();
      await askFor(db, c);
      const done = (await run(web(answer ? { [c.url]: answer } : {}).fetcher))!;
      expect(done.state).toBe("REFUSED");
      expect(await getSource(db, c.id)).toBeNull();
      outcomes.push(done.outcome);
    }
    expect(outcomes).toEqual([
      "The official address answered HTTP 403. If the page opens in your browser, download it there and upload the file to this request.",
      "The official address did not answer: getaddrinfo ENOTFOUND.",
      "What came is only 35 bytes: not a document.",
      "The app cannot read a file of the kind application/msword. It reads web pages, PDFs, and the XML and JSON of the federal and Ontario law sites.",
      "The document cannot be cut into passages: this page does not mark its main part.",
      "The document cannot be cut into passages: this page has no words in its main part.",
    ]);
    // A request that was refused does not stand in the way of the one after it.
    const { done } = await added({}, { body: page() });
    expect(done.state).toBe("SAVED");
  });

  it("says so when a run was cut short, and leaves the request to be asked again", async () => {
    const c = card();
    const asked = await askFor(db, c);
    // A run that never comes back: the host stopped it.
    void workOne(db, () => new Promise(() => {}));
    await expect.poll(() => stateOf(asked.request!)).toBe("WORKING");
    // A second run started meanwhile does not take the same request.
    expect(await run(web().fetcher)).toBeNull();
    expect(await stateOf(asked.request!)).toBe("WORKING");

    // No run lasts as long as six minutes: after that the request is known to be abandoned.
    await db.query(`update source_requests set started_at = now() - interval '7 minutes' where id = $1`, [asked.request]);
    expect(await run(web().fetcher)).toBeNull();
    expect(await getRequest(db, asked.request!)).toMatchObject({ state: "REFUSED", outcome: "The run that took this request was cut short before it finished. Ask again." });

    await askAgain(db, asked.request!);
    expect(await run(web({ [c.url]: { body: page() } }).fetcher)).toMatchObject({ id: c.id, state: "SAVED" });
  });

  it("finishes a source that an earlier run saved and did not get to cut", async () => {
    const c = card();
    const asked = await askFor(db, c);
    // The run saved the copy and was stopped before the passages were stored.
    const stopped = Object.assign(Object.create(db), { query: (text: string, params?: unknown[]) => (/insert into passages/.test(text) ? Promise.reject(new Error("the function was stopped")) : db.query(text, params)) }) as PGlite;
    expect(await workOne(stopped, web({ [c.url]: { body: page() } }).fetcher)).toMatchObject({ state: "REFUSED", outcome: "The app failed while it was saving the document: the function was stopped. Ask again." });
    expect((await getSource(db, c.id))!.versions[0].passages).toBe(0);

    await askAgain(db, asked.request!);
    const net = web();
    expect(await run(net.fetcher)).toMatchObject({ state: "SAVED", outcome: "Saved with 23 passages." });
    // The copy that is saved is the one that is cut: the address is not asked a second time.
    expect(net.asked).toEqual([]);
    expect((await getSource(db, c.id))!.versions).toHaveLength(1);
  });

  it("refuses a request whose id another source took while it waited", async () => {
    const [mine, theirs] = [card(), card()];
    await askFor(db, mine);
    // The loader brought a source of the same name from another address before this request's turn came.
    await db.query(`update source_requests set card = jsonb_set(card, '{id}', to_jsonb($1::text)) where card ->> 'id' = $2`, [mine.id, theirs.id]);
    await askFor(db, theirs);
    await db.query(`update source_requests set card = jsonb_set(card, '{id}', to_jsonb($1::text)) where card ->> 'id' = $2`, [mine.id, theirs.id]);
    const net = web({ [mine.url]: { body: page() }, [theirs.url]: { body: page() } });

    expect(await run(net.fetcher)).toMatchObject({ id: mine.id, state: "SAVED" });
    expect(await run(net.fetcher)).toMatchObject({ id: mine.id, state: "REFUSED", outcome: `"${mine.id}" is already in the library, from another address. Give this source an id of its own.` });
    expect((await getSource(db, mine.id))!.url).toBe(mine.url);
    expect((await getSource(db, mine.id))!.versions).toHaveLength(1);
  });

  it("lets a run that was given up on write nothing over the run that took its place", async () => {
    const c = card();
    const asked = await askFor(db, c);
    // Two addresses that answer when the test lets them.
    let [answerFirst, answerSecond]: ((got: Fetched) => void)[] = [];
    const first = workOne(db, () => new Promise((answer) => { answerFirst = answer; }));
    await expect.poll(() => stateOf(asked.request!)).toBe("WORKING");
    await db.query(`update source_requests set started_at = now() - interval '7 minutes' where id = $1`, [asked.request]);
    expect(await run(web().fetcher)).toBeNull();
    await askAgain(db, asked.request!);
    const second = workOne(db, () => new Promise((answer) => { answerSecond = answer; }));
    await expect.poll(() => stateOf(asked.request!)).toBe("WORKING");

    // The first run comes back at last, with a refusal. The request is the second run's now.
    answerFirst({ status: 403, contentType: "text/html", finalUrl: c.url, lastModified: null, bytes: Buffer.from(BLOCK_PAGE) });
    expect(await first).toMatchObject({ state: "REFUSED" });
    expect(await stateOf(asked.request!)).toBe("WORKING");
    answerSecond({ status: 200, contentType: "text/html", finalUrl: c.url, lastModified: null, bytes: Buffer.from(page()) });
    expect(await second).toMatchObject({ state: "SAVED" });
    expect(await getRequest(db, asked.request!)).toMatchObject({ state: "SAVED", outcome: expect.stringContaining("Saved with 23 passages.") });
  });

  it("starts only for the holder of the job's key", async () => {
    // The project's owner writes the hash of the scheduler's key; the app can only read it.
    await db.exec(`reset role; insert into job_keys (job, sha256) values ('sources', '${sha("the scheduler's key")}'); set role app_server`);

    expect(await mayWork(db, "Bearer the scheduler's key")).toBe(true);
    expect(await mayWork(db, "Bearer another key")).toBe(false);
    expect(await mayWork(db, `Bearer ${sha("the scheduler's key")}`)).toBe(false);
    expect(await mayWork(db, "the scheduler's key")).toBe(false);
    expect(await mayWork(db, "Bearer ")).toBe(false);
    expect(await mayWork(db, null)).toBe(false);
    await expect(db.query(`update job_keys set sha256 = $1`, [sha("mine")])).rejects.toThrow(/permission denied/);
  });
});

describe("a file the advisor downloaded by hand", () => {
  // The file goes up in parts, as a browser sends it.
  async function upload(request: number, bytes: Uint8Array, part = 20_000) {
    for (let at = 0; at < bytes.length; at += part) await attachPart(db, request, at, bytes.subarray(at, at + part));
    await finishUpload(db, request, sha(bytes));
  }

  it("is saved with its official address and as a browser download, without the address being asked", async () => {
    const pdf = collected("car-empire-capital-dividend-account.pdf");
    const c = card({ url: "https://www.made-up-carrier.example/advisor/cda.pdf", authority_level: "C2_CARRIER", must_contain: undefined, upload: true });
    const asked = await askFor(db, c);
    expect(await getRequest(db, asked.request!)).toMatchObject({ state: "AWAITING_FILE", hasFile: false });
    // Until the file is there, a run has nothing to do.
    const net = web();
    expect(await run(net.fetcher)).toBeNull();

    await upload(asked.request!, pdf);
    expect(await getRequest(db, asked.request!)).toMatchObject({ state: "WAITING", hasFile: true, fileSize: pdf.length });
    expect(await run(net.fetcher)).toMatchObject({ id: c.id, state: "SAVED" });
    expect(net.asked).toEqual([]);

    const source = (await getSource(db, c.id))!;
    expect(source.url).toBe("https://www.made-up-carrier.example/advisor/cda.pdf");
    expect(source.versions[0]).toMatchObject({ sha256: sha(pdf), byteSize: pdf.length, retrievedVia: "browser download", contentType: "", isPdf: true });
    expect(source.versions[0].passages).toBeGreaterThan(10);
    expect(Buffer.from((await savedPdf(db, c.id))!).equals(pdf)).toBe(true);
    // The copy is the only place the bytes are held now.
    expect(await getRequest(db, asked.request!)).toMatchObject({ state: "SAVED", hasFile: false });
  });

  it("is held against the same rules: a saved web page needs its phrases, and a file of another kind is refused", async () => {
    const c = card({ upload: true, must_contain: ["capital dividend account"] });
    const asked = await askFor(db, c);
    await upload(asked.request!, Buffer.from(page()));
    expect(await run(web().fetcher)).toMatchObject({ state: "REFUSED", outcome: "The file does not contain “capital dividend account”: it is a block page or another document." });

    // The request keeps its file, so the phrases can be put right without sending it again.
    expect(await getRequest(db, asked.request!)).toMatchObject({ hasFile: true });
    expect((await askFor(db, { ...c, must_contain: ["Made-up guide"] }, asked.request!)).problems).toEqual([]);
    expect(await run(web().fetcher)).toMatchObject({ id: c.id, state: "SAVED" });
    expect((await getSource(db, c.id))!.versions[0]).toMatchObject({ retrievedVia: "browser download", sha256: sha(page()) });

    const other = await askFor(db, card({ upload: true }));
    await upload(other.request!, Buffer.from(`{\\rtf1 ${"A document typed in a word processor. ".repeat(60)}}`));
    expect(await run(web().fetcher)).toMatchObject({ state: "REFUSED", outcome: "The app cannot tell what kind of file this is. It reads a saved web page (a file that opens with <!doctype html>) and a PDF." });
  });

  it("is taken only whole and in order", async () => {
    const bytes = Buffer.from(page());
    const asked = await askFor(db, card({ upload: true }));
    const id = asked.request!;

    await attachPart(db, id, 0, bytes.subarray(0, 1000));
    // Part of a file is not a file: the request still waits for it, also after its card is changed.
    expect(await getRequest(db, id)).toMatchObject({ state: "AWAITING_FILE", hasFile: false, fileSize: 0 });
    expect((await askFor(db, { ...(await getRequest(db, id))!.card, upload: true }, id)).problems).toEqual([]);
    expect(await getRequest(db, id)).toMatchObject({ state: "AWAITING_FILE", hasFile: false });
    await attachPart(db, id, 0, bytes.subarray(0, 1000));
    await expect(attachPart(db, id, 2000, bytes.subarray(2000, 3000))).rejects.toThrow("This part does not follow what has arrived of the file. Send the file again.");
    await expect(attachPart(db, id, 1.5, bytes)).rejects.toThrow("This request does not take a file now.");
    await expect(finishUpload(db, id, sha(bytes))).rejects.toThrow("The file did not arrive whole. Send it again.");
    await attachPart(db, id, 1000, bytes.subarray(1000));
    // The bytes that arrived are not the file the browser read.
    await expect(finishUpload(db, id, sha("another file"))).rejects.toThrow("The file did not arrive whole. Send it again.");
    expect(await stateOf(id)).toBe("AWAITING_FILE");

    // Sending it again starts from the first part.
    await upload(id, bytes, 700);
    expect(await getRequest(db, id)).toMatchObject({ state: "WAITING", fileSize: bytes.length });
    // A request that is waiting for its run, or was saved, takes no more parts.
    await expect(attachPart(db, id, 0, bytes)).rejects.toThrow("This request does not take a file now.");
    await expect(attachPart(db, 987_654, 0, bytes)).rejects.toThrow("This request does not take a file now.");

    const large = await askFor(db, card({ upload: true }));
    await expect(attachPart(db, large.request!, 0, new Uint8Array(UPLOAD_LIMIT + 1))).rejects.toThrow("The file is larger than 40 MB.");
  });

  it("is let go of when the card is changed to have the address fetched", async () => {
    const c = card({ upload: true, must_contain: ["capital dividend account"] });
    const asked = await askFor(db, c);
    await upload(asked.request!, Buffer.from(page()));
    expect(await run(web().fetcher)).toMatchObject({ state: "REFUSED" });
    expect(await getRequest(db, asked.request!)).toMatchObject({ hasFile: true });

    expect((await askFor(db, { ...c, upload: false, must_contain: ["Made-up guide"] }, asked.request!)).problems).toEqual([]);
    expect(await getRequest(db, asked.request!)).toMatchObject({ state: "WAITING", hasFile: false });
    const net = web({ [c.url]: { body: page("Made-up guide", "The address serves a newer text than the file held.") } });
    expect(await run(net.fetcher)).toMatchObject({ state: "SAVED", outcome: "Saved with 24 passages." });
    expect(net.asked).toEqual([c.url]);
    expect((await getSource(db, c.id))!.versions[0].retrievedVia).toBe("queue");
  });

  it("is not worked from when a new file for a refused request stopped half way", async () => {
    const c = card({ upload: true, must_contain: ["capital dividend account"] });
    const asked = await askFor(db, c);
    const bytes = Buffer.from(page());
    await upload(asked.request!, bytes);
    expect(await run(web().fetcher)).toMatchObject({ state: "REFUSED" });

    // The advisor sends another file, and the connection drops after the first part.
    await attachPart(db, asked.request!, 0, bytes.subarray(0, 1000));
    expect(await getRequest(db, asked.request!)).toMatchObject({ state: "REFUSED", hasFile: false });
    await askAgain(db, asked.request!);
    expect(await stateOf(asked.request!)).toBe("AWAITING_FILE");
    expect(await run(web().fetcher)).toBeNull();
    // With the card changed to fetch the address instead, the half file is let go of.
    expect((await askFor(db, { ...c, upload: false, must_contain: ["Made-up guide"] }, asked.request!)).problems).toEqual([]);
    expect(await run(web({ [c.url]: { body: page() } }).fetcher)).toMatchObject({ state: "SAVED" });
    expect((await getSource(db, c.id))!.versions[0].retrievedVia).toBe("queue");
  });

  it("can stand in for an address that refused the app", async () => {
    const { card: c, request, done } = await added({}, { body: BLOCK_PAGE, status: 403 });
    expect(done.state).toBe("REFUSED");

    const bytes = Buffer.from(page());
    await attachPart(db, request, 0, bytes);
    await finishUpload(db, request, sha(bytes));
    expect(await run(web().fetcher)).toMatchObject({ id: c.id, state: "SAVED" });
    expect((await getSource(db, c.id))!.versions[0]).toMatchObject({ retrievedVia: "browser download", sha256: sha(bytes) });
  });
});

describe("a request that was refused", () => {
  it("can be asked again as it is, changed, or removed", async () => {
    const { card: c, request } = await added({ must_contain: ["capital dividend account"] }, { body: page() });
    expect(await stateOf(request)).toBe("REFUSED");

    // Asked again as it is, it is refused again.
    await askAgain(db, request);
    expect(await stateOf(request)).toBe("WAITING");
    expect(await run(web({ [c.url]: { body: page() } }).fetcher)).toMatchObject({ state: "REFUSED" });

    // A change is held against the same rules as a new request, and the request keeps its place.
    expect((await askFor(db, { ...c, status: "MAYBE" }, request)).problems).toEqual(['status "MAYBE" is not allowed; use one of CURRENT, PROPOSED, ARCHIVED, REPEALED, SUPERSEDED, UNKNOWN']);
    expect(await stateOf(request)).toBe("REFUSED");
    expect(await askFor(db, { ...c, must_contain: ["Made-up guide"], status: "ARCHIVED" }, request)).toMatchObject({ request, problems: [] });
    expect(await getRequest(db, request)).toMatchObject({ state: "WAITING", outcome: null, card: { status: "ARCHIVED" } });
    expect(await run(web({ [c.url]: { body: page() } }).fetcher)).toMatchObject({ id: c.id, state: "SAVED" });
    expect(await getSource(db, c.id)).toMatchObject({ status: "ARCHIVED" });

    // What is saved is no longer a request to change, ask again or remove.
    expect((await askFor(db, card(), request)).problems).toEqual(["this request can no longer be changed"]);
    await expect(askAgain(db, request)).rejects.toThrow("Only a refused request can be asked again.");
    await expect(dropRequest(db, request)).rejects.toThrow("Only a request that is refused, or waits for its file, can be removed.");

    const unwanted = await added({}, { body: BLOCK_PAGE });
    await dropRequest(db, unwanted.request);
    expect(await getRequest(db, unwanted.request)).toBeNull();
    expect(await getSource(db, c.id)).not.toBeNull();
  });
});

describe("sources asked for from a list", () => {
  it("reports on every item: the ones it queued, and the ones it refused with the reason", async () => {
    const [good, bad, twin, alsoGood] = [card(), card({ authority_level: "BLOG", title: "" }), card(), card({ id: undefined, title: "Made-up bulletin on shareholder loans" })];
    twin.id = good.id;

    const answers = await askForList(db, JSON.stringify([good, bad, twin, alsoGood, "https://www.canada.ca/x.html"]));
    expect(answers).toEqual([
      { request: expect.any(Number), name: good.id, problems: [] },
      { request: null, name: bad.id, problems: ["title is required", expect.stringContaining('authority_level "BLOG" is not allowed')] },
      { request: null, name: good.id, problems: [`"${good.id}" is already asked for (request ${answers[0].request})`] },
      { request: expect.any(Number), name: "made-up-bulletin-on-shareholder-loans", problems: [] },
      { request: null, name: "item 5", problems: expect.arrayContaining(["title is required"]) },
    ]);

    // The queue then says what came of each one that was queued, as its turn comes.
    const net = web({ [good.url]: { body: page() }, [alsoGood.url]: { body: BLOCK_PAGE } });
    expect(await run(net.fetcher)).toMatchObject({ id: good.id, state: "SAVED" });
    expect(await run(net.fetcher)).toMatchObject({ id: "made-up-bulletin-on-shareholder-loans", state: "REFUSED" });
    expect((await listRequests(db)).slice(0, 2).map((r) => [r.card.id, r.state, r.outcome])).toEqual([
      ["made-up-bulletin-on-shareholder-loans", "REFUSED", "What the official address returned does not contain “Made-up guide”: it is a block page or another document."],
      [good.id, "SAVED", "Saved with 23 passages."],
    ]);
  });

  it("answers for a card whose address cannot be read without dropping the rest of the list", async () => {
    const good = card();

    expect(await askForList(db, JSON.stringify([card({ id: "bad-address", url: "https://exa mple.com/a b.html" }), good]))).toEqual([
      { request: null, name: "bad-address", problems: ["url is not an address a browser could open"] },
      { request: expect.any(Number), name: good.id, problems: [] },
    ]);
  });

  it("says so when the text is not a list", async () => {
    expect(await askForList(db, "cra-folio, https://www.canada.ca/x.html")).toEqual([{ request: null, name: "the list", problems: [expect.stringMatching(/^it could not be read as JSON: /)] }]);
    expect(await askForList(db, JSON.stringify(card()))).toEqual([{ request: null, name: "the list", problems: ["it must be a JSON list of cards: [ { … }, { … } ]"] }]);
    expect(await askForList(db, "[]")).toEqual([{ request: null, name: "the list", problems: ["it holds no cards"] }]);
  });
});

