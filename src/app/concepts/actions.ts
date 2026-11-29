"use server";

import { refresh } from "next/cache";
import { fileClaims } from "@/lib/concepts";
import { db } from "@/lib/db";
import { failureWords, gateway } from "@/lib/gateway";
import { ownerOrLogin } from "@/lib/owner";

// A press files claims for this long, then lets the page show what still waits.
const STEP_MS = 40_000;

// What a press tells the page when nothing was filed: why, in a sentence.
export type Pressed = { failed: string } | null;

// Has the model file the claims that wait. The model can fail (it is busy, it answers out of form); when every
// request did, the page says why beside the button. What was filed stays filed.
export async function fileWaiting(): Promise<Pressed> {
  await ownerOrLogin();
  const started = Date.now();
  const report = await fileClaims(db(), gateway(db()), () => Date.now() - started > STEP_MS);
  if (report.failed > 0 && report.claims === 0) return { failed: failureWords(report.failure ?? "") };
  refresh();
  return null;
}
