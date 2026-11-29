"use server";

import { refresh } from "next/cache";
import { db } from "@/lib/db";
import { gateway } from "@/lib/gateway";
import { ownerOrLogin } from "@/lib/owner";
import { fetchAgain, fromTheWeb, type FetchedAgain } from "@/lib/versions";

// Fetches the source the form names again from its official address, and tells the page what came of it. A new
// copy is saved only when the text differs; the claims that quote the source are carried over to it or left to
// be verified again (src/lib/versions.ts).
export async function fetchSourceAgain(_before: FetchedAgain | null, form: FormData): Promise<FetchedAgain> {
  await ownerOrLogin();
  const done = await fetchAgain(db(), String(form.get("id")), fromTheWeb, gateway(db()));
  if (done.outcome === "CHANGED") refresh();
  return done;
}
