// Cuts a federal Act or regulation, in the XML that Justice Laws publishes, into passages that follow
// the document's own structure. Every character of the document's text ends up in exactly one passage.
// scripts/ runs this file under plain Node, so it keeps to erasable TypeScript and type-only local imports.
import { SaxesParser } from "saxes";
import type { Passage, PassageKind, Table } from "./passages.ts";
import { address, fillPages, slug, tableText } from "./splitting.ts";

type El = { name: string; attrs: Record<string, string>; kids: (El | string)[] };
type Heading = { level: number; title: string; anchor: string };

function parse(xml: string): El {
  const top: El = { name: "", attrs: {}, kids: [] };
  const open = [top];
  const parser = new SaxesParser();
  parser.on("error", (e) => { throw e; });
  parser.on("opentag", (tag) => {
    const el: El = { name: tag.name, attrs: tag.attributes as Record<string, string>, kids: [] };
    open.at(-1)!.kids.push(el);
    open.push(el);
  });
  parser.on("text", (text) => open.at(-1)!.kids.push(text));
  parser.on("closetag", () => open.pop());
  parser.write(xml).close();
  return top.kids.find((k): k is El => typeof k !== "string")!;
}

// All the words inside an element, in order, with the markup dropped. A footnote mark is left out: it is
// not part of the sentence it sits in ("the Telecommunications Act" + mark "a"), and the footnote itself
// follows as its own passage.
const words = (n: El | string): string => (typeof n === "string" ? n : n.name === "FootnoteRef" ? "" : n.kids.map(words).join(""));
const child = (el: El, name: string) => el.kids.find((k): k is El => typeof k !== "string" && k.name === name);

// Elements that only group what is inside them and have no words of their own.
const GROUPS = new Set([
  "ReadAsText", "AmendedText", "SectionPiece", "BillPiece", "RegulationPiece", "RelatedOrNotInForce",
  "DocumentInternal", "List", "FormulaGroup", "SignatureBlock", "Enacts",
]);
// Units with their own label, marginal note and words, and more units inside.
const UNITS: Record<string, PassageKind> = {
  Section: "section", Subsection: "subsection", Paragraph: "paragraph", Subparagraph: "subparagraph",
  Clause: "clause", Subclause: "subclause", Subsubclause: "subsubclause", Definition: "definition",
  FormulaDefinition: "formula-definition", FormulaParagraph: "formula-paragraph",
  Provision: "provision", Item: "item", Footnote: "footnote",
  // Closing words that carry on the unit they sit in, after the units inside it.
  ContinuedSectionSubsection: "continued", ContinuedParagraph: "continued", ContinuedSubparagraph: "continued",
  ContinuedClause: "continued", ContinuedSubclause: "continued", ContinuedDefinition: "continued",
  ContinuedFormulaParagraph: "continued",
};
// Elements that are nothing but their words.
const LEAVES: Record<string, PassageKind> = {
  Formula: "formula", FormulaConnector: "continued", Note: "note", Repealed: "provision",
  SignatureName: "provision", SignatureTitle: "provision",
};
// Nothing is dropped quietly: words or an element this splitter has no rule for stop the run.
function refuse(k: El | string, parent: El): void {
  if (typeof k !== "string") throw new Error(`no rule for <${k.name}> inside <${parent.name}>`);
  if (k.trim()) throw new Error(`loose words inside <${parent.name}>: ${JSON.stringify(k.slice(0, 80))}`);
}
// The elements inside an element that holds no words of its own.
function children(el: El): El[] {
  return el.kids.filter((k): k is El => {
    if (typeof k === "string") refuse(k, el);
    return typeof k !== "string";
  });
}

type Draft = Pick<Passage, "kind" | "depth" | "text"> & Partial<Pick<Passage, "label" | "note" | "term" | "table">>;

export function splitFederalXml(bytes: Uint8Array): Passage[] {
  const root = parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  if (root.name !== "Statute" && root.name !== "Regulation") {
    throw new Error(`this is not a Justice Laws Act or regulation: its outer element is <${root.name}>`);
  }
  const out: Passage[] = [];
  const taken = new Set<string>();
  let unit = "";

  // Adds one passage and returns the address it was given: the address it sits under, then its own name.
  function add(p: Draft, under: string, name: string, trail: Heading[], startsUnit = false): string {
    const anchor = address(taken, under, name, p.kind);
    if (startsUnit) unit = anchor;
    out.push({
      ord: out.length, unit, anchor, kind: p.kind, depth: p.depth, label: p.label ?? null, note: p.note ?? null,
      term: p.term || null, text: p.text, headingTrail: trail.map((h) => h.title), table: p.table ?? null,
      // The XML keeps amendments that are not in force on a page of their own at the end, not among the provisions.
      notInForce: false,
    });
    return anchor;
  }

  // The amendment history under a section or a heading. Its entries are separate elements in the file;
  // they are kept as lines of one passage.
  const history = (el: El, depth: number, under: string, trail: Heading[]) =>
    add({ kind: "history", depth, text: el.kids.map(words).join("\n") }, under, "", trail);

  // A heading, and the trail as it stands for whatever follows the heading in the same place.
  function heading(el: El, depth: number, under: string, trail: Heading[], startsUnit = false): Heading[] {
    // A schedule's heading is above everything in the schedule. A heading that states no level is below every one that does.
    const level = el.name === "ScheduleFormHeading" ? 0 : Number(el.attrs.level ?? 9);
    const above = trail.filter((h) => h.level < level);
    let label: string | null = null, note: string | null = null, text = "";
    const notes: El[] = [];
    for (const k of children(el)) {
      if (k.name === "Label") label = words(k);
      else if (k.name === "OriginatingRef") note = words(k);
      else if (k.name === "TitleText") text = words(k);
      else if (k.name === "HistoricalNote") notes.push(k);
      else refuse(k, el);
    }
    // A heading between sections is addressed under the heading above it: part-i-division-b.
    const anchor = add({ kind: "heading", depth, label, note, text }, under || above.at(-1)?.anchor || "", slug(label ?? text), above, startsUnit);
    for (const k of notes) history(k, depth + 1, anchor, above);
    return [...above, { level, title: `${label ?? ""} ${text}`.replace(/\s+/g, " ").trim(), anchor }];
  }

  function table(el: El, depth: number, under: string, trail: Heading[]) {
    const t: Table = { caption: null, title: null, head: [], body: [] };
    const rows = (part: El) => children(part).map((row) => children(row).map(words));
    for (const k of children(el)) {
      if (k.name === "Caption") t.caption = words(k);
      else if (k.name !== "table") refuse(k, el);
      else for (const piece of children(k)) {
        if (piece.name === "title") t.title = words(piece);
        else if (piece.name !== "tgroup") refuse(piece, k);
        else for (const part of children(piece)) {
          if (part.name === "thead") t.head.push(...rows(part));
          else if (part.name === "tbody") t.body.push(...rows(part));
          else if (part.name !== "colspec") refuse(part, piece);
        }
      }
    }
    add({ kind: "table", depth, text: tableText(t), table: t }, under, "", trail);
  }

  function unitOf(el: El, kind: PassageKind, depth: number, under: string, trail: Heading[], startsUnit = false) {
    let label: string | null = null, note: string | null = null, text = "", term = "";
    const rest: El[] = [];
    for (const k of children(el)) {
      if (k.name === "MarginalNote") note = words(k);
      else if (k.name === "Label" || k.name === "FormulaTerm") label = words(k);
      else if (k.name === "Text") {
        text = words(k);
        if (kind === "definition") term = words(child(k, "DefinedTermEn") ?? "");
      } else rest.push(k);
    }
    // A unit with no label, note or words of its own (a quoted fragment, a signature block) adds no passage;
    // what is inside it stays at the same depth.
    if (label === null && note === null && text === "") return walk(rest, el, depth, under, trail);
    const anchor = add({ kind, depth, label, note, term, text }, under, slug(term || label || ""), trail, startsUnit);
    walk(rest, el, depth + 1, anchor, trail);
  }

  function walk(kids: El[], parent: El, depth: number, under: string, trail: Heading[]) {
    for (const k of kids) {
      if (k.name in UNITS) unitOf(k, UNITS[k.name], depth, under, trail);
      else if (k.name in LEAVES) {
        const anchor = add({ kind: LEAVES[k.name], depth, text: words(k) }, under, "", trail);
        // What follows a formula in its group (the joining word, the terms) is addressed under the formula.
        if (k.name === "Formula") under = anchor;
      } else if (GROUPS.has(k.name)) walk(children(k), k, depth, under, trail);
      else if (k.name === "Heading" || k.name === "GroupHeading") trail = heading(k, depth, under, trail);
      else if (k.name === "HistoricalNote") history(k, depth, under, trail);
      else if (k.name === "TableGroup") table(k, depth, under, trail);
      else refuse(k, parent);
    }
  }

  for (const part of children(root)) {
    if (part.name === "Identification" || part.name === "RecentAmendments") continue;
    if (part.name === "Order" || part.name === "Introduction") {
      // The opening words before the first section: the order that made a regulation, an Act's enacting words.
      unit = part.name.toLowerCase();
      walk(children(part), part, 0, unit, []);
    } else if (part.name === "Body") {
      const from = out.length;
      let trail: Heading[] = [];
      for (const k of children(part)) {
        if (k.name === "Heading") {
          unit = "";
          trail = heading(k, 0, "", trail);
        } else if (k.name === "Section") unitOf(k, "section", 0, "", trail, true);
        else refuse(k, part);
      }
      fillPages(out, from);
    } else if (part.name === "Schedule") {
      const [head, ...rest] = children(part);
      if (head?.name !== "ScheduleFormHeading") throw new Error("a schedule that does not open with its heading");
      const trail = heading(head, 0, "", [], true);
      walk(rest, part, 1, trail[0].anchor, trail);
    } else refuse(part, root);
  }
  return out;
}
