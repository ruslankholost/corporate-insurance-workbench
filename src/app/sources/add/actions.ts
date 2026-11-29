"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { askAgain, askFor, askForList, attachPart, dropRequest, finishUpload, type Answer } from "@/lib/ingestion";
import { ownerOrLogin } from "@/lib/owner";

// What the form showed when it was sent, so that a card with a problem comes back as it was typed.
export type Typed = Record<string, string | string[] | boolean>;
export type Answered = { answer: Answer; typed: Typed | null } | null;

const lines = (text: string) => text.split("\n").map((line) => line.trim()).filter(Boolean);

// Asks for the source the form describes, or changes the refused request the form names.
export async function askForSource(_before: Answered, form: FormData): Promise<Answered> {
  await ownerOrLogin();
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const typed: Typed = {
    id: text("id"), url: text("url"), title: text("title"), publisher: text("publisher"), publisher_group: text("publisher_group"),
    authority_level: text("authority_level"), status: text("status"), jurisdiction: form.getAll("jurisdiction").map(String), topics: form.getAll("topics").map(String),
    currency_note: text("currency_note"), covers: text("covers"), must_contain: String(form.get("must_contain") ?? ""),
    contract_bound: form.get("contract_bound") === "on", official_site: form.get("official_site") === "on", upload: form.get("upload") === "on",
  };
  const change = Number(form.get("request")) || undefined;
  const answer = await askFor(db(), { ...typed, must_contain: lines(typed.must_contain as string) }, change);
  if (answer.problems.length > 0) return { answer, typed };
  // A changed request leaves the page that was filled in from it.
  if (change !== undefined) redirect("/sources/add");
  refresh();
  return { answer, typed: null };
}

export type AskedSeveral = { answers: Answer[]; text: string } | null;

// Asks for every source of a pasted list. The text comes back while something in it was refused, to be put right.
export async function askForSeveral(_before: AskedSeveral, form: FormData): Promise<AskedSeveral> {
  await ownerOrLogin();
  const text = String(form.get("list") ?? "");
  const answers = await askForList(db(), text);
  refresh();
  return { answers, text: answers.some((a) => a.problems.length > 0) ? text : "" };
}

// The two steps of sending a file downloaded by hand. A step that fails says why in words: what a server
// action throws does not reach the page in production.
export async function attachFilePart(form: FormData): Promise<string | null> {
  await ownerOrLogin();
  const part = form.get("part");
  if (!(part instanceof Blob)) return "No part of a file arrived.";
  try {
    await attachPart(db(), Number(form.get("request")), Number(form.get("at")), new Uint8Array(await part.arrayBuffer()));
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

export async function finishFile(request: number, sha256: string): Promise<string | null> {
  await ownerOrLogin();
  try {
    await finishUpload(db(), request, sha256);
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}

// The two buttons of a refused request. One pressed on a page that is out of date (the request was taken by a
// run, or removed, since) changes nothing; the page then shows the request as it is now.
export async function askForItAgain(form: FormData) {
  await ownerOrLogin();
  await askAgain(db(), Number(form.get("request"))).catch(() => {});
  refresh();
}

export async function removeRequest(form: FormData) {
  await ownerOrLogin();
  await dropRequest(db(), Number(form.get("request"))).catch(() => {});
  refresh();
}
