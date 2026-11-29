import Link from "next/link";
import { notFound } from "next/navigation";
import { MarkBadges } from "@/app/claims/marks";
import { dayAt } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { claimsCiting, type Citing } from "@/lib/claims";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import type { Stored } from "@/lib/passages";
import { getSource } from "@/lib/sources";
import { tableText } from "@/lib/splitting";
import { changesBetween } from "@/lib/versions";
import { first } from "../../filter-select";
import { NotYetInForce, passageHref } from "../read/reader";

export const dynamic = "force-dynamic";
// A long Act is read whole, twice, to be compared.
export const maxDuration = 120;
export const generateMetadata = titled("What changed");

// How many changes one page shows.
const SHOWN = 300;

const wordsOf = (p: Stored) => (p.table ? tableText(p.table) : p.text);

// Two texts as what they open with alike, what differs in each, and what they close with alike, by whole words.
function apart(was: string, now: string): [string, string, string, string] {
  const [a, b] = [was.split(/(\s+)/), now.split(/(\s+)/)];
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  return [a.slice(0, head).join(""), a.slice(head, a.length - tail).join(""), b.slice(head, b.length - tail).join(""), a.slice(a.length - tail).join("")];
}

// Where a passage stands: its number when it has one, under the nearest heading.
const placeOf = (p: Stored) => [p.headingTrail.at(-1), p.place || p.label].filter(Boolean).join(" · ");

const text = "mt-1 whitespace-pre-wrap font-semibold text-[1.0625rem] leading-relaxed";
const side = "text-xs font-semibold uppercase tracking-wide text-muted";

function Change({ sourceId, was, now, citing }: { sourceId: string; was: Stored | null; now: Stored | null; citing: Citing[] }) {
  const [head, old, fresh, tail] = was && now ? apart(wordsOf(was), wordsOf(now)) : ["", "", "", ""];
  const sameWords = was && now && wordsOf(was) === wordsOf(now);
  // The passage the line is about: as it reads now, or, when it is gone, as it read.
  const p = (now ?? was)!;
  return (
    <li id={`p-${(was ?? now)!.id}`} className="scroll-mt-4 border-l-2 border-transparent py-5 target:border-accent target:pl-3">
      <p className="text-sm">
        <span className="font-semibold">{!was ? "New" : !now ? "Gone" : sameWords ? "Same words, changed setting" : "Changed"}</span>
        {placeOf(p) && <span className="text-muted"> · {placeOf(p)}</span>}
        {p.notInForce && <> <NotYetInForce /></>}
      </p>
      {sameWords ? (
        <>
          <p className={text}>{wordsOf(now)}</p>
          <p className="mt-1 text-sm text-muted">
            {was.notInForce && !now.notInForce ? "It was marked as not yet in force, and no longer is."
              : !was.notInForce && now.notInForce ? "It is now marked as not yet in force."
              : was.label !== now.label ? `Its number was ${was.label ?? "none"} and is now ${now.label ?? "none"}.`
              : "Its own words are the same. The words it stands under, or the note beside it, changed."}
          </p>
        </>
      ) : (
        <>
          {was && (
            <div className="mt-2">
              <p className={side}>Was</p>
              <p className={text}>{now ? <>{head}<del className="text-danger">{old}</del>{tail}</> : wordsOf(was)}</p>
            </div>
          )}
          {now && (
            <div className="mt-2">
              <p className={side}>Now</p>
              <p className={text}>{was ? <>{head}<ins className="rounded-sm bg-mark text-ink no-underline">{fresh}</ins>{tail}</> : wordsOf(now)}</p>
              {/* A plain link, so the browser itself goes to the passage in the reader and marks it. */}
              <a href={passageHref(sourceId, now.unit, now.anchor)} className="mt-1 inline-block text-sm underline underline-offset-4">Open it in the reader</a>
            </div>
          )}
        </>
      )}
      {citing.length > 0 && (
        <ul className="mt-3 space-y-2 border-t border-line pt-2 text-sm">
          {citing.map((c) => (
            <li key={c.id}>
              <span className="text-muted">Quoted by </span>
              <Link href={`/reading?claim=${c.id}`} className="underline underline-offset-4">claim {c.id}</Link>
              <span>: {c.statement} </span>
              <MarkBadges claim={c} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

// Two saved copies of a source set side by side, passage by passage: what changed, what is new, what is gone.
export default async function Changes({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const { id } = await params;
  const asked = await searchParams;
  const source = await getSource(db(), id);
  if (!source) notFound();
  const view = await changesBetween(db(), id, first(asked.to), first(asked.from));
  const shown = view?.changes.slice(0, SHOWN) ?? [];
  const citing = await claimsCiting(db(), shown.flatMap((c) => (c.was ? [c.was.id] : [])));
  const copies = source.versions.filter((v) => v.passages > 0);
  const count = (which: (c: NonNullable<typeof view>["changes"][number]) => boolean) => view!.changes.filter(which).length.toLocaleString("en-CA");

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href={`/sources/${id}`} className="underline underline-offset-4">About this source</Link></p>
        <h1 className="mt-3 font-semibold text-3xl">What changed in {source.title}</h1>
        {!view ? (
          <p className="mt-6">
            {copies.length < 2 ? "This source has one saved copy that can be read, so there is nothing to compare it with." : "These are not two copies of this source, an older and a newer one."}
          </p>
        ) : (
          <>
            <p className="mt-3">The copy saved on {dayAt(view.from.retrievedAt)} beside the copy saved on {dayAt(view.to.retrievedAt)}.</p>
            <p className="mt-1 text-sm text-muted">
              {count((c) => c.was !== null && c.now !== null)} changed · {count((c) => c.was === null)} new · {count((c) => c.now === null)} gone · {view.same.toLocaleString("en-CA")} the same.
              A passage counts as changed when its own words, its number or its standing changed, or the words it stands under did.
            </p>
            {copies.length > 2 && (
              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {copies.slice(0, -1).map((v, i) => (
                  <Link key={v.id} href={`/sources/${id}/changes?to=${v.id}`} className={v.id === view.to.id && copies[i + 1].id === view.from.id ? "font-semibold" : "underline underline-offset-4"}>
                    {dayAt(copies[i + 1].retrievedAt)} → {dayAt(v.retrievedAt)}
                  </Link>
                ))}
              </p>
            )}
            {view.changes.length === 0 && <p className="mt-6">The two copies read the same, passage for passage.</p>}
            <ol className="mt-4 divide-y divide-line border-y border-line empty:hidden">
              {shown.map((c) => <Change key={(c.was ?? c.now)!.id} sourceId={id} was={c.was} now={c.now} citing={c.was ? citing.filter((x) => x.passageId === c.was!.id) : []} />)}
            </ol>
            {view.changes.length > SHOWN && <p className="mt-3 text-sm text-muted">These are the first {SHOWN} of {view.changes.length.toLocaleString("en-CA")} changes.</p>}
          </>
        )}
      </Work>
    </>
  );
}
