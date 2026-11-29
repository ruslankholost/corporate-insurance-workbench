// Cuts an Ontario Act or regulation, in the JSON that e-Laws serves, into passages.
// The text is one field of HTML made from a Word file: a flat run of paragraphs, each marked with the name of
// its layout level (section, subsection, paragraph, subpara ...). Nothing is nested in the file, so the passage
// a paragraph sits inside is worked out from those level names. Every word of the text ends up in exactly one
// passage; the contents list at the top of an Act is the one part left out.
// scripts/ runs this file under plain Node, so it keeps to erasable TypeScript and type-only local imports.
import type { Passage, PassageKind } from "./passages.ts";
import { address, fillPages, slug, tableText } from "./splitting.ts";

// A paragraph with the name of its style, or a table with the words of its cells.
type Block = { style: string; html: string; rows?: string[][] };
type Heading = { level: number; title: string; anchor: string };
// What a passage holds, apart from its place in the document.
type Parts = Pick<Passage, "text"> & Partial<Pick<Passage, "label" | "note" | "term" | "table">>;
// Where a new passage goes. `name` is its own part of its address. `under` is the address it is filed under,
// when that is not the passage it sits inside. `level` is given when later passages can sit inside it.
type Place = { name?: string; notInForce?: boolean; under?: string; level?: number; startsPage?: boolean };

const TAG = /<(\/?)(\w+)([^<>]*)>/g;
const INLINE = new Set(["a", "b", "strong", "i", "em", "u", "span", "sub", "sup", "br"]);
const FRAME = new Set(["div", "table", "tbody", "thead", "tr", "td", "th"]);

// The words of a piece of HTML as a browser shows them: markup dropped, a run of spacing made one space.
// A no-break space or an en space is a character of the text and stays, except at the two ends.
const words = (html: string) => html.replace(/<br\s*\/?>/gi, " ").replace(TAG, "").replace(/[ \t\r\n]+/g, " ").trim();

// A style name says three things. "Y" in front marks a provision that is enacted and not yet in force (e-Laws
// prints it on grey). "P" and "S" in front change how a level looks and not where it sits. "-e" at the end
// marks the English text of a bilingual regulation.
const notYetInForce = (style: string) => /^Y[a-z]/.test(style);
const plain = (style: string) => style.replace(/^[YPS](?=[a-z])/, "").replace(/-e$/, "");

// The style given here to a table in which some cells are marked as not yet in force and some are not.
const PARTLY_IN_FORCE = "table, partly Y";

// The paragraphs and tables of the text, in order.
// Nothing is dropped quietly: words outside a paragraph, or markup this splitter has no rule for, stop the run.
function blocksOf(html: string): Block[] {
  // A character code, a comment or a bare "<" would end up among the words.
  const odd = /&#?\w+;|<!--|<(?!\/?\w)/.exec(html);
  if (odd) throw new Error(`no rule for ${JSON.stringify(odd[0])} in the text`);
  const blocks: Block[] = [];
  let open: { style: string; from: number } | null = null;
  let rows: string[][] | null = null, cellStyles: string[] = [];
  let last = 0;
  const noLooseWords = (to: number) => {
    const between = html.slice(last, to);
    if (/\S/.test(between)) throw new Error(`loose words outside a paragraph: ${JSON.stringify(between.trim().slice(0, 80))}`);
  };
  for (const m of html.matchAll(TAG)) {
    const tag = m[2].toLowerCase(), closing = m[1] === "/";
    if (!open) noLooseWords(m.index);
    last = m.index + m[0].length;
    if (tag === "p" && !closing) {
      if (open) throw new Error("a paragraph inside a paragraph");
      open = { style: /class="([^"]*)"/.exec(m[3])?.[1] ?? "", from: last };
    } else if (tag === "p") {
      // The files close some paragraphs twice; the second closing tag has nothing to close.
      if (!open) continue;
      const block = { style: open.style, html: html.slice(open.from, m.index) };
      open = null;
      // Word leaves empty paragraphs for spacing.
      if (!words(block.html)) continue;
      if (!rows) {
        blocks.push(block);
      } else {
        const row = rows.at(-1);
        if (!row?.length) throw new Error("a paragraph inside a table and outside its cells");
        row[row.length - 1] = [row.at(-1), words(block.html)].filter(Boolean).join(" ");
        cellStyles.push(block.style);
      }
    } else if (open) {
      if (!INLINE.has(tag)) throw new Error(`no rule for <${tag}> inside a paragraph`);
    } else if (tag === "table" && !closing) {
      if (rows) throw new Error("a table inside a table");
      rows = [];
      cellStyles = [];
    } else if (tag === "table") {
      if (!rows) continue;
      const marked = cellStyles.filter(notYetInForce).length;
      blocks.push({ style: marked === 0 ? "table" : marked === cellStyles.length ? "Ytable" : PARTLY_IN_FORCE, html: "", rows });
      rows = null;
    } else if (tag === "tr") {
      if (!closing) rows?.push([]);
    } else if (tag === "td" || tag === "th") {
      if (!closing) rows?.at(-1)?.push("");
    } else if (!INLINE.has(tag) && !FRAME.has(tag)) throw new Error(`no rule for <${tag}> between paragraphs`);
  }
  if (open) throw new Error("a paragraph that never ends");
  noLooseWords(html.length);
  return blocks;
}

// The layout levels a provision can sit at: how deep the level is, and what a passage at it is called.
// e-Laws sets a clause "(a)" and a paragraph "1." at the same level, so the names are the file's own.
const UNITS: Record<string, [number, PassageKind]> = {
  section: [0, "section"],
  subsection: [5, "subsection"],
  // Set flush with the margin: a statutory condition of a contract, an article of a convention.
  paranoindt: [5, "provision"], parawindt: [5, "provision"],
  definition: [7, "definition"], firstdef: [7, "definition"],
  paragraph: [8, "paragraph"], clause: [8, "clause"], defclause: [8, "clause"], defparagraph: [8, "paragraph"],
  subpara: [9, "subparagraph"], subclause: [9, "subclause"],
  subsubpara: [10, "subsubparagraph"], subsubclause: [10, "subsubclause"],
  subsubsubpara: [11, "subsubsubparagraph"],
};
// Headings, with their level among the headings that stand between sections. A heading inside a section
// sits below the section and above its subsections: levels 1 to 4 of the scale above.
const HEADINGS: Record<string, number> = { partnum: 0, partnumRevoked: 0, formRevoked: 0, headingx: 0, heading1: 1, heading2: 2, heading3: 3 };
// Styles e-Laws prints in capitals whatever the letters in the file are ("part Vi CApital Gains REfunds").
// Their words are stored the way they are printed.
const CAPITALS = new Set(["partnum", "partnumRevoked", "headingx"]);
const HEADNOTES = new Set(["headnote", "headnoteind", "headnoteitalic"]);

// One label as e-Laws writes it: "(1)", "(a.1)", "(0.a)", "14.", "14.0.1", "i.", "iii.1", "A.".
// ponytail: a paragraph of closing words that opens with a bare decimal ("3.5 per cent of ...") would be read
// as labelled "3.5". No collected law has one, and a test watches for it; if one turns up, check the label
// against the labels of the paragraphs beside it.
const ONE_LABEL = String.raw`\((?:\d+|[a-z]{1,2}|[ivxlc]+|[A-Z]{1,2}|[IVXLC]+)(?:\.(?:\d+|[a-z]{1,2}))*\.?\)`
  + String.raw`|(?:\d+|[ivxlc]+|[A-Z]{1,2})(?:(?:\.(?:\d+|[ivxlc]+))*\.|(?:\.(?:\d+|[ivxlc]+))+)`;
const NUMBER = String.raw`\d+(?:\.\d+)*`;
// A repealed run of provisions carries the labels of all of them: "(3)-(5)", "14., 15.", "279-281".
const runOf = (one: string) => new RegExp(String.raw`^(?:${one})(?:(?:-|, )(?:${one}))*(?=\s|$)`);
const LABEL = runOf(ONE_LABEL);
const SECTION_NUMBER = runOf(String.raw`${NUMBER}\.?`);
const SUBSECTION_NUMBER = runOf(String.raw`\(${NUMBER}\)`);
const TERM = /^[“"]([^”"]+)[”"]/;
// A letter of a formula: "A", "I.1".
const VARIABLE = /^[A-Z][A-Z0-9.]{0,3}$/;

// The label a paragraph opens with and the words after it, when it opens with one.
function labelAndRest(label: RegExp, text: string): [string, string] | null {
  const found = label.exec(text)?.[0];
  return found === undefined ? null : [found, text.slice(found.length).trimStart()];
}

// A section opens with its number in bold. A paragraph of the same style without one carries the section on.
const startsSection = (block: Block) => plain(block.style) === "section" && /^(?:<a [^>]*>\s*<\/a>|\s)*<(?:b|strong)>/i.test(block.html);

export function splitELaws(bytes: Uint8Array): Passage[] {
  let doc;
  try {
    doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    doc = null;
  }
  if (typeof doc?.content !== "string" || !String(doc.docSource).startsWith("elaws/")) {
    throw new Error("this is not an Act or regulation from e-Laws");
  }
  // A rule of underscores closes the document; it holds no words.
  const blocks = blocksOf(doc.content).filter((b) => b.style !== "line" || /[^_]/.test(words(b.html)));
  const out: Passage[] = [];
  const taken = new Set<string>();
  // The passages the next one may sit inside, outermost first, each with the level it sits at.
  const open: { level: number; anchor: string; notInForce: boolean }[] = [];
  let unit = "";
  let trail: Heading[] = [];
  const headnotes: string[] = [];
  // Editor's notes that wait for their place. A revoked regulation says so in a notice outside its text;
  // the notice opens the document.
  const notes: string[] = typeof doc.comments?.notice === "string" ? [words(doc.comments.notice)] : [];
  // The last formula inside each passage: what its letters stand for is addressed under it.
  const formulas = new Map<string, string>();

  // Adds one passage inside the passage at the end of `open`, and returns the address it was given.
  function add(kind: PassageKind, parts: Parts, place: Place = {}): string {
    // A note stands just before the passage that follows it, at that passage's level.
    for (const text of notes.splice(0)) add("note", { text });
    const inside = open.at(-1), notInForce = place.notInForce ?? false;
    // A provision not yet in force can stand beside the one it will replace and carry the same number.
    const name = [place.name, notInForce && !inside?.notInForce && "not-in-force"].filter(Boolean).join("-");
    const anchor = address(taken, place.under ?? inside?.anchor ?? "", name, kind);
    // A page is named after the section that opens it.
    if (place.startsPage) unit = anchor;
    out.push({
      ord: out.length, unit, anchor, kind, depth: open.length, label: parts.label ?? null, note: parts.note ?? null,
      term: parts.term ?? null, text: parts.text, headingTrail: trail.map((h) => h.title), table: parts.table ?? null, notInForce,
    });
    if (place.level !== undefined) open.push({ level: place.level, anchor, notInForce });
    return anchor;
  }
  // Makes room for a passage at `level`: whatever is open at that level or deeper is finished.
  const closeTo = (level: number) => {
    while (open.length > 0 && open.at(-1)!.level >= level) open.pop();
  };
  // Ends the page so far. Notes still waiting belong to it, under its section.
  function closePage() {
    closeTo(1);
    for (const text of notes.splice(0)) add("note", { text });
    closeTo(0);
  }
  const headnote = () => headnotes.splice(0).join("\n") || null;
  const noHeadnote = () => {
    if (headnotes.length > 0) throw new Error(`a headnote with no provision after it: ${JSON.stringify(headnotes[0])}`);
  };
  // Whether the heading at `i` stands between sections, and so opens the page of the next one, or inside a section.
  function betweenSections(i: number): boolean {
    for (let k = i + 1; k < blocks.length; k++) {
      const style = plain(blocks[k].style);
      if (style in HEADINGS || HEADNOTES.has(style) || style === "note" || style.startsWith("footnote")) continue;
      return startsSection(blocks[k]);
    }
    return true;
  }
  const addTable = (block: Block, caption: string | null, title: string | null) => {
    // The contents list of an Act is such a table and is left out; a table of the text has to say which it is.
    if (block.style === PARTLY_IN_FORCE) throw new Error("a table with some cells in force and some not yet in force");
    // The file marks no row as a header, so every row is a row of the body.
    const table = { caption, title, head: [], body: block.rows! };
    add("table", { text: tableText(table), table }, { notInForce: notYetInForce(block.style) });
  };

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const style = plain(block.style), notInForce = notYetInForce(block.style);
    const text = words(block.html);

    if (HEADNOTES.has(style)) {
      headnotes.push(text);
    } else if (style.startsWith("toc")) {
      // The contents list of an Act: its heading, then a table. The reader builds its own from the passages.
      if (!blocks[++i]?.rows) throw new Error("a contents heading with no contents list after it");
    } else if (style === "preamble") {
      // The words before the first section of an Act get a page of their own, as the opening words of a federal document do.
      closePage();
      unit = "preamble";
      add("provision", { note: headnote(), text }, { notInForce, under: unit });
    } else if (startsSection(block)) {
      const numbered = labelAndRest(SECTION_NUMBER, text);
      if (!numbered) throw new Error(`a section number that cannot be read: ${JSON.stringify(text.slice(0, 60))}`);
      closePage();
      // "178 (1) Subject to ..." is the section and its first subsection in one paragraph. With two headnotes
      // above it, the first is the section's and the second the subsection's.
      const first = labelAndRest(SUBSECTION_NUMBER, numbered[1]);
      const note = headnotes.splice(0, first && headnotes.length > 1 ? headnotes.length - 1 : headnotes.length).join("\n") || null;
      add("section", { label: numbered[0], note, text: first ? "" : numbered[1] }, { name: slug(numbered[0]), notInForce, level: 0, startsPage: true });
      if (first) add("subsection", { label: first[0], note: headnote(), text: first[1] }, { name: slug(first[0]), notInForce, level: UNITS.subsection[0] });
    } else if (style in UNITS) {
      const [level, kind] = UNITS[style];
      const flush = kind === "provision";
      const labelled = style === "section" ? null : labelAndRest(LABEL, text);
      const term = labelled || style === "section" ? null : TERM.exec(text)?.[1] ?? null;
      if (!labelled && term === null && !flush) {
        // Words with no label of their own carry on the open passage of their level, after the passages inside it.
        closeTo(level + 1);
        add("continued", { note: headnote(), text }, { notInForce });
        continue;
      }
      // "5. (1) ..." is a statutory condition and its first subcondition; a subcondition sits inside its condition.
      const first = flush && labelled ? labelAndRest(SUBSECTION_NUMBER, labelled[1]) : null;
      const ownLevel = flush && labelled?.[0].startsWith("(") ? level + 1 : level;
      closeTo(ownLevel);
      const variable = term !== null && kind !== "definition" && VARIABLE.test(term);
      add(
        term === null ? kind : variable ? "formula-definition" : "definition",
        { label: labelled?.[0], note: headnote(), term, text: first ? "" : labelled?.[1] ?? text },
        { name: slug(term ?? labelled?.[0] ?? ""), notInForce, level: ownLevel, under: (variable && formulas.get(open.at(-1)?.anchor ?? "")) || undefined },
      );
      if (first) add(kind, { label: first[0], text: first[1] }, { name: slug(first[0]), notInForce, level: level + 1 });
    } else {
      noHeadnote();
      if (style === "note") {
        notes.push(text);
      } else if (block.rows) {
        addTable(block, null, null);
      } else if (style in HEADINGS) {
        // "PART I" and the Part's title are two lines of one paragraph.
        const [line, ...more] = block.html.split(/<br\s*\/?>/i).map(words).filter(Boolean).map((s) => (CAPITALS.has(style) ? s.toUpperCase() : s));
        const label = more.length > 0 ? line : null, title = more.length > 0 ? more.join(" ") : line;
        const next = blocks[i + 1];
        if (next?.rows) {
          // A heading right above a table is the table's caption and title.
          addTable(next, label ?? title, label && title);
          i++;
        } else if (betweenSections(i)) {
          closePage();
          trail = trail.filter((h) => h.level < HEADINGS[style]);
          unit = "";
          // The amendment history printed under such a heading sits inside it, so the heading stays open.
          const anchor = add("heading", { label, text: title }, { name: slug(label ?? title), notInForce, under: trail.at(-1)?.anchor ?? "", level: 0 });
          trail.push({ level: HEADINGS[style], title: `${label ?? ""} ${title}`.trim(), anchor });
        } else {
          // A heading inside a section: the statutory conditions of a contract, a schedule printed after its section.
          closeTo(HEADINGS[style] + 1);
          add("heading", { label, text: title }, { name: slug(label ?? title), notInForce, level: HEADINGS[style] + 1 });
        }
      } else if (style === "equation") {
        formulas.set(open.at(-1)?.anchor ?? "", add("formula", { text }, { notInForce }));
      } else if (style === "footnote" || style.startsWith("footnoteLeft")) {
        // The Acts that made and changed a provision: one line of citations, or a heading with the list of
        // amendments and their dates under it. Either belongs to the section as a whole.
        const lines = [text];
        if (style !== "footnote") {
          while (blocks[i + 1]?.style.startsWith("footnoteLeft") && !blocks[i + 1].style.includes("amendments-heading")) lines.push(words(blocks[++i].html));
        }
        closeTo(1);
        add("history", { text: lines.join("\n") });
      } else {
        throw new Error(`no rule for a paragraph marked ${JSON.stringify(block.style)}`);
      }
    }
  }
  noHeadnote();
  closePage();
  fillPages(out);
  if (out.some((p) => !p.unit)) throw new Error("no section to open a page with");
  return out;
}
