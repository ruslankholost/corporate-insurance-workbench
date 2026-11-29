import Link from "next/link";
import { quiet } from "@/app/field";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Submit } from "@/app/submit";
import { Work } from "@/app/work";
import { db } from "@/lib/db";
import { UPLOAD_LIMIT, getRequest, listRequests, type SourceRequest } from "@/lib/ingestion";
import { ownerOrLogin } from "@/lib/owner";
import { AUTHORITY_LEVELS, STATUSES, TOPICS, publisherGroups } from "@/lib/sources";
import { first } from "../filter-select";
import { askForItAgain, removeRequest, type Typed } from "./actions";
import { CardForm, ListForm } from "./forms";
import { Upload, Watch } from "./upload";

export const dynamic = "force-dynamic";
export const generateMetadata = titled("Add a source");

const JURISDICTIONS: [string, string][] = [["CA", "Canada (federal)"], ["ON", "Ontario"]];
const when = new Intl.DateTimeFormat("en-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" });
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

// What a list of several cards looks like: one card, with every field the app asks for.
const EXAMPLE = `[
  {
    "url": "https://www.canada.ca/…/page.html",
    "title": "The title, as the document gives it",
    "publisher": "Canada Revenue Agency",
    "publisher_group": "CRA",
    "authority_level": "B1_CRA",
    "status": "CURRENT",
    "jurisdiction": ["CA"],
    "topics": ["corporate-surplus"],
    "covers": "What it covers, in a line",
    "currency_note": "Date modified: 2026-10-20",
    "must_contain": ["a phrase of the real document"]
  }
]`;

function Request({ r }: { r: SourceRequest }) {
  const open = r.state === "REFUSED" || r.state === "AWAITING_FILE";
  return (
    <li className="border-b border-line py-3">
      <p className="font-medium">{r.state === "SAVED" ? <Link href={`/sources/${r.card.id}`} className="underline underline-offset-4">{r.card.title}</Link> : r.card.title}</p>
      <p className="mt-1 break-all text-sm text-muted">{r.card.url}</p>
      <p className="mt-1 text-sm">
        {r.state === "AWAITING_FILE" && "Waits for its file."}
        {r.state === "WAITING" && (r.hasFile ? `The file has arrived (${size(r.fileSize)}). It waits for the next run of the scheduled job, within a minute.` : "Waits for the next run of the scheduled job, within a minute.")}
        {r.state === "WORKING" && (r.hasFile ? "The app is reading the file now." : "The app is fetching it now. A long Act can take a few minutes.")}
        {r.state === "SAVED" && <>{r.outcome} <span className="text-muted">{when.format(r.finishedAt ?? r.askedAt)}</span></>}
        {r.state === "REFUSED" && <span className="text-danger">Not saved. {r.outcome}</span>}
      </p>
      {open && (
        <div className="mt-2 space-y-2">
          <Upload request={r.id} limit={UPLOAD_LIMIT} label={r.hasFile ? `It has a file (${size(r.fileSize)}). To replace it, choose another:` : "Choose the file your browser downloaded from that address (a saved web page or a PDF):"} />
          <div className="flex flex-wrap items-center gap-2">
            {r.state === "REFUSED" && (
              <form action={askForItAgain}>
                <input type="hidden" name="request" value={r.id} />
                <Submit className={quiet}>Ask again</Submit>
              </form>
            )}
            <Link href={`/sources/add?change=${r.id}#card`} className={quiet}>Change the card</Link>
            <form action={removeRequest}>
              <input type="hidden" name="request" value={r.id} />
              <Submit className={quiet}>Remove</Submit>
            </form>
          </div>
        </div>
      )}
    </li>
  );
}

export default async function AddSource({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await ownerOrLogin();
  const [requests, groups] = await Promise.all([listRequests(db()), publisherGroups(db())]);
  // A refused request, or one that waits for its file, can be changed: the form opens with its card.
  const named = Number(first((await searchParams).change)) || undefined;
  const found = named === undefined ? null : await getRequest(db(), named);
  const changing = found && (found.state === "REFUSED" || found.state === "AWAITING_FILE") ? found : null;
  const filled: Typed | undefined = changing ? { ...changing.card, must_contain: (changing.card.must_contain ?? []).join("\n"), upload: changing.hasFile || changing.state === "AWAITING_FILE" } : undefined;
  const lists = { authority: Object.entries(AUTHORITY_LEVELS), status: Object.entries(STATUSES), topics: Object.entries(TOPICS), jurisdictions: JURISDICTIONS };

  return (
    <>
      <Header />
      <Work lang="en" className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-sm"><Link href="/sources" className="underline underline-offset-4">All sources</Link></p>
        <h1 className="mt-3 font-semibold text-3xl">Add a source</h1>
        <p className="mt-2 text-sm text-muted">
          The app saves the document exactly as its publisher serves it, with the hash of the file, and cuts it into passages. A request waits in a queue: a scheduled job takes one request a minute, so the answer comes in the list of requests below.
        </p>

        <h2 id="card" className="mt-8 scroll-mt-4 font-semibold text-xl">{changing ? `Change the card of “${changing.card.title}”` : "One source"}</h2>
        {changing && <p className="mt-1 text-sm"><Link href="/sources/add" className="underline underline-offset-4">Leave it as it is</Link></p>}
        {/* The key starts the form over when it turns from changing a request to asking for a new one. */}
        <CardForm key={changing?.id ?? "new"} lists={lists} groups={groups} filled={filled} request={changing?.id} />

        {!changing && (
          <>
            <h2 className="mt-10 font-semibold text-xl">Several sources from a list</h2>
            <p className="mt-1 text-sm text-muted">Paste a prepared list of cards. Each card is checked by itself and gets its own answer.</p>
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer underline underline-offset-4">What a list looks like</summary>
              <pre className="mt-2 overflow-x-auto rounded-md border border-line bg-surface p-3 text-xs">{EXAMPLE}</pre>
              <p className="mt-2 text-muted">
                The codes of the fixed lists. Authority level: {Object.keys(AUTHORITY_LEVELS).join(", ")}. Status: {Object.keys(STATUSES).join(", ")}. Topics: {Object.keys(TOPICS).join(", ")}. A card may also carry &quot;id&quot;, &quot;contract_bound&quot;: true, &quot;official_site&quot;: true and &quot;upload&quot;: true.
              </p>
            </details>
            <ListForm />
          </>
        )}

        <h2 id="requests" className="mt-10 scroll-mt-4 font-semibold text-xl">Requests</h2>
        {requests.some((r) => r.state === "WAITING" || r.state === "WORKING") && <Watch />}
        {requests.length === 0 ? (
          <p className="mt-2 text-sm text-muted">Nothing has been asked for from the app yet.</p>
        ) : (
          <ul aria-label="Requests" className="mt-3 border-t border-line">{requests.map((r) => <Request key={r.id} r={r} />)}</ul>
        )}
      </Work>
    </>
  );
}
