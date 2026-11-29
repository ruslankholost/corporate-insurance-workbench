"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { addEvidence, createClaim, deleteClaim, removeEvidence, requote, setClaimVisibility, type ClaimType, type NewClaim, type Relation } from "@/lib/claims";
import { fileUnder, takeFrom } from "@/lib/concepts";
import { db } from "@/lib/db";
import { failureWords, gateway } from "@/lib/gateway";
import { confirmBySpecialist, removeMark, type Removable, type SpecialistRole } from "@/lib/marks";
import { askSecondOpinion, setAside } from "@/lib/opinions";
import { ownerOrLogin } from "@/lib/owner";
import type { Topic, Visibility } from "@/lib/sources";
import { EVIDENCE_FOR } from "./collecting";

// A form's fields as the claim they describe. The claims module checks every one of them.
const claimOf = (form: FormData): NewClaim => ({
  statement: String(form.get("statement") ?? ""),
  type: String(form.get("type")) as ClaimType,
  topics: form.getAll("topics").map(String) as Topic[],
  asOf: String(form.get("asOf") ?? ""),
});

// Saves a claim that has no evidence yet.
export async function saveClaim(form: FormData) {
  await ownerOrLogin();
  redirect(`/claims/${await createClaim(db(), claimOf(form))}`);
}

// Saves the words selected in the reader: as the evidence of a new claim, or as more evidence for the claim named.
export async function saveQuotes(form: FormData) {
  await ownerOrLogin();
  let picks: unknown = null;
  try {
    picks = JSON.parse(String(form.get("picks")));
  } catch {}
  if (!Array.isArray(picks) || picks.length === 0) throw new Error("No words were selected");
  const relation = String(form.get("relation")) as Relation;
  const evidence = picks.map((p) => ({ passageId: String(p?.passage), relation, quote: String(p?.quote ?? "") }));
  // An empty field means a new claim. Anything else has to be the number of a claim; the module refuses the rest.
  const named = String(form.get("claim") ?? "");
  let id: number;
  if (named) {
    id = Number(named);
    await addEvidence(db(), id, evidence);
    (await cookies()).delete(EVIDENCE_FOR);
  } else {
    id = await createClaim(db(), claimOf(form), evidence);
  }
  redirect(`/claims/${id}`);
}

// From here on the reader offers selected words as evidence for this claim. The search opens next: that is
// where the next passage is looked for.
export async function collectEvidence(form: FormData) {
  await ownerOrLogin();
  (await cookies()).set(EVIDENCE_FOR, String(Number(form.get("id"))), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 12 * 60 * 60 });
  redirect("/search");
}

export async function stopCollecting() {
  await ownerOrLogin();
  (await cookies()).delete(EVIDENCE_FOR);
  refresh();
}

export async function changeClaimVisibility(form: FormData) {
  await ownerOrLogin();
  await setClaimVisibility(db(), Number(form.get("id")), String(form.get("visibility")) as Visibility);
  refresh();
}

// Where a button that settles a quote leaves the advisor: on the claim's page it was pressed on, or, pressed in
// the reading queue, on that claim's reading screen. The queue itself would have moved on to another claim.
function backTo(form: FormData) {
  if (form.get("from") === "reading") redirect(`/reading?claim=${Number(form.get("claim"))}`);
  refresh();
}

export async function removeQuote(form: FormData) {
  await ownerOrLogin();
  await removeEvidence(db(), Number(form.get("claim")), Number(form.get("evidence")));
  backTo(form);
}

// A newer copy of a source left a quote behind, and its words still stand in the new text: the advisor, having
// looked at what changed, has them quoted from there.
export async function quoteAnew(form: FormData) {
  await ownerOrLogin();
  await requote(db(), Number(form.get("claim")), Number(form.get("evidence")));
  backTo(form);
}

export async function removeClaim(form: FormData) {
  await ownerOrLogin();
  const id = Number(form.get("id"));
  await deleteClaim(db(), id);
  // collectingFor() would now say "none": the claim is gone. The cookie that names it goes too.
  if (Number((await cookies()).get(EVIDENCE_FOR)?.value) === id) (await cookies()).delete(EVIDENCE_FOR);
  redirect("/claims");
}

// Files the claim under the concept the advisor chose, or takes it off one.
export async function fileClaimUnder(form: FormData) {
  await ownerOrLogin();
  await fileUnder(db(), Number(form.get("claim")), String(form.get("concept") ?? ""));
  refresh();
}

export async function takeClaimFrom(form: FormData) {
  await ownerOrLogin();
  await takeFrom(db(), Number(form.get("claim")), String(form.get("concept") ?? ""));
  refresh();
}

// Takes off the mark the form names: the read mark, the specialists' confirmations or the flag. The marks module
// refuses any other name.
export async function takeOff(form: FormData) {
  const who = await ownerOrLogin();
  await removeMark(db(), Number(form.get("claim")), String(form.get("mark")) as Removable, who);
  refresh();
}

// What a specialist told the advisor, entered by the advisor.
export async function recordConfirmation(form: FormData) {
  const who = await ownerOrLogin();
  await confirmBySpecialist(db(), Number(form.get("claim")), who, {
    role: String(form.get("role") ?? "") as SpecialistRole,
    confirmedOn: String(form.get("confirmedOn") ?? ""),
    name: String(form.get("name") ?? ""),
    note: String(form.get("note") ?? ""),
  });
  refresh();
}

// What asking for a second opinion tells the page when none was given: why, in a sentence.
export type Asked = { failed: string } | null;

// Asks the other vendor's model about the claim the form names. The model can fail (it is busy, it takes too
// long, it answers out of form); the page then says so beside the button, and nothing about the claim has changed.
export async function requestSecondOpinion(_before: Asked, form: FormData): Promise<Asked> {
  await ownerOrLogin();
  try {
    await askSecondOpinion(db(), gateway(db()), Number(form.get("claim")));
  } catch (e) {
    return { failed: failureWords((e as Error).message) };
  }
  refresh();
  return null;
}

// The advisor sets aside an opinion that doubts a claim: the claim leaves the review queue, the opinion stays.
export async function setOpinionAside(form: FormData) {
  const who = await ownerOrLogin();
  await setAside(db(), Number(form.get("claim")), Number(form.get("opinion")), who);
  refresh();
}
