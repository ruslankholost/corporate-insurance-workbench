// What the pages of the reader share.
import { dayAt } from "@/app/day";

// The opening words of a federal document have no heading in the file; these are the reader's names for them.
export const OPENING: Record<string, string> = { order: "Order", introduction: "Introduction" };

// Said of a provision the source prints in its text and marks as enacted but not yet in force.
export function NotYetInForce() {
  return <span className="inline-block rounded border border-danger px-1.5 py-0.5 font-sans text-xs font-medium text-danger">Not yet in force</span>;
}

// The address of a passage in the reader. The passage a page is named after needs no mark: the page is that passage.
export const passageHref = (sourceId: string, unit: string, anchor: string) =>
  `/sources/${sourceId}/read/${unit}${anchor === unit ? "" : `#${anchor}`}`;

// The page that sets two copies of a source side by side, opened at a passage of the older one. A quote that a
// newer copy left behind leads there: the reader shows the newer copy only.
export const changesHref = (quote: { sourceId: string; sourceVersionId: string; outdatedBy: string | null; passageId: string }) =>
  `/sources/${quote.sourceId}/changes?from=${quote.sourceVersionId}&to=${quote.outdatedBy}#p-${quote.passageId}`;

// A page of a PDF is a page of the reader, named page-12. Null for the page of any other kind of document:
// a web page may have a heading "Page 12" of its own, so the caller says whether the source is a PDF.
export const pdfPage = (isPdf: boolean, unit: string): number | null => (isPdf && /^page-\d+$/.test(unit) ? Number(unit.slice(5)) : null);

// Where in its document a passage stands: the page of a PDF, then the labels that lead to it.
export function pinpoint(passage: { isPdf: boolean; unit: string; place: string }): string {
  const page = pdfPage(passage.isPdf, passage.unit);
  return [page ? `p. ${page}` : "", passage.place].filter(Boolean).join(", ");
}

// The saved PDF itself, opened by the browser at one of its pages. The copy's hash is part of the address, so a
// newer copy has another address and the browser does not show the old file in its place.
export const pdfHref = (sourceId: string, sha256: string, page?: number) => `/sources/${sourceId}/file?copy=${sha256.slice(0, 12)}${page ? `#page=${page}` : ""}`;

// The box that takes a typed reference such as 89(1) and opens that provision.
// The contents page answers it, so it works the same from every page of the reader.
export function Jump({ sourceId, typed }: { sourceId: string; typed?: string }) {
  return (
    <form method="get" action={`/sources/${sourceId}/read`} className="flex flex-wrap items-end gap-3">
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <span className="text-muted">Go to a provision, a numbered paragraph or a page</span>
        <input
          name="go"
          defaultValue={typed}
          placeholder="89(1), 1.60 or p. 12"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="w-full rounded-md border border-line bg-surface px-2 py-2 text-base text-ink"
        />
      </label>
      <button type="submit" className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">Go</button>
    </form>
  );
}

// Which saved copy the reader is showing. The text on screen is that copy's, not today's law.
export function CopyLine({ retrievedAt, url }: { retrievedAt: Date; url: string }) {
  return (
    <p className="text-sm text-muted">
      Text of the copy saved on {dayAt(retrievedAt)}.{" "}
      <a href={url} target="_blank" rel="noreferrer" className="underline underline-offset-4">Official address</a>
    </p>
  );
}
