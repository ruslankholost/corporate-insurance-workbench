import Link from "next/link";
import { refresh } from "next/cache";
import { notFound } from "next/navigation";
import { Header } from "@/app/header";
import { Work } from "@/app/work";
import { db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";
import { AUTHORITY_LEVELS, STATUSES, TOPICS, VISIBILITIES, getSource, setVisibility, type Visibility } from "@/lib/sources";
import { Badges } from "../badges";
import { FetchAgain } from "./fetch-again";
import { pdfHref } from "./read/reader";

export const dynamic = "force-dynamic";
// The source is fetched again from this page. A long Act takes minutes to fetch, cut and compare.
export const maxDuration = 300;

const JURISDICTIONS: Record<string, string> = { CA: "Canada (federal)", ON: "Ontario" };
const when = new Intl.DateTimeFormat("en-CA", { dateStyle: "long", timeStyle: "long", timeZone: "America/Toronto" });

async function changeVisibility(form: FormData) {
  "use server";
  await ownerOrLogin();
  await setVisibility(db(), String(form.get("id")), String(form.get("visibility")) as Visibility);
  refresh();
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-2 sm:grid sm:grid-cols-[11rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </div>
  );
}

export default async function SourcePage({ params }: { params: Promise<{ id: string }> }) {
  await ownerOrLogin();
  const source = await getSource(db(), (await params).id);
  if (!source) notFound();
  const other: Visibility = source.visibility === "PRIVATE" ? "PUBLIC_ELIGIBLE" : "PRIVATE";
  // The copies that can be read, newest first: each can be set beside the one before it.
  const cut = source.versions.filter((v) => v.passages > 0);

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/sources" className="underline underline-offset-4">All sources</Link></p>
        <h1 className="mt-3 font-semibold text-3xl">{source.title}</h1>
        <p className="mt-3 flex flex-wrap gap-2 empty:hidden"><Badges source={source} /></p>
        {cut.length > 0 && (
          <p className="mt-6 flex flex-wrap items-center gap-3">
            <Link href={`/sources/${source.id}/read`} className="inline-block rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">Read this document</Link>
            <Link href={`/claims/draft?source=${source.id}`} className="inline-block rounded-md border border-line px-4 py-2 text-sm hover:bg-surface">Draft claims from this source</Link>
          </p>
        )}

        <dl className="mt-6 divide-y divide-line border-y border-line">
          <Fact label="Publisher">{source.publisher}</Fact>
          <Fact label="Authority level">{AUTHORITY_LEVELS[source.authorityLevel]}</Fact>
          <Fact label="Status">{STATUSES[source.status]}</Fact>
          <Fact label="Jurisdiction">{source.jurisdiction.map((j) => JURISDICTIONS[j] ?? j).join(", ")}</Fact>
          <Fact label="Topics">{source.topics.map((t) => TOPICS[t]).join(", ")}</Fact>
          <Fact label="Official address">
            <a href={source.url} target="_blank" rel="noreferrer" className="break-all text-accent underline underline-offset-4">{source.url}</a>
          </Fact>
        </dl>

        <h2 className="mt-10 font-semibold text-xl">{source.versions.length === 1 ? "Saved copy" : `Saved copies (${source.versions.length})`}</h2>
        {source.versions.map((v) => (
          <dl key={v.id} className="mt-3 divide-y divide-line border-y border-line">
            <Fact label="Retrieved">{when.format(v.retrievedAt)}{v.retrievedVia === "browser download" ? ", downloaded by hand in a browser" : v.retrievedVia === "app" ? ", fetched again from this page" : v.retrievedVia === "queue" ? ", fetched by the app when the source was added" : ""}</Fact>
            <Fact label="The document's own date wording">
              {v.currencyNote || <span className="text-muted">{v.retrievedVia === "app" ? "Not recorded for a copy fetched from this page." : "The document gives none."}</span>}
            </Fact>
            <Fact label="SHA-256 hash"><code className="break-all font-mono text-sm">{v.sha256}</code></Fact>
            <Fact label="Size">
              {v.byteSize.toLocaleString("en-CA")} bytes{v.contentType ? `, ${v.contentType}` : ""}
              {v.isPdf && <>. <a href={pdfHref(source.id, v.sha256)} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">Open the saved PDF</a></>}
            </Fact>
            <Fact label="Passages">
              {v.passages > 0 ? v.passages.toLocaleString("en-CA") : v.refusal ? `Not cut into passages: ${v.refusal}.` : <span className="text-muted">Not cut into passages yet.</span>}
              {cut.indexOf(v) >= 0 && cut.indexOf(v) < cut.length - 1 && (
                <>. <Link href={`/sources/${source.id}/changes?to=${v.id}`} className="text-accent underline underline-offset-4">What changed from the copy before</Link></>
              )}
            </Fact>
          </dl>
        ))}
        {cut.length > 0 ? <FetchAgain source={source.id} /> : <p className="mt-3 text-sm text-muted">This source is not cut into passages, so the app cannot tell what would change in a new copy and does not fetch one.</p>}

        <h2 className="mt-10 font-semibold text-xl">Visibility</h2>
        {source.contractBound ? (
          <p className="mt-3">Private. This source is held under an MGA or carrier contract, so it cannot be marked for public use.</p>
        ) : (
          <form action={changeVisibility} className="mt-3 flex flex-wrap items-center gap-4">
            <p>{VISIBILITIES[source.visibility]}</p>
            <input type="hidden" name="id" value={source.id} />
            <input type="hidden" name="visibility" value={other} />
            <button type="submit" className="rounded-md border border-line px-3 py-1.5 text-sm hover:bg-surface">
              {other === "PRIVATE" ? "Make private" : "Mark as eligible for public use"}
            </button>
          </form>
        )}

        {source.collectorNote && (
          <>
            <h2 className="mt-10 font-semibold text-xl">Collector&apos;s note</h2>
            <p className="mt-1 text-sm text-muted">Written when the source was collected. Not checked against the text.</p>
            <p className="mt-3">{source.collectorNote}</p>
          </>
        )}
      </Work>
    </>
  );
}
