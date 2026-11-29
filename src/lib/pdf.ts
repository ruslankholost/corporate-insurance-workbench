// Cuts a saved PDF into passages. A page of the PDF is a page of the reader, so a citation points to a page.
// Where the file carries its own tags (headings, paragraphs, lists, tables) the cut follows them; where it has
// none, it follows the lines as they lie on the page. Running heads and feet (a line that repeats in the top or
// bottom margin of the pages) are left out; every other letter and figure of a page ends up in one passage of
// that page. The words come out of the file through pdf.js; nobody types them.
// scripts/ runs this file under plain Node, so it keeps to erasable TypeScript and type-only local imports.
import type { PDFPageProxy } from "pdfjs-dist";
import type { StructTreeContent, StructTreeNode, TextItem, TextMarkedContent } from "pdfjs-dist/types/src/display/api";
import type { Passage, PassageKind, Table } from "./passages.ts";
import { address, follows, gridOf, slug, tableText } from "./splitting.ts";

// A run of characters as the file places it: where it starts and ends on the page, how large it is set, in what
// face, whether its line ends with it, and the tagged element it lies in (null when the file tags none for it).
// `artifact` is the file's own mark for what it holds to be decoration and no part of the text.
type Piece = { str: string; x: number; end: number; y: number; size: number; bold: boolean; symbol: boolean; eol: boolean; tag: string | null; artifact: boolean };
type Line = { pieces: Piece[]; x: number; y: number; size: number; bold: boolean };
// An element of the file's own structure, or the words it holds.
type Tagged = StructTreeNode | StructTreeContent;

// What is found on a page before it gets an address. `level` is a heading's rank (1 is highest); `size`, `bold`
// and `lines` say how the words are set, which is all there is to tell a heading by in a file that tags none.
type Block = {
  kind: PassageKind; depth: number; level: number; label: string | null; note: string | null; text: string; table: Table | null;
  size: number; bold: boolean; lines: number;
};

// Said in the reader beside what the cut could not place with certainty.
const FIGURE = "Words set inside a figure";
const UNTAGGED = "Set on the page outside the text the file tags (the words of a chart or a diagram, a notice in the margin)";
const SIDE_BY_SIDE = "Text set side by side on the page (a table or boxes). The file does not mark its rows and cells, so the lines below stand in the order of the file, which may differ from the page: read this part in the PDF.";
const SPANS = "The rows of this table do not have the same number of cells in the file, so some cells may stand under the wrong column here: check the table in the PDF.";
const NO_TEXT = "This page of the PDF holds no text a program can read (a picture or an empty page).";

// Elements that sit inside a line of words; their words belong to the element around them.
const INLINE = new Set(["Span", "Link", "Reference", "Quote", "Em", "Strong", "Code", "Annot", "Sub"]);
// The mark a list sets before an item when it counts its items: (a), (ii), 3., b). Not "(416)" before a telephone number.
const MARKER = /^(\((?:[a-z]{1,2}|[ivxlc]{1,6}|\d{1,2})\)|(?:[a-z]|[ivxlc]{1,6}|\d{1,3})[.)])\s+(?=\S)/i;
// A bold word that opens an aside in a guide, not a part of the document.
const ASIDE = /^(notes?|tax tip|examples?):?$/i;
// A number that opens a heading or a provision: 1.1, 2.4.1. No part of it is longer than three figures, and a
// title follows: "2025 Tax Rates" and "5 things to know" open with no number of this kind.
const NUMBER = /^(\d{1,3}(?:\.\d{1,3})*)\.?\s+(?=[\p{Lu}"“‘'])/u;

// The glyphs a file draws a bullet with when it does not use a dingbat font for it: alone as the first piece of
// a line (a dash or a star counts there too), or at the head of the words of a tagged item.
const GLYPHS = "•·●○◦▪■□▫‣⁃∙◆◇►▶➢➤✓✔\\p{Co}";
const BULLET = new RegExp(`^[${GLYPHS}–—*-]$`, "u");
const LEADING_BULLET = new RegExp(`^[${GLYPHS}]\\s+`, "u");

const isLeaf = (n: Tagged): n is StructTreeContent => "type" in n;
const isMark = (item: TextItem | TextMarkedContent): item is TextMarkedContent => "type" in item;
const inked = (pieces: Piece[]) => pieces.filter((p) => p.str.trim());
// A piece that opens a line as a bullet: one of the bullet glyphs, or a single character from a dingbat font.
const isBullet = (p: Piece) => BULLET.test(p.str.trim()) || (p.symbol && p.str.trim().length === 1);

// The words of a run as one line of text. A word broken at the end of a line is joined again with its hyphen.
// A figure (or a small roman numeral) set small and raised beside a word is a footnote mark and is written in
// square brackets, so that "$500,000" followed by mark 1 does not read as "$500,0001", nor "loan" and mark i as "loani".
function words(run: Piece[]): string {
  const set = inked(run);
  let out = "";
  run.forEach((p) => {
    const i = set.indexOf(p);
    const beside = [set[i - 1], set[i + 1]].find((q) => i >= 0 && q && Math.abs(q.y - p.y) < q.size && q.size > p.size);
    const raised = beside !== undefined && p.size < beside.size * 0.8 && p.y > beside.y + beside.size * 0.15 && /^(\d{1,3}(,\d{1,3})*|[ivxlc]{1,6}|[*†‡§]+)$/.test(p.str.trim());
    // The next words lie on another line when they stand on another baseline, whether or not the file says the line ends.
    const next = raised ? undefined : set.slice(i + 1).find((q) => q.size >= p.size * 0.8);
    const turns = p.eol || (i >= 0 && next !== undefined && Math.abs(next.y - p.y) > Math.max(next.size, p.size) * 0.6);
    // Words set apart on one line (the two ends of a contents line, the cells of a row) are apart in the text too,
    // and so are words the file names from right to left (the number of a form's box before its label).
    const apart = i >= 0 && set[i + 1] !== undefined && (set[i + 1].x - p.end > p.size * 0.3 || set[i + 1].x < p.x);
    out += (raised ? ` [${p.str.trim()}] ` : p.str) + (turns ? "\n" : apart ? " " : "");
  });
  // "well-" at the end of a line and "being" on the next are one word; so are "canada.ca/cra" and "-forms" below it.
  return out.replace(/(\p{L})-\s*\n\s*(?=\p{Ll})/gu, "$1-").replace(/(\S)\n-(?=\p{L})/gu, "$1-").replace(/\s+/g, " ").replace(/\] (?=[,.;:)])/g, "]").trim();
}

// How a run is set: its commonest size, whether all of it is bold, and how many lines it takes.
function setting(run: Piece[]): Pick<Block, "size" | "bold" | "lines"> {
  const set = inked(run);
  const bySize = new Map<number, number>();
  for (const p of set) bySize.set(p.size, (bySize.get(p.size) ?? 0) + p.str.length);
  const size = [...bySize].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  return { size, bold: set.length > 0 && set.every((p) => p.bold), lines: linesOf(run).length };
}

// The run as the lines it lies in on the page.
function linesOf(run: Piece[]): Line[] {
  const out: Line[] = [];
  let open = false;
  for (const p of run) {
    const last = out.at(-1);
    if (p.str.trim() && (!open || !last || Math.abs(p.y - last.y) > Math.max(p.size, last.size) * 0.6)) {
      out.push({ pieces: [p], x: p.x, y: p.y, size: p.size, bold: p.bold });
      open = true;
    } else if (last && open) {
      last.pieces.push(p);
      if (p.str.trim()) {
        last.bold &&= p.bold;
        // The line stands on the baseline of its largest words; a raised mark does not move it.
        if (p.size > last.size) Object.assign(last, { size: p.size, y: p.y });
      }
    }
    if (p.eol) open = false;
  }
  return out;
}

// The text of a page as pieces. `claimed` holds the tagged elements the page's structure names; a piece in none
// of them, or in what the file marks as decoration (an Artifact), has no tag.
async function piecesOf(page: PDFPageProxy, claimed: Set<string>): Promise<Piece[]> {
  // The fonts arrive with the page's drawing instructions; a font's name says whether it is a bold face.
  await page.getOperatorList();
  const content = await page.getTextContent({ includeMarkedContent: true });
  const faces = new Map<string, { bold: boolean; symbol: boolean }>();
  const face = (font: string) => {
    if (!faces.has(font)) {
      const name: string = page.commonObjs.has(font) ? page.commonObjs.get(font)?.name ?? "" : "";
      faces.set(font, { bold: /bold|black|heavy|semibold|demi/i.test(name), symbol: /symbol|dingbat|wingding|webding/i.test(name) });
    }
    return faces.get(font)!;
  };
  const open: { artifact: boolean; tag: string | null }[] = [];
  const out: Piece[] = [];
  for (const item of content.items) {
    if (isMark(item)) {
      if (item.type === "endMarkedContent") open.pop();
      else open.push({ artifact: (item as { tag?: string }).tag === "Artifact", tag: claimed.has(item.id) ? item.id : null });
    } else {
      const [a, b, , , x, y] = item.transform as number[];
      const artifact = open.some((o) => o.artifact);
      out.push({ str: item.str, x, end: x + item.width, y, size: Math.round(Math.hypot(a, b) * 10) / 10, ...face(item.fontName), eol: item.hasEOL, tag: artifact ? null : open.findLast((o) => o.tag)?.tag ?? null, artifact });
    }
  }
  return out;
}

// A page of a tagged file, element by element in the order the file gives them.
function taggedBlocks(tree: StructTreeNode, pieces: Piece[]): Block[] {
  const byTag = new Map<string, Piece[]>();
  for (const p of pieces) {
    if (p.tag && !byTag.has(p.tag)) byTag.set(p.tag, []);
    if (p.tag) byTag.get(p.tag)!.push(p);
  }
  const out: Block[] = [];
  // A file may name the same words under two elements; they go to the first.
  const take = (id: string): Piece[] => {
    const pieces = byTag.get(id) ?? [];
    byTag.delete(id);
    return pieces;
  };
  const all = (node: Tagged): Piece[] => (isLeaf(node) ? take(node.id) : node.children.flatMap(all));
  const emit = (kind: PassageKind, run: Piece[], depth: number, more: Partial<Block> = {}) => {
    const text = words(run);
    if (text) out.push({ kind, depth, level: 0, label: null, note: null, text, table: null, ...setting(run), ...more });
  };

  // An item of a list that has its mark and waits for its words: the next run is the item, wherever in the item
  // the file puts it. When something else comes first (a list, a table), the item stands with its mark alone.
  let item: ((run: Piece[]) => void) | null = null;
  const settle = (run: Piece[] = []) => {
    const waiting = item;
    item = null;
    waiting?.(run);
  };

  // What lies in an element, in order: its own words gather into a run, through the inline elements, and each
  // element that stands as a block ends the run. A run is a passage of kind `plain`: a paragraph, or a footnote
  // inside a Note.
  function inside(children: Tagged[], depth: number, plain: PassageKind) {
    let run: Piece[] = [];
    // A footnote the file puts in the middle of a sentence waits until the sentence's paragraph is out.
    const held: StructTreeNode[] = [];
    const flush = () => {
      if (words(run)) {
        if (item) settle(run);
        else emit(plain, run, depth);
      }
      run = [];
      held.splice(0).forEach((note) => block(note, depth, plain));
    };
    const visit = (child: Tagged) => {
      if (isLeaf(child)) run.push(...take(child.id));
      else if (INLINE.has(child.role)) child.children.forEach(visit);
      else if (child.role === "Note" && words(run)) held.push(child);
      else {
        flush();
        block(child, depth, plain);
      }
    };
    children.forEach(visit);
    flush();
  }

  function block(node: StructTreeNode, depth: number, plain: PassageKind) {
    const { role } = node;
    if (/^(H[1-6]?|Title|L|Table|Figure)$/.test(role)) settle();
    if (/^(H[1-6]?|Title)$/.test(role)) emit("heading", all(node), depth, { level: Number(role[1]) || 1 });
    // A list belongs to what stands before it, one level in.
    else if (role === "L") list(node, depth + 1);
    else if (role === "Table") table(node, depth);
    else if (role === "Figure") emit("paragraph", all(node), depth, { note: FIGURE });
    // A line of the file's own table of contents is an item of a list, never a heading.
    else if (role === "TOCI") {
      item = (run) => emit("item", run, depth + 1);
      inside(node.children, depth, plain);
      item = null;
    } else inside(node.children, depth, role === "Note" ? "footnote" : plain);
  }

  // The items of a list at `depth`. An item's mark (Lbl) is its label; a list inside an item sits one level in.
  function list(node: StructTreeNode, depth: number) {
    let mark: Piece[] = [];
    const one = (children: Tagged[]) => {
      // A mark with no letter or figure in it is a bullet, whatever glyph draws it, and is not kept as a label.
      const said = words(mark);
      const label = /[\p{L}\p{N}]/u.test(said) && !inked(mark).every((p) => p.symbol) ? said : null;
      mark = [];
      item = (run) => {
        // A file that tags no mark may still print one at the head of the item: a bullet, which is dropped, or a count.
        const text = said ? words(run) : words(run).replace(LEADING_BULLET, "");
        const printed = said ? null : MARKER.exec(text);
        if (text) emit("item", run, depth, { label: printed ? printed[1] : label, text: printed ? text.slice(printed[0].length) : text });
        // The mark stands alone on this page: its words begin on the next, or a list follows at once.
        else if (label) out.push({ kind: "item", depth, level: 0, label, note: null, text: "", table: null, size: 0, bold: false, lines: 1 });
      };
      inside(children, depth, "paragraph");
      settle();
    };
    for (const child of node.children) {
      if (isLeaf(child)) one([child]);
      else if (child.role === "Lbl") mark = all(child);
      else if (child.role === "L") list(child, depth + 1);
      else if (child.role === "LI") {
        mark = child.children.flatMap((c) => (!isLeaf(c) && c.role === "Lbl" ? all(c) : []));
        one(child.children.flatMap((c) => (isLeaf(c) ? [c] : c.role === "Lbl" ? [] : c.role === "LBody" ? c.children : [c])));
      } else one(child.role === "LBody" ? child.children : [child]);
    }
  }

  // A table as the file tags it: rows (TR) of cells (TH, TD). The rows of its head are the ones the file puts
  // in a THead, or else the leading rows made of header cells only.
  function table(node: StructTreeNode, depth: number) {
    const rows: { head: boolean; th: boolean; cells: { text: string; across: number; down: number }[] }[] = [];
    const stray: Piece[] = [];
    // A footnote the file puts inside a cell is taken out of the cell and follows the table.
    const notes: StructTreeNode[] = [];
    const sift = (n: Tagged): Piece[] => (isLeaf(n) ? take(n.id) : n.role === "Note" ? (notes.push(n), []) : n.children.flatMap(sift));
    let caption: string | null = null;
    const gather = (n: StructTreeNode, head: boolean) => {
      for (const c of n.children) {
        if (isLeaf(c)) stray.push(...all(c));
        else if (c.role === "TR") {
          const cells = c.children.map((cell) => ({ th: !isLeaf(cell) && cell.role === "TH", text: words(sift(cell)), across: (!isLeaf(cell) && cell.colSpan) || 1, down: (!isLeaf(cell) && cell.rowSpan) || 1 }));
          // A row of the head holds header cells only; an empty corner cell does not count against it.
          rows.push({ head, th: cells.some((cell) => cell.text) && cells.every((cell) => cell.th || !cell.text), cells });
        } else if (c.role === "Caption") caption = words(all(c)) || null;
        else gather(c, head || c.role === "THead");
      }
    };
    gather(node, false);
    const filled = rows.filter((r) => r.cells.some((cell) => cell.text));
    if (filled.length > 0) {
      const marked = filled.some((r) => r.head) ? filled.filter((r) => r.head).length : filled.findIndex((r) => !r.th);
      const head = marked > 0 && marked < filled.length ? marked : 0;
      const grid = gridOf(filled.map((r) => r.cells));
      const width = Math.max(...grid.map((r) => r.length));
      const even = grid.map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
      const t: Table = { caption, title: null, head: even.slice(0, head), body: even.slice(head) };
      out.push({ kind: "table", depth, level: 0, label: null, note: grid.some((r) => r.length < width) ? SPANS : null, text: tableText(t), table: t, size: 0, bold: false, lines: grid.length });
    }
    // Words the file puts in a table and outside its cells are kept as a paragraph after it.
    emit("paragraph", stray, depth);
    notes.forEach((note) => block(note, depth, "paragraph"));
  }

  inside(tree.children, 0, "paragraph");
  return out;
}

// A block as one line of a passage that keeps several blocks: its mark, when it has one, and its words.
const asLine = (b: Block) => (b.label ? `${b.label} ${b.text}` : b.text);

// A page (or the untagged part of one) cut by how its lines lie: a wider gap, a change of size or of weight,
// or a list mark opens a new block. `leading` is the usual distance between the lines of each size in this file.
// Text that runs down the page and starts again higher up and further right is set side by side. A climb of
// most of the page is the next column. A short climb is the next cell of a table, whose rows and cells an
// untagged file does not give: what stands between the first such turn and the last is kept as one passage that says so.
function blocksByLayout(lines: Line[], leading: Map<number, number>, page: { width: number; height: number }): Block[] {
  const blocks: Block[] = [];
  let run: Line[] = [];
  // Where in `blocks` the cell after each turn begins.
  const turns: number[] = [];
  const markOf = (line: Line) => {
    const set = inked(line.pieces);
    if (set.length > 1 && isBullet(set[0])) return { bullet: true, label: null as string | null };
    const m = MARKER.exec(line.pieces.map((p) => p.str).join(""));
    return m ? { bullet: false, label: m[1] } : null;
  };
  const flush = () => {
    if (run.length === 0) return;
    const mark = markOf(run[0]);
    let pieces = run.flatMap((l) => l.pieces);
    if (mark?.bullet) pieces = pieces.slice(pieces.findIndex((p) => p.str.trim()) + 1);
    let text = words(pieces);
    if (mark?.label) text = text.replace(MARKER, "");
    if (text) blocks.push({ kind: mark ? "item" : "paragraph", depth: mark ? 1 : 0, level: 0, label: mark?.label ?? null, note: null, text, table: null, ...setting(pieces) });
    run = [];
  };
  // The cells of a line: its words, wherever a gap wider than two lines' height parts them. A line of several
  // cells is a row of a table, and rows no more than a few lines apart are one table (a label of several lines
  // may stand between two rows of figures). It is kept as a table when every line of it is a row of as many
  // cells as the others; when not, its lines are kept, cells parted by tabs, in a paragraph that says the columns are lost.
  const cellsOf = (line: Line): string[] => {
    const cells: Piece[][] = [[]];
    const set = inked(line.pieces);
    for (const p of line.pieces) {
      const before = set[set.indexOf(p) - 1];
      if (p.str.trim() && before && p.x - before.end > line.size * 2) cells.push([]);
      cells.at(-1)!.push(p);
    }
    return cells.map(words);
  };
  // A number set apart from its heading ("1.1" and "Purpose") is not a row of two cells.
  const rows = lines.map((line) => (markOf(line) ? [] : cellsOf(line))).map((cells) => (cells.length === 2 && /^\d+(\.\d+)*\.$|^\d+(\.\d+)+$/.test(cells[0]) ? [] : cells));
  const tableEnd = (from: number) => {
    let last = from;
    for (let i = from + 1; i < lines.length && i - last <= 4; i++) if (rows[i].length > 1) last = i;
    // Two cells on one line may be chance; three or more are a row even when it stands alone, and so are two set in bold (the head of a table).
    return rows[from].length > 1 && (last > from || rows[from].length > 2 || lines[from].bold) ? last + 1 : from;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const end = tableEnd(i);
    if (end > i) {
      flush();
      const cut = lines.slice(i, end).map((l, k) => (rows[i + k].length > 1 ? rows[i + k] : [words(l.pieces)]));
      const even = cut.every((r) => r.length === cut[0].length);
      // A first row set in bold over rows that are not is the head.
      const head = cut.length > 1 && line.bold && !lines[i + 1].bold ? 1 : 0;
      const t: Table | null = even ? { caption: null, title: null, head: cut.slice(0, head), body: cut.slice(head) } : null;
      blocks.push({ kind: t ? "table" : "paragraph", depth: 0, level: 0, label: null, note: t ? null : SIDE_BY_SIDE, text: t ? tableText(t) : cut.map((r) => r.join("\t")).join("\n"), table: t, size: 0, bold: false, lines: cut.length });
      i = end - 1;
      continue;
    }
    const above = run.at(-1);
    if (above) {
      const gap = above.y - line.y;
      const usual = leading.get(Math.round(above.size)) ?? above.size * 1.25;
      const turn = gap < -above.size * 1.5 && gap > -page.height * 0.3 && line.x > above.x + page.width * 0.15;
      if (gap < -above.size * 0.5 || gap > usual * 1.3 || Math.abs(line.size - above.size) > 0.6 || line.bold !== above.bold || markOf(line)) flush();
      if (turn) turns.push(blocks.length);
    }
    run.push(line);
  }
  flush();
  if (turns.length === 0) return blocks;
  const lost = blocks.splice(turns[0], turns.at(-1)! - turns[0] + 1);
  blocks.splice(turns[0], 0, { kind: "paragraph", depth: 0, level: 0, label: null, note: SIDE_BY_SIDE, text: lost.map(asLine).join("\n"), table: null, size: 0, bold: false, lines: lost.length });
  return blocks;
}

// The usual distance between the baselines of two lines, for each size of type in the file: the commonest one.
function usualLeading(pages: Line[][]): Map<number, number> {
  const gaps = new Map<number, Map<number, number>>();
  for (const lines of pages) {
    lines.forEach((line, i) => {
      const gap = i > 0 ? Math.round((lines[i - 1].y - line.y) * 2) / 2 : 0;
      if (gap <= 0 || gap > line.size * 2.2 || Math.abs(lines[i - 1].size - line.size) > 0.3) return;
      const tally = gaps.get(Math.round(line.size)) ?? new Map<number, number>();
      gaps.set(Math.round(line.size), tally.set(gap, (tally.get(gap) ?? 0) + 1));
    });
  }
  return new Map([...gaps].map(([size, tally]) => [size, [...tally].sort((a, b) => b[1] - a[1])[0][0]]));
}

// Cuts a saved PDF into passages, page by page. Refuses a file with almost no text in it: a scan needs reading
// by another kind of program, and an empty reader page would pass for the document saying nothing.
export async function splitPdf(bytes: Uint8Array): Promise<Passage[]> {
  // Loaded here and not at the top: only the loader cuts PDFs; the app's pages never need the library.
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, fontExtraProperties: true });
  try {
    const doc = await task.promise;
    const pages: { foot: number; height: number; width: number; tree: StructTreeNode | null; pieces: Piece[] }[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const tree = (await page.getStructTree()) as StructTreeNode | null;
      const claimed = new Set<string>();
      const claim = (node: Tagged) => (isLeaf(node) ? claimed.add(node.id) : node.children.forEach(claim));
      if (tree) claim(tree);
      const [left, foot, right, head] = page.view;
      pages.push({ foot, height: head - foot, width: right - left, tree: claimed.size > 0 ? tree : null, pieces: await piecesOf(page, claimed) });
      page.cleanup();
    }
    const characters = pages.reduce((n, p) => n + p.pieces.reduce((m, piece) => m + piece.str.replace(/\s/g, "").length, 0), 0);
    if (characters < pages.length * 20) {
      throw new Error(`this PDF has almost no text a program can read (${characters} characters on ${pages.length} pages): it is probably a scan`);
    }

    // The untagged lines of every page. A line that stands in the top or bottom margin of at least three pages and
    // of one page in five (of two pages in a file of four or fewer), the same but for its figures, is a running
    // head or foot and is left out. So is decoration with no letter or figure in it: the dots that lead to a
    // page number, a bullet drawn apart from its item.
    const letters = (line: Line) => line.pieces.map((p) => p.str).join("").replace(/\s+/g, " ").trim();
    const figuresMasked = (line: Line) => letters(line).replace(/\d+/g, "#");
    const blankDecoration = (line: Line) => line.pieces.every((p) => p.artifact) && !/[\p{L}\p{N}]/u.test(letters(line));
    const loose = pages.map((p) => linesOf(p.pieces.filter((piece) => !piece.tag)).filter((l) => !blankDecoration(l)));
    const inMargin = (line: Line, page: { foot: number; height: number }) => Math.abs((line.y - page.foot) / page.height - 0.5) > 0.38;
    const seen = new Map<string, number>();
    loose.forEach((lines, i) => new Set(lines.filter((l) => inMargin(l, pages[i])).map(figuresMasked)).forEach((s) => seen.set(s, (seen.get(s) ?? 0) + 1)));
    const often = pages.length <= 4 ? 2 : Math.max(3, pages.length / 5);
    const running = (line: Line, page: { foot: number; height: number }) => pages.length > 1 && inMargin(line, page) && (seen.get(figuresMasked(line)) ?? 0) >= often;
    const leading = usualLeading(loose);

    const blocks: Block[][] = pages.map((p, i) => {
      const fromTags = p.tree ? taggedBlocks(p.tree, p.pieces) : [];
      const byLayout = blocksByLayout(loose[i].filter((l) => !running(l, p)), leading, p);
      if (!p.tree || byLayout.length === 0) return [...fromTags, ...byLayout];
      // What a tagged page sets outside its tags (the figures of a chart, a notice in the margin) has no place
      // in the reading order; it is kept in one passage at the foot of the page, line by line.
      return [...fromTags, { kind: "note", depth: 0, level: 0, label: null, note: UNTAGGED, text: byLayout.map(asLine).join("\n"), table: null, size: 0, bold: false, lines: byLayout.length }];
    });
    return passagesOf(blocks);
  } finally {
    await task.destroy();
  }
}

// A heading the file tags that holds nothing but the mark of a provision: (i), 1(1), 12.
const BARE_MARK = /^(\d{1,3}|\(?[a-z\d.]{1,6}\))(\([a-z\d.]{1,6}\))*\.?$/i;

// Gives every block its page, its address and the headings it stands under, and finds what a file does not
// tag: a numbered rule ("1.1.1 Members"), a numbered provision ("10.1 Members must report…") and, in a file
// that tags no heading at all, a short line set larger than the text, in bold or in capitals.
function passagesOf(cut: Block[][]): Passage[] {
  // A file may tag the mark of a provision as a heading and its words as the paragraph after it. Such a mark
  // is the label of that paragraph and no heading.
  const pages = cut.map((page) => {
    const out: Block[] = [];
    let marked: Block | null = null;
    for (const b of page) {
      if (marked && b.kind === "paragraph" && b.depth === marked.depth && !b.note && b.label === null) {
        Object.assign(marked, { text: b.text, size: b.size, bold: b.bold, lines: b.lines });
        marked = null;
      } else {
        marked = b.kind === "heading" && BARE_MARK.test(b.text) ? { ...b, kind: "paragraph", label: b.text, text: "" } : null;
        out.push(marked ?? b);
      }
    }
    return out;
  });
  const all = pages.flat();
  const tagsHeadings = all.some((b) => b.kind === "heading");
  const bySize = new Map<number, number>();
  for (const b of all) if (b.kind === "paragraph" || b.kind === "item") bySize.set(b.size, (bySize.get(b.size) ?? 0) + b.text.length);
  const body = [...bySize].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const larger = [...new Set(all.filter((b) => b.kind === "paragraph" && b.size >= body * 1.15).map((b) => b.size))].sort((a, b) => b - a);

  // What each block is, read in order, because a number counts only when it carries on from the number before
  // it: "3.5 per cent" at the head of a sentence is no rule 3.5. A heading has a rank: 1 to 6 as the file tags
  // it or by its size, 7 for a bold line, then numbered headings by how many parts the number has (8 for "4",
  // 9 for "4.1"), so that 1.1.1 stands under 1.1 whatever the file tags above them. Rank 0 is no heading.
  let last: string | null = null;
  const counts = (number: string) => {
    if (!follows(last, number)) return false;
    last = number;
    return true;
  };
  const roleOf = (b: Block): { rank: number; label: string | null; text: string } => {
    const plain = { rank: 0, label: b.label, text: b.text };
    const number = NUMBER.exec(b.text);
    const rest = number ? b.text.slice(number[0].length) : b.text;
    if (b.kind === "heading") {
      if (number) last = number[1];
      return { rank: b.level, label: number?.[1] ?? null, text: rest };
    }
    // An item of a numbered list set in bold or in capitals ("1. INTRODUCTION") is a numbered heading.
    const counted = b.kind === "item" && b.depth === 1 && /^\d+\.?$/.test(b.label ?? "") ? b.label!.replace(".", "") : null;
    if (!counted && (b.kind !== "paragraph" || b.depth > 0 || b.note || b.label !== null)) return plain;
    // A title is short and does not end as a sentence or a lead-in does ("Business Names, Styles, Etc." is still a title).
    const titled = b.lines <= 2 && b.text.split(" ").length <= 20 && !/[.;,:]$|\.{4}/.test(b.text.replace(/\betc\.$/i, "etc")) && !ASIDE.test(b.text);
    const capitals = b.text === b.text.toUpperCase() && /\p{L}{3}/u.test(b.text);
    if (counted) return titled && (b.bold || capitals) && counts(counted) ? { rank: 8, label: counted, text: b.text } : plain;
    // A numbered provision is a heading when it reads as a title, and a paragraph that keeps its number as its label when it is a sentence.
    if (number?.[1].includes(".")) return counts(number[1]) ? { rank: titled ? 7 + number[1].split(".").length : 0, label: number[1], text: rest } : plain;
    if (!titled) return plain;
    if (number && (b.bold || capitals) && counts(number[1])) return { rank: 8, label: number[1], text: rest };
    // A heading told by its setting alone opens with a capital or a figure and has a word in it: the number of a
    // form's box, a "+" between two sums or a bold "only" is none. A file that tags its headings is taken at its word.
    if (tagsHeadings || !/^[\p{Lu}\d“"]/u.test(b.text) || !/\p{L}{3}/u.test(b.text)) return plain;
    if (b.size >= body * 1.15) return { ...plain, rank: Math.min(larger.indexOf(b.size) + 1, 6) };
    return (b.bold || capitals) && b.size >= body - 0.3 ? { ...plain, rank: 7 } : plain;
  };
  const roles = new Map(all.map((b) => [b, roleOf(b)]));
  // Headings of the highest rank that stand on the first page only and carry no number are the document's
  // title; the source's name is above every page of the reader already, so they do not go into the trail.
  const top = Math.min(...[...roles.values()].map((r) => r.rank).filter(Boolean));
  const titlePage = !pages.slice(1).flat().some((b) => roles.get(b)!.rank === top);

  const out: Passage[] = [];
  const taken = new Set<string>();
  const trail: { rank: number; title: string }[] = [];
  // The numbered heading or provision in force: the clauses under it are addressed by it, so "1.1.1(a)(ii)" leads to one.
  let rule: string | null = null;
  // The addresses of the passages the next one may sit in, by depth.
  const open: string[] = [];
  pages.forEach((page, i) => {
    const unit = `page-${i + 1}`;
    // A list that runs over the page keeps the items it sits in; a paragraph of an earlier page does not lead it.
    open[0] = "";
    const add = (b: Block, more: Partial<Passage>, name: string, under: string) => {
      const anchor = address(taken, under, name, b.kind);
      out.push({ ord: out.length, unit, anchor, kind: b.kind, depth: b.depth, label: b.label, note: b.note, term: null, text: b.text, headingTrail: trail.map((h) => h.title), table: b.table, notInForce: false, ...more });
      open.length = b.depth;
      open[b.depth] = anchor;
    };
    if (page.length === 0) add({ kind: "note", depth: 0, level: 0, label: null, note: null, text: NO_TEXT, table: null, size: 0, bold: false, lines: 0 }, {}, "", unit);
    for (const b of page) {
      const role = roles.get(b)!;
      if (role.rank > 0) {
        while (trail.length > 0 && trail.at(-1)!.rank >= role.rank) trail.pop();
        add({ ...b, kind: "heading", depth: b.kind === "item" ? 0 : b.depth }, { label: role.label, text: role.text }, role.label ? slug(role.label) : slug(role.text).slice(0, 40), role.label ? "" : unit);
        if (role.label) rule = out.at(-1)!.anchor;
        else if (role.rank <= 7) rule = null;
        if (!(titlePage && role.rank === top && !role.label)) trail.push({ rank: role.rank, title: role.label ? `${role.label} ${role.text}` : role.text });
      } else if (b.kind === "item") add(b, {}, slug(b.label ?? ""), (b.depth > 1 && open[b.depth - 1]) || rule || open[0] || unit);
      else if (role.label !== b.label) {
        add(b, { label: role.label, text: role.text }, slug(role.label!), "");
        rule = out.at(-1)!.anchor;
      } else add(b, {}, b.kind === "paragraph" ? "p" : "", unit);
    }
  });
  return out;
}
