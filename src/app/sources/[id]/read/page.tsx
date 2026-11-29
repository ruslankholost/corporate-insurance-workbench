import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { findPassage, tableOfContents, type TocEntry } from "@/lib/passages";
import { getSource } from "@/lib/sources";
import { Badges } from "../../badges";
import { CopyLine, Jump, NotYetInForce, OPENING, passageHref, pdfPage } from "./reader";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Contents");

const clip = (text: string) => (text.length > 90 ? `${text.slice(0, 90).trimEnd()}…` : text);

function Line({ sourceId, isPdf, entry }: { sourceId: string; isPdf: boolean; entry: TocEntry }) {
  const page = pdfPage(isPdf, entry.unit);
  // Opening words go by the reader's name for them, by their own headnote ("Preamble"), or by how they begin.
  // A page of a PDF that no heading stands on goes by its number.
  const title = entry.kind === "heading" ? entry.text : entry.kind === "section" ? entry.note ?? clip(entry.text) : page ? `Page ${page}` : OPENING[entry.unit] ?? entry.note ?? (clip(entry.text) || entry.unit);
  return (
    <li style={{ paddingLeft: `${entry.level * 0.75}rem` }} className={entry.kind === "heading" ? "pt-2 font-medium" : ""}>
      {/* A plain link, so the browser itself goes to the passage and marks it. */}
      <a href={passageHref(sourceId, entry.unit, entry.anchor)} className="block py-1 underline-offset-4 hover:underline">
        {entry.label && <span className="font-semibold">{entry.label} </span>}
        {title}
        {page && entry.kind === "heading" && <span className="font-sans text-sm font-normal text-muted"> · p. {page}</span>}
        {entry.notInForce && <> <NotYetInForce /></>}
      </a>
    </li>
  );
}

export default async function Contents({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const { id } = await params;
  const typed = [(await searchParams).go].flat()[0]?.trim();
  if (typed) {
    const found = await findPassage(db(), id, typed);
    if (found) redirect(passageHref(id, found.unit, found.anchor));
  }
  const [source, contents] = await Promise.all([getSource(db(), id), tableOfContents(db(), id)]);
  if (!source) notFound();

  // A PDF is listed by its headings, each with its page; a page no heading stands on is listed by its number.
  const isPdf = source.versions[0]?.isPdf ?? false;
  const refusal = source.versions[0]?.refusal;
  const headed = new Set(contents?.entries.filter((e) => e.kind === "heading").map((e) => e.unit));
  const entries = (contents?.entries ?? []).filter((e) => e.kind === "heading" || !pdfPage(isPdf, e.unit) || !headed.has(e.unit));
  // Lines are grouped under the headings of the top level (the Parts of an Act).
  const groups: { head?: TocEntry; lines: TocEntry[] }[] = [];
  for (const entry of entries) {
    if (entry.kind === "heading" && entry.level === 0) groups.push({ head: entry, lines: [] });
    else if (groups.length === 0) groups.push({ lines: [entry] });
    else groups.at(-1)!.lines.push(entry);
  }
  // A short document is shown open; a long one opens Part by Part.
  const open = entries.length <= 60;

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href={`/sources/${id}`} className="underline underline-offset-4">About this source</Link></p>
        <h1 className="mt-3 font-semibold text-3xl">{source.title}</h1>
        <p className="mt-3 flex flex-wrap gap-2 empty:hidden"><Badges source={source} /></p>

        {!contents ? (
          <p className="mt-6">
            {refusal ? `This source could not be cut into passages, so it cannot be read here: ${refusal}.` : "This source has not been cut into passages yet, so it cannot be read here."}{" "}
            <a href={source.url} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">Open the official address</a>
          </p>
        ) : (
          <>
            <div className="mt-3"><CopyLine retrievedAt={contents.retrievedAt} url={source.url} /></div>
            <div className="mt-6"><Jump sourceId={id} typed={typed} /></div>
            {typed && (
              <p role="alert" className="mt-3 text-danger">
                Nothing in this document matches “{typed}”. Type a section or paragraph number, for example 89, 125(5.1) or 1.60, or a page of a PDF, for example p. 12.
              </p>
            )}

            <h2 className="mt-10 font-semibold text-xl">Contents</h2>
            <div className="mt-3 border-t border-line">
              {groups.map((group, i) =>
                group.head && group.lines.length > 0 ? (
                  <details key={i} open={open} className="border-b border-line">
                    <summary className="cursor-pointer py-3 font-medium">
                      {group.head.label && <span className="font-semibold">{group.head.label} </span>}
                      {group.head.text}
                      {group.head.notInForce && <> <NotYetInForce /></>}
                    </summary>
                    {/* The heading that names the group is a line of its own when nothing else leads to its page (a heading at the foot of a PDF page). */}
                    <ul className="pb-3">
                      {[...(group.lines.some((entry) => entry.unit === group.head!.unit) ? [] : [group.head]), ...group.lines].map((entry) => <Line key={entry.anchor} sourceId={id} isPdf={isPdf} entry={entry} />)}
                    </ul>
                  </details>
                ) : (
                  <ul key={i} className="border-b border-line py-2">
                    {[...(group.head ? [group.head] : []), ...group.lines].map((entry) => <Line key={entry.anchor} sourceId={id} isPdf={isPdf} entry={entry} />)}
                  </ul>
                ),
              )}
            </div>
          </>
        )}
      </Work>
    </>
  );
}
