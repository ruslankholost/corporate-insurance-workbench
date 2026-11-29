"use server";

import { refresh } from "next/cache";
import { fileClaims } from "@/lib/concepts";
import { db } from "@/lib/db";
import { draftClaims, waitingToDraft, type Scope } from "@/lib/drafting";
import { failureWords, gateway } from "@/lib/gateway";
import { ownerOrLogin } from "@/lib/owner";
import { TOPICS, type Topic } from "@/lib/sources";

// One step of a run takes new stretches for this long, then lets the page show how far it is.
const STEP_MS = 40_000;

// What a step tells the page: whether to start another, and what went wrong in this one.
export type Step = { more: boolean; failed: number; why: string };

// One step of drafting for the source or the topic the form names. The page starts the next step while this one
// read something and more waits. It does not when as many requests failed as in the step before: what fails
// every time is not paid for step after step, and the advisor decides whether to go on.
export async function draftStep(before: Step | null, form: FormData): Promise<Step> {
  await ownerOrLogin();
  const source = String(form.get("source") ?? "");
  const topic = String(form.get("topic") ?? "");
  if (!source && !Object.hasOwn(TOPICS, topic)) throw new Error("Choose a source or a topic to draft from");
  const scope: Scope = source ? { source } : { topics: [topic as Topic] };
  const started = Date.now();
  const report = await draftClaims(db(), gateway(db()), scope, () => Date.now() - started > STEP_MS);
  // What the step kept is filed under concepts while the page still waits: the newest claims first, one round of
  // requests in any case and more while the step's time lasts. Filing is not what the step is for: a claim it
  // fails on, and anything that goes wrong with it, is left to the next step or to the button on the concepts page.
  let rounds = 0;
  if (report.kept > 0) {
    await fileClaims(db(), gateway(db()), () => rounds++ > 0 && Date.now() - started > STEP_MS).catch((e: Error) => console.error(`Drafted claims were not filed under concepts: ${e.message}`));
  }
  const failingAgain = !!before && before.failed > 0 && report.failed >= before.failed;
  const more = report.stretches > 0 && !failingAgain && (await waitingToDraft(db(), scope)).passages > 0;
  // The page shows what has been read and what waits; both have changed.
  refresh();
  return { more, failed: report.failed, why: failureWords(report.failure ?? "") };
}
