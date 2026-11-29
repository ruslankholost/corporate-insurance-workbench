// What the splitters share: how a passage gets its address and how passages are put on the reader's pages.
// scripts/ runs this file under plain Node, so it keeps to erasable TypeScript and type-only local imports.
import type { Passage, PassageKind, Table } from "./passages.ts";

// The form a label, a heading or a typed reference takes inside an address: "89(1)(a.1)" gives "89-1-a.1".
export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 60);
}

// What a passage without a label is called inside an address; any other kind goes by its own name.
const NAMES: Partial<Record<PassageKind, string>> = { continued: "cont", provision: "p", footnote: "fn" };

// The address of a new passage: the address it sits under, then its own name. When that address is taken
// in this copy already, a number is added.
export function address(taken: Set<string>, under: string, name: string, kind: PassageKind): string {
  const stem = [under, name || NAMES[kind] || kind].filter(Boolean).join("-");
  let anchor = stem;
  for (let n = 2; taken.has(anchor); n++) anchor = `${stem}-${n}`;
  taken.add(anchor);
  return anchor;
}

// Puts on a page every passage from `from` on that has none yet. What stands between two sections (a heading)
// is shown with the section that follows it; what stands after the last section, with that section.
export function fillPages(passages: Passage[], from = 0): void {
  for (let i = passages.length - 1, next = ""; i >= from; i--) {
    if (passages[i].unit) next = passages[i].unit;
    else passages[i].unit = next;
  }
  for (let i = from + 1; i < passages.length; i++) passages[i].unit ||= passages[i - 1].unit;
}

// Whether a paragraph or rule number can come straight after the last one: 1.24 after 1.23 or after 1.23.1,
// 1.23.1 after 1.23, 3.2.1 after 3.1.3, and a number ending in 1 at the start. A figure that only opens a
// sentence in bold ("3.5 per cent") does not, and stays in the text.
export function follows(last: string | null, next: string): boolean {
  const parts = (s: string) => s.replace(/\.$/, "").split(".").map(Number);
  const step = (a: number[], b: number[]): boolean =>
    b.length === a.length + 1 ? b.at(-1) === 1 && a.every((x, i) => x === b[i])
    : b.length === a.length ? (a.slice(0, -1).every((x, i) => x === b[i]) && b.at(-1) === a.at(-1)! + 1) || (b.length > 1 && b.at(-1) === 1 && step(a.slice(0, -1), b.slice(0, -1)))
    : b.length === a.length - 1 && step(a.slice(0, -1), b);
  return last === null ? parts(next).at(-1) === 1 : step(parts(last), parts(next));
}

// The rows of a table set on a grid. A cell that spans rows or columns keeps its words in its first place and
// leaves the others empty, so the columns stay in line.
export function gridOf(rows: { text: string; across: number; down: number }[][]): string[][] {
  const lines: string[][] = rows.map(() => []);
  rows.forEach((cells, r) => {
    let c = 0;
    for (const cell of cells) {
      while (lines[r][c] !== undefined) c++;
      const down = Math.min(cell.down, rows.length - r);
      for (let i = 0; i < down; i++) for (let j = 0; j < cell.across; j++) lines[r + i][c + j] = i || j ? "" : cell.text;
      c += cell.across;
    }
  });
  return lines.map((line) => Array.from(line, (cell) => cell ?? ""));
}

// A table as lines of text, one row to a line, for whatever reads a passage as plain text.
export function tableText(table: Table): string {
  const lines = [table.caption, table.title, ...[...table.head, ...table.body].map((row) => row.join("\t"))];
  return lines.filter((line) => line !== null).join("\n");
}
