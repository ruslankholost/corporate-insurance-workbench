import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshDb } from "./db";
import { REPO, cardOf, collect, collectPage } from "./library";
import { addSourceVersion, parseCard } from "@/lib/sources";
import { addMissingPassages } from "@/lib/passages";
import { PAGE_SIZE, STANDINGS, indexPassages, search, type Hit, type SearchFilter } from "@/lib/search";

describe("the search box over one CRA folio", () => {
  let db: PGlite;
  let indexed: number;
  beforeAll(async () => {
    db = await freshDb();
    indexed = await collect(db, "cra-folio-s3-f2-c1");
  });
  afterAll(async () => { await db.close(); });

  it("every passage of a copy is made searchable, once", async () => {
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from passages`);
    expect(indexed).toBe(rows[0].n);
    expect(indexed).toBeGreaterThan(200);
    expect(await indexPassages(db)).toBe(0);
  });

  it("the app cannot change or remove what it stored for the search", async () => {
    await expect(db.exec("update passage_search set place = 'edited'")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from passage_search")).rejects.toThrow(/permission denied/);
  });

  it("typed words find the passage that holds them, with its source, its place and the words marked", async () => {
    // Paragraph 1.59 of the folio, as published: "Paragraph (d) of the definition of a corporation’s CDA includes in that
    // account, as Component 4, amounts related to proceeds of a life insurance policy…"
    const found = await search(db, "proceeds of a life insurance policy");
    expect(found.total).toBeGreaterThan(0);
    const hit = found.hits.find((h) => h.anchor === "1.59")!;
    expect(hit).toMatchObject({
      sourceId: "cra-folio-s3-f2-c1",
      title: cardOf("cra-folio-s3-f2-c1").title,
      authorityLevel: "B1_CRA",
      status: "UNKNOWN",
      standing: "UNKNOWN",
      unit: "cda-component-4-life-insurance-policy-proceeds",
      place: "1.59",
    });
    expect(hit.headingTrail.at(-1)).toBe("CDA Component 4 – life insurance policy proceeds");
    expect(hit.snippet.map((s) => s.text).join("")).toContain("proceeds of a life insurance policy");
    expect(hit.snippet.filter((s) => s.marked).map((s) => s.text.toLowerCase())).toEqual(expect.arrayContaining(["proceeds", "life", "insurance", "policy"]));
  });
});

const EVERY_STANDING = Object.keys(STANDINGS);
const torontoDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(at);
const shown = (hit: Hit) => hit.snippet.map((s) => s.text).join("");

// Every passage a search finds, page after page.
async function all(db: PGlite, typed: string, filter: SearchFilter = {}): Promise<Hit[]> {
  const hits: Hit[] = [];
  for (let page = 1; ; page++) {
    const found = await search(db, typed, { ...filter, page });
    hits.push(...found.hits);
    if (hits.length >= found.total || found.hits.length === 0) return hits;
  }
}

describe("one box over two Acts, a CRA folio, an insurer's brochure and material that is not law in force", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    await collect(db,
      "ca-ita-full", "on-insurance-act", "cra-folio-s3-f2-c1", "car-canadalife-capital-dividend-account",
      "ca-fin-2026-09-mega-deduction", "cra-it140r3", "on-reg-7-00-unfair-deceptive-practices");
  }, 180_000);
  afterAll(async () => { await db.close(); });

  it("for the same words the Act comes first, then the CRA folio, then the insurer's brochure", async () => {
    const hits = await all(db, "capital dividend account");
    // The Income Tax Act defines the term in subsection 89(1).
    expect(hits[0]).toMatchObject({ sourceId: "ca-ita-full", authorityLevel: "A1_STATUTE", unit: "89", anchor: "89-1-capital-dividend-account", kind: "definition", place: "89(1) “capital dividend account”" });
    // Typed in quotes, the words still find the provision that carries them as its name before the ones that mention them.
    expect((await search(db, '"capital dividend account"')).hits[0].anchor).toBe("89-1-capital-dividend-account");
    const first = (sourceId: string) => hits.findIndex((h) => h.sourceId === sourceId);
    expect(first("cra-folio-s3-f2-c1")).toBeGreaterThan(0);
    expect(first("car-canadalife-capital-dividend-account")).toBeGreaterThan(first("cra-folio-s3-f2-c1"));
    // A heading that holds the phrase: the folio's comes before the brochure's. A heading has no place of its own.
    const heading = (sourceId: string) => hits.findIndex((h) => h.sourceId === sourceId && h.kind === "heading");
    expect(heading("cra-folio-s3-f2-c1")).toBeLessThan(heading("car-canadalife-capital-dividend-account"));
    expect(hits[heading("cra-folio-s3-f2-c1")]).toMatchObject({ place: "", isPdf: false });
  });

  it("words spread over a provision and what it sits under still find the provision", async () => {
    // Subparagraph (d)(ii) of the definition speaks of "the proceeds of a life insurance policy"; the words "capital dividend account" stand above it.
    const hits = await all(db, "capital dividend account life insurance proceeds", { authority: "A1_STATUTE" });
    expect(hits.map((h) => h.anchor)).toContain("89-1-capital-dividend-account-d-ii");
    expect(hits.find((h) => h.anchor === "89-1-capital-dividend-account-d-ii")!.place).toBe("89(1) “capital dividend account” (d)(ii)");
  });

  it("a typed number that one law carries leads straight to that provision", async () => {
    const found = await search(db, "89(1)");
    expect(found.provisions).toHaveLength(1);
    expect(found.provisions[0]).toMatchObject({ sourceId: "ca-ita-full", unit: "89", anchor: "89-1", place: "89(1)", opening: "In this Subdivision,", standing: "CURRENT" });
    // Below it, the passages that cite the number.
    expect(found.cited).toBe("89(1)");
    expect(found.hits.length).toBeGreaterThan(0);
    // A clipped passage may end on the figure itself, before the bracket closes.
    for (const hit of found.hits) expect(shown(hit)).toMatch(/89\s?\(1/);
  });

  it("a number two laws carry offers both; naming the law leaves one", async () => {
    const both = await search(db, "s. 148");
    expect(both.provisions.map((p) => [p.sourceId, p.anchor, p.note])).toEqual([
      ["ca-ita-full", "148", "Amounts included in computing policyholder’s income"],
      ["on-insurance-act", "148", "Statutory conditions"],
    ]);
    for (const typed of ["Insurance Act s. 148", "insurance act 148"]) expect((await search(db, typed)).provisions.map((p) => p.sourceId)).toEqual(["on-insurance-act"]);
    for (const typed of ["ITA 148", "Income Tax Act, section 148", "income tax 148"]) expect((await search(db, typed)).provisions.map((p) => p.sourceId)).toEqual(["ca-ita-full"]);
    expect((await search(db, "148", { jurisdiction: "ON" })).provisions.map((p) => p.sourceId)).toEqual(["on-insurance-act"]);
    expect((await search(db, "ITA 125(5.1)(a)")).provisions.map((p) => [p.unit, p.anchor, p.place])).toEqual([["125", "125-5.1-a", "125(5.1)(a)"]]);
  });

  it("a number in quotes, or one that nothing carries, is searched as words", async () => {
    const quoted = await search(db, '"89(1)"');
    expect(quoted.provisions).toEqual([]);
    expect(quoted.cited).toBeNull();
    expect(quoted.total).toBeGreaterThan(10);
    expect((await search(db, "99999")).provisions).toEqual([]);
    // Words in front of a number that name no law: plain words.
    expect((await search(db, "dividend 148")).provisions).toEqual([]);
  });

  it("a proposal is not returned as current law: it shows only when asked for, and says what it is", async () => {
    const usual = await search(db, "Productivity Mega Deduction");
    expect(usual.total).toBe(0);
    expect(usual.hits).toEqual([]);
    expect(usual.hidden).toBeGreaterThan(0);

    const asked = await all(db, "Productivity Mega Deduction", { standings: ["PROPOSED"] });
    expect(asked).toHaveLength(usual.hidden);
    for (const hit of asked) expect(hit).toMatchObject({ sourceId: "ca-fin-2026-09-mega-deduction", status: "PROPOSED", standing: "PROPOSED" });
  });

  it("archived and repealed material shows only when asked for", async () => {
    expect((await all(db, "buy-sell agreement")).map((h) => h.sourceId)).not.toContain("cra-it140r3");
    const archived = await all(db, "buy-sell agreement", { standings: ["ARCHIVED"] });
    expect(archived.length).toBeGreaterThan(0);
    for (const hit of archived) expect(hit).toMatchObject({ sourceId: "cra-it140r3", standing: "ARCHIVED" });

    // The Insurance Act defines the term in section 438; the revoked O. Reg. 7/00 carried it in its title.
    const usual = await all(db, '"unfair or deceptive acts or practices"');
    expect(usual.length).toBeGreaterThan(0);
    for (const hit of usual) expect(hit).toMatchObject({ sourceId: "on-insurance-act", standing: "CURRENT" });
    const repealed = await all(db, '"unfair or deceptive acts or practices"', { standings: ["REPEALED"] });
    expect(repealed.length).toBeGreaterThan(0);
    for (const hit of repealed) expect(hit).toMatchObject({ sourceId: "on-reg-7-00-unfair-deceptive-practices", status: "REPEALED", standing: "REPEALED" });
  });

  it("a provision printed in a law in force but not yet in force itself shows only when asked for", async () => {
    // Part XIV.1 of the Insurance Act (managing general agents) is enacted and not in force in the saved copy.
    for (const hit of await all(db, "managing general agent")) {
      expect(hit.standing).toBe("CURRENT");
      expect(hit.anchor).not.toMatch(/not-in-force/);
    }
    const waiting = await all(db, "managing general agent", { standings: ["NOT_IN_FORCE"] });
    expect(waiting.map((h) => h.anchor)).toContain("407.2-not-in-force");
    for (const hit of waiting) expect(hit).toMatchObject({ sourceId: "on-insurance-act", status: "CURRENT", standing: "NOT_IN_FORCE" });

    // Section 407.2 stands in the Act twice: the old one, repealed in 2019, and the new one that is not in force yet.
    // The usual search shows the first and says that the filter left one out.
    const usual = await search(db, "407.2");
    expect(usual.provisions.map((p) => [p.anchor, p.standing, p.opening])).toEqual([["407.2", "CURRENT", "Repealed: 2019, c. 14, Sched. 9, s. 20."]]);
    expect(usual.provisionsHidden).toBe(1);
    const waitingOnly = await search(db, "407.2", { standings: ["NOT_IN_FORCE"] });
    expect(waitingOnly.provisions.map((p) => [p.anchor, p.standing, p.note])).toEqual([["407.2-not-in-force", "NOT_IN_FORCE", "Regulated activities"]]);
    expect(waitingOnly.provisionsHidden).toBe(1);
    expect(await search(db, "407.2", { standings: EVERY_STANDING })).toMatchObject({ provisions: [{ anchor: "407.2" }, { anchor: "407.2-not-in-force" }], provisionsHidden: 0 });

    // The federal Act keeps amendments that are not in force on a page at its end; "unlocated individual" stands only there.
    expect((await search(db, "unlocated individual")).total).toBe(0);
    const federal = await all(db, "unlocated individual", { standings: ["NOT_IN_FORCE"] });
    expect(federal.length).toBeGreaterThan(0);
    for (const hit of federal) expect(hit).toMatchObject({ sourceId: "ca-ita-full", unit: "amendments-not-in-force", standing: "NOT_IN_FORCE" });
    // A number on that page is not a section of the Act, and its place says so.
    for (const hit of federal) expect(hit.place).toMatch(/^(Amendments not in force: \d|$)/);
    expect(federal.some((hit) => hit.place !== "")).toBe(true);
  });

  it("a provision of an amending Act, printed at the end of the federal Act, is not shown as a section of the Act", async () => {
    // RELATED PROVISIONS, "— 2004, c. 24, s. 26": "Review. Within two years after the coming into force of this section, the committee of the Senate…"
    const hits = await all(db, '"committee of the Senate"', { authority: "A1_STATUTE" });
    const related = hits.filter((h) => h.unit === "related-provisions");
    expect(related.map((h) => [h.place, h.note, h.standing, h.headingTrail[0]])).toEqual([["Related provisions: 26", "Review", "CURRENT", "RELATED PROVISIONS"]]);
    // The number alone leads to section 26 of the Act itself.
    expect((await search(db, "ITA 26")).provisions.map((p) => [p.unit, p.anchor])).toEqual([["26", "26"]]);
  });

  it("whatever is typed, the usual search shows nothing proposed, archived, repealed or not in force", async () => {
    for (const typed of ["tax", "insurance", "agent", "deduction", "agreement"]) {
      const usual = await search(db, typed);
      const every = await search(db, typed, { standings: EVERY_STANDING });
      expect(usual.total + usual.hidden).toBe(every.total);
      expect(usual.hidden).toBeGreaterThan(0);
      for (const hit of usual.hits) expect(["CURRENT", "UNKNOWN"]).toContain(hit.standing);
    }
  });

  it("the filters narrow by jurisdiction and by authority level", async () => {
    const ontario = await search(db, "life insurance", { jurisdiction: "ON" });
    expect(ontario.total).toBeGreaterThan(0);
    for (const hit of ontario.hits) expect(hit.jurisdiction).toContain("ON");
    const carrier = await all(db, "life insurance", { authority: "C2_CARRIER" });
    expect(carrier.length).toBeGreaterThan(0);
    for (const hit of carrier) expect(hit).toMatchObject({ sourceId: "car-canadalife-capital-dividend-account", authorityLevel: "C2_CARRIER", isPdf: true });
    expect((await search(db, "life insurance", { jurisdiction: "ON", authority: "C2_CARRIER" })).total).toBe(0);
    expect((await search(db, "life insurance", { jurisdiction: "nowhere" })).total).toBe(0);
  });

  it("results come a page at a time, and no passage comes twice", async () => {
    const first = await search(db, "dividend");
    const second = await search(db, "dividend", { page: 2 });
    expect(first.total).toBeGreaterThan(2 * PAGE_SIZE);
    expect(first.hits).toHaveLength(PAGE_SIZE);
    expect(second.hits).toHaveLength(PAGE_SIZE);
    const address = (h: Hit) => `${h.sourceId} ${h.anchor}`;
    expect(new Set([...first.hits, ...second.hits].map(address)).size).toBe(2 * PAGE_SIZE);
  });

  it("quotes typed on a phone ask for a phrase like straight ones", async () => {
    const straight = await search(db, '"capital dividend account"');
    const curly = await search(db, "“capital dividend account”");
    expect(curly.total).toBe(straight.total);
    expect(curly.total).toBeGreaterThan(0);
    expect(curly.total).toBeLessThan((await search(db, "capital dividend account")).total);
  });

  it("words in quotes do not join across the marginal note of a provision and its text", async () => {
    // Paragraph 87(2)(z.1) has the marginal note "Capital dividend account" and begins "for the purposes of computing the capital dividend account…".
    expect((await all(db, '"for the purposes of computing the capital dividend account"')).map((h) => h.anchor)).toContain("87-2-z.1");
    expect((await all(db, '"dividend account for the purposes of computing"')).map((h) => h.anchor)).not.toContain("87-2-z.1");
  });

  it("the splitter's own remarks on a PDF's layout are not words of the document", async () => {
    // The brochure has a passage carrying the remark "Set on the page outside the text the file tags…".
    expect((await search(db, "outside the text the file tags", { standings: EVERY_STANDING })).total).toBe(0);
  });

  it("before the library saved its first copy there is nothing to show, and the answer says since when", async () => {
    const early = await search(db, "dividend", { asOf: "2026-11-11", standings: EVERY_STANDING });
    expect(early).toMatchObject({ asOf: "2026-11-11", total: 0, hidden: 0, firstSaved: torontoDay(new Date(cardOf("ca-ita-full").retrieved_at)) });
    expect(early.firstSaved).toBe("2026-11-12");
  });
});

describe("rules the collected documents cannot show", () => {
  it("the same sentence in an Act and in a brochure: the Act first, however often the brochure repeats the words", async () => {
    const db = await freshDb();
    const sentence = "A death benefit is added to the capital dividend account of the corporation.";
    await collectPage(db, { id: "made-up-brochure", title: "A brochure", authority_level: "C2_CARRIER" },
      `<main><h1>A brochure</h1><h2>Why it matters</h2><p>${sentence} The capital dividend account is useful. Ask about the capital dividend account.</p></main>`);
    await collectPage(db, { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE" },
      `<main><h1>Made-up Act</h1><h2>Dividends</h2><p>${sentence}</p></main>`);
    await addMissingPassages(db);
    await indexPassages(db);

    const found = await search(db, "capital dividend account");
    expect(found.hits.map((h) => [h.sourceId, h.kind])).toEqual([["made-up-act", "paragraph"], ["made-up-brochure", "paragraph"]]);
    await db.close();
  });

  it("the day asked about decides which saved copy is searched", async () => {
    const db = await freshDb();
    const guide = { id: "made-up-guide", title: "A guide" };
    await collectPage(db, { ...guide, retrieved_at: "2026-03-01T15:00:00.000Z" }, "<main><h1>A guide</h1><h2>Limits</h2><p>The threshold is fifty thousand dollars.</p></main>");
    await collectPage(db, { ...guide, retrieved_at: "2026-09-01T15:00:00.000Z" }, "<main><h1>A guide</h1><h2>Limits</h2><p>The threshold is seventy thousand dollars.</p></main>");
    await addMissingPassages(db);
    await indexPassages(db);

    const today = await search(db, "threshold");
    expect(today.asOf).toBe(torontoDay(new Date()));
    expect(today.hits.map((h) => [shown(h), h.newest, h.savedAt])).toEqual([["The threshold is seventy thousand dollars.", true, new Date("2026-09-01T15:00:00.000Z")]]);

    const june = await search(db, "threshold", { asOf: "2026-06-30" });
    expect(june.hits.map((h) => [shown(h), h.newest, h.savedAt])).toEqual([["The threshold is fifty thousand dollars.", false, new Date("2026-03-01T15:00:00.000Z")]]);
    // The day a copy was saved counts, by the calendar of Toronto.
    expect((await search(db, "threshold", { asOf: "2026-09-01" })).hits.map(shown)).toEqual(["The threshold is seventy thousand dollars."]);
    expect((await search(db, "threshold", { asOf: "2026-08-31" })).hits.map(shown)).toEqual(["The threshold is fifty thousand dollars."]);

    expect(await search(db, "threshold", { asOf: "2026-02-28" })).toMatchObject({ total: 0, firstSaved: "2026-03-01" });
    // A day that has not come, or no day at all, is read as today.
    for (const asOf of ["2999-01-01", "next week", "2026-02-30x", "2026-02-31", "0000-01-01"]) expect((await search(db, "threshold", { asOf })).asOf).toBe(torontoDay(new Date()));

    // A newer copy that could not be cut into passages does not take the source out of the search.
    await collectPage(db, { ...guide, retrieved_at: "2026-10-01T15:00:00.000Z" }, "<main><p>Only words, and no heading to open a page with.</p></main>");
    expect((await addMissingPassages(db)).refused).toHaveLength(1);
    await indexPassages(db);
    expect((await search(db, "threshold")).hits.map((h) => [shown(h), h.newest])).toEqual([["The threshold is seventy thousand dollars.", false]]);
    await db.close();
  });

  it("material of a repealed source needs \"Repealed\" ticked, even where the source marks a provision as not yet in force", async () => {
    const db = await freshDb();
    // The Family Law Act as collected, under a card that calls it repealed. Its new clause 46 (1) (a), not yet in
    // force, reads "…any child in their lawful custody"; the clause in force says "his or her lawful custody".
    const act = { ...cardOf("on-family-law-act"), id: "made-up-repealed-act", status: "REPEALED" };
    await addSourceVersion(db, parseCard(act), readFileSync(join(REPO, act.file)));
    await addMissingPassages(db);
    await indexPassages(db);
    expect((await search(db, '"their lawful custody"')).total).toBe(0);
    expect((await search(db, '"their lawful custody"', { standings: ["NOT_IN_FORCE"] })).total).toBe(0);
    expect((await search(db, '"their lawful custody"', { standings: ["CURRENT", "UNKNOWN", "NOT_IN_FORCE", "PROPOSED", "ARCHIVED"] })).total).toBe(0);
    const repealed = await search(db, '"their lawful custody"', { standings: ["REPEALED"] });
    expect(repealed.hits.map((h) => h.anchor)).toContain("46-1-not-in-force-a");
    for (const hit of repealed.hits) expect(hit).toMatchObject({ status: "REPEALED", standing: "REPEALED" });
    await db.close();
  });

  it("words that are no words find nothing", async () => {
    const db = await freshDb();
    await collectPage(db, { id: "made-up-guide", title: "A guide" }, "<main><h1>A guide</h1><h2>Limits</h2><p>The threshold is fifty thousand dollars.</p></main>");
    await addMissingPassages(db);
    await indexPassages(db);
    for (const typed of ["", "   ", "the of", "()", '"', "-"]) expect(await search(db, typed)).toMatchObject({ total: 0, hidden: 0, hits: [], provisions: [], firstSaved: "2026-11-12" });
    // Runs of spaces are one space, and what is typed is read up to a sensible length.
    expect((await search(db, "  threshold \n\t  fifty ")).asked).toBe("threshold fifty");
    const long = await search(db, `threshold${" ".repeat(20_000)}x ${"fifty ".repeat(2_000)}`);
    expect(long.asked.length).toBeLessThanOrEqual(300);
    await db.close();
  });
});
