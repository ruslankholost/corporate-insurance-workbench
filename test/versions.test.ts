import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { freshDb } from "./db";
import { cardOf, collectPage } from "./library";
import { scripted } from "./models";
import { addEvidence, createClaim, getClaim, listClaims, removeEvidence, requote, type NewClaim, type NewEvidence } from "@/lib/claims";
import { gateway } from "@/lib/gateway";
import { confirmBySpecialist, markHistory, markRead, readingQueue } from "@/lib/marks";
import { addMissingPassages, readUnit } from "@/lib/passages";
import { embedPassages, indexPassages } from "@/lib/search";
import { addSourceVersion, getSource, parseCard } from "@/lib/sources";
import { changesBetween, fetchAgain, settle, type Fetched, type Fetcher } from "@/lib/versions";

const ADVISOR = "advisor@example.test";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Toronto" });

// A made-up Act as its publisher serves it: a heading and its paragraphs.
const act = (...paragraphs: string[]) => `<main><h1>Made-up Act</h1><h2>Rates</h2>${paragraphs.map((p) => `<p>${p}</p>`).join("")}</main>`;
const LOWER = "The lower rate applies to active business income.";
const GENERAL = "The general rate applies to everything else.";
const NOTE = "This Act is read together with the regulations.";

// The official address, answering with a page.
const serves = (body: string, over: Partial<Fetched> = {}): Fetcher => async () =>
  ({ status: 200, contentType: "text/html", finalUrl: "https://example.test/act", lastModified: null, bytes: Buffer.from(body), ...over });

let db: PGlite;
let made = 0;

// Puts a new source into the library with the Act as its first copy, cut and searchable. Gives its id.
async function collected(...paragraphs: string[]) {
  const id = `made-up-act-${++made}`;
  await collectPage(db, { id, title: "Made-up Act", authority_level: "A1_STATUTE", must_contain: ["Made-up Act"] }, act(...paragraphs));
  await addMissingPassages(db);
  await indexPassages(db);
  return id;
}
// Words of the newest copy of a source, as a link a claim can rest on.
async function quoting(source: string, words: string): Promise<NewEvidence> {
  const page = (await readUnit(db, source, "made-up-act"))!;
  return { passageId: page.passages.find((p) => p.text.includes(words))!.id, relation: "SUPPORTS", quote: words };
}
const claim = (statement: string): NewClaim => ({ statement, type: "TAX", topics: ["corporate-surplus"], asOf: "2026-11-12" });
// A claim on those words that the advisor has read and a specialist has confirmed.
async function checkedClaim(source: string, words: string) {
  const id = await createClaim(db, claim(words), [await quoting(source, words)]);
  await markRead(db, id, ADVISOR, (await getClaim(db, id))!.evidence.map((e) => e.id));
  await confirmBySpecialist(db, id, ADVISOR, { role: "CPA", confirmedOn: "2026-11-12" });
  return id;
}
const marksOf = async (id: number) => {
  const c = (await getClaim(db, id))!;
  return { sourceBacked: c.sourceBacked, readByAdvisor: c.readByAdvisor, confirmedBy: c.confirmedBy, needsReverification: c.needsReverification };
};
const CHECKED = { sourceBacked: true, readByAdvisor: true, confirmedBy: ["CPA"], needsReverification: false };
const UNMARKED = { sourceBacked: false, readByAdvisor: false, confirmedBy: [], needsReverification: true };

describe("a source fetched again", () => {
  beforeAll(async () => { db = await freshDb(); });
  afterAll(async () => { await db.close(); });

  it("makes no new copy when the address serves the same file, or the same text in another file", async () => {
    const source = await collected(LOWER, GENERAL);

    expect(await fetchAgain(db, source, serves(act(LOWER, GENERAL)))).toMatchObject({ outcome: "UNCHANGED", said: expect.stringContaining("very file") });
    // The page carries something new that is not its text.
    expect(await fetchAgain(db, source, serves(`<!-- served at 10:42 -->${act(LOWER, GENERAL)}`))).toMatchObject({ outcome: "UNCHANGED", said: expect.stringContaining("passage for passage") });
    expect((await getSource(db, source))!.versions).toHaveLength(1);
  });

  it("saves nothing of an answer that is not the document", async () => {
    const source = await collected(LOWER, GENERAL);
    const changed = act(LOWER, "The general rate is repealed.");
    const refused = async (fetcher: Fetcher, why: RegExp) => expect(await fetchAgain(db, source, fetcher)).toMatchObject({ outcome: "NOT_SAVED", said: expect.stringMatching(why) });

    await refused(serves(changed, { status: 403 }), /HTTP 403/);
    await refused(async () => { throw new Error("the operation timed out"); }, /did not answer: the operation timed out/);
    await refused(serves(changed, { contentType: "application/pdf" }), /now serves application\/pdf; the saved copy is text\/html/);
    await refused(serves(`<main><h1>Access denied</h1><p>Your request looks automated.</p></main>`), /does not contain “Made-up Act”/);
    await refused(serves(`<div><h1>Made-up Act</h1><p>${LOWER}</p></div>`), /cannot be cut into passages: this page does not mark its main part/);
    expect((await getSource(db, source))!.versions).toHaveLength(1);

    // A source collected without check phrases: a block page could not be told from its text.
    await collectPage(db, { id: "no-phrases", title: "Made-up Act", must_contain: [] }, act(LOWER, GENERAL));
    await addMissingPassages(db);
    expect(await fetchAgain(db, "no-phrases", serves(changed))).toMatchObject({ outcome: "NOT_SAVED", said: expect.stringMatching(/No check phrases are recorded/) });
    expect((await getSource(db, "no-phrases"))!.versions).toHaveLength(1);
  });

  it("keeps a changed text as a new copy with its own passages, and sets the two copies side by side", async () => {
    const source = await collected(LOWER, GENERAL, NOTE);
    const first = (await getSource(db, source))!.versions[0];

    const done = await fetchAgain(db, source, serves(act(LOWER, "The general rate applies to all other income.", "A surtax applies to banks.")));
    expect(done).toMatchObject({ outcome: "CHANGED", changed: 1, added: 1, removed: 1, reverify: 0 });

    const { versions } = (await getSource(db, source))!;
    expect(versions).toHaveLength(2);
    expect(versions[1]).toMatchObject({ id: first.id, passages: first.passages });
    expect(versions[0]).toMatchObject({ retrievedVia: "app", passages: 5, currencyNote: "" });
    expect(versions[0].sha256).not.toBe(first.sha256);
    // The reader shows the new copy.
    expect((await readUnit(db, source, "made-up-act"))!.passages.map((p) => p.text)).toContain("A surtax applies to banks.");

    const view = (await changesBetween(db, source))!;
    expect(view.from.id).toBe(first.id);
    expect(view.to.id).toBe(versions[0].id);
    expect(view.same).toBe(3);
    expect(view.changes.map((c) => [c.was?.text ?? null, c.now?.text ?? null])).toEqual([
      [GENERAL, "The general rate applies to all other income."],
      [NOTE, null],
      [null, "A surtax applies to banks."],
    ]);
    // Asked for by name, in either order of naming, and not for copies that are not this source's.
    expect((await changesBetween(db, source, versions[0].id, first.id))!.changes).toHaveLength(3);
    expect(await changesBetween(db, source, first.id, versions[0].id)).toBeNull();
    expect(await changesBetween(db, source, versions[0].id, "00000000-0000-0000-0000-000000000000")).toBeNull();

    // The publisher goes back to the first file, byte for byte. It is saved again as the newest copy: the app
    // reads what the address served last.
    expect(await fetchAgain(db, source, serves(act(LOWER, GENERAL, NOTE)))).toMatchObject({ outcome: "CHANGED", changed: 1, added: 1, removed: 1 });
    const again = (await getSource(db, source))!.versions;
    expect(again.map((v) => v.sha256)).toEqual([first.sha256, versions[0].sha256, first.sha256]);
    expect((await readUnit(db, source, "made-up-act"))!.passages.map((p) => p.text)).toContain(NOTE);
    // Served once more, it is the very file that is saved.
    expect(await fetchAgain(db, source, serves(act(LOWER, GENERAL, NOTE)))).toMatchObject({ outcome: "UNCHANGED", said: expect.stringContaining("very file") });
    expect((await getSource(db, source))!.versions).toHaveLength(3);
  });

  it("a claim whose passage changed needs re-verification: its marks come off and stay in its history", async () => {
    const source = await collected(LOWER, GENERAL);
    const id = await checkedClaim(source, GENERAL);
    const quote = (await getClaim(db, id))!.evidence[0];
    expect(await marksOf(id)).toEqual(CHECKED);

    const done = await fetchAgain(db, source, serves(act(LOWER, "The general rate applies to all other income.")));
    expect(done).toMatchObject({ outcome: "CHANGED", reverify: 1 });
    expect(await marksOf(id)).toEqual(UNMARKED);

    // The quote stays where it was read, and names what stands in its place.
    const after = (await getClaim(db, id))!.evidence[0];
    const newest = (await getSource(db, source))!.versions[0];
    expect(after).toMatchObject({ id: quote.id, sourceVersionId: quote.sourceVersionId, passageId: quote.passageId, passageText: GENERAL, backs: false });
    expect(after).toMatchObject({ outdatedBy: newest.id, nowText: "The general rate applies to all other income.", standsNow: false });
    expect(after.outdatedOn).toEqual(newest.retrievedAt);

    // Every mark it carried is still in its history, and so is the line that took each off.
    const history = await markHistory(db, id);
    for (const mark of ["SOURCE_BACKED", "READ_BY_ADVISOR", "SPECIALIST_CONFIRMED"]) {
      expect(history.filter((e) => e.mark === mark).map((e) => [e.action, e.who, e.stands])).toEqual([["REMOVED", "system", false], ["SET", mark === "SOURCE_BACKED" ? "system" : ADVISOR, false]]);
    }
    expect(history[0].note).toBe(`A passage this claim quotes reads differently, or is gone, in the copy of Made-up Act saved on ${today()}.`);

    const listed = await listClaims(db, { mark: "needs-reverification" });
    expect(listed.claims.map((c) => c.id)).toContain(id);
    expect(listed.counts.needsReverification).toBe(listed.counts.total);
    // "Unverified" is said of a claim the texts do not bear out. This one says something else: its text has moved.
    expect((await listClaims(db, { mark: "unverified" })).claims.map((c) => c.id)).not.toContain(id);
  });

  it("so does a claim whose passage is gone, or stands under other words", async () => {
    const source = await collected(LOWER, GENERAL, NOTE);
    const gone = await checkedClaim(source, NOTE);
    // The heading the paragraphs stand under is not what they sit inside; a list's opening words are.
    const listed = await collected("The lower rate applies to:</p><ul><li>income from an active business carried on in Canada;</li><li>nothing else.</li></ul><p>End.");
    const under = await checkedClaim(listed, "income from an active business carried on in Canada;");

    await fetchAgain(db, source, serves(act(LOWER, GENERAL)));
    expect(await marksOf(gone)).toEqual(UNMARKED);
    expect((await getClaim(db, gone))!.evidence[0]).toMatchObject({ passageText: NOTE, nowPassageId: null, nowText: null, standsNow: false });

    await fetchAgain(db, listed, serves(act("The lower rate does not apply to:</p><ul><li>income from an active business carried on in Canada;</li><li>nothing else.</li></ul><p>End.")));
    expect(await marksOf(under)).toEqual(UNMARKED);
    // Its own words are the same, so they can be quoted anew once the advisor has seen what changed above them.
    expect((await getClaim(db, under))!.evidence[0]).toMatchObject({ nowText: "income from an active business carried on in Canada;", standsNow: true });
  });

  it("a claim whose passages stand as they did is carried over to the new copy with its marks intact", async () => {
    const source = await collected(LOWER, GENERAL);
    const id = await checkedClaim(source, GENERAL);
    const untouched = await checkedClaim(await collected(LOWER, GENERAL), GENERAL);
    const [before, history] = [(await getClaim(db, id))!.evidence[0], await markHistory(db, id)];

    // A paragraph is put above the quoted one, and the paragraph after it changes: the quoted one only moves.
    const done = await fetchAgain(db, source, serves(act("The lower rate applies to active business income of a small business.", "A new paragraph.", GENERAL)));
    expect(done).toMatchObject({ outcome: "CHANGED", reverify: 0 });

    const newest = (await getSource(db, source))!.versions[0];
    const after = (await getClaim(db, id))!.evidence[0];
    expect(after).toMatchObject({ id: before.id, quote: GENERAL, passageText: GENERAL, sourceVersionId: newest.id, found: true, backs: true, outdatedBy: null });
    expect(after.passageId).not.toBe(before.passageId);
    expect(after.anchor).not.toBe(before.anchor);
    // The reader shows the claim under the passage of the new copy.
    expect((await readUnit(db, source, "made-up-act"))!.passages.find((p) => p.id === after.passageId)!.text).toBe(GENERAL);
    expect(await marksOf(id)).toEqual(CHECKED);
    expect(await markHistory(db, id)).toEqual(history);
    // A claim on another source is not touched at all.
    expect((await getClaim(db, untouched))!.evidence[0].outdatedBy).toBeNull();
    expect(await marksOf(untouched)).toEqual(CHECKED);
  });

  it("no mark is set until the quote is settled; quoting the same words from the new copy settles it", async () => {
    const source = await collected(LOWER, GENERAL);
    const id = await checkedClaim(source, "applies to everything else");
    await fetchAgain(db, source, serves(act(LOWER, "From 2027 the general rate applies to everything else.")));
    const left = (await getClaim(db, id))!.evidence[0];
    expect(left).toMatchObject({ standsNow: true, nowText: "From 2027 the general rate applies to everything else." });

    await expect(markRead(db, id, ADVISOR, [left.id])).rejects.toThrow(/newer copy of a source changed a passage claim \d+ quotes. Settle that quote before marking it as read/);
    await expect(confirmBySpecialist(db, id, ADVISOR, { role: "CPA", confirmedOn: "2026-11-12" })).rejects.toThrow(/Settle that quote before recording a confirmation/);
    await expect(requote(db, id, left.id + 1000)).rejects.toThrow(/no such quote/);

    await requote(db, id, left.id);
    const settled = (await getClaim(db, id))!;
    const newest = (await getSource(db, source))!.versions[0];
    expect(settled.evidence).toHaveLength(1);
    expect(settled.evidence[0]).toMatchObject({ quote: "applies to everything else", relation: "SUPPORTS", sourceVersionId: newest.id, passageId: left.nowPassageId, outdatedBy: null, backs: true });
    // The system's mark is back, by the texts. The advisor's and the specialist's are not: nobody has read the new text.
    expect(await marksOf(id)).toEqual({ sourceBacked: true, readByAdvisor: false, confirmedBy: [], needsReverification: false });
    expect((await markHistory(db, id))[0]).toMatchObject({ mark: "SOURCE_BACKED", action: "SET", who: "system" });
    // It is a new quote, so a screen drawn before cannot stand in for reading it.
    expect(settled.evidence[0].id).not.toBe(left.id);
    await markRead(db, id, ADVISOR, [settled.evidence[0].id]);
    expect((await marksOf(id)).readByAdvisor).toBe(true);
    // Settled once: there is nothing left to quote anew.
    await expect(requote(db, id, settled.evidence[0].id)).rejects.toThrow(/no such quote/);
  });

  it("a quote whose words are not in the new text is replaced by hand", async () => {
    const source = await collected(LOWER, GENERAL);
    const id = await checkedClaim(source, GENERAL);
    await fetchAgain(db, source, serves(act(LOWER, "The general rate applies to all other income.")));
    const left = (await getClaim(db, id))!.evidence[0];

    await expect(requote(db, id, left.id)).rejects.toThrow(/no such quote whose words stand in the newer copy/);
    expect(await marksOf(id)).toEqual(UNMARKED);
    // New words are quoted in the reader, and the claim still waits: the old quote is there.
    await addEvidence(db, id, [await quoting(source, "The general rate applies to all other income.")]);
    expect(await marksOf(id)).toEqual(UNMARKED);
    await removeEvidence(db, id, left.id);
    expect(await marksOf(id)).toEqual({ sourceBacked: true, readByAdvisor: false, confirmedBy: [], needsReverification: false });
  });

  it("holds a quote that was left behind against each later copy: words that come back carry it over", async () => {
    const source = await collected(LOWER, GENERAL);
    const id = await checkedClaim(source, GENERAL);
    await fetchAgain(db, source, serves(act(LOWER, "The general rate applies to all other income.")));
    const second = (await getSource(db, source))!.versions[0];
    expect((await getClaim(db, id))!.evidence[0].outdatedBy).toBe(second.id);

    // A third copy that still differs: the quote now names that copy.
    await fetchAgain(db, source, serves(act(LOWER, "The general rate applies to any other income.")));
    const third = (await getSource(db, source))!.versions[0];
    expect((await getClaim(db, id))!.evidence[0]).toMatchObject({ outdatedBy: third.id, nowText: "The general rate applies to any other income." });
    const lines = (await markHistory(db, id)).length;

    // A fourth copy in which the old words stand again.
    await fetchAgain(db, source, serves(`<!-- restored -->${act(LOWER, GENERAL)}`));
    const fourth = (await getSource(db, source))!.versions[0];
    expect((await getClaim(db, id))!.evidence[0]).toMatchObject({ sourceVersionId: fourth.id, outdatedBy: null, nowPassageId: null, backs: true });
    // It no longer waits for its passage, but nobody has read it since: the marks of people stay off. The system
    // notes its own mark, which the texts bear out again.
    expect(await marksOf(id)).toEqual({ sourceBacked: true, readByAdvisor: false, confirmedBy: [], needsReverification: false });
    const history = await markHistory(db, id);
    expect(history).toHaveLength(lines + 1);
    expect(history[0]).toMatchObject({ mark: "SOURCE_BACKED", action: "SET", who: "system" });
  });

  it("keeps what the models read of the passages that stand as they did", async () => {
    const long = (said: string) => `${said} This sentence is here only to give the paragraph enough words to mean something.`;
    const source = await collected(long("The lower rate applies."), long("The general rate applies."), long("A surtax applies."));
    const models = gateway(db, scripted());
    await embedPassages(db, models);
    const [first] = (await getSource(db, source))!.versions;
    const whole = await db.query<{ ord: number }>(`select ord from passages where source_version_id = $1 order by ord`, [first.id]);
    // The drafting model has been through the first three passages, and through the last two.
    const last = whole.rows.at(-1)!.ord;
    await db.query(
      `insert into claim_drafts (source_version_id, from_ord, to_ord, topics, model, prompt_version, proposed, kept, unquoted, unbacked, duplicates)
       values ($1, 0, 2, '{corporate-surplus}', 'a-model', 'a-prompt', 3, 2, 1, 0, 0), ($1, $2, $3, '{corporate-surplus}', 'a-model', 'a-prompt', 1, 1, 0, 0, 0)`,
      [first.id, last - 1, last],
    );
    const embedded = async (copy: string) => (await db.query<{ text: string }>(`select p.text from passage_embeddings m join passages p on p.id = m.passage_id where m.source_version_id = $1 order by p.ord`, [copy])).rows.map((r) => r.text);
    const calls = async () => (await db.query<{ n: number }>(`select count(*)::int as n from model_calls where purpose = 'passage embedding'`)).rows[0].n;
    expect(await embedded(first.id)).toHaveLength(3);
    const before = await calls();

    const done = await fetchAgain(db, source, serves(act(long("The lower rate applies."), long("The general rate applies."), long("A surtax applies to banks."))), models);
    expect(done).toMatchObject({ outcome: "CHANGED", changed: 1, toEmbed: 0 });
    const newest = (await getSource(db, source))!.versions[0];
    // Two passages kept what the model read of them; the changed one was read anew, in one call.
    expect(await embedded(newest.id)).toEqual([long("The lower rate applies."), long("The general rate applies."), long("A surtax applies to banks.")]);
    expect(await calls()).toBe(before + 1);
    // The stretch that stands whole is read; the stretch with the changed passage waits to be read again.
    const drafts = await db.query(`select from_ord as "from", to_ord as "to", model, proposed, kept from claim_drafts where source_version_id = $1`, [newest.id]);
    expect(drafts.rows).toEqual([{ from: 0, to: 2, model: "a-model", proposed: 3, kept: 2 }]);

    // Without the models at hand the changed passages wait, and the fetch says how many.
    const another = await fetchAgain(db, source, serves(act(long("The lower rate applies."), long("The general rate applies."), long("A surtax applies to banks and insurers."))));
    expect(another).toMatchObject({ outcome: "CHANGED", toEmbed: 1 });
  });

  it("keeps the same words of one passage once when a claim already quotes them from the new copy", async () => {
    const source = await collected(LOWER, GENERAL);
    const id = await createClaim(db, claim(GENERAL), [await quoting(source, GENERAL)]);
    const bytes = Buffer.from(act(LOWER, GENERAL, "A new paragraph."));
    await addSourceVersion(db, parseCard({ ...cardOf("cra-ontario-sbd"), id: source, retrieved_at: new Date().toISOString(), sha256: createHash("sha256").update(bytes).digest("hex") }), bytes);
    // The new copy is cut, and the same words are quoted from it before the old quote has been carried over.
    await addMissingPassages(db);
    await addEvidence(db, id, [await quoting(source, GENERAL)]);
    expect((await getClaim(db, id))!.evidence).toHaveLength(2);

    await settle(db, source);
    const { evidence, needsReverification, sourceBacked } = (await getClaim(db, id))!;
    expect(evidence.map((e) => e.sourceVersionId)).toEqual([(await getSource(db, source))!.versions[0].id]);
    expect({ needsReverification, sourceBacked }).toEqual({ needsReverification: false, sourceBacked: true });
  });

  it("settles a copy that arrived through the loader the same way, and finishes what was cut short", async () => {
    const source = await collected(LOWER, GENERAL);
    const stays = await checkedClaim(source, LOWER);
    const moves = await checkedClaim(source, GENERAL);
    const bytes = Buffer.from(act(LOWER, "The general rate applies to all other income."));
    const card = parseCard({ ...cardOf("cra-ontario-sbd"), id: source, title: "Made-up Act", authority_level: "A1_STATUTE", must_contain: ["Made-up Act"], retrieved_at: new Date().toISOString(), sha256: createHash("sha256").update(bytes).digest("hex") });
    expect(await addSourceVersion(db, card, bytes)).toEqual({ sourceCreated: false, versionCreated: true });

    // The copy is saved and nothing else has run: the claims are as they were, and the reader shows the copy it can read.
    expect(await marksOf(moves)).toEqual(CHECKED);
    expect((await readUnit(db, source, "made-up-act"))!.passages.map((p) => p.text)).toContain(GENERAL);

    expect(await settle(db, source)).toMatchObject({ carried: 1, reverify: 1 });
    expect(await marksOf(stays)).toEqual(CHECKED);
    expect(await marksOf(moves)).toEqual(UNMARKED);
    // Run again, it finds nothing to do and writes nothing.
    const lines = (await markHistory(db, moves)).length;
    expect(await settle(db, source)).toMatchObject({ carried: 0, reverify: 0 });
    expect(await markHistory(db, moves)).toHaveLength(lines);
  });
});

describe("the reading queue after a fetch", () => {
  // A library of its own, so that nothing else waits in the queue.
  beforeAll(async () => { db = await freshDb(); });
  afterAll(async () => { await db.close(); });

  it("claims to verify again come first in the reading queue", async () => {
    const source = await collected(LOWER, GENERAL);
    const earlier = await createClaim(db, claim(LOWER), [await quoting(source, LOWER)]);
    const moved = await createClaim(db, claim(GENERAL), [await quoting(source, GENERAL)]);
    const before = await readingQueue(db);
    expect(before.reverify).toBe(0);

    await fetchAgain(db, source, serves(act(LOWER, "The general rate applies to all other income.")));
    const queue = await readingQueue(db);
    expect(queue.next).toBe(moved);
    expect(queue).toMatchObject({ reverify: 1, left: before.left });
    // The claim carried the system's mark and no other: one line says that it came off, and no line speaks of the rest.
    expect((await markHistory(db, moved)).map((e) => [e.mark, e.action])).toEqual([["SOURCE_BACKED", "REMOVED"], ["SOURCE_BACKED", "SET"]]);
    expect(earlier).toBeLessThan(moved);
  });
});
