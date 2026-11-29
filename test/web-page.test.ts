import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "parse5";
import type { DefaultTreeAdapterTypes as Html } from "parse5";
import { freshDb } from "./db";
import { addSourceVersion, getSource, parseCard } from "@/lib/sources";
import { addMissingPassages, findPassage, readUnit, tableOfContents, type Passage } from "@/lib/passages";

const REPO = join(import.meta.dirname, "..");
// The pages put a no-break space inside dates and references ("July 1"); the passages keep it.
const NBSP = String.fromCharCode(0xa0);

const cardOf = (id: string) => JSON.parse(readFileSync(join(REPO, "sources", "meta", `${id}.json`), "utf8"));

// Puts one of the documents collected in this repo into the library, exactly as the loader does.
async function collect(db: PGlite, id: string) {
  const card = parseCard(cardOf(id));
  await addSourceVersion(db, card, readFileSync(join(REPO, card.file)));
}

// Every passage of a source, read the way the reader reads it: page after page from the top of the contents.
async function readAll(db: PGlite, id: string): Promise<Passage[]> {
  const all: Passage[] = [];
  let previous: string | null = null;
  for (let page: string | null = (await tableOfContents(db, id))!.entries[0].unit; page !== null; ) {
    const unit = await readUnit(db, id, page);
    if (!unit) throw new Error(`page ${page} of ${id} is missing`);
    expect(unit.previous).toBe(previous);
    all.push(...unit.passages);
    previous = page;
    page = unit.next;
  }
  return all;
}
const byAnchor = (page: Passage[]) => Object.fromEntries(page.map((p) => [p.anchor, p]));

describe("a CRA income tax folio (S3-F2-C1, Capital Dividends)", () => {
  const ID = "cra-folio-s3-f2-c1";
  const file = readFileSync(join(REPO, "sources", "raw", `${ID}.html`), "utf8");
  let db: PGlite;
  let all: Passage[];
  beforeAll(async () => {
    db = await freshDb();
    await collect(db, ID);
    expect(await addMissingPassages(db)).toEqual({ added: [{ sourceId: ID, passages: expect.any(Number) }], refused: [] });
    all = await readAll(db, ID);
  });
  afterAll(async () => { await db.close(); });

  it("every numbered paragraph keeps its own number, and the number leads to it", async () => {
    // Counted in the file itself: a folio sets a paragraph's number in bold at the head of the paragraph.
    const numbers = [...file.matchAll(/<p[^>]*><strong>(\d+\.\d+(?:\.\d+)?)<\/strong>/g)].map((m) => m[1]);
    expect(numbers).toHaveLength(110);
    expect(all.filter((p) => p.kind === "paragraph" && p.label).map((p) => p.label)).toEqual(numbers);

    expect(byAnchor(all)["1.60"]).toMatchObject({
      kind: "paragraph", depth: 0, label: "1.60",
      text: "The amount included in the CDA is the amount by which the total of the amounts described in A and B exceeds C (the excess amount is referred to in this Chapter as the net proceeds) where:",
      headingTrail: ["Discussion and interpretation", "Capital dividend account – components", "CDA Component 4 – life insurance policy proceeds"],
    });
    expect(await findPassage(db, ID, "1.60")).toEqual({ unit: "cda-component-4-life-insurance-policy-proceeds", anchor: "1.60" });
    expect(await findPassage(db, ID, "¶1.60.1")).toEqual({ unit: "cda-component-4-life-insurance-policy-proceeds", anchor: "1.60.1" });
  });

  it("a list belongs to the paragraph that leads into it; the paragraph after the list stands on its own", () => {
    const from = all.findIndex((p) => p.anchor === "1.19");
    expect(all.slice(from, from + 4).map((p) => [p.kind, p.depth, p.label, p.anchor, p.text])).toEqual([
      ["paragraph", 0, "1.19", "1.19", "An election to pay a capital dividend should be filed on Form T2054 by the earlier of:"],
      ["item", 1, null, "1.19-item", "the day on which the dividend becomes payable; and"],
      ["item", 1, null, "1.19-item-2", "the first day on which any part of the dividend is paid."],
      ["paragraph", 0, null, "election-under-subsection-83-2-and-its-effects-p",
        expect.stringMatching(/^For this purpose, a dividend becomes payable on the day stipulated by the resolution .* partly from another source\.$/)],
    ]);
    // The items of a lettered list carry the letters the page prints beside them.
    expect(all.filter((p) => p.anchor.startsWith("1.97")).map((p) => [p.kind, p.depth, p.label, p.anchor])).toEqual([
      ["paragraph", 0, "1.97", "1.97"], ["item", 1, "a.", "1.97-a"], ["item", 1, "b.", "1.97-b"], ["item", 1, "c.", "1.97-c"],
    ]);
  });

  it("an example set in a frame holds its own text, and the text after the frame is back under the heading", () => {
    const at = byAnchor(all);
    const topic = ["Discussion and interpretation", "Special rules", "Amalgamation or winding-up"];
    expect(at["example-5"]).toMatchObject({ kind: "heading", depth: 0, text: "Example 5", headingTrail: topic });
    expect(at["example-5-p"]).toMatchObject({ kind: "paragraph", depth: 1, text: "Corporation A:", headingTrail: [...topic, "Example 5"] });
    expect(at["1.81"]).toMatchObject({ depth: 0, headingTrail: topic });
    // The example does not start a page of its own: it is read with the paragraphs around it.
    expect(new Set([at["example-5"].unit, at["example-5-p"].unit, at["1.81"].unit])).toEqual(new Set(["special-rules"]));
  });

  it("the page's list of its own headings and the site's footer are not passages", () => {
    // In the file the list of contents repeats every heading as a link.
    expect(file).toContain('<a href="#toc1">Overview of the capital dividend account</a>');
    expect(all.filter((p) => p.text === "Overview of the capital dividend account")).toHaveLength(1);
    expect(file).toMatch(/Table of contents/);
    expect(file).toMatch(/Page details/);
    expect(all.filter((p) => /Table of contents|Page details|Date modified/.test(p.text))).toEqual([]);
  });

  it("the contents list the headings in order, each under the headings above it", async () => {
    const contents = (await tableOfContents(db, ID))!.entries;
    expect(contents.slice(0, 7).map((e) => [e.kind, e.level, e.text, e.unit])).toEqual([
      // The title of the page is its first heading; it is not repeated in the trail of what stands under it.
      ["heading", 0, "Income Tax Folio S3-F2-C1, Capital Dividends", "income-tax-folio-s3-f2-c1-capital-dividends"],
      ["heading", 0, "Summary", "summary"],
      // A heading with nothing of its own under it is read on the page of the heading that follows.
      ["heading", 0, "Discussion and interpretation", "discussion-and-interpretation"],
      ["heading", 1, "Overview of the capital dividend account", "discussion-and-interpretation"],
      ["heading", 1, "Capital dividend account – private corporation qualification", "capital-dividend-account-private-corporation-qualification"],
      ["heading", 1, "Capital dividend account – election", "capital-dividend-account-election"],
      ["heading", 2, "Election under subsection 83(2) and its effects", "capital-dividend-account-election"],
    ]);
    expect(contents.every((e) => e.kind === "heading")).toBe(true);
  });
});

describe("an archived interpretation bulletin (IT-140R3, Buy-sell agreements)", () => {
  const ID = "cra-it140r3";
  let db: PGlite;
  let all: Passage[];
  beforeAll(async () => {
    db = await freshDb();
    await collect(db, ID);
    await addMissingPassages(db);
    all = await readAll(db, ID);
  });
  afterAll(async () => { await db.close(); });

  it("keeps the archive notice, once, and the source shows as archived", async () => {
    expect((await getSource(db, ID))!.status).toBe("ARCHIVED");
    expect(all.slice(0, 3).map((p) => [p.kind, p.text])).toEqual([
      ["heading", "ARCHIVED - Buy-sell agreements"],
      ["note", "We have archived this page and will not be updating it. You can use it for research or reference."],
      ["paragraph", 'What the "Archived Content" notice means for interpretation bulletins'],
    ]);
    // The file holds the notice twice: in the page, and as a bar that follows the reader down the page.
    const file = readFileSync(join(REPO, "sources", "raw", `${ID}.html`), "utf8");
    expect(file.match(/We have archived this page/g)).toHaveLength(2);
    expect(all.filter((p) => p.text.includes("We have archived this page"))).toHaveLength(1);
  });

  it("paragraph numbers typed as plain text are labels too", () => {
    expect(all.filter((p) => p.label).map((p) => [p.kind, p.label, p.anchor, p.text.slice(0, 40)])).toEqual([
      ["paragraph", "1.", "1", "The rules in subsection 70(5) apply to p"],
      ["paragraph", "2.", "2", "When determining the proceeds deemed to "],
      ["paragraph", "3.", "3", "Where the deceased and a survivor did no"],
      ["paragraph", "4.", "4", "In fulfilling the obligation to sell the"],
    ]);
  });
});

describe("pages with tables and footnotes", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    for (const id of ["cra-corp-tax-rates", "ca-budget-2024-tax-measures", "ca-budget-2024-chap8"]) await collect(db, id);
    await addMissingPassages(db);
  });
  afterAll(async () => { await db.close(); });

  it("a table is one passage with its caption and header; a footnote mark stays beside the figure it qualifies", async () => {
    const page = (await readUnit(db, "cra-corp-tax-rates", "provincial-and-territorial-tax-rates-except-quebec-and-alber"))!.passages;
    const table = page.find((p) => p.kind === "table")!;
    expect(table.table).toMatchObject({
      caption: "Provincial and territorial lower and higher tax rates, and business limits, not including Quebec and Alberta",
      head: [["Province or territory", "Lower rate", "Higher rate", "Business limit"]],
    });
    expect(table.table!.body).toHaveLength(11);
    expect(table.table!.body.filter((row) => ["Manitoba", "Ontario"].includes(row[0]))).toEqual([
      ["Manitoba", "nil", "12%", "$500,000"],
      ["Ontario", "2.2% [2]", "11.5%", "$500,000"],
    ]);
    expect(page.filter((p) => p.kind === "footnote").map((p) => [p.label, p.text])).toEqual([
      ["Footnote 1", "Reduced from 2.5%, effective January 1, 2026"],
      ["Footnote 2", "Reduced from 3.2%, effective July 1, 2026"],
      ["Footnote 3", "Reduced from 16%, effective July 1, 2025"],
      ["Footnote 4", "Increased from $500,000, effective July 1, 2025"],
    ]);
  });

  it("a cell that spans two rows keeps its words in the first and leaves its place in the second empty", async () => {
    const tables = (await readAll(db, "ca-budget-2024-tax-measures")).filter((p) => p.table).map((p) => p.table!);
    const vaping = tables.find((t) => t.caption === "Table 3 Vaping Product Excise Duty Rate Structure")!;
    expect(vaping.head).toEqual([["Jurisdictions", "Current Excise Duty Rates", `Proposed Excise Duty Rates on July${NBSP}1, 2024`]]);
    expect(vaping.body.map((row) => row.map((cell) => cell.slice(0, 31)))).toEqual([
      ["Non-Participating Jurisdictions", "$1 per 2 ml or fraction thereof", "$1.12 per 2 ml or fraction ther"],
      ["Participating Jurisdictions", "", "$2.24 per 2 ml or fraction ther"],
    ]);
  });

  it("a chart is a passage headed by its caption, with its notes and the table of its numbers inside it", async () => {
    const all = await readAll(db, "ca-budget-2024-chap8");
    const from = all.findIndex((p) => p.text === "Chart 8.1 Average Family Net Worth by Income Group, 2019");
    expect(all.slice(from, from + 5).map((p) => [p.kind, p.depth, p.table ? p.table.body.length : p.text])).toEqual([
      ["heading", 0, "Chart 8.1 Average Family Net Worth by Income Group, 2019"],
      ["paragraph", 1, "Note: 2019 is the last year for which official statistics are available."],
      ["paragraph", 1, "Source: Statistics Canada, Survey of Financial Security, 2019."],
      ["heading", 1, "Text version"],
      ["table", 2, 7],
    ]);
  });
});

describe("a page the owner's browser saved, which came without a format", () => {
  let db: PGlite;
  beforeAll(async () => { db = await freshDb(); });
  afterAll(async () => { await db.close(); });

  it("is known as a page by how its file opens, and is cut; its title stands above the main part and opens the first page", async () => {
    expect(cardOf("reg-fsra-ftc-guidance").content_type).toBe("");
    await collect(db, "reg-fsra-ftc-guidance");
    expect(await addMissingPassages(db)).toEqual({ added: [{ sourceId: "reg-fsra-ftc-guidance", passages: expect.any(Number) }], refused: [] });
    const first = (await readUnit(db, "reg-fsra-ftc-guidance", "fair-treatment-of-customers-in-insurance"))!;
    expect(first.passages.map((p) => [p.kind, p.text])).toEqual([
      ["heading", "Fair Treatment of Customers in Insurance"],
      ["paragraph", "Approach"],
      ["paragraph", "No. GR0008APP Active"],
      ["paragraph", "Download a copy in PDF format"],
    ]);
    expect(first).toMatchObject({ previous: null, next: "purpose" });
  });
});

// ---- The whole collection ----

type El = Html.Element;
type Node = Html.ChildNode;
const isEl = (n: Node): n is El => "tagName" in n;
const attr = (el: El, name: string) => el.attrs.find((a) => a.name === name)?.value;
const classes = (el: El) => (attr(el, "class") ?? "").split(/\s+/);
const within = (from: Html.ParentNode, test: (el: El) => boolean): El[] =>
  from.childNodes.flatMap((k) => (isEl(k) ? [...(test(k) ? [k] : []), ...within(k, test)] : []));
const isHeading = (el: El) => /^h[1-6]$/.test(el.tagName);

// What a page holds that is not its text. Written out here a second time on purpose: the splitter may leave
// out nothing that this list does not name.
const NOT_TEXT = ["script", "style", "noscript", "svg", "img", "iframe", "input"];
const HELD_FOR_SCREEN_READERS = ["wb-inv", "hidden", "visually-hidden", "sr-only"];
const SITE_FRAME = [
  // canada.ca and its sister sites
  "mwsinpagetoc", "onThisPage", "pager", "pagedetails", "wb-share", "fn-rtn", "news-tags",
  // fsrao.ca
  "toc-wrapper",
  // Manulife
  "pageshare", "cta-box", "mobile-filters-btn",
  // HUB
  "page-banner", "article-footer-tags", "insights-grid",
  // priv.gc.ca
  "related-content", "alternate-versions",
  // ontario.ca
  "toc__wrapper", "book__toc", "book__printBook",
  // pm.gc.ca
  "breadcrumb",
];
function leftOut(el: El): boolean {
  const has = (...names: string[]) => names.some((name) => classes(el).includes(name));
  return (
    NOT_TEXT.includes(el.tagName) || has(...HELD_FOR_SCREEN_READERS) || attr(el, "hidden") !== undefined ||
    ["nav", "aem-cta", "gcds-date-modified"].includes(el.tagName) || has(...SITE_FRAME) ||
    ["wb-dtmd", "pmshare-modal"].includes(attr(el, "id") ?? "") ||
    (el.tagName === "a" && has("btn")) || (el.tagName === "footer" && has("footer")) || (has("gc-archv") && has("wb-overlay")) ||
    // ontario.ca: the invitation to a survey about the site
    (has("callout") && within(el, (a) => a.tagName === "a" && (attr(a, "href") ?? "").includes("/form/mof-survey")).length > 0) ||
    (el.tagName === "button" && within(el, isHeading).length === 0)
  );
}

// The text a saved page shows, by a route that shares nothing with the splitter: every piece of text inside
// the main part in the order of the file, less what the list above names.
function shownText(id: string): string {
  const page = parse(readFileSync(join(REPO, "sources", "raw", `${id}.html`), "utf8"));
  const main = within(page, (el) => el.tagName === "main" || attr(el, "role") === "main")[0];
  const out: string[] = [];
  const visit = (nodes: Node[]) => {
    nodes.forEach((n, i) => {
      if (n.nodeName === "#text") out.push((n as Html.TextNode).value);
      if (!isEl(n) || leftOut(n)) return;
      // The page's list of its own headings, under a heading that says so: every link in it leads down the page.
      const next = nodes.slice(i + 1).find(isEl);
      const links = next && ["ul", "ol"].includes(next.tagName) ? within(next, (el) => el.tagName === "a") : [];
      if (isHeading(n) && /^\s*(on this page|table of contents|contents)\s*$/i.test(textOf(n)) && links.length > 0 && links.every((a) => /^#./.test(attr(a, "href") ?? ""))) {
        skipped.add(next!);
        return;
      }
      if (skipped.has(n)) return;
      // A figure is headed by its caption wherever the caption stands in the file.
      const caption = n.tagName === "figure" ? within(n, (el) => el.tagName === "figcaption")[0] : undefined;
      if (caption) {
        visit([caption]);
        skipped.add(caption);
      }
      // MathML draws the brackets of a fenced group itself.
      if (n.tagName === "mml:mfenced") out.push("(");
      visit(n.childNodes);
      if (n.tagName === "mml:mfenced") out.push(")");
    });
  };
  const skipped = new Set<El>();
  const textOf = (n: Node): string => (n.nodeName === "#text" ? (n as Html.TextNode).value : isEl(n) ? n.childNodes.map(textOf).join("") : "");
  // A title that stands above the main part opens the page.
  const titles = within(page, (el) => el.tagName === "h1" && !leftOut(el));
  if (titles[0] && within(main, (el) => el === titles[0]).length === 0 && within(main, (el) => el.tagName === "h1").length === 0) out.push(textOf(titles[0]));
  visit(main.childNodes);
  return out.join("");
}

// Spacing means nothing in HTML, and a footnote mark is written in square brackets: neither is compared.
const letters = (s: string | null) => (s ?? "").replace(/[\s[\]]+/g, "");
// The words a passage holds, in the order the file has them. The marker of a numbered list is not in the file.
const pieces = (p: Passage): (string | null)[] =>
  p.table ? [p.table.caption, ...p.table.head.flat(), ...p.table.body.flat()] : p.kind === "item" ? [p.text] : [p.label, p.text];

describe("every saved web page", () => {
  const PAGES = readdirSync(join(REPO, "sources", "meta")).map((f) => JSON.parse(readFileSync(join(REPO, "sources", "meta", f), "utf8")))
    .filter((card) => card.file.endsWith(".html")).map((card) => card.id as string);
  const BILL = "ca-parl-c15-royal-assent";
  const CUT = PAGES.filter((id) => id !== BILL);
  let db: PGlite;
  let done: Awaited<ReturnType<typeof addMissingPassages>>;
  beforeAll(async () => {
    db = await freshDb();
    for (const id of PAGES) await collect(db, id);
    done = await addMissingPassages(db);
  }, 300_000);
  afterAll(async () => { await db.close(); });

  it("is cut into passages, or named with the reason it was not", () => {
    expect(PAGES).toHaveLength(91);
    expect(done.refused).toEqual([{ sourceId: BILL, reason: "this is a bill as parl.ca publishes it: its clauses need a splitter of their own" }]);
    expect(done.added.map((a) => a.sourceId).sort()).toEqual([...CUT].sort());
    expect(done.added.every((a) => a.passages > 5)).toBe(true);
  });

  it.each(CUT)("%s: reading every page in order gives the page's text back, word for word", async (id) => {
    const expected = letters(shownText(id));
    let at = 0, depth = -1, unit = "";
    for (const p of await readAll(db, id)) {
      // No passage sits more than one level below the one before it, and a page starts at the top level.
      if (p.unit !== unit) depth = -1;
      if (p.depth > depth + 1) throw new Error(`${id} ${p.anchor}: depth ${p.depth} right after depth ${depth}`);
      [depth, unit] = [p.depth, p.unit];
      for (const piece of pieces(p)) {
        if (!expected.startsWith(letters(piece), at)) {
          throw new Error(`${id} ${p.anchor}: the file goes on with ${JSON.stringify(expected.slice(at, at + 120))} but the passage holds ${JSON.stringify(pieces(p).join(" ").slice(0, 120))}`);
        }
        at += letters(piece).length;
      }
    }
    expect(at).toBe(expected.length);
  }, 120_000);

  it("no passage is a piece of the site's frame", async () => {
    const { rows } = await db.query<{ source: string; text: string }>(
      `select v.source_id as source, p.text from passages p join source_versions v on v.id = p.source_version_id
       where p.text ~* '^(share|share this page|print|print all|back to top|top of page|skip to .*|login|please login|search|menu|previous|next|feedback|report a problem.*|on this page.*|contents|related content|date modified.*|return to footnote.*|expand all|collapse all|filters|email|facebook|linkedin|x|home)$'`,
    );
    expect(rows).toEqual([]);
  });

  it("every page marked as archived says so in its own words", async () => {
    const archived = CUT.filter((id) => cardOf(id).status === "ARCHIVED");
    expect(archived).toHaveLength(13);
    for (const id of archived) {
      const { rows } = await db.query<{ kind: string; text: string; ord: number }>(
        `select p.kind, p.text, p.ord from passages p join source_versions v on v.id = p.source_version_id where v.source_id = $1 and p.text ~* 'archived' order by p.ord`,
        [id],
      );
      // An Act as enacted, on the Justice Laws site, opens with the site's notice.
      if (id.startsWith("ca-sc-")) expect(rows[0]).toEqual({ kind: "paragraph", text: "This Web page has been archived on the Web.", ord: 0 });
      else expect(rows[0]).toMatchObject({ kind: "heading", text: expect.stringMatching(/^Archived - /i) });
      // A CRA bulletin also carries the notice itself.
      if (id.startsWith("cra-")) expect(rows.filter((r) => r.kind === "note").map((r) => r.text)).toEqual(["We have archived this page and will not be updating it. You can use it for research or reference."]);
    }
  });

  const labelsOf = async (id: string) =>
    (await db.query<{ label: string }>(
      `select p.label from passages p join source_versions v on v.id = p.source_version_id
       where v.source_id = $1 and p.kind = 'paragraph' and p.label is not null order by p.ord`,
      [id],
    )).rows.map((r) => r.label);

  it.each(CUT.filter((id) => /^cra-folio-.*-c\d$/.test(id)))("%s: every paragraph number the folio sets in bold is a label, in order", async (id) => {
    // Counted in the file itself. One folio sets the first word of a paragraph in the same bold ("1.1 Interest"),
    // one number is printed with a full stop ("1.42."), and one has its space inside the bold ("1.30&nbsp;").
    const numbers = [...readFileSync(join(REPO, "sources", "raw", `${id}.html`), "utf8").matchAll(/<p[^>]*><strong>(\d+\.\d+(?:\.\d+)?\.?)(?:<|\s|&nbsp;)/g)].map((m) => m[1]);
    expect(numbers.length).toBeGreaterThan(40);
    expect(await labelsOf(id)).toEqual(numbers);
  });

  it("a bulletin's paragraph numbers are labels however the file spaces the pilcrow", async () => {
    // IT-430R3 writes "¶&nbsp;3." for most paragraphs and "¶&nbsp;<span> </span>1." for three of them.
    expect(await labelsOf("cra-it430r3")).toEqual(["¶ 1.", "¶ 2.", "¶ 3.", "¶ 4.", "¶ 5.", "¶ 6.", "¶ 7.", "¶ 8.", "¶ 9.", "¶ 10."]);
    expect(await findPassage(db, "cra-it430r3", "¶ 6")).toEqual({ unit: "life-insurance-policy-used-as-security-for-indebtedness", anchor: "6" });
  });

  it.each([
    ["reg-fsra-insurer-mga-observations-report", "FSRA asked participating Insurers whether they maintained documented"],
    ["ca-budget-2024-chap8", "Canadians pay tax on the income from their job"],
    ["reg-opc-meaningful-consent", "Organizations should design and/or adopt innovative consent processes"],
    ["on-page-estate-administration-tax", "real estate in Ontario, less encumbrances"],
    ["ca-fin-2025-11-notes-c15", "permits a deduction in computing taxable income of a deceased taxpayer"],
    ["car-manulife-post-mortem-buy-sell", "Post-mortem or buy-sell planning often involves a corporate share redemption"],
  ])("%s: a passage sits under the headings the file puts above it", async (id, words) => {
    // The headings in force where these words stand, read from the file by a route of its own: every heading
    // tag before them, each one closing the headings of its own level and below. The page's title (h1) is not
    // part of a trail.
    const file = readFileSync(join(REPO, "sources", "raw", `${id}.html`), "utf8");
    const body = file.slice(file.indexOf("<main"));
    expect(body).toContain(words);
    const above: { level: number; title: string }[] = [];
    for (const h of body.slice(0, body.indexOf(words)).matchAll(/<h([2-6])\b[^>]*>([\s\S]*?)<\/h\1>/g)) {
      while (above.length > 0 && above.at(-1)!.level >= Number(h[1])) above.pop();
      above.push({ level: Number(h[1]), title: h[2].replace(/<[^>]+>/g, "") });
    }
    expect(above.length).toBeGreaterThan(0);
    const { rows } = await db.query<{ trail: string[] }>(
      `select p.heading_trail as trail from passages p join source_versions v on v.id = p.source_version_id
       where v.source_id = $1 and p.kind <> 'heading' and position($2 in p.text) > 0 order by p.ord limit 1`,
      [id, words],
    );
    expect(rows[0].trail.map(letters)).toEqual(above.map((h) => letters(h.title)));
  });

  it("no bold paragraph number is a figure that opens a sentence", async () => {
    const { rows } = await db.query<{ source: string; label: string; text: string }>(
      `select v.source_id as source, p.label, p.text from passages p join source_versions v on v.id = p.source_version_id
       where p.kind = 'paragraph' and p.label ~ '^[0-9]+([.][0-9]+)+$' and p.text ~* '^(per cent|percent|%|times|of the|multiplied|million|billion)'`,
    );
    expect(rows).toEqual([]);
  });
});

// A card for a made-up page, with the real hash of those bytes.
async function collectPage(db: PGlite, id: string, body: string) {
  const bytes = Buffer.from(body);
  await addSourceVersion(db, parseCard({ ...cardOf("cra-ontario-sbd"), id, sha256: createHash("sha256").update(bytes).digest("hex") }), bytes);
}

describe("rules that none of the collected pages happens to show", () => {
  it("a figure in bold is not a paragraph number, a framed text keeps its caption, a list with odd settings is numbered plainly", async () => {
    const db = await freshDb();
    await collectPage(db, "made-up", `<main><h1>Title</h1>
      <p><strong>1.1</strong> First paragraph.</p>
      <p><strong>3.5 per cent</strong> of the amount is added.</p>
      <p><strong>2025.</strong> A year, not a number.</p>
      <p><strong>1.2</strong> Second paragraph.</p>
      <table><caption>Framed</caption><tr><td><p>Words in a frame.</p></td></tr></table>
      <ol type="x" start="x"><li>first</li><li value="5">fifth</li></ol>
      <ol type="I" start="3"><li>third</li></ol>
      <p>Area: 40 m<sup>2</sup>. See the note<sup><a href="#n1">1</a></sup>.</p>
    </main>`);
    await addMissingPassages(db);
    expect((await readAll(db, "made-up")).map((p) => [p.kind, p.depth, p.label, p.text])).toEqual([
      ["heading", 0, null, "Title"],
      ["paragraph", 0, "1.1", "First paragraph."],
      ["paragraph", 0, null, "3.5 per cent of the amount is added."],
      ["paragraph", 0, null, "2025. A year, not a number."],
      ["paragraph", 0, "1.2", "Second paragraph."],
      ["paragraph", 0, null, "Framed"],
      ["paragraph", 0, null, "Words in a frame."],
      ["item", 1, "1.", "first"],
      ["item", 1, "5.", "fifth"],
      ["item", 0, "III.", "third"],
      // Only a raised link to a note is a footnote mark; a raised figure of any other kind is left as it is.
      ["paragraph", 0, null, "Area: 40 m2. See the note [1]."],
    ]);
    await db.close();
  });
});

describe("a page the splitter does not know", () => {

  it.each([
    ["a page that does not mark its main part", "<html><body><h1>Title</h1><p>Would be mixed with the menus.</p></body></html>", "this page does not mark its main part"],
    ["an element it has no rule for", "<main><h1>Title</h1><form><select><option>Would be lost</option></select></form></main>", "no rule for <form>"],
    ["words between the items of a list", "<main><h1>Title</h1><ul>Would be lost<li>Kept</li></ul></main>", 'loose words inside a list: "Would be lost"'],
    ["a list of terms holding something else", "<main><h1>Title</h1><dl><dt>Term</dt><li>Would be lost</li></dl></main>", "no rule for <li> inside a list of terms"],
    ["a page with no heading", "<main><p>Only words.</p></main>", "this page has no heading to open a page of the reader with"],
    ["a page with no words", "<main><nav><a href='/'>Home</a></nav></main>", "this page has no words in its main part"],
    ["a bill from parl.ca", '<main><div id="bill-content-target"><h1>Bill C-0</h1><p>1 This Act may be cited.</p></div></main>', "this is a bill as parl.ca publishes it: its clauses need a splitter of their own"],
  ])("refuses %s, names the source, and stores nothing of it", async (_what, body, reason) => {
    const db = await freshDb();
    await collectPage(db, "odd-page", body);
    expect(await addMissingPassages(db)).toEqual({ added: [], refused: [{ sourceId: "odd-page", reason }] });
    expect(await tableOfContents(db, "odd-page")).toBeNull();
    await db.close();
  });
});
