import { cache } from "react";
import { cookies } from "next/headers";
import { claimStatement } from "@/lib/claims";
import { db } from "@/lib/db";

// While the advisor looks for one more passage for a claim, the claim's number rides in this cookie, so the
// search and the reader know which claim the selected words are for.
export const EVIDENCE_FOR = "evidence-for";

// The claim evidence is being collected for, or null. A number left over from a claim that is gone counts for
// nothing. The header and the page both ask; the answer is worked out once for a request.
export const collectingFor = cache(async (): Promise<{ id: number; statement: string } | null> => {
  const id = Number((await cookies()).get(EVIDENCE_FOR)?.value);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  const statement = await claimStatement(db(), id);
  return statement === null ? null : { id, statement };
});
