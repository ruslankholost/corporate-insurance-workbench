// Cuts a saved web page (a CRA folio, bulletin or guide chapter, a regulator's guidance, a budget chapter,
// an insurer's article) into passages along the page's own headings, numbered paragraphs, lists and tables.
// Every word the page shows inside its main part ends up in exactly one passage, except what is named below
// as left out: the frame the site puts around every page. A footnote mark is written in square brackets,
// since plain text has no raised figures: "2.2% [2]".
// scripts/ runs this file under plain Node, so it keeps to erasable TypeScript and type-only local imports.
import { parse } from "parse5";
import type { DefaultTreeAdapterTypes as Html } from "parse5";
import type { Passage, PassageKind, Table } from "./passages.ts";
import { address, fillPages, follows, gridOf, slug, tableText } from "./splitting.ts";

type El = Html.Element;
type Child = Html.ChildNode;

const isEl = (n: Child): n is El => "tagName" in n;
// A piece of text that is more than spacing.
const isWords = (n: Child) => n.nodeName === "#text" && (n as Html.TextNode).value.trim() !== "";
const isList = (el: El) => el.tagName === "ul" || el.tagName === "ol";
const attr = (el: El, name: string) => el.attrs.find((a) => a.name === name)?.value;
const has = (el: El, ...names: string[]) => {
  const classes = (attr(el, "class") ?? "").split(/\s+/);
  return names.some((name) => classes.includes(name));
};
const elements = (el: El) => el.childNodes.filter(isEl);
const isHeading = (el: El) => /^h[1-6]$/.test(el.tagName);
// The first element inside `from`, in the order of the file, that passes the test.
function find(from: Html.ParentNode, test: (el: El) => boolean): El | null {
  for (const k of from.childNodes) {
    if (!isEl(k)) continue;
    const found = test(k) ? k : find(k, test);
    if (found) return found;
  }
  return null;
}

// Set as part of a line of text. Anything else starts a line of its own.
const INLINE = new Set([
  "a", "abbr", "b", "br", "cite", "code", "dfn", "em", "i", "small", "span", "strong", "sub", "sup", "time", "u",
  // ontario.ca wraps a telephone number in an element of its own.
  "onesite-phone", "onsite-phone",
]);
// Only holds other things together.
const GROUPS = new Set(["div", "section", "article", "main", "header", "footer", "hgroup"]);
// Not words: code, pictures, controls and ruled lines. A picture's alternative text is not printed on the page;
// where a chart matters, the page gives its numbers as a table beside it.
const NOT_WORDS = new Set(["script", "style", "noscript", "svg", "img", "iframe", "input", "hr", "col", "colgroup"]);
// Held for screen readers and not shown: "Footnote" before a footnote's number, a second title above a footer.
const UNSEEN = ["wb-inv", "hidden", "visually-hidden", "sr-only"];
// Drawn by the page as a frame set apart from the running text: an example, a notice, an answer that folds away.
const BOX_TAGS = new Set(["details", "figure", "blockquote", "aside"]);
const BOX_CLASSES = ["panel", "alert", "well", "box", "modal-dialog"];

// The frame a site puts around every page, and the page's aids for moving about: none of it is the document's text.
function frame(el: El): boolean {
  const id = attr(el, "id");
  return (
    // Menus, "On this page", the steps of a multi-page guide, a "back" control.
    el.tagName === "nav" || el.tagName === "aem-cta" ||
    // canada.ca and its sister sites: the page's list of its own headings, previous and next page, sharing,
    // the date line in the footer (the source's card keeps that date).
    has(el, "mwsinpagetoc", "onThisPage", "pager", "pagedetails", "wb-share") || id === "wb-dtmd" || el.tagName === "gcds-date-modified" ||
    // The link from the foot of a footnote back to its mark; "Search for related information by keyword" under
    // a news release; a link drawn as a button ("Previous", "Next", "Login").
    has(el, "fn-rtn", "news-tags") || (el.tagName === "a" && has(el, "btn")) ||
    // The archive notice a second time, as a bar that follows the reader down the page.
    (has(el, "gc-archv") && has(el, "wb-overlay")) ||
    // fsrao.ca: the report's list of its own headings.
    has(el, "toc-wrapper") ||
    // Manulife: sharing links, the "contact your wholesaler" strip, the site's footer.
    has(el, "pageshare", "cta-box", "mobile-filters-btn") || (el.tagName === "footer" && has(el, "footer")) ||
    // HUB: the "Please login" banner over an article that is in the file all the same, the article's tags, other articles.
    has(el, "page-banner", "article-footer-tags", "insights-grid") ||
    // priv.gc.ca: links to other pages and to the same page as a PDF.
    has(el, "related-content", "alternate-versions") ||
    // ontario.ca: the page's list of its own headings, "Print all", the invitation to a survey about the site.
    has(el, "toc__wrapper", "book__toc", "book__printBook") ||
    (has(el, "callout") && !!find(el, (a) => a.tagName === "a" && /\/form\/[\w-]*survey/.test(attr(a, "href") ?? ""))) ||
    // pm.gc.ca: the path from the home page, the sharing window.
    has(el, "breadcrumb") || id === "pmshare-modal"
  );
}

// A footnote mark: a raised link to a note further down the same page.
function isMark(el: El): boolean {
  const only = (e: El) => {
    const kids = e.childNodes.filter((k) => isEl(k) || isWords(k));
    return kids.length === 1 && isEl(kids[0]) ? kids[0] : null;
  };
  const toNote = (e: El | null) => e?.tagName === "a" && /^#./.test(attr(e, "href") ?? "");
  return (el.tagName === "sup" && toNote(only(el))) || (toNote(el) && only(el)?.tagName === "sup");
}

// How a page heads the list of its own headings.
const CONTENTS = /^(on this page|table of contents|contents)$/i;

// A bulletin's paragraph number, set in bold at the head of the paragraph: "¶ 12."
const PILCROW_NUMBER = /^¶\s*(\d+)\.?$/;
// A folio's paragraph number at the head of what is set in bold: 1.60. A folio sometimes sets the term the
// paragraph opens with in the same bold: "1.1 Interest".
const FOLIO_NUMBER = /^\d+(\.\d+)+\.?(?=\s|$)/;
// A paragraph number typed as plain text: "12. The rules in…", "¶ 6. Where…".
const TYPED_NUMBER = /^(?:¶\s*)?(\d+)\.\s+(?=\S)/;

// The marker a browser prints beside the n-th item of a numbered list: the file holds no such figure, only
// the kind of list (letters, roman figures, or plain figures for anything else).
function marker(list: El, n: number): string | null {
  if (list.tagName !== "ol" || has(list, "lst-none")) return null;
  const type = attr(list, "type") ?? (has(list, "lst-lwr-alph") ? "a" : has(list, "lst-upr-alph") ? "A" : has(list, "lst-lwr-rmn") ? "i" : has(list, "lst-upr-rmn") ? "I" : "1");
  let figure = String(n);
  if (n > 0 && /^a$/i.test(type)) {
    figure = "";
    for (let left = n; left > 0; left = Math.floor((left - 1) / 26)) figure = String.fromCharCode(97 + ((left - 1) % 26)) + figure;
  } else if (n > 0 && /^i$/i.test(type)) {
    figure = "";
    for (const [value, digits] of [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]] as const) {
      for (; n >= value; n -= value) figure += digits;
    }
  }
  return `${type === "A" || type === "I" ? figure.toUpperCase() : figure}.`;
}

type Heading = { level: number; title: string; anchor: string };
// Where new passages go: how deep, under which address, and what the last paragraph was.
type Scope = {
  depth: number;
  under: string;
  // The paragraph just before, which a list that follows it belongs to.
  lead: Passage | null;
  // The last whole paragraph number ("12."), typed or set in bold.
  count: number;
};

export function splitWebPage(bytes: Uint8Array): Passage[] {
  const page = parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  const main = find(page, (el) => el.tagName === "main" || attr(el, "role") === "main");
  if (!main) throw new Error("this page does not mark its main part");
  if (find(main, (el) => attr(el, "id") === "bill-content-target")) {
    throw new Error("this is a bill as parl.ca publishes it: its clauses need a splitter of their own");
  }

  const out: Passage[] = [];
  const taken = new Set<string>();
  // Elements whose words are already in a passage: the title of a box, a paragraph's number.
  const spent = new WeakSet<El>();
  let unit = "";
  // The headings in force. Inside a box only the headings from `floor` up can be closed by a heading.
  const trail: Heading[] = [];
  let floor = 0;
  let boxes = 0;
  let afterPageHeading = false;
  // The last folio paragraph number.
  let lastNumber: string | null = null;

  // A button is a control ("Expand all"), unless it is the bar of a folding section and holds that section's heading.
  const isControl = (el: El) => el.tagName === "button" && !find(el, isHeading);
  const leftOut = (el: El) =>
    NOT_WORDS.has(el.tagName) || isControl(el) || has(el, ...UNSEEN) || attr(el, "hidden") !== undefined || spent.has(el) || frame(el);

  function raw(n: Child): string {
    if (n.nodeName === "#text") return (n as Html.TextNode).value;
    if (!isEl(n) || leftOut(n)) return "";
    if (n.tagName === "br") return " ";
    const inside = n.childNodes.map(raw).join("");
    if (isMark(n)) return ` ${mark(inside)}`;
    // MathML draws the brackets of a fenced group itself.
    if (n.tagName === "mml:mfenced") return `(${inside})`;
    return isInlineTag(n.tagName) ? inside : ` ${inside} `;
  }
  const mark = (figure: string) => (figure.trim().startsWith("[") ? figure.trim() : `[${figure.trim()}]`);
  // The words of some nodes as the browser shows them: runs of spaces and line breaks become one space.
  const words = (nodes: Child[]) => nodes.map(raw).join("").replace(/[ \t\n\f\r]+/g, " ").trim();

  const isInlineTag = (tag: string) => INLINE.has(tag) || tag.startsWith("mml:");
  // Part of a line of text: words, or an inline element with nothing but such parts inside.
  const inLine = (n: Child): boolean => !isEl(n) || leftOut(n) || (isInlineTag(n.tagName) && n.childNodes.every(inLine));

  function add(kind: PassageKind, parts: Partial<Passage> & Pick<Passage, "text">, at: Pick<Scope, "depth" | "under">, name: string, opensPage = false): Passage {
    const anchor = address(taken, at.under, name, kind);
    if (opensPage && !afterPageHeading) unit = anchor;
    afterPageHeading = opensPage;
    const passage: Passage = {
      ord: out.length, unit, anchor, kind, depth: at.depth, label: null, note: null, term: null,
      headingTrail: trail.map((h) => h.title), table: null, notInForce: false, ...parts,
    };
    out.push(passage);
    return passage;
  }

  // The words a list item or a definition opens with (its leading text, or else its first paragraph),
  // and what follows them inside it.
  function opens(el: El): { own: string; rest: Child[] } {
    const kids = el.childNodes.filter((k) => !(isEl(k) && leftOut(k)));
    const cut = kids.findIndex((k) => !inLine(k));
    const lead = cut < 0 ? kids : kids.slice(0, cut);
    const rest = cut < 0 ? [] : kids.slice(cut);
    const first = rest[0];
    if (!words(lead) && first && isEl(first) && first.tagName === "p") return { own: words(first.childNodes), rest: rest.slice(1) };
    return { own: words(lead), rest };
  }

  // Where the passages inside a passage go: one level deeper, addressed under it.
  const within = (p: Passage): Scope => ({ depth: p.depth + 1, under: p.anchor, lead: null, count: 0 });
  // The same place, for a frame with no words of its own to head it.
  const apart = (at: Pick<Scope, "depth" | "under">): Scope => ({ ...at, lead: null, count: 0 });

  // Walks what a box, a list item or a definition holds. Its headings are its own: they end where it ends,
  // and they do not close the headings outside it. `title` is the heading the box itself is headed with.
  function inside(nodes: Child[], scope: Scope, title?: Heading): void {
    const before = { length: trail.length, floor };
    if (title) trail.push(title);
    floor = trail.length;
    boxes++;
    walk(nodes, scope);
    boxes--;
    trail.length = before.length;
    floor = before.floor;
  }

  function heading(el: El, scope: Scope): void {
    const text = words(el.childNodes);
    if (!text) return;
    const level = Number(el.tagName[1]);
    while (trail.length > floor && trail.at(-1)!.level >= level) trail.pop();
    const passage = add("heading", { text }, { depth: scope.depth, under: "" }, slug(text), boxes === 0);
    // The first heading of a page is its title; the source's title already stands above every page of the reader.
    if (level > 1 || boxes > 0) trail.push({ level, title: text, anchor: passage.anchor });
    scope.under = passage.anchor;
    scope.lead = null;
  }

  // The element that opens a run of text, looking through the wrappers around it.
  function opening(run: Child[]): El | null {
    const first = run.find((n) => (isEl(n) ? !leftOut(n) : isWords(n)));
    if (!first || !isEl(first)) return null;
    return isMark(first) || first.tagName === "strong" || first.tagName === "b" ? first : opening(first.childNodes);
  }

  function paragraph(run: Child[], scope: Scope): void {
    let label: string | null = null;
    let text = words(run);
    const first = opening(run);
    const bold = first && !isMark(first) ? words(first.childNodes) : "";
    const folio = FOLIO_NUMBER.exec(bold)?.[0];
    // A footnote mark at the head of a paragraph is that note's own number.
    const number = first && isMark(first) ? words([first]) : PILCROW_NUMBER.test(bold) ? bold : folio && follows(lastNumber, folio) ? folio : undefined;
    const typed = number ? null : TYPED_NUMBER.exec(text);
    if (number && text.startsWith(number) && text.length > number.length) {
      label = number;
      text = text.slice(number.length).trimStart();
      if (number === folio) lastNumber = folio;
      if (PILCROW_NUMBER.test(number)) scope.count = Number(PILCROW_NUMBER.exec(number)![1]);
    } else if (typed && (Number(typed[1]) === 1 || Number(typed[1]) === scope.count + 1)) {
      label = typed[0].trim();
      text = text.slice(typed[0].length);
      scope.count = Number(typed[1]);
    }
    if (!text && !label) return;
    // A label is a short name: the spacing inside it is one plain space.
    label &&= label.replace(/\s+/g, " ");
    scope.lead = add("paragraph", { label, text }, label && scope.depth === 0 ? { depth: 0, under: "" } : scope, label ? slug(label) : "p");
  }

  function list(el: El, scope: Scope): void {
    const at = scope.lead ? { depth: scope.lead.depth + 1, under: scope.lead.anchor } : { depth: scope.depth, under: scope.under };
    let n = Number(attr(el, "start") ?? 1) || 1;
    let last: Passage | null = null;
    for (const k of el.childNodes) {
      if (!isEl(k)) {
        if (isWords(k)) throw new Error(`loose words inside a list: ${JSON.stringify((k as Html.TextNode).value.trim().slice(0, 80))}`);
        continue;
      }
      if (leftOut(k) || k.tagName === "br") continue;
      // A list written straight inside a list, with no item around it, is drawn under the item before it.
      if (isList(k)) {
        list(k, last ? within(last) : apart(at));
        continue;
      }
      // Anything else written between the items is text at the list's own level.
      if (k.tagName !== "li") {
        walk([k], apart(at));
        continue;
      }
      n = Number(attr(k, "value")) || n;
      const label = marker(el, n++);
      const { own, rest } = opens(k);
      // An item with no words of its own only holds what is inside it.
      if (!own && !label) {
        inside(rest, apart(at));
        continue;
      }
      last = add("item", { label, text: own }, at, label ? slug(label) : "");
      inside(rest, within(last));
    }
    scope.lead = null;
  }

  function table(el: El, scope: Scope): void {
    // The rows of this table and not of a table inside one of its cells.
    const rows = (from: El): El[] => elements(from).flatMap((k) => (k.tagName === "tr" ? [k] : k.tagName === "table" ? [] : rows(k)));
    const cells = (tr: El) => elements(tr).filter((k) => k.tagName === "td" || k.tagName === "th");
    const grid = (trs: El[]) =>
      gridOf(trs.map((tr) => cells(tr).map((cell) => ({ text: leftOut(cell) ? "" : words(cell.childNodes), across: Number(attr(cell, "colspan")) || 1, down: Number(attr(cell, "rowspan")) || 1 }))));
    const all = rows(el);
    const caption = elements(el).find((k) => k.tagName === "caption" && !leftOut(k));
    // A table of one cell is a frame drawn around text, with nothing to line up: its text is cut like any other.
    if (all.length === 1 && cells(all[0]).length === 1) {
      if (caption) walk(caption.childNodes, scope);
      return walk(cells(all[0])[0].childNodes, scope);
    }
    const inHead = (tr: El) => (tr.parentNode as El).tagName === "thead";
    // Without a marked head, the rows at the top that hold nothing but header cells are the head.
    let headed = all.filter(inHead).length;
    if (!headed) while (headed < all.length && cells(all[headed]).length > 0 && cells(all[headed]).every((c) => c.tagName === "th")) headed++;
    const data: Table = {
      caption: (caption && words(caption.childNodes)) || null, title: null,
      head: grid(all.slice(0, headed)), body: grid(all.slice(headed)),
    };
    const text = tableText(data);
    if (text.trim()) add("table", { text, table: data }, scope, "");
    scope.lead = null;
  }

  // A list of terms with what each stands for. In a footnote block the terms are the notes' numbers.
  function definitions(el: El, scope: Scope, footnotes: boolean): void {
    let open: Passage | null = null;
    for (const k of elements(el)) {
      if (leftOut(k)) continue;
      if (k.tagName === "div") {
        definitions(k, scope, footnotes);
      } else if (k.tagName === "dt") {
        const term = words(k.childNodes);
        open = footnotes
          ? add("footnote", { label: term, text: "" }, { depth: scope.depth, under: "" }, slug(term))
          : add("definition", { term, text: term }, scope, slug(term));
      } else if (k.tagName === "dd" && !open) {
        // The term is held for screen readers only; what it stands for is plain text of the page.
        walk(k.childNodes, scope);
      } else if (k.tagName === "dd" && open) {
        const { own, rest } = opens(k);
        open.text = [open.text, own].filter(Boolean).join(" ");
        inside(rest, within(open));
      } else {
        throw new Error(`no rule for <${k.tagName}> inside a list of terms`);
      }
    }
    scope.lead = null;
  }

  // The words a box is headed with: the line a folding answer shows when shut, a figure's caption,
  // or the heading the box opens with.
  function titleOf(el: El): El | null {
    if (el.tagName === "details") return elements(el).find((k) => k.tagName === "summary" && !leftOut(k)) ?? null;
    if (el.tagName === "figure") return find(el, (k) => k.tagName === "figcaption" && !leftOut(k));
    for (let at = el; ; ) {
      const first = at.childNodes.find((k) => (isEl(k) ? !leftOut(k) && words([k]) : isWords(k)));
      if (!first || !isEl(first)) return null;
      if (isHeading(first) || has(first, "panel-title")) return first;
      if (!GROUPS.has(first.tagName)) return null;
      at = first;
    }
  }

  function box(el: El, scope: Scope): void {
    scope.lead = null;
    // The notice that a page is archived stays one passage, whatever it is built of.
    if (has(el, "gc-archv")) return void add("note", { text: words(el.childNodes) }, scope, "archived");
    const title = titleOf(el);
    const text = title && words(title.childNodes);
    if (!title || !text) return inside(el.childNodes, apart(scope));
    spent.add(title);
    const head = add("heading", { text }, { depth: scope.depth, under: "" }, slug(text));
    inside(el.childNodes, within(head), { level: 0, title: text, anchor: head.anchor });
  }

  // A list in which every item opens with a link to a place on this same page.
  function linksDownThePage(el: El | undefined): el is El {
    const firstLink = (from: El): boolean => {
      const first = from.childNodes.find((k) => isEl(k) || isWords(k));
      return !!first && isEl(first) && (first.tagName === "a" ? /^#./.test(attr(first, "href") ?? "") : firstLink(first));
    };
    return !!el && isList(el) && elements(el).length > 0 && elements(el).every((li) => li.tagName === "li" && firstLink(li));
  }

  function walk(nodes: Child[], scope: Scope): void {
    let run: Child[] = [];
    let breaks = 0;
    const flush = () => {
      if (run.length) paragraph(run, scope);
      run = [];
    };
    for (const n of nodes) {
      if (!isEl(n)) {
        if (n.nodeName === "#text") run.push(n);
        if (isWords(n)) breaks = 0;
        continue;
      }
      if (leftOut(n)) continue;
      if (inLine(n)) {
        // Two line breaks in a row leave an empty line: that is where a paragraph ends.
        breaks = n.tagName === "br" ? breaks + 1 : 0;
        if (breaks === 2) flush();
        run.push(n);
        continue;
      }
      breaks = 0;
      flush();
      const tag = n.tagName;
      // The page's list of its own headings is an aid for moving about the page, like a menu: left out with its heading.
      const after = isHeading(n) && CONTENTS.test(words(n.childNodes)) ? nodes.slice(nodes.indexOf(n) + 1).find(isEl) : undefined;
      if (linksDownThePage(after)) spent.add(after);
      else if (isHeading(n)) heading(n, scope);
      else if (isList(n)) list(n, scope);
      else if (tag === "table") table(n, scope);
      else if (tag === "dl") definitions(n, scope, has(n.parentNode as El, "wb-fnote"));
      else if (BOX_TAGS.has(tag) || has(n, ...BOX_CLASSES, "gc-archv")) box(n, scope);
      else if (GROUPS.has(tag) || tag === "p" || tag === "button" || isInlineTag(tag)) walk(n.childNodes, scope);
      else throw new Error(`no rule for <${tag}>`);
    }
    flush();
  }

  const top: Scope = { depth: 0, under: "", lead: null, count: 0 };
  // Some sites set the page's title above the main part.
  const title = find(page, (el) => el.tagName === "h1" && !leftOut(el));
  if (title && !find(main, (el) => el.tagName === "h1")) heading(title, top);
  walk(main.childNodes, top);
  // What stands above the first heading is shown with it.
  fillPages(out);
  if (out.length === 0) throw new Error("this page has no words in its main part");
  if (out.some((p) => !p.unit)) throw new Error("this page has no heading to open a page of the reader with");
  return out;
}
