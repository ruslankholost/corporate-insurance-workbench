import Link from "next/link";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { AUTHORITY_LEVELS, STATUSES, TOPICS, listSources, publisherGroups, type SourceFilter } from "@/lib/sources";
import { Badges } from "./badges";
import { FilterSelect, first } from "./filter-select";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Sources");

const counts = (tally: Record<string, number | undefined>, labels: Record<string, string>) =>
  Object.entries(tally).map(([k, n]) => `${labels[k]} ${n}`).join(" · ");

export default async function Sources({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const q = await searchParams;
  const filter: SourceFilter = { group: first(q.group), authority: first(q.authority), status: first(q.status), topic: first(q.topic) };
  const [list, groups] = await Promise.all([listSources(db(), filter), publisherGroups(db())]);
  const filtered = Object.values(filter).some(Boolean);
  const shown = list.sources.length;

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-semibold text-3xl">Sources</h1>
          <Link href="/sources/add" className="rounded-md border border-line px-3 py-1.5 text-sm hover:bg-surface">Add a source</Link>
        </div>

        {/* The key resets the selects when the filters change by a link instead of the form. */}
        <form method="get" key={JSON.stringify(filter)} className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <FilterSelect name="group" label="Publisher" value={filter.group} options={groups.map((g) => [g, g])} />
          <FilterSelect name="authority" label="Authority level" value={filter.authority} options={Object.entries(AUTHORITY_LEVELS)} />
          <FilterSelect name="status" label="Status" value={filter.status} options={Object.entries(STATUSES)} />
          <FilterSelect name="topic" label="Topic" value={filter.topic} options={Object.entries(TOPICS)} />
          <div className="col-span-full flex items-center gap-4">
            <button type="submit" className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">Apply filters</button>
            {filtered && <Link href="/sources" className="text-sm underline underline-offset-4">Clear</Link>}
          </div>
        </form>

        <section aria-label="Counts" className="mt-6 space-y-1 text-sm">
          <p className="font-medium">{shown === 1 ? "1 source" : `${shown} sources`}{filtered ? " with these filters" : ""}</p>
          {shown > 0 && (
            <>
              <p><span className="text-muted">By authority level: </span>{counts(list.byAuthority, AUTHORITY_LEVELS)}</p>
              <p><span className="text-muted">By status: </span>{counts(list.byStatus, STATUSES)}</p>
            </>
          )}
        </section>

        <ul className="mt-4 border-t border-line">
          {list.sources.map((s) => (
            <li key={s.id} className="border-b border-line py-3">
              <Link href={`/sources/${s.id}`} className="font-medium underline-offset-4 hover:underline">{s.title}</Link>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <span>{s.publisherGroup} · {AUTHORITY_LEVELS[s.authorityLevel]}</span>
                <Badges source={s} />
              </p>
            </li>
          ))}
        </ul>
      </Work>
    </>
  );
}
