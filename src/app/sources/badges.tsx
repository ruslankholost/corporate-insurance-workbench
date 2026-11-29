import { STATUSES, type Source } from "@/lib/sources";

const badge = "inline-block rounded border px-1.5 py-0.5 text-xs font-medium";

// Shown wherever a source is shown. A current source needs no flag; any other standing is spelled out in words,
// so a proposal or an archived bulletin is never mistaken for the law in force.
export function Badges({ source }: { source: Pick<Source, "status" | "visibility" | "contractBound"> }) {
  return (
    <>
      {source.status !== "CURRENT" && (
        <span className={`${badge} ${source.status === "UNKNOWN" ? "border-line text-muted" : "border-danger text-danger"}`}>{STATUSES[source.status]}</span>
      )}
      {source.contractBound && <span className={`${badge} border-line text-muted`}>Held under contract</span>}
      {source.visibility === "PUBLIC_ELIGIBLE" && <span className={`${badge} border-accent text-accent`}>Eligible for public use</span>}
    </>
  );
}
