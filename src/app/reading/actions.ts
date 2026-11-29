"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Refused, flagClaim, markRead, putOff } from "@/lib/marks";
import { ownerOrLogin } from "@/lib/owner";

const claimOf = (form: FormData) => Number(form.get("claim"));

// The button under a claim's passages. The form carries the quotes the screen showed; the marks module sets the
// mark only when those are all the quotes the claim rests on. The queue then moves to the next claim.
// When the mark is refused, the claim's own screen is drawn again: it shows what stands in the way (a passage
// attached since, a flag, no passage at all). Any other failure is not hidden.
export async function recordRead(form: FormData) {
  const who = await ownerOrLogin();
  const claim = claimOf(form);
  try {
    await markRead(db(), claim, who, form.getAll("shown").map(Number));
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    redirect(`/reading?claim=${claim}`);
  }
  redirect("/reading");
}

// "The passage does not say this", with the advisor's note. The claim leaves the reading queue for the review queue.
export async function flagAsNotSaid(form: FormData) {
  const who = await ownerOrLogin();
  await flagClaim(db(), claimOf(form), who, String(form.get("note") ?? ""));
  redirect("/reading");
}

// Leaves a claim for later: it goes to the back of the queue, and the next claim is shown.
export async function skipForNow(form: FormData) {
  await ownerOrLogin();
  await putOff(db(), claimOf(form));
  redirect("/reading");
}
