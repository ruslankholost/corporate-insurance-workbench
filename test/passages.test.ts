import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshDb } from "./db";
import { addSourceVersion, getSource, parseCard } from "@/lib/sources";
import { addMissingPassages, findPassage, readUnit, tableOfContents, type Passage } from "@/lib/passages";

const REPO = join(import.meta.dirname, "..");

// Puts one of the documents collected in this repo into the library, exactly as the loader does.
async function collect(db: PGlite, id: string) {
  const card = parseCard(JSON.parse(readFileSync(join(REPO, "sources", "meta", `${id}.json`), "utf8")));
  await addSourceVersion(db, card, readFileSync(join(REPO, card.file)));
}

describe("a small federal regulation (Electronic Commerce Protection Regulations, CRTC)", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    await collect(db, "ca-casl-reg-crtc");
  });
  afterAll(async () => { await db.close(); });

  it("is split along its own structure, and a section reads back in the document's order", async () => {
    expect((await getSource(db, "ca-casl-reg-crtc"))!.versions[0].passages).toBe(0);
    const done = await addMissingPassages(db);
    expect(done).toEqual({ added: [{ sourceId: "ca-casl-reg-crtc", passages: expect.any(Number) }], refused: [] });
    expect(done.added[0].passages).toBeGreaterThan(20);
    expect((await getSource(db, "ca-casl-reg-crtc"))!.versions[0].passages).toBe(done.added[0].passages);

    const section = await readUnit(db, "ca-casl-reg-crtc", "3");
    expect(section!.passages.map((p) => [p.kind, p.depth, p.label, p.text])).toEqual([
      ["heading", 0, null, "Form of Commercial Electronic Messages"],
      ["section", 0, "3", ""],
      ["subsection", 1, "(1)", "The information referred to in section 2 and the unsubscribe mechanism referred to in paragraph 6(2)(c) of the Act must be set out clearly and prominently."],
      ["subsection", 1, "(2)", "The unsubscribe mechanism referred to in paragraph 6(2)(c) of the Act must be able to be readily performed."],
    ]);
  });

  it("a footnote mark is left out of the words it sits in, and the footnote follows them", async () => {
    const order = (await readUnit(db, "ca-casl-reg-crtc", "order"))!.passages;
    expect(order[0].text).toMatch(/and the Telecommunications Act, hereby makes the annexed Electronic Commerce Protection Regulations \(CRTC\)\.$/);
    expect(order[1]).toMatchObject({ kind: "footnote", depth: 1, label: "a", text: "S.C. 2010, c. 23" });

    // In the file the label of section 6 carries a footnote star.
    const last = (await readUnit(db, "ca-casl-reg-crtc", "6"))!.passages;
    expect(last.map((p) => [p.kind, p.label])).toEqual([["heading", null], ["section", "6"], ["subsection", "(1)"], ["subsection", "(2)"], ["footnote", "*"], ["history", null]]);
  });

  it("a second run adds nothing", async () => {
    expect(await addMissingPassages(db)).toEqual({ added: [], refused: [] });
  });

  it("the reader says which saved copy it is showing", async () => {
    const card = JSON.parse(readFileSync(join(REPO, "sources", "meta", "ca-casl-reg-crtc.json"), "utf8"));
    expect((await readUnit(db, "ca-casl-reg-crtc", "3"))!.retrievedAt).toEqual(new Date(card.retrieved_at));
  });

  it("the app cannot change or remove a passage", async () => {
    await expect(db.exec("update passages set text = 'edited'")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from passages")).rejects.toThrow(/permission denied/);
  });
});

describe("every federal Act and regulation collected", () => {
  // Each document with the page it opens on.
  const DOCUMENTS = [
    ["ca-casl-act", "introduction"],
    ["ca-casl-reg-crtc", "order"],
    ["ca-casl-reg-gic", "order"],
    ["ca-cbca-full", "1"],
    ["ca-ita-full", "1"],
    ["ca-itr-full", "order"],
    ["ca-pipeda-full", "introduction"],
  ];
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    for (const [id] of DOCUMENTS) await collect(db, id);
    await addMissingPassages(db);
  }, 300_000);
  afterAll(async () => { await db.close(); });

  // The words a passage holds, in the order the file has them. A table holds its cells, an amendment history its entries.
  function pieces(p: Passage): (string | null)[] {
    if (p.table) return [p.table.caption, p.table.title, ...p.table.head.flat(), ...p.table.body.flat()];
    if (p.kind === "history") return p.text.split("\n");
    return p.kind === "heading" ? [p.label, p.note, p.text] : [p.note, p.label, p.text];
  }

  const byAnchor = (page: Passage[]) => Object.fromEntries(page.map((p) => [p.anchor, p]));

  it("Income Tax Act 89(1): the capital dividend account definition is there word for word, inside its section", async () => {
    const page = (await readUnit(db, "ca-ita-full", "89"))!.passages;
    const at = byAnchor(page);

    expect(page[0]).toMatchObject({ anchor: "89", kind: "section", depth: 0, label: "89", note: "Definitions", text: "" });
    expect(at["89-1"]).toMatchObject({ kind: "subsection", depth: 1, label: "(1)", note: null, text: "In this Subdivision," });
    expect(at["89-1.1"]).toMatchObject({ label: "(1.1)", note: "Capital dividend account where control acquired" });

    expect(at["89-1-capital-dividend-account"]).toMatchObject({
      kind: "definition",
      term: "capital dividend account",
      depth: 2,
      label: null,
      // The file puts an en space (U+2002) after a defined term and before its French equivalent; the passage keeps it.
      text: "capital dividend account\u2002of a corporation at any particular time means the amount, if any, by which the total of",
      headingTrail: ["PART I Income Tax", "DIVISION B Computation of Income", "SUBDIVISION H Corporations Resident in Canada and their Shareholders", "Foreign Spin-offs"],
    });
    const start = page.findIndex((p) => p.anchor === "89-1-capital-dividend-account");
    expect(page.slice(start + 1, start + 9).map((p) => [p.kind, p.depth, p.label, p.anchor])).toEqual([
      ["paragraph", 3, "(a)", "89-1-capital-dividend-account-a"],
      ["subparagraph", 4, "(i)", "89-1-capital-dividend-account-a-i"],
      ["clause", 5, "(A)", "89-1-capital-dividend-account-a-i-a"],
      // Closing words of subparagraph (i): inside it, like the clauses on either side.
      ["continued", 5, null, "89-1-capital-dividend-account-a-i-cont"],
      ["clause", 5, "(B)", "89-1-capital-dividend-account-a-i-b"],
      ["clause", 5, "(B.1)", "89-1-capital-dividend-account-a-i-b.1"],
      ["clause", 5, "(C)", "89-1-capital-dividend-account-a-i-c"],
      ["subclause", 6, "(I)", "89-1-capital-dividend-account-a-i-c-i"],
    ]);
    expect(at["89-1-capital-dividend-account-a-i-cont"].text).toBe("exceeds the total of");
    expect(at["89-1-capital-dividend-account-a-i-b"].text).toBe("the portion of the capital gain referred to in clause (A) that is the corporation’s taxable capital gain,");
    expect(at["89-1-capital-dividend-account-cont"]).toMatchObject({
      kind: "continued",
      depth: 3,
      text: "exceeds the total of all capital dividends that became payable by the corporation after the commencement of the period and before the particular time;\u2002(compte de dividendes en capital)",
    });
  });

  it("Income Tax Act 125(5.1): a formula is a passage of its own, followed by what its letters stand for", async () => {
    const page = (await readUnit(db, "ca-ita-full", "125"))!.passages;
    const start = page.findIndex((p) => p.anchor === "125-5.1-a");

    expect(page.slice(start, start + 10).map((p) => [p.kind, p.depth, p.label, p.text, p.anchor])).toEqual([
      ["paragraph", 2, "(a)", "the amount determined by the formula", "125-5.1-a"],
      ["formula", 3, null, "A × B ÷ $90,000", "125-5.1-a-formula"],
      ["continued", 3, null, "where", "125-5.1-a-formula-cont"],
      ["formula-definition", 3, "A", "is the amount that would, but for this subsection, be the corporation’s business limit for the particular taxation year, and", "125-5.1-a-formula-a"],
      ["formula-definition", 3, "B", "is the amount determined by the formula", "125-5.1-a-formula-b"],
      ["formula", 4, null, "0.225% × (C – $10 million)", "125-5.1-a-formula-b-formula"],
      ["continued", 4, null, "where", "125-5.1-a-formula-b-formula-cont"],
      ["formula-definition", 4, "C", "is", "125-5.1-a-formula-b-formula-c"],
      ["formula-paragraph", 5, "(i)", expect.stringMatching(/^if, in both the particular taxation year and the preceding taxation year, the corporation is not associated with any corporation, .* for the preceding taxation year,$/), "125-5.1-a-formula-b-formula-c-i"],
      ["formula-paragraph", 5, "(ii)", expect.stringMatching(/^if, in the particular taxation year, the corporation is not associated with any corporation but was associated/), "125-5.1-a-formula-b-formula-c-ii"],
    ]);
    expect(byAnchor(page)["125-5.1"]).toMatchObject({ label: "(5.1)", note: "Business limit reduction" });
  });

  it("a table is one passage that keeps its caption, its title, its header rows and its rows", async () => {
    const rrif = byAnchor((await readUnit(db, "ca-itr-full", "7308"))!.passages)["7308-3-table"];
    expect(rrif).toMatchObject({ kind: "table", depth: 2, label: null });
    expect(rrif.table!.head).toEqual([["X", "Factor"]]);
    expect(rrif.table!.body).toHaveLength(25);
    expect(rrif.table!.body.slice(0, 2)).toEqual([["Under 72", "1/(90 – X)"], ["72", "0.0540"]]);
    expect(rrif.table!.body.at(-1)).toEqual(["95 or older", "0.2000"]);
    expect(rrif.text.split("\n").slice(0, 3)).toEqual(["X\tFactor", "Under 72\t1/(90 – X)", "72\t0.0540"]);

    const captioned = (await readUnit(db, "ca-itr-full", "8517"))!.passages.find((p) => p.kind === "table")!;
    expect(captioned.table).toMatchObject({ caption: "TABLE", head: [["Attained Age", "Present Value Factor"]] });
    expect(captioned.table!.body[0]).toEqual(["Under 50", "9.0"]);

    const schedule = (await readUnit(db, "ca-pipeda-full", "schedule-2"))!.passages;
    expect(schedule[0]).toMatchObject({ kind: "heading", depth: 0, label: "SCHEDULE 2", note: "(Sections 38 to 47, 49 and 51)", text: "" });
    expect(schedule[1]).toMatchObject({ kind: "table", depth: 1, headingTrail: ["SCHEDULE 2"] });
    expect(schedule[1].table).toMatchObject({
      title: "Acts of Parliament",
      head: [["", "Column 1", "Column 2"], ["Item", "Act of Parliament", "Provisions"]],
    });
    expect(schedule[1].table!.body[0]).toEqual(["1", "Federal Real Property and Federal Immovables Act", "Sections 3, 5 to 7, 11 and 16"]);
  });

  it("the table of contents lists the headings and the sections in order, each with the page it opens", async () => {
    const act = (await tableOfContents(db, "ca-ita-full"))!.entries;
    expect(act.slice(0, 5).map((e) => [e.kind, e.level, e.label, e.kind === "section" ? e.note : e.text, e.unit, e.anchor])).toEqual([
      ["heading", 0, null, "Short Title", "1", "short-title"],
      ["section", 1, "1", "Short Title", "1", "1"],
      ["heading", 0, "PART I", "Income Tax", "2", "part-i"],
      ["heading", 1, "DIVISION A", "Liability for Tax", "2", "part-i-division-a"],
      ["section", 2, "2", "Tax payable by persons resident in Canada", "2", "2"],
    ]);
    // Counted in the file itself: 762 sections and 174 headings in the body, then three schedules.
    expect(act.filter((e) => e.kind === "section")).toHaveLength(762);
    expect(act.filter((e) => e.kind === "heading")).toHaveLength(174 + 3);
    expect(act.slice(-3).map((e) => [e.kind, e.label, e.note, e.text, e.unit])).toEqual([
      ["heading", "SCHEDULE", "(Subsection 181(1))", "Listed Corporations", "schedule"],
      ["heading", null, null, "RELATED PROVISIONS", "related-provisions"],
      ["heading", null, null, "AMENDMENTS NOT IN FORCE", "amendments-not-in-force"],
    ]);

    // A regulation opens with the order that made it. The order has no heading, and gets one line.
    const regulation = (await tableOfContents(db, "ca-casl-reg-crtc"))!.entries;
    expect(regulation.slice(0, 3).map((e) => [e.kind, e.unit, e.label, e.text.slice(0, 40)])).toEqual([
      ["provision", "order", null, "The Canadian Radio-television and Teleco"],
      ["heading", "1", null, "Definition"],
      ["section", "1", "1", "In these Regulations, Act means An Act t"],
    ]);
  });

  it("a typed reference finds the provision, or the nearest one above it that exists", async () => {
    expect(await findPassage(db, "ca-ita-full", "89(1)")).toEqual({ unit: "89", anchor: "89-1" });
    expect(await findPassage(db, "ca-ita-full", " s. 125 (5.1)(a) ")).toEqual({ unit: "125", anchor: "125-5.1-a" });
    expect(await findPassage(db, "ca-ita-full", "Section 248")).toEqual({ unit: "248", anchor: "248" });
    expect(await findPassage(db, "ca-ita-full", "89(1)(zz)")).toEqual({ unit: "89", anchor: "89-1" });
    expect(await findPassage(db, "ca-itr-full", "Schedule II")).toEqual({ unit: "schedule-ii", anchor: "schedule-ii" });
    expect(await findPassage(db, "ca-ita-full", "9999")).toBeNull();
    expect(await findPassage(db, "ca-ita-full", "  ")).toBeNull();
  });

  it("a source that has no passages has no reader pages", async () => {
    expect(await tableOfContents(db, "cra-ontario-sbd")).toBeNull();
    expect(await readUnit(db, "ca-ita-full", "no-such-section")).toBeNull();
  });

  it.each(DOCUMENTS)("%s: reading every page in order gives the document's text back, character for character", async (id, firstPage) => {
    // The same text by a route that shares nothing with the splitter: take the file from the end of its
    // identification block to its list of recent amendments, drop every tag and turn the entities back.
    const raw = readFileSync(join(REPO, "sources", "raw", `${id}.xml`), "utf8");
    const from = raw.indexOf("</Identification>") + "</Identification>".length;
    const to = raw.includes("<RecentAmendments") ? raw.indexOf("<RecentAmendments") : raw.length;
    // Footnote marks are the one thing passages leave out, so they are cut from this side too.
    const expected = raw.slice(from, to).replace(/<FootnoteRef[^>]*>[^<]*<\/FootnoteRef>/g, "")
      .replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

    let at = 0, pages = 0, previous: string | null = null;
    for (let page: string | null = firstPage; page !== null; pages++) {
      const unit = await readUnit(db, id, page);
      if (!unit) throw new Error(`page ${page} of ${id} is missing`);
      expect(unit.previous).toBe(previous);
      // A page starts at the top level, and no passage sits more than one level below the one before it,
      // so the passage a passage sits inside can always be found by reading upwards.
      let depth = -1;
      for (const p of unit.passages) {
        if (p.depth > depth + 1) throw new Error(`${id} ${p.anchor}: depth ${p.depth} right after depth ${depth}`);
        depth = p.depth;
        for (const piece of pieces(p)) {
          if (!piece) continue;
          if (!expected.startsWith(piece, at)) {
            throw new Error(`${id} ${p.anchor}: the file goes on with ${JSON.stringify(expected.slice(at, at + 120))} but the passage holds ${JSON.stringify(piece.slice(0, 120))}`);
          }
          at += piece.length;
        }
      }
      previous = page;
      page = unit.next;
    }
    expect(at).toBe(expected.length);
    expect(pages).toBeGreaterThan(5);
  }, 300_000);
});

describe("XML the splitter does not know", () => {
  // A card for a made-up XML file, with the real hash of that file.
  async function collectXml(db: PGlite, id: string, xml: string) {
    const template = JSON.parse(readFileSync(join(REPO, "sources", "meta", "ca-casl-reg-crtc.json"), "utf8"));
    const bytes = Buffer.from(xml);
    await addSourceVersion(db, parseCard({ ...template, id, sha256: createHash("sha256").update(bytes).digest("hex") }), bytes);
  }

  it("refuses XML that is not a Justice Laws Act or regulation, and names the source", async () => {
    const db = await freshDb();
    await collectXml(db, "ca-other", "<Feed><Entry>hello</Entry></Feed>");

    expect(await addMissingPassages(db)).toEqual({
      added: [],
      refused: [{ sourceId: "ca-other", reason: "this is not a Justice Laws Act or regulation: its outer element is <Feed>" }],
    });
    await db.close();
  });

  it("refuses a document with an element it has no rule for, so no words are dropped quietly, and stores nothing of it", async () => {
    const db = await freshDb();
    await collectXml(db, "ca-odd", "<Statute><Body><Section><Label>1</Label><Text>Kept.</Text><Sidebar>Would be lost.</Sidebar></Section></Body></Statute>");

    expect((await addMissingPassages(db)).refused).toEqual([{ sourceId: "ca-odd", reason: "no rule for <Sidebar> inside <Section>" }]);
    expect(await readUnit(db, "ca-odd", "1")).toBeNull();
    await db.close();
  });

  it("a refused copy does not hold back the copies after it", async () => {
    const db = await freshDb();
    await collectXml(db, "aa-first-and-odd", "<Feed/>");
    await collect(db, "ca-casl-reg-crtc");

    const done = await addMissingPassages(db);
    expect(done.refused.map((r) => r.sourceId)).toEqual(["aa-first-and-odd"]);
    expect(done.added.map((a) => a.sourceId)).toEqual(["ca-casl-reg-crtc"]);
    await db.close();
  });
});
