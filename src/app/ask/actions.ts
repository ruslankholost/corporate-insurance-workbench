"use server";

import { redirect } from "next/navigation";
import { askQuestion } from "@/lib/answers";
import { db } from "@/lib/db";
import { failureWords, gateway } from "@/lib/gateway";
import { ownerOrLogin } from "@/lib/owner";

// Answers the question typed and opens the answer. When no answer was made (the model failed, or wrote
// something else than the form asked for), nothing is kept and the page says why, with the question still in the box.
export async function ask(_before: { failed: string; question: string } | null, form: FormData) {
  await ownerOrLogin();
  const question = String(form.get("question") ?? "");
  let id: number;
  try {
    id = await askQuestion(db(), gateway(db()), question);
  } catch (e) {
    return { failed: failureWords((e as Error).message), question };
  }
  redirect(`/ask/${id}`);
}
