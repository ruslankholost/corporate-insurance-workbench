// How the tests of whole made-up cases read a case: the templates of this repo, loaded as they load from the
// sources collected here, and a stand-in for the reading model that points where a careful reader would. What a
// test is over is what the app then makes of the templates.
import type { PGlite } from "@electric-sql/pglite";
import { expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { templateFiles } from "../scripts/load-scenarios";
import { freshDb } from "./db";
import { REPO, cardOf } from "./library";
import { scripted, type Script } from "./models";
import { analyseCase, getAnalysis, sentTo, type Analysis } from "@/lib/analysis";
import { addFact, addParty, createCase, type NewFact, type Role } from "@/lib/cases";
import { createClaim } from "@/lib/claims";
import { gateway } from "@/lib/gateway";
import { addMissingPassages } from "@/lib/passages";
import { loadTemplates, parseTemplate, type Template } from "@/lib/scenarios";
import { addSourceVersion, parseCard } from "@/lib/sources";
import { savePart, type Kind, type Typed } from "@/lib/structure";

const files = templateFiles(REPO);
export const templates = files.map((f) => parseTemplate(f.raw));
export const template = (id: string) => templates.find((t) => t.id === id)!;
// The wordings of a template, by the ids its file gives them.
export const fact = (t: Template, id: string) => t.required_facts.find((f) => f.id === id)!.fact;
export const flag = (t: Template, id: string) => t.red_flags.find((f) => f.id === id)!.flag;
export const rule = (t: Template, id: string) => t.escalations.find((e) => e.id === id)!.when;
// The wording of a point of law, by the id its template gives it.
export const point = (t: Template, id: string) => t.sources.find((s) => s.id === id)!.point;
// Every passage a template names for a point, each once.
export const placesOf = (t: Template, point: string) => [...new Set(t.sources.find((s) => s.id === point)!.passages.map((p) => `${p.source} ${p.place}`))];

export const known = (text: string, origin: NewFact["origin"] = "CLIENT_SAID", gives?: NewFact["gives"]): NewFact => ({ text, state: "KNOWN", origin, gives });
export const unknown = (text: string): NewFact => ({ text, state: "UNKNOWN", origin: null });
type Issue = Analysis["issues"][number];
export const statesOf = (issue: Issue) => Object.fromEntries(issue.required.map((r) => [r.id, r.state]));
// The facts a review waits on, by their ids in the template.
export const waits = (t: Template, ids: string[]) => ids.map((id) => fact(t, id));
// Who the issues send the case to: each role with its rules, and the facts each rule waits on.
export const sent = (issues: Issue[]) => sentTo(issues).map((s) => [s.role, s.why.map((w) => [w.when, w.waitsOn.map((f) => f.fact)])]);
// The places an analysis keeps for one point of an issue.
export const places = (issue: Issue, point: string) => issue.law.find((p) => p.id === point)!.restsOn.map((r) => `${r.source} ${r.place}`);
// Holds the law of an issue to its template: every point of the template is there with the passages the library
// holds for it, each place the template names, and after them the questions that wait for a source, which rest
// on nothing.
export function expectItsPlaces(issue: Issue, t: Template) {
  expect(issue.law.filter((p) => p.id !== null).map((p) => p.id), t.id).toEqual(t.sources.map((s) => s.id));
  for (const p of issue.law.filter((p) => p.id !== null)) expect(places(issue, p.id!), `${p.id} in ${t.id}`).toEqual(placesOf(t, p.id!));
  expect(issue.law.filter((p) => p.id === null).map((p) => [p.point, p.restsOn]), t.id).toEqual(t.waiting.map((w) => [w.point, []]));
}

// What the stand-in for the reading model says of the case in hand: each thing by its words, as a request
// prints them, with the words of the lines of the case that show it.
export type Reading = {
  issues: [title: string, raisedBy: string[]][];
  flags: [flag: string, matchedBy: string[]][];
  facts: [fact: string, statedBy: string[], gives: "ALL" | "PART"][];
  rules: [when: string, shownBy: string[], waitsOn: string[]][];
  // The claims of the base that state a point of law, each by its statement, with the wordings of the points.
  claims?: [statement: string, states: string[]][];
};
const numbered = (opens: string, closes: string) => (prompt: string, words: string) => {
  const line = prompt.split("\n").find((l) => l.startsWith(opens) && l.includes(words));
  if (!line) throw new Error(`the request has no line that opens with ${opens} and holds "${words}"`);
  return Number(line.slice(opens.length, line.indexOf(closes)));
};
const reads = (p: string, reading: Reading) => {
  const [item, asked] = [(words: string) => numbered("[", "]")(p, words), (words: string) => numbered("Q", ".")(p, words)];
  return {
    issues: reading.issues.map(([title, by]) => ({ template: numbered("Template T", ":")(p, title), raised_by: by.map(item) })),
    red_flags: reading.flags.map(([words, by]) => ({ flag: numbered("R", ".")(p, words), matched_by: by.map(item) })),
    required_facts: reading.facts.map(([words, by, gives]) => ({ fact: asked(words), stated_by: by.map(item), gives })),
    escalations: reading.rules.map(([when, by, waitsOn]) => ({ rule: numbered("E", ".")(p, when), shown_by: by.map(item), waits_on: waitsOn.map(asked) })),
  };
};

// What the stand-in says when the law is brought under the issues: the claims the reading names, each under
// the points it states, by the numbers the request gives them. It finds no fault with a sentence.
const brings = (p: string, reading: Reading) => {
  const numberOf = (opens: string, ends: string) => {
    const line = p.split("\n").find((l) => l.startsWith(opens) && l.endsWith(ends));
    if (!line) throw new Error(`the request has no line that opens with ${opens} and ends with "${ends}"`);
    return Number(/\d+/.exec(line)![0]);
  };
  const picked = new Map<number, number[]>();
  for (const [statement, states] of reading.claims ?? []) {
    for (const point of states.map((words) => numberOf("P", `. ${words}`))) picked.set(point, [...(picked.get(point) ?? []), numberOf("C", `: ${statement}`)]);
  }
  return { points: [...picked].map(([point, claims]) => ({ point, claims })), states_law: [], forbidden: [] };
};

// A library with every template of the repo, and the way to put a case through it.
export async function library() {
  const db: PGlite = await freshDb();
  for (const id of new Set(templates.flatMap((t) => t.sources.flatMap((s) => s.passages.map((p) => p.source))))) {
    const card = parseCard(cardOf(id));
    await addSourceVersion(db, card, readFileSync(join(REPO, card.file)));
  }
  await addMissingPassages(db);
  await loadTemplates(db, files);
  // The model that checks a text for identifying data finds none in these made-up cases. The base holds no
  // claim unless a test puts one there, so the model that brings the law under the issues picks what the
  // reading names and nothing else. `read`: how the stand-in reads the case in hand; a case can be entered
  // without one. `opinion`: what the other vendor's model answers.
  const models = (read?: Reading, opinion?: Script["opinion"]) => gateway(db, scripted({
    answer: (prompt, ask) => {
      if (ask.work !== "analysing" && ask.work !== "grounding") return { hits: [] };
      if (!read) throw new Error("the stand-in was given no reading of the case");
      return ask.work === "analysing" ? reads(prompt, read) : brings(prompt, read);
    },
    opinion,
  }));
  // A case built through the app's own functions, then analysed as the stand-in reads it.
  async function analysed(title: string, roles: Role[], parts: (ids: number[]) => [Kind, Typed][], facts: NewFact[], read: Reading) {
    const id = await createCase(db, models(), title);
    const parties: number[] = [];
    for (const role of roles) parties.push((await addParty(db, id, role)).id);
    // A holding names its class, which is made first.
    let made: number | undefined;
    for (const [kind, typed] of parts(parties)) made = await savePart(db, models(), id, kind, kind === "holding" ? { ...typed, class_id: made } : typed).then((n) => (kind === "class" ? n : made));
    for (const f of facts) await addFact(db, models(), id, f);
    const analysis = await analyseCase(db, models(read), id);
    return { id, a: (await getAnalysis(db, id, analysis)) as Analysis };
  }
  // The passage the library holds at a place.
  const passageAt = async (source: string, place: string) =>
    (await db.query<{ id: string }>(`select p.id from passages p join source_versions v on v.id = p.source_version_id where v.source_id = $1 and p.anchor = $2`, [source, place])).rows[0].id;
  // A claim put into the base, for the kind of case a template is for: its words rest on the passage they
  // are quoted from.
  const claimOn = async (t: Template, source: string, place: string, statement: string, quote: string) =>
    createClaim(db, { statement, type: "TAX", topics: [t.topic], asOf: "2026-11-15" }, [{ passageId: await passageAt(source, place), relation: "SUPPORTS", quote }]);
  return { db, analysed, models, claimOn, passageAt };
}
