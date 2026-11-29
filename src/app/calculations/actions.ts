"use server";

import { redirect } from "next/navigation";
import { NO_BUSINESS_LIMIT, NO_CDA_CREDIT, runBusinessLimit, runCdaCredit, type BusinessLimitEntered, type CdaEntered } from "@/lib/calculations";
import { db, type Db } from "@/lib/db";
import { ownerOrLogin } from "@/lib/owner";

// What the form of a calculator is told when nothing was worked out: why, and what was typed, so that the
// fields still hold it.
export type Refused<E> = { failed: string; typed: E } | null;

// Reads the fields of a calculator's form as they were typed, works the calculation out, saves the run and
// opens it. A refusal goes back to the form with what was typed. `blank`: the form with nothing typed in it,
// which names its fields.
async function workOut<E extends Record<string, string>>(blank: E, run: (db: Db, typed: E) => Promise<number>, form: FormData): Promise<Refused<E>> {
  await ownerOrLogin();
  const typed = Object.fromEntries(Object.keys(blank).map((name) => [name, String(form.get(name) ?? "")])) as E;
  let id: number;
  try {
    id = await run(db(), typed);
  } catch (e) {
    return { failed: (e as Error).message, typed };
  }
  redirect(`/calculations/runs/${id}`);
}

// The business limit, federal and Ontario.
export const workOutBusinessLimit = async (_before: Refused<BusinessLimitEntered>, form: FormData) =>
  workOut(NO_BUSINESS_LIMIT, runBusinessLimit, form);

// The capital dividend account credit from life insurance proceeds.
export const workOutCdaCredit = async (_before: Refused<CdaEntered>, form: FormData) =>
  workOut(NO_CDA_CREDIT, runCdaCredit, form);
