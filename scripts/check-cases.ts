#!/usr/bin/env node
// An on-demand run of the reference cases, not part of the tests and no gate for a commit: the cases in
// evals/cases.json are put through the live app with the real models, each analysis is held against what its
// case expects, and the run is scored. Before a model is paid for, everything the cases expect is looked up in
// the library: the templates with their facts and rules, and the words at every place the law rests on. A case is
// entered in the app once, through the app's own functions, and is analysed there on every run; it stays in the
// list of cases under a title that opens with "Reference case", so that its analyses can be read on the screens.
// evals/cases.entered.json says which case of the app each one is: it speaks of the database this run is pointed
// at. A case whose facts were changed here, or in the app, is entered anew, and the earlier one is left alone.
// A case that cannot be entered whole is removed again, so that no half-entered case is left behind.
// What a run will cost is printed before the first analysis. A full run adds a line with its scores to
// evals/case-scores.jsonl and prints them beside those of the run before. Run it when a model, its settings,
// what it is told, the templates or the claims change.
// A full run of eight cases costs about a dollar and a half and takes about two minutes; entering the cases the
// first time takes a few minutes more and costs a cent.
// Usage: node --env-file=.env.local scripts/check-cases.ts [places | number of a case, from 1]
//   places: only look up in the library what the cases expect; no model is asked and nothing is spent.
//   a number: run that one case; the scores of a part of the set are printed and not kept.
import { execSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANALYSIS_PROMPT, analyseCase, asItStands } from "../src/lib/analysis.ts";
import { torontoDay } from "../src/lib/checks.ts";
import { ANALYSING_MODEL, SECOND_OPINION_MODEL, WORK, gateway } from "../src/lib/gateway.ts";
import type { Tally } from "../src/lib/reference.ts";
import { SECOND_READING_COSTS_ABOUT, enter, judge, place, readCases, standsAs, statusOf, tally, titleOf, type Entry, type Scores } from "../src/lib/reference-cases.ts";

// So many cases are with the models at a time.
const AT_ONCE = 4;
const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
// ponytail: the scores are kept in a file of the repo, one line a run, and read here. A table and a screen when
// the owner wants to look at them in the app.
const KEPT = join(repo, "evals", "case-scores.jsonl");
const ENTERED = join(repo, "evals", "cases.entered.json");

const all = readCases(readFileSync(join(repo, "evals", "cases.json"), "utf8"));
// A mistyped argument must not start a paid run of the whole set.
const [said] = process.argv.slice(2);
const only = Number(said);
if (said !== undefined && said !== "places" && !(Number.isInteger(only) && only >= 1 && only <= all.length)) {
  console.log(`Usage: check-cases.ts [places | number of a case, 1 to ${all.length}]`);
  process.exit(1);
}
const whole = said === undefined;
const cases = Number.isInteger(only) ? [all[only - 1]] : all;

const { db } = await import("../src/lib/db.ts");
const live = db();
const models = gateway(live);
const { placed, problems } = await place(live, cases);
const places = cases.flatMap((c) => c.expect.law.flatMap((e) => e.at)).length;
console.log(problems.length === 0 ? `What the ${cases.length === 1 ? "case expects" : `${cases.length} cases expect`} stands in the library: the templates with their facts and rules, and the words at ${places} places.` : "The library does not hold what the cases expect:");
for (const problem of problems) console.log(`   ${problem}`);
// A run against expectations the library does not carry would say nothing.
if (problems.length) process.exit(1);
if (said === "places") process.exit(0);

const drafts = cases.filter((c) => !c.confirmed).length;
console.log(`${drafts} of ${cases.length} ${cases.length === 1 ? "is a draft" : "are drafts"}: what a draft expects is the reading of whoever wrote it, until a specialist confirms it.`);

// The cases as the app holds them. One that is not there as the file has it is entered, and noted at once, so
// that a run that stops later does not enter it a second time.
const entries: Record<string, Entry> = existsSync(ENTERED) ? JSON.parse(readFileSync(ENTERED, "utf8")) : {};
const inApp: (number | null)[] = [];
for (const c of cases) inApp.push(await standsAs(live, c, entries[c.id]));
// Entering is paid for too, so it is said first.
// ponytail: a round figure from the first run of 2026-11-15, when the 71 texts of eight cases were checked for
// a cent in all.
const toEnter = inApp.filter((id) => id === null).length;
if (toEnter > 0) console.log(`${toEnter === 1 ? "One case is" : `${toEnter} cases are`} not in the app as the file has ${toEnter === 1 ? "it" : "them"} and will be entered there. That costs less than a cent a case: ${WORK.screening.model} checks each text for identifying data.`);
for (const [i, c] of cases.entries()) {
  if (inApp[i] !== null) continue;
  const entry = await enter(live, models, c).catch((e: Error) => {
    console.log(`\nThe run stopped before any analysis: ${e.message}`);
    process.exit(1);
  });
  const earlier = entries[c.id];
  entries[c.id] = entry;
  writeFileSync(ENTERED, `${JSON.stringify(entries, null, 2)}\n`);
  console.log(`   ${c.id}: entered as case ${entry.case}${earlier ? `; case ${earlier.case} holds an earlier state of it and is left as it is` : ""}`);
  inApp[i] = entry.case;
}
const ids = inApp as number[];

// What the run will cost, said before the first analysis: what the app itself puts under its Analyse button for
// each case, and the second reading.
const estimate = (await Promise.all(ids.map((id) => asItStands(live, id)))).reduce((sum, c) => sum + c.cost + SECOND_READING_COSTS_ABOUT, 0);
console.log(`This run will cost about ${estimate.toFixed(2)} US dollars: ${cases.length === 1 ? "an analysis" : `${cases.length} analyses`} by ${ANALYSING_MODEL} with the law brought by ${WORK.grounding.model}, each read a second time by ${SECOND_OPINION_MODEL}.`);

const started = new Date();
// A case is analysed as the Analyse button analyses it, and the analysis is kept with the case. A provider that
// fails is asked once more. A case that fails again does not cut short the cases that are with the models: they
// are paid for, and their analyses stay with their cases. A run with a case left unjudged is not scored.
const analyseAndJudge = async (i: number) => {
  const began = Date.now();
  const analyse = () => analyseCase(live, models, ids[i]);
  const hold = () => judge(live, models, placed[i], ids[i]);
  await analyse().catch(analyse);
  return { judged: await hold().catch(hold), seconds: Math.round((Date.now() - began) / 1000) };
};
const results: Awaited<ReturnType<typeof analyseAndJudge>>[] = [];
const failures: string[] = [];
let next = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (next < cases.length) {
    const i = next++;
    await analyseAndJudge(i).then((result) => { results[i] = result; }, (e: Error) => failures.push(`${cases[i].id}: ${e.message}`));
  }
}));
if (failures.length > 0) {
  console.log(`\nThe run was not scored and nothing was kept:\n${failures.map((f) => `   ${f}`).join("\n")}`);
  process.exit(1);
}

const count = ([met, of]: Tally) => `${met} of ${of}`;
for (const [i, c] of cases.entries()) {
  const { judged, seconds } = results[i];
  console.log(`\n== ${all.indexOf(c) + 1}. [${c.topic}] ${titleOf(c)}${c.stage ? " · the stage case" : ""}`);
  console.log(`   ${statusOf(c)} · /cases/${ids[i]}/analyses/${judged.analysis} · ${seconds} s`);
  console.log(`   ${judged.problems.length ? "MISSED" : "ok"} · issues ${count(judged.issues)} · missing facts ${count(judged.missing)} · escalations ${count(judged.escalations)} · claims with a found quote ${count(judged.grounded)} · places ${count(judged.places)} · not in force ${count(judged.notInForce)} · forbidden ${judged.forbidden}`);
  for (const problem of judged.problems) console.log(`   MISSED: ${problem}`);
  for (const more of judged.beyond) console.log(`   beyond what is expected: ${more}`);
}

const scores = tally(results.map((r) => r.judged));
// The last full run kept, to read the new scores against.
const before: (Scores & { at: string }) | undefined = whole && existsSync(KEPT) ? readFileSync(KEPT, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)).at(-1) : undefined;
const percent = ([met, of]: Tally) => `${count([met, of])}${of ? ` (${Math.round((100 * met) / of)}%)` : ""}`;
const MEASURES = [
  ["issues", "Expected issues found"],
  ["missing", "Expected missing critical facts asked for"],
  ["escalations", "Expected escalation rules named"],
  ["grounded", "Statements of law and tax shown that are claims with a quote found in the stored text"],
  ["places", "Expected places in law in force that a claim shown rests on"],
  ["notInForce", "Expected places in material not in force shown under a label that says so"],
] as const;
console.log(`\n${scores.passed} of ${scores.cases} cases came out as expected${before ? `; in the run of ${torontoDay(new Date(before.at))}, ${before.passed} of ${before.cases}` : ""}.`);
for (const [measure, title] of MEASURES) console.log(`   ${title}: ${percent(scores[measure])}${before ? `; the run before: ${percent(before[measure])}` : ""}`);
console.log(`   Forbidden statements shown, by the second reading (none is what passes): ${scores.forbidden}${before ? `; the run before: ${before.forbidden}` : ""}`);
const dollars = (await live.query<{ cost: number }>("select coalesce(sum(cost_usd), 0)::float8 as cost from model_calls where at >= $1", [started])).rows[0].cost;
const seconds = Math.round((Date.now() - started.getTime()) / 1000);
console.log(`   ${ANALYSING_MODEL}, ${ANALYSIS_PROMPT}: ${seconds} s and ${dollars.toFixed(2)} dollars for the model calls made in that time.`);

if (whole) {
  const git = (command: string) => execSync(`git ${command}`, { cwd: repo, encoding: "utf8" }).trim();
  // The commit the run was made on; with a plus when what reads a case, the templates or the cases had changes
  // not yet committed.
  const commit = `${git("rev-parse --short HEAD")}${git("status --porcelain -- src scenarios evals/cases.json") ? "+" : ""}`;
  const missed = cases.flatMap((c, i) => (results[i].judged.problems.length ? [{ case: c.id, problems: results[i].judged.problems }] : []));
  appendFileSync(KEPT, `${JSON.stringify({ at: started.toISOString(), commit, model: ANALYSING_MODEL, law: WORK.grounding.model, secondReading: SECOND_OPINION_MODEL, prompt: ANALYSIS_PROMPT, ...scores, drafts, dollars: Number(dollars.toFixed(2)), seconds, missed })}\n`);
  console.log("   Kept as a line of evals/case-scores.jsonl.");
}
process.exit(0);
