import Link from "next/link";
import { dayOf } from "@/app/day";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { CLAIMS_PER_PAGE, CLAIM_TYPES, MARK_FILTERS, listClaims, type ClaimFilter } from "@/lib/claims";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { TOPICS } from "@/lib/sources";
import { FilterSelect, first } from "../sources/filter-select";
import { MarkBadges } from "./marks";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Claims");

export default async function Claims({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const q = await searchParams;
  const filter: ClaimFilter = { type: first(q.type), mark: first(q.mark), topic: first(q.topic) };
  const page = Math.max(1, Math.floor(Number(first(q.page))) || 1);
  const { claims, counts } = await listClaims(db(), filter, page);
  const filtered = Object.values(filter).some(Boolean);
  const pages = Math.ceil(counts.total / CLAIMS_PER_PAGE);
  // The address of another page of the same list.
  const pageHref = (n: number) => `/claims?${new URLSearchParams({ ...Object.fromEntries(Object.entries(filter).filter(([, v]) => v)), page: String(n) })}`;

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-semibold text-3xl">Claims</h1>
          <nav aria-label="Claims" className="flex flex-wrap items-center gap-3 text-sm">
            <Link href="/reading" className="underline underline-offset-4">Reading queue</Link>
            <Link href="/review" className="underline underline-offset-4">Review queue</Link>
            <Link href="/claims/draft" className="underline underline-offset-4">Draft claims</Link>
            <Link href="/claims/new" className="rounded-md border border-line px-3 py-1.5 hover:bg-surface">New claim</Link>
          </nav>
        </div>
        <p className="mt-2 text-sm text-muted">
          Statements about law, tax, regulation and products, each with the words it rests on. To make one from a source, open a passage in the reader and select the words to quote.
        </p>

        {/* The key resets the selects when the filters change by a link instead of the form. */}
        <form method="get" key={JSON.stringify(filter)} className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <FilterSelect name="type" label="Type" value={filter.type} options={Object.entries(CLAIM_TYPES)} />
          <FilterSelect name="mark" label="Mark" value={filter.mark} options={Object.entries(MARK_FILTERS)} />
          <FilterSelect name="topic" label="Topic" value={filter.topic} options={Object.entries(TOPICS)} />
          <div className="col-span-full flex items-center gap-4">
            <button type="submit" className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">Apply filters</button>
            {filtered && <Link href="/claims" className="text-sm underline underline-offset-4">Clear</Link>}
          </div>
        </form>

        <section aria-label="Counts" className="mt-6 space-y-1 text-sm">
          <p className="font-medium">{counts.total === 1 ? "1 claim" : `${counts.total.toLocaleString("en-CA")} claims`}{filtered ? " with these filters" : ""}</p>
          {counts.total > 0 && (
            <p>
              <span className="text-muted">By mark: </span>
              Source-backed {counts.sourceBacked} · Unverified {counts.total - counts.sourceBacked - counts.needsReverification} · Read by advisor {counts.readByAdvisor} · Specialist-confirmed {counts.specialistConfirmed} · Flagged for
              review {counts.flagged}{counts.needsReverification > 0 && ` · Needs re-verification ${counts.needsReverification}`}
            </p>
          )}
        </section>

        <ul className="mt-4 border-t border-line">
          {claims.map((c) => (
            <li key={c.id} className="border-b border-line py-3">
              <Link href={`/claims/${c.id}`} className="font-semibold text-[1.0625rem] underline-offset-4 hover:underline">{c.statement}</Link>
              <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                <span>{CLAIM_TYPES[c.type]} · {c.topics.map((t) => TOPICS[t]).join(", ")} · as of {dayOf(c.asOf)}{c.draftedBy && " · drafted by a model"}</span>
                <MarkBadges claim={c} />
                {c.visibility === "PUBLIC_ELIGIBLE" && <span className="inline-block rounded border border-accent px-1.5 py-0.5 text-xs font-medium text-accent">Eligible for public use</span>}
              </p>
            </li>
          ))}
        </ul>
        {pages > 1 && (
          <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center gap-4 text-sm">
            <span className="text-muted">Page {page} of {pages}</span>
            {page > 1 && <Link href={pageHref(page - 1)} className="underline underline-offset-4">Newer</Link>}
            {page < pages && <Link href={pageHref(page + 1)} className="underline underline-offset-4">Older</Link>}
          </nav>
        )}
      </Work>
    </>
  );
}
