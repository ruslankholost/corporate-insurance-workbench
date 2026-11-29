import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { freshDb } from "./db";
import { addSourceVersion, getSource, parseCard } from "@/lib/sources";
import { addMissingPassages, findPassage, readUnit, tableOfContents, type Passage } from "@/lib/passages";

const REPO = join(import.meta.dirname, "..");
// e-Laws puts a no-break space inside its citations ("c. I.8"); the passages keep it.
const NBSP = String.fromCharCode(0xa0);

// Puts one of the documents collected in this repo into the library, exactly as the loader does.
async function collect(db: PGlite, id: string) {
  const card = parseCard(JSON.parse(readFileSync(join(REPO, "sources", "meta", `${id}.json`), "utf8")));
  await addSourceVersion(db, card, readFileSync(join(REPO, card.file)));
}

// The saved file of a collected Ontario law: the answer of the e-Laws service, with the text in `content`.
const saved = (id: string) => JSON.parse(readFileSync(join(REPO, "sources", "raw", `${id}.json`), "utf8"));
const byAnchor = (page: Passage[]) => Object.fromEntries(page.map((p) => [p.anchor, p]));

describe("a small Ontario regulation (O. Reg. 280/15, Life Insurance - General)", () => {
  const ID = "on-reg-280-15-life-insurance-general";
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    await collect(db, ID);
  });
  afterAll(async () => { await db.close(); });

  it("is split by its own sections and paragraphs, each with its label and its headnote", async () => {
    expect(await addMissingPassages(db)).toEqual({ added: [{ sourceId: ID, passages: 4 }], refused: [] });

    const first = (await readUnit(db, ID, "1"))!;
    expect(first.passages.map((p) => [p.kind, p.depth, p.label, p.note, p.anchor, p.text])).toEqual([
      ["section", 0, "1.", "Access to group insurance documents: prescribed information", "1",
        "The following information in a policy of group insurance or a policy of creditor’s group insurance is prescribed for the purposes of clause 174 (8) (b) of the Act:"],
      ["paragraph", 1, "1.", null, "1-1",
        "Information in the policy that, if disclosed, would reveal confidential commercial information that a reasonable person would think could harm the competitive position of the insurer or the insured."],
      ["paragraph", 1, "2.", null, "1-2", expect.stringMatching(/^Information in the policy that, if disclosed, would reveal plan design .* is being made\.$/)],
    ]);
    expect(first).toMatchObject({ previous: null, next: "2" });

    const last = (await readUnit(db, ID, "2"))!.passages;
    expect(last.map((p) => [p.kind, p.label, p.text, p.notInForce])).toEqual([
      ["section", "2.", "Omitted (provides for coming into force of provisions of this Regulation).", false],
    ]);
  });

  it("a second run adds nothing", async () => {
    expect(await addMissingPassages(db)).toEqual({ added: [], refused: [] });
  });
});

describe("every Ontario Act and regulation collected", () => {
  // Every law from e-Laws in the collection, so a law collected later is held to the same tests.
  const META = join(REPO, "sources", "meta");
  const DOCUMENTS = readdirSync(META).filter((f) => JSON.parse(readFileSync(join(META, f), "utf8")).publisher_group === "Ontario e-Laws").map((f) => f.replace(/\.json$/, "")).sort();
  let db: PGlite;
  let done: Awaited<ReturnType<typeof addMissingPassages>>;
  beforeAll(async () => {
    db = await freshDb();
    for (const id of DOCUMENTS) await collect(db, id);
    done = await addMissingPassages(db);
  }, 300_000);
  afterAll(async () => { await db.close(); });

  it("each one yields passages", () => {
    expect(DOCUMENTS).toHaveLength(15);
    expect(done.refused).toEqual([]);
    expect(done.added.map((a) => a.sourceId)).toEqual(DOCUMENTS);
    for (const a of done.added) expect(a.passages).toBeGreaterThan(0);
  });

  it("Insurance Act 178: the section, its subsections and its clauses are there word for word, and s. 178 (1) leads to them", async () => {
    const page = (await readUnit(db, "on-insurance-act", "178"))!.passages;

    expect(page.map((p) => [p.kind, p.depth, p.label, p.note, p.anchor])).toEqual([
      ["heading", 0, null, null, "part-v-conditions-governing-formation-of-contract"],
      ["section", 0, "178", "Insurable interest required", "178"],
      ["subsection", 1, "(1)", null, "178-1"],
      ["subsection", 1, "(2)", "Exceptions", "178-2"],
      ["paragraph", 2, "(a)", null, "178-2-a"],
      ["paragraph", 2, "(b)", null, "178-2-b"],
      ["subsection", 1, "(3)", "Consent of minor", "178-3"],
      ["history", 1, null, null, "178-history"],
    ]);
    const at = byAnchor(page);
    expect(at["178"].text).toBe("");
    expect(at["178-1"].text).toBe(
      `Subject to subsection (2), where at the time a contract would otherwise take effect the insured has no insurable interest, the contract is void. R.S.O. 1990, c.${NBSP}I.8, s.${NBSP}178 (1).`,
    );
    expect(at["178-2"].text).toBe("A contract is not void for lack of insurable interest,");
    expect(at["178-2-a"].text).toBe("if it is a contract of group insurance; or");
    expect(at["178-2-b"].text).toBe(
      `if the person whose life is insured has consented in writing to the insurance being placed on his or her life. R.S.O. 1990, c.${NBSP}I.8, s.${NBSP}178 (2).`,
    );
    expect(at["178-history"].text).toBe("Section Amendments with date in force (d/m/y)\n2021, c. 4, Sched. 11, s. 19 - 19/04/2021");
    expect(at["178-1"].headingTrail).toEqual(["PART V LIFE INSURANCE", "Conditions Governing Formation of Contract"]);
    expect(page.every((p) => !p.notInForce)).toBe(true);

    expect(await findPassage(db, "on-insurance-act", "s. 178 (1)")).toEqual({ unit: "178", anchor: "178-1" });
    expect(await findPassage(db, "on-insurance-act", "178(2)(b)")).toEqual({ unit: "178", anchor: "178-2-b" });
  });

  it("with two headnotes above a section, the first is the section's and the second its first subsection's", async () => {
    const page = byAnchor((await readUnit(db, "on-corporations-tax-act", "2"))!.passages);
    expect(page["2"]).toMatchObject({ kind: "section", label: "2", note: "Taxes payable", text: "" });
    expect(page["2-1"]).toMatchObject({ kind: "subsection", label: "(1)", note: "Taxes payable, resident corporation" });
    expect(page["2-1"].text).toMatch(/^Subject to subsection \(5\), every corporation resident in Canada /);
  });

  it("closing words carry on the provision they close, after the clauses inside it", async () => {
    const page = (await readUnit(db, "on-succession-law-reform-act", "71"))!.passages;
    expect(page.map((p) => [p.kind, p.depth, p.label, p.text.slice(0, 40)])).toEqual([
      ["section", 0, "71", "Where a deceased,"],
      ["paragraph", 1, "(a)", "has, in his or her lifetime, in good fai"],
      ["paragraph", 1, "(b)", "has by his or her will devised or bequea"],
      ["continued", 1, null, "the property is not liable to the provis"],
    ]);
  });

  it("Insurance Act Part XIV.1, enacted and not yet in force, is marked as such next to the section in force with the same number", async () => {
    const inForce = (await readUnit(db, "on-insurance-act", "407.2"))!.passages;
    expect(inForce.map((p) => [p.kind, p.depth, p.label, p.notInForce])).toEqual([["section", 0, "407.2", false], ["note", 1, null, false]]);
    expect(inForce[0].text).toBe("Repealed: 2019, c. 14, Sched. 9, s. 20.");
    expect(inForce[1].text).toBe("Note: On a day to be named by proclamation of the Lieutenant Governor, the Act is amended by adding the following Part: (See: 2024, c. 20, Sched. 10, s. 21)");

    const notYet = (await readUnit(db, "on-insurance-act", "407.2-not-in-force"))!.passages;
    expect(notYet.slice(0, 3).map((p) => [p.kind, p.depth, p.label, p.note, p.notInForce, p.text])).toEqual([
      ["heading", 0, "PART XIV.1", null, true, "MANAGING GENERAL AGENTS — LIFE INSURANCE AND ACCIDENT AND SICKNESS INSURANCE"],
      ["section", 0, "407.2", "Regulated activities", true,
        "For the purposes of this Act, a person or entity is acting as a managing general agent in Ontario when, pursuant to an agreement, the person or entity facilitates the sale of life or accident and sickness insurance by engaging in any of the following activities, or holds themself out as doing so:"],
      ["paragraph", 1, "1.", null, true, "Recruiting agents or prospective agents."],
    ]);
    expect(notYet.filter((p) => p.kind === "paragraph").map((p) => [p.label, p.notInForce])).toEqual(
      ["1.", "2.", "3.", "4.", "5.", "6.", "7.", "8."].map((label) => [label, true]),
    );

    // The number alone leads to the section in force.
    expect(await findPassage(db, "on-insurance-act", "407.2")).toEqual({ unit: "407.2", anchor: "407.2" });
  });

  it("Family Law Act 46: a paragraph that will be replaced stands in force, followed by the note and by its replacement, marked", async () => {
    const page = (await readUnit(db, "on-family-law-act", "46"))!.passages;
    const start = page.findIndex((p) => p.anchor === "46-3-1");
    expect(page.slice(start, start + 4).map((p) => [p.kind, p.depth, p.label, p.notInForce, p.anchor])).toEqual([
      ["paragraph", 2, "1.", false, "46-3-1"],
      ["note", 2, null, false, "46-3-note"],
      ["paragraph", 2, "1.", true, "46-3-1-not-in-force"],
      ["paragraph", 2, "2.", false, "46-3-2"],
    ]);
    expect(page[start + 1].text).toMatch(/^Note: On a day to be named by order of the Lieutenant Governor in Council, paragraph 1 of subsection 46 \(3\) of the Act is repealed and the following substituted:/);

    const { rows } = await db.query<{ anchor: string }>(
      `select p.anchor from passages p join source_versions v on v.id = p.source_version_id
       where v.source_id = 'on-family-law-act' and p.not_in_force order by p.ord`,
    );
    expect(rows.map((r) => r.anchor)).toEqual([
      "46-1-not-in-force", "46-1-not-in-force-a", "46-1-not-in-force-b", "46-1-not-in-force-c",
      "46-2-not-in-force", "46-2-not-in-force-a", "46-2-not-in-force-b",
      "46-3-1-not-in-force",
    ]);
  });

  it("a revoked regulation opens with its own notice of revocation, and its source says repealed", async () => {
    const id = "on-reg-7-00-unfair-deceptive-practices";
    expect((await getSource(db, id))!.status).toBe("REPEALED");
    const first = (await readUnit(db, id, "0.1"))!;
    expect(first.previous).toBeNull();
    expect(first.passages.slice(0, 3).map((p) => [p.kind, p.depth, p.label, p.text])).toEqual([
      ["note", 0, null, "Note: This Regulation was revoked on April 1, 2022. (See: O. Reg 208/22, s. 1)"],
      ["section", 0, "0.1", ""],
      ["subsection", 1, "(1)", "In this Regulation,"],
    ]);
    // The notice is the file's own: it sits beside the text, in the answer of the e-Laws service.
    expect(saved(id).comments.notice).toBe('<p class="Notice"><b>Note:</b> This Regulation was revoked on April 1, 2022. (See: O. Reg 208/22, s. 1)</p>');
    expect(first.passages[3]).toMatchObject({
      kind: "definition",
      term: "affiliated insurer",
      text: "“affiliated insurer” means an insurer that is considered to be affiliated with another insurer under subsection 414 (3) of the Act; (“assureur du même groupe”)",
    });
  });

  it("Taxation Act, 2007, 9 (3): a formula is a passage of its own, followed by what its letters stand for", async () => {
    const page = (await readUnit(db, "on-taxation-act-2007", "9"))!.passages;
    const start = page.findIndex((p) => p.anchor === "9-3");
    expect(page.slice(start, start + 6).map((p) => [p.kind, p.depth, p.label, p.term, p.anchor, p.text])).toEqual([
      ["subsection", 1, "(3)", null, "9-3",
        "If an individual is entitled to a deduction under paragraph 118 (1) (a) of the Federal Act for a taxation year, the individual is entitled to a tax credit for the year for a spouse or common-law partner calculated using the formula,"],
      ["formula", 2, null, null, "9-3-formula", "A × [$7,541 – (B – $754)]"],
      ["continued", 2, null, null, "9-3-cont", "in which,"],
      ["formula-definition", 2, null, "A", "9-3-formula-a", `“A”${NBSP} is the lowest tax rate for the year, and`],
      ["formula-definition", 2, null, "B", "9-3-formula-b", expect.stringMatching(/^“B”. is the greater of \$754 and the income for the year of the individual’s spouse or common-law partner or, /)],
      // The Acts that made the subsection, set on a line of their own after the formula.
      ["history", 1, null, null, "9-history", `2009, c.${NBSP}18, Sched.${NBSP}28, s.${NBSP}4${NBSP}(2).`],
    ]);
    expect(page[start].note).toBe("Tax credit for spouse or common-law partner");
  });

  it("a table is one passage with the heading above it as its caption and title", async () => {
    const table = byAnchor((await readUnit(db, "on-taxation-act-2007", "1"))!.passages)["1-7-9-table"];
    expect(table).toMatchObject({ kind: "table", depth: 3, label: null });
    // The file marks no row as a header, so every row is a row of the body.
    expect(table.table).toMatchObject({ caption: "TABLE", title: "WORDS AND EXPRESSIONS", head: [] });
    expect(table.table!.body.slice(0, 2)).toEqual([
      ["Item", "Column 1 Word or expression in Federal provision", "Column 2 Word or expression to be substituted"],
      ["1.", "Canada Revenue Agency", "Ontario Ministry of Finance"],
    ]);
    expect(table.table!.body[5]).toEqual(["5.", "Federal Courts Act", "Courts of Justice Act"]);
    expect(table.text.split("\n").slice(0, 4)).toEqual([
      "TABLE", "WORDS AND EXPRESSIONS", "Item\tColumn 1 Word or expression in Federal provision\tColumn 2 Word or expression to be substituted", "1.\tCanada Revenue Agency\tOntario Ministry of Finance",
    ]);
  });

  it("statutory conditions printed inside a section stay on its page, under their heading", async () => {
    const page = (await readUnit(db, "on-insurance-act", "148"))!.passages;
    const start = page.findIndex((p) => p.anchor === "148-statutory-conditions");
    expect(page[start]).toMatchObject({ kind: "heading", depth: 1, text: "STATUTORY CONDITIONS" });
    expect(page[start + 1]).toMatchObject({ kind: "provision", depth: 2, label: "1.", note: "Misrepresentation", anchor: "148-statutory-conditions-1" });
    const at = byAnchor(page);
    expect(at["148-statutory-conditions-5"]).toMatchObject({ kind: "provision", depth: 2, label: "5.", note: "Termination", text: "" });
    expect(at["148-statutory-conditions-5-1"]).toMatchObject({ kind: "provision", depth: 3, label: "(1)", text: "This contract may be terminated," });
    expect(at["148-statutory-conditions-5-1-a"]).toMatchObject({ kind: "paragraph", depth: 4, label: "(a)" });
  });

  it("the table of contents lists the headings and the sections in order, and says which are not yet in force", async () => {
    const act = (await tableOfContents(db, "on-insurance-act"))!.entries;
    expect(act.slice(0, 3).map((e) => [e.kind, e.level, e.label, e.kind === "section" ? e.note : e.text, e.unit, e.anchor])).toEqual([
      ["heading", 0, null, "Definitions", "1", "definitions"],
      ["section", 1, "1", "Definitions", "1", "1"],
      // Sections 2 to 5 are repealed and stand in the file as one line, "2-5 Repealed".
      ["heading", 0, "PART I", "GENERAL", "2-5", "part-i"],
    ]);
    // Counted in the file itself: a section paragraph opens with its number in bold; a heading has one of the heading styles.
    const body = (saved("on-insurance-act").content as string).replace(/<p class="toc[\s\S]*?<\/table>/, "");
    const sections = [...body.matchAll(/<p class="(Y?)section">(?:<a name="[^"]*"><\/a>)?<b>/g)];
    expect(sections).toHaveLength(546);
    expect(act.filter((e) => e.kind === "section")).toHaveLength(sections.length);
    expect(act.filter((e) => e.kind === "section" && e.notInForce)).toHaveLength(sections.filter((m) => m[1] === "Y").length);
    // The two "STATUTORY CONDITIONS" headings sit inside sections 148 and 300, so they are not lines of the contents.
    expect(act.filter((e) => e.kind === "heading")).toHaveLength(body.match(/<p class="[YP]?(?:partnum|partnumRevoked|heading1|heading2|heading3|headingx)">/g)!.length - 2);
    expect(act.every((e) => e.kind === "heading" || e.kind === "section")).toBe(true);

    // A Part heading is stored in capitals, as e-Laws prints it. The file has "Part i" and "interpretation and application".
    const taxation = (await tableOfContents(db, "on-taxation-act-2007"))!.entries;
    expect(taxation[0]).toMatchObject({ kind: "heading", label: "PART I", text: "INTERPRETATION AND APPLICATION", notInForce: false });

    // An Act's preamble opens the contents with one line; the notice of a revoked regulation is not a line.
    const family = (await tableOfContents(db, "on-family-law-act"))!.entries;
    expect(family.slice(0, 2).map((e) => [e.kind, e.unit, e.note])).toEqual([["provision", "preamble", "Preamble"], ["section", "1", "Definitions"]]);
    const revoked = (await tableOfContents(db, "on-reg-7-00-unfair-deceptive-practices"))!.entries;
    expect(revoked[0]).toMatchObject({ kind: "section", label: "0.1", unit: "0.1" });
  });

  it.each(DOCUMENTS)("%s: the source page shows the consolidation period the file states", async (id) => {
    const { comments } = saved(id);
    const shown = (await getSource(db, id))!.versions[0].currencyNote;
    if (comments.consolidationPeriod) {
      expect(comments.consolidationPeriod).toMatch(/^\w+ \d+, \d{4}$/);
      expect(shown).toMatch(/^Consolidation period:/i);
      expect(shown).toContain(comments.consolidationPeriod);
    } else {
      // A revoked regulation has no consolidation period; what the file says about itself is the notice of revocation.
      expect(shown).toBe(comments.notice.replace(/<[^>]+>/g, ""));
    }
  });

  it.each(DOCUMENTS)("%s: the passages marked as not yet in force hold exactly the words the file marks so, in order", async (id) => {
    // In the file every paragraph of a provision not yet in force carries a style that begins with Y. Read by a
    // route of its own: those paragraphs outside the contents list, headnotes aside (a headnote becomes the note
    // of its provision), tags dropped, the Part headings in capitals, spacing dropped.
    const marked = [...(saved(id).content as string).replace(/<p class="toc[\s\S]*?<\/table>/, "").matchAll(/<p class="Y(?!headnote)([a-z]\w*)[^"]*">([\s\S]*?)<\/p>/g)]
      .map((m) => (m[1] === "partnum" ? m[2].toUpperCase() : m[2]).replace(/<[^>]+>/g, "").replace(/\s+/g, ""))
      .join("");
    const { rows } = await db.query<{ label: string | null; text: string }>(
      `select p.label, p.text from passages p join source_versions v on v.id = p.source_version_id
       where v.source_id = $1 and p.not_in_force order by p.ord`,
      [id],
    );
    expect(rows.map((r) => `${r.label ?? ""}${r.text}`.replace(/\s+/g, "")).join("")).toBe(marked);
    // Three of the collected laws carry such provisions.
    if (["on-business-corporations-act", "on-family-law-act", "on-insurance-act"].includes(id)) expect(marked).not.toBe("");
  });

  it("no label is a number that opens a sentence", async () => {
    // A label such as "14.0.1" has no dot at its end, like a decimal number. Closing words that open with a
    // number ("3.5 per cent of ...") must not be read as labelled.
    const { rows } = await db.query<{ anchor: string; text: string }>(
      `select anchor, text from passages where label ~ '^[0-9]+([.][0-9]+)+$' and text ~* '^(per cent|percent|%|times|of the|multiplied)'`,
    );
    expect(rows).toEqual([]);
  });

  // The words a passage holds, in the order the file has them.
  const notes = (p: Passage) => p.note?.split("\n") ?? [];
  function pieces(p: Passage): (string | null)[] {
    if (p.table) return [p.table.caption, p.table.title, ...p.table.body.flat()];
    if (p.kind === "history") return p.text.split("\n");
    return p.kind === "heading" ? [p.label, p.text] : [...notes(p), p.label, p.text];
  }
  // Where the file's text stands after these pieces, or -1 when it does not go on with them.
  function after(expected: string, at: number, parts: (string | null)[]): number {
    for (const part of parts) {
      const letters = (part ?? "").replace(/\s+/g, "");
      if (!expected.startsWith(letters, at)) return -1;
      at += letters.length;
    }
    return at;
  }

  it.each(DOCUMENTS)("%s: reading every page in order gives the document's text back, character for character", async (id) => {
    // The same text by a route that shares nothing with the splitter: take the text field of the file, cut the
    // contents list (from its heading to the end of the table under it) and the rules of underscores, put in
    // capitals the styles e-Laws prints in capitals, and drop every tag.
    // The file is HTML, where the amount of spacing means nothing, so the two sides are compared without spacing.
    const doc = saved(id);
    const expected = (doc.content as string)
      .replace(/<p class="toc[\s\S]*?<\/table>/, "")
      .replace(/<p class="line">[\s\S]*?<\/p>/g, "")
      .replace(/<p class="[YP]?(?:partnum|partnumRevoked|headingx)">[\s\S]*?<\/p>/g, (heading) => heading.toUpperCase())
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, "");

    let at = 0, pages = 0, previous: string | null = null;
    for (let page: string | null = (await tableOfContents(db, id))!.entries[0].unit; page !== null; pages++) {
      const unit = await readUnit(db, id, page);
      if (!unit) throw new Error(`page ${page} of ${id} is missing`);
      expect(unit.previous).toBe(previous);
      // A page starts at the top level, and no passage sits more than one level below the one before it,
      // so the passage a passage sits inside can always be found by reading upwards.
      let depth = -1;
      for (const p of unit.passages) {
        if (p.depth > depth + 1) throw new Error(`${id} ${p.anchor}: depth ${p.depth} right after depth ${depth}`);
        depth = p.depth;
      }
      for (let k = 0; k < unit.passages.length; k++) {
        const p = unit.passages[k], next: Passage | undefined = unit.passages[k + 1];
        // The notice of a revoked regulation is not part of the text field; it has a test of its own.
        if (p.ord === 0 && doc.comments.notice) continue;
        let to = after(expected, at, pieces(p));
        if (to < 0 && p.note !== null && next?.note) {
          // "2 (1) Subject to ..." is one paragraph: when the section and its first subsection each have a
          // headnote, the file prints both before the section's number.
          to = after(expected, at, [...notes(p), ...notes(next), p.label, next.label, next.text]);
          k++;
        }
        if (to < 0) {
          throw new Error(`${id} ${p.anchor}: the file goes on with ${JSON.stringify(expected.slice(at, at + 120))} but the passage holds ${JSON.stringify(pieces(p).join(" ").slice(0, 120))}`);
        }
        at = to;
      }
      previous = page;
      page = unit.next;
    }
    expect(at).toBe(expected.length);
    expect(pages).toBeGreaterThan(1);
  }, 300_000);
});

describe("a file the e-Laws splitter does not know", () => {
  // A card for a made-up answer of the e-Laws service, with the real hash of those bytes.
  async function collectJson(db: PGlite, id: string, body: string) {
    const template = JSON.parse(readFileSync(join(REPO, "sources", "meta", "on-reg-280-15-life-insurance-general.json"), "utf8"));
    const bytes = Buffer.from(body);
    await addSourceVersion(db, parseCard({ ...template, id, sha256: createHash("sha256").update(bytes).digest("hex") }), bytes);
  }
  const law = (content: string) => JSON.stringify({ docSource: "elaws/000000_e.html", content, comments: {} });

  it.each([
    ["JSON that is not a law from e-Laws", JSON.stringify({ items: [] }), "this is not an Act or regulation from e-Laws"],
    ["a file that is not JSON at all", "<html>Service unavailable</html>", "this is not an Act or regulation from e-Laws"],
    ["a paragraph style it has no rule for", law('<p class="section"><b>1 </b>Kept.</p><p class="sidebar">Would be lost.</p>'), 'no rule for a paragraph marked "sidebar"'],
    ["words outside any paragraph", law('<p class="section"><b>1 </b>Kept.</p>Would be lost.'), 'loose words outside a paragraph: "Would be lost."'],
    ["a picture inside a paragraph", law('<p class="section"><b>1 </b>The amount is <img src="formula.png">.</p>'), "no rule for <img> inside a paragraph"],
    ["a comment inside a paragraph", law('<p class="section"><b>1 </b>Kept.<!-- would be read as words --></p>'), 'no rule for "<!--" in the text'],
    ["a character code", law('<p class="section"><b>1 </b>Research &amp; development.</p>'), 'no rule for "&amp;" in the text'],
    ["a table partly in force", law('<p class="section"><b>1 </b>Kept.</p><table><tr><td><p class="table">In force</p></td><td><p class="Ytable">Not yet</p></td></tr></table>'), "a table with some cells in force and some not yet in force"],
    ["a headnote with nothing under it", law('<p class="section"><b>1 </b>Kept.</p><p class="headnote">Orphan</p>'), 'a headnote with no provision after it: "Orphan"'],
    ["a text with no section", law('<p class="heading1">Only a heading</p>'), "no section to open a page with"],
  ])("refuses %s, names the source, and stores nothing of it", async (_what, body, reason) => {
    const db = await freshDb();
    await collectJson(db, "on-odd", body);
    expect(await addMissingPassages(db)).toEqual({ added: [], refused: [{ sourceId: "on-odd", reason }] });
    expect(await tableOfContents(db, "on-odd")).toBeNull();
    await db.close();
  });
});
