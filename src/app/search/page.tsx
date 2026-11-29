import Link from "next/link";
import { redirect } from "next/navigation";
import { dayAt, dayOf } from "@/app/day";
import { Help } from "@/app/explain/help";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { conceptName, conceptsNamed } from "@/lib/concepts";
import { db } from "@/lib/db";
import { gateway } from "@/lib/gateway";
import { ownerOrLogin } from "@/lib/owner";
import { JURISDICTIONS, PAGE_SIZE, STANDINGS, search, type Found, type Hit, type Provision } from "@/lib/search";
import { AUTHORITY_LEVELS } from "@/lib/sources";
import { Badges } from "../sources/badges";
import { first } from "../sources/filter-select";
import { NotYetInForce, passageHref, pinpoint } from "../sources/[id]/read/reader";
import { SearchBox } from "./box";

export const dynamic = "force-dynamic";
// The help icon asks a model for an explanation from this page, and the app waits up to a minute for it.
export const maxDuration = 75;
export const generateMetadata = titled("Search");

type Query = Record<string, string | string[] | undefined>;

const count = (n: number, one: string) => `${n.toLocaleString("en-CA")} ${n === 1 ? one : `${one}s`}`;

const field = "w-full rounded-md border border-line bg-surface px-2 py-2 text-base text-ink";

// The source, the place and the standing of a found passage; the link opens the passage in the reader.
// `byMeaning`: the passage does not hold every word typed and was found by what it means.
function Pinpoint({ found, byMeaning }: { found: Found; byMeaning?: boolean }) {
  const place = pinpoint(found);
  return (
    <>
      {/* A plain link, so the browser itself goes to the passage and marks it. */}
      <a href={passageHref(found.sourceId, found.unit, found.anchor)} className="font-medium underline-offset-4 hover:underline">
        {found.title}
        {place && <span className="font-semibold"> · {place}</span>}
      </a>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        <span>{AUTHORITY_LEVELS[found.authorityLevel]} · {found.jurisdiction.map((j) => JURISDICTIONS[j as keyof typeof JURISDICTIONS] ?? j).join(" and ")}</span>
        {found.standing === "NOT_IN_FORCE" && <NotYetInForce />}
        <Badges source={found} />
        {byMeaning && <span className="rounded-sm border border-line px-1.5 text-xs">Found by meaning</span>}
        <Help kind="PASSAGE" id={found.passageId} />
      </p>
      {!found.newest && <p className="mt-1 text-sm text-muted">From the copy saved on {dayAt(found.savedAt)}. This source has a newer copy, and the reader opens that one.</p>}
    </>
  );
}

function ProvisionLine({ found }: { found: Provision }) {
  return (
    <li className="border-b border-line py-3">
      <Pinpoint found={found} />
      <p className="mt-1 font-semibold">
        {found.note && <span className="font-semibold">{found.note}{found.opening && ". "}</span>}
        {found.opening}{found.opening.length >= 200 && "…"}
      </p>
    </li>
  );
}

function HitLine({ hit }: { hit: Hit }) {
  const trail = hit.headingTrail.slice(-2).join(" › ");
  return (
    <li className="border-b border-line py-3">
      <Pinpoint found={hit} byMeaning={hit.byMeaning} />
      {trail && <p className="mt-1 text-sm text-muted">{trail}</p>}
      <p className="mt-1 font-semibold">
        {hit.note && <span className="font-semibold">{hit.note}{hit.snippet.length > 0 && ". "}</span>}
        {hit.clipped && "… "}
        {hit.snippet.map((s, i) => (s.marked ? <mark key={i} className="rounded-sm bg-mark px-0.5 text-ink">{s.text}</mark> : s.text))}
        {hit.clipped && " …"}
      </p>
    </li>
  );
}

export default async function Search({ searchParams }: { searchParams: Promise<Query> }) {
  await ownerOrLogin();
  const q = await searchParams;
  const typed = first(q.q)?.trim();
  const filter = {
    jurisdiction: first(q.jurisdiction),
    authority: first(q.authority),
    standings: [q.status ?? []].flat(),
    asOf: first(q.asof),
    page: Number(first(q.page)) || 1,
  };
  const found = await search(db(), typed ?? "", filter, gateway(db()));
  const concepts = typed ? await conceptsNamed(db(), typed) : [];
  // A number that one provision carries opens that provision, unless the status filter is holding another back
  // or the provision comes from a copy the reader does not show.
  const [only] = found.provisions;
  if (found.provisions.length === 1 && found.provisionsHidden === 0 && only.newest && found.page === 1) redirect(passageHref(only.sourceId, only.unit, only.anchor));

  // The address of this search with something changed; a new search starts on its first page.
  const address = (change: { page?: number; standings?: string[] }) => {
    const to = new URLSearchParams();
    if (typed) to.set("q", typed);
    if (filter.jurisdiction) to.set("jurisdiction", filter.jurisdiction);
    if (filter.authority) to.set("authority", filter.authority);
    if (filter.asOf) to.set("asof", found.asOf);
    for (const s of change.standings ?? filter.standings) to.append("status", s);
    if (change.page && change.page > 1) to.set("page", String(change.page));
    return `/search?${to}`;
  };
  const pages = Math.ceil(found.total / PAGE_SIZE);
  const leftOut = Object.keys(STANDINGS).filter((s) => !found.standings.includes(s));
  const everyStatus = <Link href={address({ standings: Object.keys(STANDINGS) })} className="underline underline-offset-4">Show every status</Link>;

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="font-semibold text-3xl">Search</h1>

        {/* The key resets the fields when the search changes by a link instead of the form. */}
        <form method="get" key={JSON.stringify([typed, filter])} className="mt-6 space-y-4">
          <SearchBox typed={typed} autoFocus={!typed} />
          <p className="text-sm text-muted">
            Type the words of a provision, or say in your own words what you are looking for. A number such as 89(1) or s. 148 opens that provision; name the law to pick one (ITA 148). Put words in quotes to find exactly them, side by side.
          </p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <label className="flex min-w-0 flex-col gap-1 text-sm">
              <span className="text-muted">Jurisdiction</span>
              <select name="jurisdiction" defaultValue={filter.jurisdiction ?? ""} className={field}>
                <option value="">All</option>
                {Object.entries(JURISDICTIONS).map(([v, text]) => <option key={v} value={v}>{text}</option>)}
              </select>
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-sm">
              <span className="text-muted">Authority level</span>
              <select name="authority" defaultValue={filter.authority ?? ""} className={field}>
                <option value="">All</option>
                {Object.entries(AUTHORITY_LEVELS).map(([v, text]) => <option key={v} value={v}>{text}</option>)}
              </select>
            </label>
            <label className="col-span-2 flex min-w-0 flex-col gap-1 text-sm sm:col-span-1">
              <span className="text-muted">Law as of</span>
              <input type="date" name="asof" defaultValue={found.asOf} className={field} />
            </label>
          </div>
          <fieldset className="text-sm">
            <legend className="text-muted">Status</legend>
            <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
              {Object.entries(STANDINGS).map(([v, text]) => (
                <label key={v} className="flex items-center gap-1.5">
                  <input type="checkbox" name="status" value={v} defaultChecked={found.standings.includes(v)} className="size-4 accent-accent" />
                  {text}
                </label>
              ))}
            </div>
          </fieldset>
        </form>

        {typed && (
          <>
            {concepts.length > 0 && (
              <section aria-label="Concepts" className="mt-8">
                <h2 className="font-semibold text-xl">{concepts.length === 1 ? "Concept" : "Concepts"}</h2>
                <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                  {concepts.map((c) => <li key={c.id}><Link href={`/concepts/${c.id}`} className="underline underline-offset-4">{conceptName(c)}</Link></li>)}
                </ul>
              </section>
            )}
            {found.cited && (
              <section aria-label="Provisions" className="mt-8">
                <h2 className="font-semibold text-xl">Provisions numbered {found.cited}</h2>
                {found.provisionsHidden > 0 && <p className="mt-2 text-sm">{count(found.provisionsHidden, "more provision")} with this number in material left out by the status filter. {everyStatus}</p>}
                {found.provisions.length > 0 && (
                  <ul className="mt-3 border-t border-line">
                    {found.provisions.map((p) => <ProvisionLine key={`${p.sourceId} ${p.anchor}`} found={p} />)}
                  </ul>
                )}
              </section>
            )}

            <section aria-label="Passages" className="mt-8">
              <h2 className="font-semibold text-xl">
                {count(found.total, "passage")} {found.cited ? (found.total === 1 ? `mentions ${found.cited}` : `mention ${found.cited}`) : `for “${found.asked}”`}
              </h2>
              <p className="mt-1 text-sm text-muted">
                Each source is read in its newest copy saved on or before {dayOf(found.asOf)}.
                {found.firstSaved && found.asOf < found.firstSaved && ` The library saved its first copy on ${dayOf(found.firstSaved)}, so it has nothing to show for an earlier day.`}
              </p>
              {found.meaning === "used" && found.total > 0 && (
                <p className="mt-1 text-sm text-muted">These are the passages that hold the words typed and the {found.total === 1 ? "one" : "ones"} closest to them in meaning.</p>
              )}
              {found.meaning === "unavailable" && (
                <p className="mt-1 text-sm">The search by meaning did not answer this time, so these are only the passages that hold the words typed.</p>
              )}
              {found.reranked && <p className="mt-1 text-sm text-muted">A model (Claude Sonnet) read this page. What it found to bear on the search comes first: the law, then guidance, then industry and carrier material.</p>}
              {found.nothingBears && <p className="mt-1 text-sm">A model (Claude Sonnet) read this page and found nothing that bears on the search. These are only the passages that lie closest to it.</p>}
              {found.hidden > 0 && (
                <p className="mt-2 text-sm">
                  {count(found.hidden, "more passage")} in material left out by the status filter ({leftOut.map((s) => STANDINGS[s as keyof typeof STANDINGS].toLowerCase()).join(", ")}). {everyStatus}
                </p>
              )}
              {found.hits.length > 0 && (
                <ol start={(found.page - 1) * PAGE_SIZE + 1} className="mt-3 border-t border-line">
                  {found.hits.map((h) => <HitLine key={`${h.sourceId} ${h.anchor}`} hit={h} />)}
                </ol>
              )}
              {pages > 1 && (
                <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-4 text-sm">
                  {found.page > 1 ? <Link href={address({ page: found.page - 1 })} className="underline underline-offset-4">← Previous</Link> : <span />}
                  <span className="text-muted">Page {found.page} of {pages}</span>
                  {found.page < pages ? <Link href={address({ page: found.page + 1 })} className="underline underline-offset-4">Next →</Link> : <span />}
                </nav>
              )}
            </section>
          </>
        )}
      </Work>
    </>
  );
}
