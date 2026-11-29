import Link from "next/link";
import { notFound } from "next/navigation";
import { collectingFor } from "@/app/claims/collecting";
import { ClaimFields } from "@/app/claims/fields";
import { MarkBadges } from "@/app/claims/marks";
import { torontoDay } from "@/app/day";
import { Help } from "@/app/explain/help";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CLAIM_TYPES, RELATIONS, claimsCiting, type Citing, type Relation } from "@/lib/claims";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { readUnit, type Passage } from "@/lib/passages";
import { TOPICS, getSource } from "@/lib/sources";
import { Badges } from "../../../badges";
import { CopyLine, Jump, NotYetInForce, OPENING, pdfHref, pdfPage } from "../reader";
import { Quoting } from "./quoting";

export const dynamic = "force-dynamic";
// The help icon asks a model for an explanation from this page, and the app waits up to a minute for it.
export const maxDuration = 75;
export const generateMetadata = titled("Reader");

// A passage as it is stored: with the id that claims name it by.
type StoredPassage = Passage & { id: string };
// A passage with the passages inside it and the claims that rely on it.
type Node = { p: StoredPassage; inside: Node[]; claims: Citing[] };

function tree(passages: StoredPassage[], citing: Citing[]): Node[] {
  const top: Node[] = [];
  const open: Node[] = [];
  for (const p of passages) {
    const node: Node = { p, inside: [], claims: citing.filter((c) => c.passageId === p.id) };
    open.length = Math.min(open.length, p.depth);
    (open.at(-1)?.inside ?? top).push(node);
    open.push(node);
  }
  return top;
}

// Every passage carries a link to itself: its label, or a pilcrow when it has none.
function Self({ p }: { p: StoredPassage }) {
  return p.label ? (
    <a href={`#${p.anchor}`} className="mr-2 font-semibold">{p.label}</a>
  ) : (
    <a href={`#${p.anchor}`} aria-label="Link to this passage" className="ml-2 text-muted">¶</a>
  );
}

function Rows({ rows, head }: { rows: string[][]; head?: boolean }) {
  const Cell = head ? "th" : "td";
  return rows.map((cells, r) => (
    <tr key={r} className="border-b border-line align-top">
      {/* The tab after a cell is not seen. It keeps the words of two cells apart when they are selected together. */}
      {cells.map((cell, c) => <Cell key={c} className="px-2 py-1 text-left font-[inherit]">{cell}{"\t"}</Cell>)}
    </tr>
  ));
}

// The passage's own words. They are marked in full when the passage is the one named in the address.
// The words that are the passage's stored text carry data-passage: those are the words that can be quoted as
// evidence (see quoting.tsx). A label, a marginal note and the reader's own remarks do not.
function Own({ p }: { p: StoredPassage }) {
  const own = "rounded-sm py-1 [:target>&]:bg-mark";

  if (p.kind === "heading" || (p.kind === "section" && p.depth === 0)) {
    const Tag = p.kind === "section" ? "h2" : "h3";
    return (
      <div className={own}>
        {/* A section is explained with everything inside it; its icon follows the last word of its name. A
            heading states nothing, and has no icon. */}
        <div>
          <Tag className={p.kind === "section" ? "inline text-2xl" : p.headingTrail.length === 0 ? "text-xl font-semibold" : "text-lg font-semibold"}>
            <a href={`#${p.anchor}`}>
              {p.label && <span className="font-bold">{p.label} </span>}
              {p.kind === "section" ? p.note : <span data-passage={p.id}>{p.text}</span>}
            </a>
          </Tag>
          {p.kind === "section" && <Help kind="PASSAGE" id={p.id} />}
        </div>
        {p.kind === "heading" && p.note && <p className="text-sm text-muted">{p.note}</p>}
        {p.kind === "section" && p.text && <p data-passage={p.id} className="mt-2">{p.text}</p>}
      </div>
    );
  }
  if (p.table) {
    return (
      <div className={`${own} overflow-x-auto`}>
        {p.note && <p className="font-sans text-sm text-muted">{p.note}</p>}
        <table className="w-full border-t border-line text-base">
          {(p.table.caption || p.table.title) && (
            <caption className="py-1 text-left font-semibold">
              {p.table.caption && <span data-passage={p.id}>{p.table.caption}</span>}
              {p.table.caption && p.table.title && " · "}
              {p.table.title && <span data-passage={p.id}>{p.table.title}</span>}
            </caption>
          )}
          <thead data-passage={p.id} className="font-semibold"><Rows rows={p.table.head} head /></thead>
          <tbody data-passage={p.id}><Rows rows={p.table.body} /></tbody>
        </table>
        <Self p={p} />
        <Help kind="PASSAGE" id={p.id} />
      </div>
    );
  }
  if (p.kind === "history") {
    return (
      <div className={`${own} mt-4 font-sans text-xs text-muted`}>
        <p className="font-semibold">Amendment history <Self p={p} /></p>
        <p data-passage={p.id} className="whitespace-pre-line">{p.text}</p>
      </div>
    );
  }
  // A definition opens with the term it defines; the term is set in bold, as the official text sets it.
  const term = p.term && p.text.startsWith(p.term) ? p.term : "";
  // Closing words carry on the passage they sit in, so they are set level with its words, not with what is inside it.
  const level = p.kind === "continued" ? "-ml-3 sm:-ml-6" : p.kind === "definition" ? "mt-2" : "";
  // Text that holds line breaks is shown with them: the figures of a chart, a table whose columns a PDF does not give.
  const set = p.kind === "formula" ? "text-center text-lg" : p.kind === "footnote" || p.kind === "note" ? "whitespace-pre-line font-sans text-sm" : p.text.includes("\n") ? "whitespace-pre-wrap font-sans text-base" : "";
  return (
    <div className={`${own} ${level}`}>
      {p.note && <p className="font-sans text-sm font-semibold text-muted">{p.note}</p>}
      <p className={set}>
        {p.label && <Self p={p} />}
        {/* An item of a list with no numbers gets the dot the source prints beside it. */}
        {p.kind === "item" && !p.label && <span aria-hidden="true" className="mr-2 text-muted">•</span>}
        <span data-passage={p.id}>
          {term && <strong>{term}</strong>}
          {p.text.slice(term.length)}
        </span>
        {!p.label && <Self p={p} />}
        <Help kind="PASSAGE" id={p.id} />
      </p>
    </div>
  );
}

// What a passage does for a claim that quotes it, as the reader words it beside the passage.
const DOES: Record<Relation, string> = { SUPPORTS: "Supports", QUALIFIES: "Qualifies", CONTRADICTS: "Contradicts", HISTORICAL_CONTEXT: "Gives the history of" };

// The claims that rely on a passage, set right under its words.
function Relying({ claims }: { claims: Citing[] }) {
  if (claims.length === 0) return null;
  return (
    <ul aria-label="Claims that rely on this passage" className="mb-2 mt-1 space-y-1 border-l-2 border-accent pl-3 font-sans text-sm">
      {claims.map((c) => (
        <li key={`${c.id} ${c.relation}`}>
          <span className="text-muted">{DOES[c.relation]} claim {c.id}: </span>
          <Link href={`/claims/${c.id}`} className="underline underline-offset-4">{c.statement}</Link>{" "}
          <span className="inline-flex flex-wrap gap-1 align-middle"><MarkBadges claim={c} /></span>
        </li>
      ))}
    </ul>
  );
}

// One passage and everything inside it. The passage named after # in the address is marked by the browser
// (:target) together with what is inside it, so a link to a passage needs no script.
// A provision the source prints as not yet in force is set on grey, as the source sets it, and says so in words.
// `said` is true when the passage above it or just before it already says so.
function Block({ node, said }: { node: Node; said: boolean }) {
  const { p } = node;
  const gap = p.depth > 0 ? "" : p.kind === "heading" ? "mt-8" : "mt-6";
  return (
    <div id={p.anchor} className={`-mx-2 scroll-mt-4 rounded-sm px-2 target:bg-mark/40 target:shadow-[inset_3px_0_0_var(--accent)] ${gap} ${p.notInForce ? "bg-surface" : ""}`}>
      {p.notInForce && !said && <p className="pt-1"><NotYetInForce /></p>}
      <Own p={p} />
      <Relying claims={node.claims} />
      {node.inside.length > 0 && <div className="pl-3 sm:pl-6"><Blocks nodes={node.inside} said={p.notInForce} /></div>}
    </div>
  );
}

function Blocks({ nodes, said = false }: { nodes: Node[]; said?: boolean }) {
  return nodes.map((node, i) => <Block key={node.p.anchor} node={node} said={said || (nodes[i - 1]?.p.notInForce ?? false)} />);
}

// A page of a law is named by its section number, which is shown; a page of a PDF by its page number;
// a page of a web page is named after its heading, which is often too long for a button.
function Neighbours({ sourceId, isPdf, previous, next }: { sourceId: string; isPdf: boolean; previous: string | null; next: string | null }) {
  const pageName = (unit: string, fallback: string) => (pdfPage(isPdf, unit) ? `Page ${pdfPage(isPdf, unit)}` : unit.length <= 20 ? unit : fallback);
  const link = "rounded-md border border-line px-3 py-1.5 text-sm hover:bg-surface";
  return (
    <nav aria-label="Pages of this document" className="flex flex-wrap items-center justify-between gap-3">
      {previous ? <Link href={`/sources/${sourceId}/read/${previous}`} className={link}>← {pageName(previous, "Previous")}</Link> : <span />}
      <Link href={`/sources/${sourceId}/read`} className="text-sm underline underline-offset-4">Contents</Link>
      {next ? <Link href={`/sources/${sourceId}/read/${next}`} className={link}>{pageName(next, "Next")} →</Link> : <span />}
    </nav>
  );
}

export default async function UnitPage({ params }: { params: Promise<{ id: string; unit: string }> }) {
  await ownerOrLogin();
  const { id, unit } = await params;
  const [source, page, collecting] = await Promise.all([getSource(db(), id), readUnit(db(), id, unit), collectingFor()]);
  if (!source || !page) notFound();
  const copy = source.versions[0];
  const pdf = pdfPage(copy.isPdf, unit);
  const citing = await claimsCiting(db(), page.passages.map((p) => p.id));

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-xl"><Link href={`/sources/${id}/read`} className="underline-offset-4 hover:underline">{source.title}</Link></h1>
        <p className="mt-2 flex flex-wrap gap-2 empty:hidden"><Badges source={source} /></p>
        {/* The headings this page sits under; the ones that open the page itself are shown in the text below. */}
        <p className="mt-2 text-sm text-muted empty:hidden">{page.passages[0].headingTrail.join(" › ")}</p>

        <div className="mt-6"><Jump sourceId={id} /></div>
        <div className="mt-6"><Neighbours sourceId={id} isPdf={copy.isPdf} previous={page.previous} next={page.next} /></div>

        <article className="mt-2 font-semibold text-[1.0625rem] leading-relaxed">
          {OPENING[unit] && <h2 className="mt-6 text-2xl">{OPENING[unit]}</h2>}
          {pdf && (
            <p className="mt-6 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 font-sans text-sm text-muted">
              <span>Page {pdf} of the PDF, as a program reads it</span>
              <a href={pdfHref(id, copy.sha256, pdf)} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">Open the PDF at page {pdf}</a>
            </p>
          )}
          <Blocks nodes={tree(page.passages, citing)} />
        </article>
        {/* A claim made from this page is valid as of the day its text was saved, unless the advisor says otherwise. */}
        <Quoting collecting={collecting} relations={Object.entries(RELATIONS)}>
          <ClaimFields types={Object.entries(CLAIM_TYPES)} topics={Object.entries(TOPICS)} chosen={source.topics} asOf={torontoDay(page.retrievedAt)} />
        </Quoting>

        <div className="mt-10 border-t border-line pt-6"><Neighbours sourceId={id} isPdf={copy.isPdf} previous={page.previous} next={page.next} /></div>
        <div className="mt-6"><CopyLine retrievedAt={page.retrievedAt} url={source.url} /></div>
      </Work>
    </>
  );
}
