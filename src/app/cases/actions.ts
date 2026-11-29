"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { view } from "@/app/view";
import { bringBack, recommend, removeRecommendation, takeOut } from "@/lib/alternatives";
import { analyseCase } from "@/lib/analysis";
import type { Calculator } from "@/lib/calculations";
import { runInCase } from "@/lib/case-calculations";
import { answer, startInterview } from "@/lib/case-interview";
import { review, workOut } from "@/lib/case-path";
import { addFact, addParty, changeFact, deleteCase, removeFact, removeParty, renameCase, setOutcome, type Figure, type Outcome, type Role, type Topic } from "@/lib/cases";
import { copyCase } from "@/lib/copies";
import { db } from "@/lib/db";
import { recordReview, removeReview } from "@/lib/escalations";
import { failureWords, gateway } from "@/lib/gateway";
import { IdentifyingData, REASONS } from "@/lib/identifying";
import { Refused as MarkRefused, markRead, type SpecialistRole } from "@/lib/marks";
import { ownerOrLogin } from "@/lib/owner";
import { removePart, savePart, type Kind } from "@/lib/structure";
import { standingFrom } from "./standing";

// What a form of a case is told when nothing was saved: why, the words that read as identifying data with the
// reason for each, and what was typed, so that the fields still hold it.
export type Refused = { failed: string; found: { words: string; reason: string }[]; typed: Record<string, string> } | null;

const refusal = (e: unknown, typed: Record<string, string>): Refused =>
  e instanceof IdentifyingData
    ? { failed: "Nothing was saved. A case holds no identifying data, and this reads as some:", found: e.hits.map((hit) => ({ words: hit.words, reason: REASONS[hit.reason] })), typed }
    : { failed: (e as Error).message, found: [], typed };

// The models for the work on one case: what they are paid for it counts in the cost of the case.
const modelsFor = (caseId: number) => gateway(db()).forCase(caseId);

// Starts a case from the tile picked and opens it on its first question. The app titles the case itself, so
// nothing is typed and no model is asked.
export async function pickTopic(topic: Topic) {
  await ownerOrLogin();
  const id = await startInterview(db(), topic);
  redirect(`/cases/${id}`);
}

// Gives the answer tapped to a question of a case and opens what is open next: the next question with no
// answer, or the end of the step. `new` tells that screen which part of the drawing the answer added. When
// nothing was saved, the screen stays and is told why.
export async function giveAnswer(caseId: number, question: string, value: string): Promise<string> {
  await ownerOrLogin();
  let open: string | null;
  try {
    open = await answer(db(), caseId, question, value);
  } catch (e) {
    return (e as Error).message;
  }
  redirect(`/cases/${caseId}?${new URLSearchParams({ ...(open && { q: open }), new: question })}`);
}

// Reviews a case as it stands: the second step asks for it by itself when the case has no review of what it
// holds now. The models are paid for the case, so the review counts in what the case cost. Comes back with
// nothing when the review is there, and the screen then shows it; when it is not, with the reason, which is
// the back office's own English and the advisor's alone: while a client is looking it comes back empty.
export async function startReview(caseId: number): Promise<string | null> {
  await ownerOrLogin();
  try {
    await review(db(), modelsFor(caseId), caseId);
  } catch (e) {
    return (await view()).presenting ? "" : failureWords((e as Error).message);
  }
  refresh();
  return null;
}

// Works out the figures the problems of a case are owed: the second step asks for this by itself when it
// finds a problem whose calculator has every input and no run. When a figure was made the step is drawn
// again with it; when none was, the screen stays as it is, so it is asked once and not in a circle.
export async function workOutFigures(caseId: number) {
  await ownerOrLogin();
  if ((await workOut(db(), caseId)) > 0) refresh();
}

// "I have read this", from the panel of the rules behind a problem. It is the read mark of the reading queue
// (src/lib/marks.ts): the form carries the quotes the panel showed, and the mark is set only when those are
// all the quotes the claim rests on. Set or refused, the step is drawn again and the panel shows the claim as
// it stands now: with the mark, with the quotes it has come to rest on since, or, once it is flagged or a
// newer copy of its source has left a quote behind, not at all.
export async function readRule(claim: number, shown: number[]) {
  const who = await ownerOrLogin();
  try {
    await markRead(db(), claim, who, shown);
  } catch (e) {
    if (!(e instanceof MarkRefused)) throw e;
  }
  refresh();
}

// Says how the review of a case ended: one of the three buttons on its card of the home screen.
export async function markOutcome(form: FormData) {
  await ownerOrLogin();
  await setOutcome(db(), Number(form.get("case")), String(form.get("outcome")) as Outcome);
  refresh();
}

export async function retitle(_before: Refused, form: FormData): Promise<Refused> {
  await ownerOrLogin();
  const title = String(form.get("title") ?? "");
  try {
    const caseId = Number(form.get("case"));
    await renameCase(db(), modelsFor(caseId), caseId, title);
  } catch (e) {
    return refusal(e, { title });
  }
  refresh();
  return null;
}

// Saves the fact typed: a new one, or the fact the form names with what it now says.
export async function saveFact(_before: Refused, form: FormData): Promise<Refused> {
  await ownerOrLogin();
  const [text, standing, gives] = [String(form.get("text") ?? ""), String(form.get("standing") ?? ""), String(form.get("gives") ?? "")];
  // An empty choice: the fact gives the calculators nothing.
  const fact = { text, ...standingFrom(standing), gives: (gives || null) as Figure | null };
  const [caseId, factId] = [Number(form.get("case")), form.get("fact")];
  try {
    if (factId) await changeFact(db(), modelsFor(caseId), caseId, Number(factId), fact);
    else await addFact(db(), modelsFor(caseId), caseId, fact);
  } catch (e) {
    return refusal(e, { text, standing, gives });
  }
  refresh();
  return null;
}

export async function dropFact(form: FormData) {
  await ownerOrLogin();
  await removeFact(db(), Number(form.get("case")), Number(form.get("fact")));
  refresh();
}

// Saves a part of the structure of a case: a new one, or the part the form names with what it now says. A form
// sends each value under the name of its column; several values under one name arrive as one text with commas.
// The kind of part travels as "what", because an agreement has a kind of its own.
export async function savePartOf(_before: Refused, form: FormData): Promise<Refused> {
  await ownerOrLogin();
  const sent: Record<string, string> = {};
  // A name that opens with a dollar sign is the framework's own, not a field of the form.
  for (const name of new Set(form.keys())) if (!name.startsWith("$")) sent[name] = form.getAll(name).join(",");
  const { case: caseId, what, part, ...typed } = sent;
  try {
    await savePart(db(), modelsFor(Number(caseId)), Number(caseId), what as Kind, typed, part ? Number(part) : undefined);
  } catch (e) {
    return refusal(e, typed);
  }
  refresh();
  return null;
}

export async function dropPart(form: FormData) {
  await ownerOrLogin();
  await removePart(db(), Number(form.get("case")), String(form.get("what")) as Kind, Number(form.get("part")));
  refresh();
}

// Adds a person, a corporation or a trust of the role chosen. The cases module gives the label.
export async function addSomeone(form: FormData) {
  await ownerOrLogin();
  await addParty(db(), Number(form.get("case")), String(form.get("role")) as Role);
  refresh();
}

export async function dropSomeone(form: FormData) {
  await ownerOrLogin();
  await removeParty(db(), Number(form.get("case")), Number(form.get("party")));
  refresh();
}

// Analyses the case as it stands and opens the analysis. When none was made (the model failed, or wrote
// something else than the form asked for), nothing is kept and the button says why.
export async function analyse(_before: string | null, form: FormData): Promise<string | null> {
  await ownerOrLogin();
  const caseId = Number(form.get("case"));
  let id: number;
  try {
    id = await analyseCase(db(), modelsFor(caseId), caseId);
  } catch (e) {
    return failureWords((e as Error).message);
  }
  redirect(`/cases/${caseId}/analyses/${id}`);
}

// Runs a calculator on what the case gives now: for the policy the form names, or for the case as a whole. No
// figure travels with the form. When nothing was worked out, the button says why; otherwise the run is saved
// with the case and the screen shows it.
export async function runHere(_before: string | null, form: FormData): Promise<string | null> {
  await ownerOrLogin();
  const subject = form.get("subject");
  try {
    await runInCase(db(), Number(form.get("case")), String(form.get("calculator")) as Calculator, subject ? Number(subject) : null);
  } catch (e) {
    return (e as Error).message;
  }
  refresh();
  return null;
}

// Records that a specialist has looked at the case as it stands: the role, the day and the note typed.
export async function saveReview(_before: Refused, form: FormData): Promise<Refused> {
  await ownerOrLogin();
  const [role, on, note] = [String(form.get("role") ?? ""), String(form.get("on") ?? ""), String(form.get("note") ?? "")];
  try {
    const caseId = Number(form.get("case"));
    await recordReview(db(), modelsFor(caseId), caseId, { role: role as SpecialistRole, reviewedOn: on, note });
  } catch (e) {
    return refusal(e, { role, on, note });
  }
  refresh();
  return null;
}

export async function dropReview(form: FormData) {
  await ownerOrLogin();
  await removeReview(db(), Number(form.get("case")), Number(form.get("review")));
  refresh();
}

// Takes an alternative out of a comparison of the case, or brings it back.
export async function takeOutOf(form: FormData) {
  await ownerOrLogin();
  await takeOut(db(), Number(form.get("case")), String(form.get("topic")), String(form.get("alternative")));
  refresh();
}

export async function bringBackInto(form: FormData) {
  await ownerOrLogin();
  await bringBack(db(), Number(form.get("case")), String(form.get("topic")), String(form.get("alternative")));
  refresh();
}

// Records the advisor's recommendation for a comparison: the alternative he chose and the reasons he typed.
export async function saveRecommendation(_before: Refused, form: FormData): Promise<Refused> {
  await ownerOrLogin();
  const [alternative, reasons] = [String(form.get("alternative") ?? ""), String(form.get("reasons") ?? "")];
  try {
    const caseId = Number(form.get("case"));
    await recommend(db(), modelsFor(caseId), caseId, String(form.get("topic")), { alternative, reasons });
  } catch (e) {
    return refusal(e, { alternative, reasons });
  }
  refresh();
  return null;
}

export async function dropRecommendation(form: FormData) {
  await ownerOrLogin();
  await removeRecommendation(db(), Number(form.get("case")), String(form.get("topic")));
  refresh();
}

// Copies the case, with everyone in it, its structure and its facts, and opens the copy.
export async function copyThis(form: FormData) {
  await ownerOrLogin();
  const id = await copyCase(db(), Number(form.get("case")));
  redirect(`/cases/${id}/details`);
}

export async function removeCase(form: FormData) {
  await ownerOrLogin();
  await deleteCase(db(), Number(form.get("case")));
  redirect("/");
}
