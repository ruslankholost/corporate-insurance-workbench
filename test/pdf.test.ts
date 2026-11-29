import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { freshDb } from "./db";
import { addSourceVersion, getSource, parseCard, savedPdf } from "@/lib/sources";
import { addMissingPassages, findPassage, readUnit, tableOfContents, type Passage } from "@/lib/passages";
import { splitPdf } from "@/lib/pdf";

const REPO = join(import.meta.dirname, "..");
const cardOf = (id: string) => JSON.parse(readFileSync(join(REPO, "sources", "meta", `${id}.json`), "utf8"));

// Puts one of the documents collected in this repo into the library, exactly as the loader does.
async function collect(db: PGlite, id: string) {
  const card = parseCard(cardOf(id));
  await addSourceVersion(db, card, readFileSync(join(REPO, card.file)));
}

// Every passage of a source, read the way the reader reads it: page after page from the top of the contents.
async function readAll(db: PGlite, id: string): Promise<Passage[]> {
  const all: Passage[] = [];
  for (let page: string | null = (await tableOfContents(db, id))!.entries[0].unit; page !== null; ) {
    const unit = await readUnit(db, id, page);
    if (!unit) throw new Error(`page ${page} of ${id} is missing`);
    all.push(...unit.passages);
    page = unit.next;
  }
  return all;
}
const byAnchor = (page: Passage[]) => Object.fromEntries(page.map((p) => [p.anchor, p]));

// One library holding the given collected documents, cut into passages.
function library(ids: string[]) {
  const held = {} as { db: PGlite };
  beforeAll(async () => {
    held.db = await freshDb();
    for (const id of ids) await collect(held.db, id);
    const cut = await addMissingPassages(held.db);
    expect(cut.refused).toEqual([]);
    expect(cut.added.map((a) => a.sourceId).sort()).toEqual([...ids].sort());
  }, 120_000);
  afterAll(async () => { await held.db.close(); });
  return held;
}
const pageOf = async (db: PGlite, id: string, n: number) => (await readUnit(db, id, `page-${n}`))!.passages;

describe("the CIRO Mutual Fund Dealer Rules (188 pages, saved by the owner's browser without a format)", () => {
  const ID = "reg-ciro-mutual-fund-dealer-rules";
  const lib = library([ID]);
  let all: Passage[];
  beforeAll(async () => { all = await readAll(lib.db, ID); });

  it("the card names no format; the file is known as a PDF by how it opens", async () => {
    expect(cardOf(ID)).toMatchObject({ content_type: "", retrieved_via: "browser download" });
    expect((await getSource(lib.db, ID))!.versions[0]).toMatchObject({ contentType: "", isPdf: true, refusal: null });
  });

  it("a page of the PDF is a page of the reader, and none of the 188 is missing", () => {
    expect([...new Set(all.map((p) => p.unit))]).toEqual(Array.from({ length: 188 }, (_, i) => `page-${i + 1}`));
  });

  it("the contents lead to every page: also to one in the middle of a long list and to one with no text", async () => {
    const lines = (await tableOfContents(lib.db, ID))!.entries;
    expect([...new Set(lines.map((e) => e.unit))]).toEqual(Array.from({ length: 188 }, (_, i) => `page-${i + 1}`));
    // Page 14 opens inside clause 1.1.2(a) and has the heading 1.1.3 further down; page 85 holds no text.
    expect(lines.filter((e) => e.unit === "page-14").map((e) => [e.kind, e.label])).toEqual([["heading", "1.1.3"]]);
    expect(lines.filter((e) => e.unit === "page-85").map((e) => e.kind)).toEqual(["note"]);
  });

  it("a numbered rule is a heading under the rules above it, and its number leads to it", async () => {
    // Page 13 of the file opens Rule 1: "1 RULE 1 - BUSINESS STRUCTURES AND QUALIFICATIONS", "1.1 Business Structures", "1.1.1 Members".
    // The rulebook prints the same "1" before Rule 1A on page 6, so this second "1" is addressed as 1-2.
    const page = await pageOf(lib.db, ID, 13);
    expect(page.slice(0, 4).map((p) => [p.kind, p.depth, p.label, p.anchor, p.text])).toEqual([
      ["heading", 0, "1", "1-2", "RULE 1 - BUSINESS STRUCTURES AND QUALIFICATIONS"],
      ["heading", 0, "1.1", "1.1", "Business Structures"],
      ["heading", 0, "1.1.1", "1.1.1", "Members"],
      ["paragraph", 0, null, "page-13-p",
        "No Member or Approved Person (as defined in Rule 1A) in respect of a Member shall, directly or indirectly, engage in any securities related business (as defined in Rule 1) except in accordance with the following:"],
    ]);
    expect(byAnchor(page)["1.1.1"].headingTrail).toEqual(["1 RULE 1 - BUSINESS STRUCTURES AND QUALIFICATIONS", "1.1 Business Structures"]);
    expect(byAnchor(page)["page-13-p"].headingTrail).toEqual(["1 RULE 1 - BUSINESS STRUCTURES AND QUALIFICATIONS", "1.1 Business Structures", "1.1.1 Members"]);
    expect(await findPassage(lib.db, ID, "1.1.1")).toEqual({ unit: "page-13", anchor: "1.1.1" });
    expect(await findPassage(lib.db, ID, "Rule 1.1.2")).toEqual({ unit: "page-13", anchor: "1.1.2" });
    // The file tags Rule 1 and 1.1 as headings and 1.1.1 as a plain paragraph; all the three-part rules of Rule 1 are found.
    const found = all.filter((p) => p.kind === "heading" && /^1\.\d\.\d+$/.test(p.label ?? "")).map((p) => p.label);
    expect(found).toEqual(["1.1.1", "1.1.2", "1.1.3", "1.1.4", "1.1.5", "1.1.6", "1.1.7", "1.2.1", "1.2.2", "1.2.3", "1.2.4", "1.2.5", "1.2.6", "1.3.1", "1.3.2"]);
  });

  it("a rule the card of the source names is a heading: 1.3 Outside Activity, 2.7 and 2.8", () => {
    const titles = all.filter((p) => p.kind === "heading").map((p) => `${p.label} ${p.text}`);
    expect(titles).toEqual(expect.arrayContaining(["1.3 Outside Activity", "2.7 Advertising and Sales Communications", "2.8 Client Communications"]));
  });

  it("a lettered clause keeps its letter and sits inside the clause above it; a reference to it leads to it", async () => {
    const page = byAnchor(await pageOf(lib.db, ID, 13));
    expect(page["1.1.1-a"]).toMatchObject({ kind: "item", depth: 1, label: "(a)", text: expect.stringMatching(/^all such securities related business is carried on for the account of the Member, .* other than:$/) });
    expect(page["1.1.1-a-ii"]).toMatchObject({ kind: "item", depth: 2, label: "(ii)", text: expect.stringMatching(/^such business conducted by an Approved Person as an employee of a bank .* securities legislation\.$/) });
    expect(await findPassage(lib.db, ID, "1.1.1(a)(ii)")).toEqual({ unit: "page-13", anchor: "1.1.1-a-ii" });
  });

  it("a clause that runs over the page stays inside the clause it began in", async () => {
    // Page 13 ends with 1.1.2(a)(ii) "The Rules, and"; page 14 opens with (iii) of the same clause.
    expect((await pageOf(lib.db, ID, 14))[0]).toMatchObject({ kind: "item", depth: 2, label: "(iii)", anchor: "1.1.2-a-iii", text: "applicable securities legislation relating to the operations, standards of practice and business conduct of Members." });
  });

  it("a numbered provision that is a sentence keeps its number as its label, and its clauses are addressed by it", async () => {
    const page = byAnchor(await pageOf(lib.db, ID, 161));
    expect(page["10.1"]).toMatchObject({ kind: "paragraph", label: "10.1", text: "Members must report to the Corporation whenever:" });
    expect(page["10.1-a"]).toMatchObject({ kind: "item", label: "(a)", text: "the Member is declared bankrupt;" });
  });

  it("a table the file tags is kept with its head and its rows", async () => {
    const table = (await pageOf(lib.db, ID, 172)).find((p) => p.kind === "table")!;
    expect(table.table!.head).toEqual([["General Topic", "Sub-Topics", "Comment", "Percentage Allocation"]]);
    expect(table.table!.body[0]).toEqual(["Introduction to ETFs", "Definition of an Exchange-Traded Fund", "Provide an ETF definition. Explain how they have attributes of both conventional mutual funds and stocks.", "15"]);
    expect(table.text).toContain("General Topic\tSub-Topics\tComment\tPercentage Allocation");
  });

  it("the page number printed at the foot of every page is not part of any passage", () => {
    expect(all.filter((p) => /Page \d+ of 188/.test(p.text))).toEqual([]);
  });

  it("a page that holds nothing but its page number says so, and is not passed over", async () => {
    expect((await pageOf(lib.db, ID, 85)).map((p) => [p.kind, p.text])).toEqual([["note", "This page of the PDF holds no text a program can read (a picture or an empty page)."]]);
  });

  it("the file's own table of contents is a list, and none of its lines is a heading", async () => {
    const page = await pageOf(lib.db, ID, 2);
    expect(page[0]).toMatchObject({ kind: "heading", text: "TABLE OF CONTENTS" });
    expect(page.slice(1).every((p) => p.kind === "item")).toBe(true);
    expect(page.map((p) => p.text)).toContain("1.1 Business Structures 13");
  });

  it("a page number typed into the jump box opens that page", async () => {
    expect(await findPassage(lib.db, ID, "page 57")).toEqual({ unit: "page-57", anchor: "page-57" });
    expect(await findPassage(lib.db, ID, "p. 188")).toEqual({ unit: "page-188", anchor: "page-188" });
    expect(await findPassage(lib.db, ID, "p. 189")).toBeNull();
  });

  it("the saved file itself can be handed to the browser, byte for byte", async () => {
    const bytes = (await savedPdf(lib.db, ID))!;
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(cardOf(ID).sha256);
  });
});

describe("CLHIA guidelines", () => {
  const TAGGED = ["reg-clhia-g2-segregated-funds", "reg-clhia-g6-illustrations", "reg-clhia-g8-advisor-suitability", "reg-clhia-g13-compensation", "reg-clhia-g18-insurer-mga"];
  const lib = library([...TAGGED, "reg-clhia-ivic-suitability", "reg-clhia-the-approach"]);
  const numbers = async (id: string) => (await readAll(lib.db, id)).filter((p) => p.kind === "heading" && p.label).map((p) => p.label);
  const upTo = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1));

  it("Guideline G2: Parts and numbered sections are headings, and the text of a section stands under them", async () => {
    const page = await pageOf(lib.db, TAGGED[0], 12);
    expect(page.slice(0, 4).map((p) => [p.kind, p.label, p.anchor, p.text, p.headingTrail])).toEqual([
      ["heading", null, "page-12-part-i-application", "PART I - APPLICATION:", []],
      ["heading", "1.1", "1.1", "General:", ["PART I - APPLICATION:"]],
      ["paragraph", null, "page-12-p", "This Guideline applies to individual variable insurance contracts that meet the definition provided in Section 2.1 of this Guideline.", ["PART I - APPLICATION:", "1.1 General:"]],
      ["heading", "1.2", "1.2", "Non-Application of Guideline:", ["PART I - APPLICATION:"]],
    ]);
    expect(await findPassage(lib.db, TAGGED[0], "1.2")).toEqual({ unit: "page-12", anchor: "1.2" });
    expect(await findPassage(lib.db, TAGGED[0], "sections 1.2")).toEqual({ unit: "page-12", anchor: "1.2" });
  });

  it("a year at the head of a heading is not the number of a section", async () => {
    // Page 9 of Guideline G2, in the list of its revisions.
    expect((await pageOf(lib.db, TAGGED[0], 9)).find((p) => p.text === "2009 Revisions")).toMatchObject({ kind: "heading", label: null });
  });

  it("Guidelines G6, G8, G13 and G18: every numbered section is a heading", async () => {
    // Counted on the pages: G6 has sections 1 to 18, G8 has 1 to 19 with 10.1 to 10.9, G13 has 1 to 4, G18 has 1 to 9.
    expect(await numbers(TAGGED[1])).toEqual(upTo(18));
    expect(await numbers(TAGGED[2])).toEqual([...upTo(10), ...upTo(9).map((n) => `10.${n}`), ...upTo(19).slice(10)]);
    expect(await numbers(TAGGED[3])).toEqual(upTo(4));
    expect(await numbers(TAGGED[4])).toEqual(upTo(9));
  });

  it("a guideline whose file has no tags at all: numbered sections are told by their numbers and their bold setting", async () => {
    const ID = "reg-clhia-ivic-suitability";
    const page = await pageOf(lib.db, ID, 2);
    expect(page.slice(0, 4).map((p) => [p.kind, p.label, p.anchor, p.text])).toEqual([
      ["heading", null, "page-2-ivic-suitability-needs-based-sales-pract", "IVIC Suitability Needs-Based Sales Practices"],
      ["heading", "1", "1", "INTRODUCTION"],
      ["heading", "1.1", "1.1", "Purpose"],
      ["paragraph", null, "page-2-p", "The document describes industry practices intended to clarify the relation of the features of an Individual Variable Insurance Contract (IVIC) to the needs of a client."],
    ]);
    expect(page[3].headingTrail).toEqual(["IVIC Suitability Needs-Based Sales Practices", "1 INTRODUCTION", "1.1 Purpose"]);
    expect(byAnchor(page)["1.2"]).toMatchObject({ kind: "heading", text: "Background" });
    expect(await findPassage(lib.db, ID, "1.2")).toEqual({ unit: "page-2", anchor: "1.2" });
  });

  it("an untagged file's running foot is left out; its bulleted lines are items of the paragraph that leads into them", async () => {
    const ID = "reg-clhia-the-approach";
    const all = await readAll(lib.db, ID);
    // The foot of every page after the cover reads "Reference Document", "N of 14" and the document's title.
    expect(all.filter((p) => p.unit !== "page-1" && /^(Reference Document|\d+ of 14|The Approach: Serving the Client Through Need-based Sales Practices)$/.test(p.text))).toEqual([]);
    const page = await pageOf(lib.db, ID, 2);
    expect(page.filter((p) => p.kind === "heading").map((p) => p.text)).toEqual(["Introduction", "Background", "Purpose", "General Principle"]);
    expect(page.slice(2, 6).map((p) => [p.kind, p.depth, p.anchor, p.text])).toEqual([
      ["paragraph", 0, "page-2-p", expect.stringMatching(/^In Spring 2006, the Canadian Council of Insurance Regulators \(CCIR\) .* These are:$/)],
      ["item", 1, "page-2-p-item", "the interests of the consumer must be placed ahead of those of the advisor;"],
      ["item", 1, "page-2-p-item-2", "actual and potential conflicts of interest must be disclosed; and"],
      ["item", 1, "page-2-p-item-3", "the recommended product must be suitable to the needs of the consumer."],
    ]);
  });

  it("a table in an untagged file whose cells run over several lines is kept as lines and says its columns are lost", async () => {
    // Page 3 of The Approach sets "Supporting elements" beside "Commentary"; the file gives no rows or cells.
    const lost = (await pageOf(lib.db, "reg-clhia-the-approach", 3)).filter((p) => p.note?.startsWith("Text set side by side"));
    expect(lost.map((p) => p.kind)).toEqual(["paragraph"]);
    expect(lost[0].note).toMatch(/^Text set side by side on the page \(a table or boxes\)\. .* read this part in the PDF\.$/);
    expect(lost[0].text.split("\n")[0]).toBe("understanding the companies the advisor represents and range of products he/she can sell helps the client in assessing if the advisor is likely to offer objective recommendations");
  });
});

describe("tables, footnote marks and what a page sets outside its text", () => {
  const lib = library([
    "car-canadalife-paying-taxes-corporate-insurance", "car-canadalife-post-mortem-50-100-solutions", "car-canadalife-transfer-from-corporation",
    "reg-fsra-life-agent-supervision-2022-24", "reg-fsra-life-agent-supervision-2024-25", "reg-fsra-mga-framework-webinar-2025-11", "reg-fsra-udap-rule-2024",
  ]);

  it("a table of sums keeps every figure in its row", async () => {
    const table = (await pageOf(lib.db, "car-canadalife-paying-taxes-corporate-insurance", 2)).find((p) => p.kind === "table")!;
    expect(table.note).toBeNull();
    expect(table.table).toEqual({
      caption: null, title: null, head: [["CDA calculation", ""]],
      body: [["Opening balance CDA", "$0"], ["Death benefit from life insurance", "$1,500,000"], ["Policy ACB", "($100,000)"], ["Credit to the CDA", "$1,400,000"], ["Capital dividend balance paid out tax-free", "$1,400,000"]],
    });
  });

  it("a long table keeps all its rows, and a footnote mark in a cell stays beside its word", async () => {
    const table = (await pageOf(lib.db, "reg-fsra-life-agent-supervision-2024-25", 33)).find((p) => p.kind === "table")!.table!;
    expect(table.head).toEqual([["Allegation reported", "Count,% [20]", "Allegation reported", "Count,%"]]);
    expect(table.body).toHaveLength(15);
    expect(table.body.slice(0, 4)).toEqual([["Trustworthiness", "42, 14%", "Churning", "4, 1%"], ["Misrepresentation to Co.", "40, 13%", "Replacements", "4, 1%"], ["Licencing violation", "31, 10%", "AML/terrorist financing", "3, 1%"], ["Fraud", "22, 7%", "Holding out violation", "3, 1%"]]);
    expect(table.body[9]).toEqual(["Other [21]", "15, 5%", "Coercion", "1, 0%"]);
  });

  it("in an untagged file, rows of cells set on one line each are kept as a table", async () => {
    const table = (await pageOf(lib.db, "car-canadalife-post-mortem-50-100-solutions", 4)).find((p) => p.table)!;
    expect(table.table!.body).toEqual([
      ["Shares redeemed (FMV)", "476,636"], ["Taxable dividend in estate", "238,318"], ["Capital dividend in estate", "238,318"], ["Capital loss in estate on redemption", "476,636"],
      ["Capital gain on terminal return (after loss carry-back)", "523,364"], ["Tax on taxable dividend to estate", "104,860"], ["Tax on capital gain to deceased", "133,458"], ["Total taxes", "238,318"],
    ]);
  });

  it("in an untagged file, a table whose rows cannot be lined up is kept line by line with its figures, and says so", async () => {
    const lost = (await pageOf(lib.db, "car-canadalife-post-mortem-50-100-solutions", 3)).filter((p) => p.note?.startsWith("Text set side by side"));
    expect(lost.length).toBeGreaterThan(0);
    for (const p of lost) expect(p).toMatchObject({ kind: "paragraph", table: null });
    // The row of column names stands apart from the rows of figures, with the names of the sums between them.
    expect((await pageOf(lib.db, "car-canadalife-post-mortem-50-100-solutions", 3)).find((p) => p.table)!.table!.body).toEqual([["No life insurance", "100% solution", "50% solution"]]);
    const lines = lost.flatMap((p) => p.text.split("\n"));
    expect(lines).toContain("estate\t1,000,000\t0\t500,000");
    expect(lines).toContain("CDA leftover\tN/A\t0\t500,000");
  });

  it("a footnote mark is written in square brackets, so it is never read as part of the word or the number before it", async () => {
    const text = async (id: string, n: number) => (await pageOf(lib.db, id, n)).map((p) => p.text).join("\n");
    expect(await text("reg-fsra-life-agent-supervision-2022-24", 7)).toContain("is “other” [5] with unethical [6] behaviour");
    expect(await text("reg-fsra-life-agent-supervision-2022-24", 14)).toContain("For 2022-23, 102 [10] life agent examinations");
    // Canada Life marks its endnotes with small roman numerals.
    expect(await text("car-canadalife-transfer-from-corporation", 4)).toContain("personal tax cost $52,000 [viii], no tax cost to Opco.");
  });

  it("a footnote is a passage of its own, after the paragraph that cites it", async () => {
    const page = await pageOf(lib.db, "reg-fsra-life-agent-supervision-2022-24", 7);
    const at = page.findIndex((p) => p.text.includes("is “other” [5] with unethical [6] behaviour"));
    expect(page.slice(at + 1, at + 3).map((p) => [p.kind, p.text])).toEqual([
      ["footnote", "[5] “Other” covers misconduct not captured by FSRA’s database categories."],
      ["footnote", "[6] Examples of unethical behaviours include acting without explicit client's instructions and use of altered documents."],
    ]);
  });

  it("the figures of a chart, which the file leaves out of its tagged text, are kept in one flagged passage at the foot of the page", async () => {
    const page = await pageOf(lib.db, "reg-fsra-life-agent-supervision-2022-24", 6);
    expect(page.at(-1)).toMatchObject({ kind: "note", note: expect.stringMatching(/^Set on the page outside the text the file tags/) });
    expect(page.at(-1)!.text.split("\n")).toEqual(expect.arrayContaining(["2019-20\t2020-21\t2021-22\t2022-23\t2023-24", "Number of LAMRS received (year-to-year comparison)"]));
    expect(page.filter((p) => p.kind === "note")).toHaveLength(1);
  });

  it("words of a slide that the file marks as decoration are still on the page of the reader", async () => {
    // Slide 8 of the FSRA webinar: only its title is tagged; its four statements are marked as decoration.
    const page = await pageOf(lib.db, "reg-fsra-mga-framework-webinar-2025-11", 8);
    expect(page[0]).toMatchObject({ kind: "heading", text: "What are the key outcomes FSRA aims to achieve with the Rule?" });
    expect(page.find((p) => p.kind === "note")!.text).toContain("Requirements and compliance expectations can easily be understood and are feasible/achievable for regulated entities, including both large and small businesses.");
  });

  it("where a file tags the bare mark of a provision as a heading, the mark is the label of the provision's text and no heading", async () => {
    const all = await readAll(lib.db, "reg-fsra-udap-rule-2024");
    expect(all.filter((p) => p.kind === "heading" && /^\(?[ivx\d.]+\)$/.test(p.text))).toEqual([]);
    expect(all.find((p) => p.label === "(viii)")).toMatchObject({ kind: "paragraph", text: "“Prohibited factor” means," });
  });
});

// A PDF of the given pages, each a list of lines [x, y, size, text] in Helvetica: enough of the format for a reader of PDFs.
function pdfOf(pages: [number, number, number, string][][]): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const tree = 2 + pages.length * 2;
  const kids = pages.map((lines) => {
    const stream = lines.map(([x, y, size, text]) => `BT /F1 ${size} Tf ${x} ${y} Td (${text.replace(/[()\\]/g, "\\$&")}) Tj ET`).join("\n");
    const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    return add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 612 792] /Contents ${content} 0 R /Resources << /Font << /F1 ${font} 0 R >> >> >>`);
  });
  add(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`);
  const catalog = add(`<< /Type /Catalog /Pages ${tree} 0 R >>`);
  let out = "%PDF-1.4\n";
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  return Buffer.from(`${out}trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`, "latin1");
}
const SENTENCE = "The quick brown fox jumps over the lazy dog and runs on to the far end of the field.";

describe("made-up PDFs, for what none of the collected files happens to show", () => {
  it("a PDF with almost no text in it (a scan) is refused with the reason and stored without passages", async () => {
    const db = await freshDb();
    const bytes = pdfOf([[], [[72, 700, 12, "Scanned"]], []]);
    await addSourceVersion(db, parseCard({ ...cardOf("reg-clhia-g13-compensation"), id: "made-up-scan", sha256: createHash("sha256").update(bytes).digest("hex") }), bytes);
    expect(await addMissingPassages(db)).toEqual({
      added: [],
      refused: [{ sourceId: "made-up-scan", reason: "this PDF has almost no text a program can read (7 characters on 3 pages): it is probably a scan" }],
    });
    expect(await tableOfContents(db, "made-up-scan")).toBeNull();
    // The library shows the reason beside the copy, so the copy is not taken for one that is still waiting.
    const refusal = "this PDF has almost no text a program can read (7 characters on 3 pages): it is probably a scan";
    expect((await getSource(db, "made-up-scan"))!.versions[0]).toMatchObject({ passages: 0, isPdf: true, refusal });
    // The copy is tried again on the next run and refused again; the reason is still there, once.
    expect((await addMissingPassages(db)).refused).toHaveLength(1);
    expect((await getSource(db, "made-up-scan"))!.versions[0].refusal).toBe(refusal);
    await db.close();
  });

  it("a small raised figure after a sum is a footnote mark, not one more digit of the sum", async () => {
    const all = await splitPdf(pdfOf([[[72, 700, 12, "The business limit is $500,000"], [247, 705, 7, "1"], [253, 700, 12, " for the year, as the Act sets it for all such corporations."]]]));
    expect(all.map((p) => p.text)).toEqual(["The business limit is $500,000 [1] for the year, as the Act sets it for all such corporations."]);
  });

  it("a number opens a rule only when it carries on the count: a figure at the head of a sentence does not", async () => {
    const all = await splitPdf(pdfOf([[
      [72, 700, 12, "1.1 Scope of the rule"], [72, 670, 12, SENTENCE],
      [72, 640, 12, "3.5 per cent of the amount applies"], [72, 610, 12, SENTENCE],
      [72, 580, 12, "1.2 Members must keep the records of every account for seven years after it is closed."], [72, 550, 12, SENTENCE],
    ]]));
    expect(all.map((p) => [p.kind, p.label, p.anchor, p.text])).toEqual([
      ["heading", "1.1", "1.1", "Scope of the rule"],
      ["paragraph", null, "page-1-p", SENTENCE],
      ["paragraph", null, "page-1-p-2", "3.5 per cent of the amount applies"],
      ["paragraph", null, "page-1-p-3", SENTENCE],
      ["paragraph", "1.2", "1.2", "Members must keep the records of every account for seven years after it is closed."],
      ["paragraph", null, "page-1-p-4", SENTENCE],
    ]);
    expect(all.map((p) => p.headingTrail)).toEqual([[], ["1.1 Scope of the rule"], ["1.1 Scope of the rule"], ["1.1 Scope of the rule"], ["1.1 Scope of the rule"], ["1.1 Scope of the rule"]]);
  });

  it("a line that repeats in the margin of the pages is a running foot; a line that stands there once is text", async () => {
    const page = (n: number): [number, number, number, string][] => [[72, 600, 12, `${SENTENCE} Page body ${n}.`], [72, 30, 9, `Company Guide ${n}`]];
    const all = await splitPdf(pdfOf([page(1), page(2), page(3), page(4), [...page(5), [72, 50, 9, "Printed in Canada"]]]));
    expect(all.map((p) => [p.unit, p.text])).toEqual([
      ["page-1", `${SENTENCE} Page body 1.`], ["page-2", `${SENTENCE} Page body 2.`], ["page-3", `${SENTENCE} Page body 3.`], ["page-4", `${SENTENCE} Page body 4.`],
      ["page-5", `${SENTENCE} Page body 5.`], ["page-5", "Printed in Canada"],
    ]);
  });

  it("rows of cells set apart on their lines are a table when they line up, and flagged lines when they do not", async () => {
    const row = (y: number, cells: string[]): [number, number, number, string][] => cells.map((text, i) => [72 + i * 180, y, 10, text]);
    const even = await splitPdf(pdfOf([[[72, 720, 10, SENTENCE], ...row(680, ["Year", "Premium", "Cash value"]), ...row(665, ["1", "$10,000", "$4,000"]), ...row(650, ["2", "$10,000", "$9,500"])]]));
    expect(even.map((p) => [p.kind, p.note, p.table?.body ?? p.text])).toEqual([
      ["paragraph", null, SENTENCE],
      ["table", null, [["Year", "Premium", "Cash value"], ["1", "$10,000", "$4,000"], ["2", "$10,000", "$9,500"]]],
    ]);
    const ragged = await splitPdf(pdfOf([[[72, 720, 10, SENTENCE], ...row(680, ["Year", "Premium", "Cash value"]), ...row(665, ["1", "$10,000"]), ...row(650, ["2", "$10,000", "$9,500"])]]));
    expect(ragged[1]).toMatchObject({ kind: "paragraph", table: null, note: expect.stringMatching(/^Text set side by side/), text: "Year\tPremium\tCash value\n1\t$10,000\n2\t$10,000\t$9,500" });
  });
});

// ---- The whole collection ----

const PDFS = readdirSync(join(REPO, "sources", "raw")).filter((f) => f.endsWith(".pdf")).map((f) => f.slice(0, -4));
// How many of each letter and figure a text holds. Spacing, punctuation and bullets do not count: the passages
// join lines, drop bullets and bracket footnote marks, and none of that changes a letter or a figure.
function tally(text: string): Map<string, number> {
  const count = new Map<string, number>();
  for (const c of text) if (/[\p{L}\p{N}]/u.test(c)) count.set(c, (count.get(c) ?? 0) + 1);
  return count;
}

describe("every saved PDF", () => {
  it("there are 67 of them", () => {
    expect(PDFS).toHaveLength(67);
  });

  it.each(PDFS)("%s: every page is there, and every letter and figure of a page is in exactly one passage of that page", async (id) => {
    const bytes = readFileSync(join(REPO, "sources", "raw", `${id}.pdf`));
    const passages = await splitPdf(bytes);
    // Read a second way: every piece of text the page holds, with no regard to tags, lines or order.
    const doc = await getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise;
    expect([...new Set(passages.map((p) => p.unit))]).toEqual(Array.from({ length: doc.numPages }, (_, i) => `page-${i + 1}`));
    // What each page sets in its top and bottom margins, and the page's passages with nothing but letters and figures left.
    const atEdges: { lines: string[]; text: string }[] = [];
    const squeezed = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "");
    const figuresMasked = (s: string) => squeezed(s).replace(/\d+/g, "#");
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const [, foot, , head] = page.view;
      let body = "", margin = "";
      const edge: string[] = [];
      for (const item of (await page.getTextContent()).items) {
        if (!("str" in item)) continue;
        // A running head or foot stands in the top or bottom eighth of the page; nothing else may be left out.
        if (Math.abs((item.transform[5] - foot) / (head - foot) - 0.5) > 0.38) {
          margin += item.str;
          edge.push(item.str);
        } else body += item.str;
      }
      const mine = passages.filter((p) => p.unit === `page-${n}`);
      const text = mine.filter((p) => !(p.kind === "note" && p.note === null)).map((p) => `${p.label ?? ""}${p.text}`).join("");
      const kept = tally(text);
      atEdges.push({ lines: edge, text: squeezed(text) });
      const shown = tally(body), atEdge = tally(margin);
      const missing: string[] = [], invented: string[] = [];
      for (const c of new Set([...shown.keys(), ...atEdge.keys(), ...kept.keys()])) {
        const have = kept.get(c) ?? 0, least = shown.get(c) ?? 0, most = least + (atEdge.get(c) ?? 0);
        if (have < least) missing.push(`${c}×${least - have}`);
        if (have > most) invented.push(`${c}×${have - most}`);
      }
      expect({ page: n, missing, invented }).toEqual({ page: n, missing: [], invented: [] });
      // A page with nothing to read says so in the one passage it has.
      if (shown.size === 0 && mine.every((p) => p.kind === "note" && p.note === null)) expect(mine.map((p) => p.text)).toEqual(["This page of the PDF holds no text a program can read (a picture or an empty page)."]);
    }
    // Words in a margin may be left out only as a running head or foot: the same words, but for their figures,
    // stand in the margin of another page too.
    const alone = atEdges.flatMap((page, i) =>
      page.lines
        .filter((line) => /\p{L}{4}/u.test(line) && !page.text.includes(squeezed(line)))
        .filter((line) => !atEdges.some((other, j) => j !== i && figuresMasked(other.lines.join("")).includes(figuresMasked(line))))
        .map((line) => `page ${i + 1}: ${line}`),
    );
    expect(alone).toEqual([]);
    await doc.loadingTask.destroy();
  }, 60_000);

  it.each(PDFS)("%s: a table is a grid with rows of one width; lines whose columns are lost are a paragraph that says so", async (id) => {
    for (const p of await splitPdf(readFileSync(join(REPO, "sources", "raw", `${id}.pdf`)))) {
      expect(p.kind === "table").toBe(p.table !== null);
      if (p.table) expect(new Set([...p.table.head, ...p.table.body].map((row) => row.length)).size).toBe(1);
      // Only such a paragraph, and the leftovers of a tagged page, hold more than one line.
      if (p.text.includes("\n") && !p.table) expect(p.note).toMatch(/^Text set side by side|^Set on the page outside/);
    }
  }, 60_000);
});
