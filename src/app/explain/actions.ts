"use server";

import { momentAt } from "@/app/day";
import { getRun } from "@/lib/calculations";
import { db } from "@/lib/db";
import { explain, type Explained } from "@/lib/explanations";
import { failureWords, gateway } from "@/lib/gateway";
import { ownerOrLogin } from "@/lib/owner";

// What the help icon gets back: the explanation in both languages with the model that wrote it and when, or why
// there is none.
export type Reply = { english: string; russian: string; model: string; writtenAt: string } | { failed: string };

// The explanation of the answer, claim or passage the icon stands beside. The kept one comes back at once; a new
// one takes the model a few seconds. The model can fail; the panel then says so, and nothing was saved.
export async function explainIt(kind: string, id: string): Promise<Reply> {
  await ownerOrLogin();
  try {
    // The explanation of a run made in a case is paid for the case.
    const inCase = kind === "RUN" ? (await getRun(db(), Number(id)))?.inCase : null;
    const models = inCase ? gateway(db()).forCase(inCase.caseId) : gateway(db());
    const e = await explain(db(), models, kind as Explained, String(id));
    return { english: e.english, russian: e.russian, model: e.model, writtenAt: momentAt(e.at) };
  } catch (e) {
    return { failed: failureWords((e as Error).message) };
  }
}
