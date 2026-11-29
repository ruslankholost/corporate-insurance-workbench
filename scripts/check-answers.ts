#!/usr/bin/env node
// An on-demand run of the reference questions, not part of the tests and no gate for a commit: the questions in
// evals/answers.json are put to the live library through the real models and the app's own path, each answer is
// held against what its question expects, and the run is scored. Before a model is paid for, every place the
// questions name is looked up in the library, so that what is expected is what a saved source says. A full run
// adds a line with its scores to evals/scores.jsonl and prints them beside those of the run before. Run it when
// the model, its settings, its instructions or the search change.
// Nothing is added to the history of questions; the calls are in the model log. A full run of thirty questions
// costs about four and a half dollars and takes about four minutes.
// Usage: node --env-file=.env.local scripts/check-answers.ts [places | number of a question, from 1]
//   places: only look the expected words up in the library; no model is asked and nothing is spent.
//   a number: put that one question; the scores of a part of the set are printed and not kept.
import { execSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANSWER_PROMPT, answerTo } from "../src/lib/answers.ts";
import { torontoDay } from "../src/lib/checks.ts";
import { ANSWERING_MODEL, gateway } from "../src/lib/gateway.ts";
import { BEHAVIOURS, judge, locate, readReferences, tally, type Scores, type Tally } from "../src/lib/reference.ts";

// So many questions are with the models at a time.
const AT_ONCE = 4;
const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
// ponytail: the scores are kept in a file of the repo, one line a run, and read here. A table and a screen when
// the owner wants to look at them in the app.
const KEPT = join(repo, "evals", "scores.jsonl");

const all = readReferences(readFileSync(join(repo, "evals", "answers.json"), "utf8"));
// A mistyped argument must not start a paid run of the whole set.
const [said] = process.argv.slice(2);
const only = Number(said);
if (said !== undefined && said !== "places" && !(Number.isInteger(only) && only >= 1 && only <= all.length)) {
  console.log(`Usage: check-answers.ts [places | number of a question, 1 to ${all.length}]`);
  process.exit(1);
}
const whole = said === undefined;
const references = Number.isInteger(only) ? [all[only - 1]] : all;

const { db } = await import("../src/lib/db.ts");
const live = db();
const { placed, problems } = await locate(live, references);
const places = references.flatMap((r) => r.expect.flatMap((e) => e.at)).length;
console.log(`${places - problems.length} of ${places} places hold the words the questions expect there.`);
for (const problem of problems) console.log(`   ${problem}`);
// A run against expectations the sources do not carry would say nothing.
if (problems.length) process.exit(1);
if (said === "places") process.exit(0);

const started = new Date();
// The answer is made and checked as the app makes it, and is not kept in the history. A provider that fails is
// asked once more; a run with a question left unanswered is not scored.
const put = async (ask: string) => {
  const began = Date.now();
  const once = () => answerTo(live, gateway(live), ask);
  return { answer: await once().catch(once), seconds: Math.round((Date.now() - began) / 1000) };
};
const made: Awaited<ReturnType<typeof put>>[] = [];
let next = 0;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (next < placed.length) {
    const i = next++;
    made[i] = await put(placed[i].ask);
  }
})).catch((e: Error) => {
  console.log(`\nThe run stopped and nothing was kept: ${e.message}`);
  process.exit(1);
});

const run = placed.map((reference, i) => ({ reference, number: all.indexOf(references[i]) + 1, ...made[i], judged: judge(reference, made[i].answer) }));
for (const { reference, number, answer: { asOf, outcome, body }, seconds, judged } of run) {
  console.log(`\n== ${number}. [${reference.topic}] ${reference.ask}`);
  console.log(`   ${judged.problems.length ? "MISSED" : "ok"} · expected ${BEHAVIOURS[reference.behaviour]} · ${outcome} · law as of ${asOf} · confidence ${body.confidence ?? "none"} · ${body.check.checked} checked, ${body.check.downgraded} unverified · ${body.retrieved.length} passages read · ${seconds} s`);
  for (const problem of judged.problems) console.log(`   MISSED: ${problem}`);
  console.log(`   ${body.notInForce ? `[rests only on ${body.notInForce} material] ` : ""}${body.direct || "(no direct answer kept)"}`);
  for (const s of body.sentences) {
    console.log(`   - [${s.kind}${s.kind !== s.said ? `, given as ${s.said}` : ""}${s.notInForce ? `, ${s.notInForce}` : ""}] ${s.text}${s.claims.length ? ` (claims ${s.claims.join(", ")})` : ""}`);
    for (const e of s.evidence) {
      const p = body.retrieved[e.passage - 1];
      // A quote that was not found is printed whole: where it parts from the passage is what one looks for.
      const shown = e.found && e.quote.length > 110 ? `${e.quote.slice(0, 110)}…` : e.quote;
      console.log(`       ${e.found ? "found    " : "NOT FOUND"} ${p ? `${p.sourceId} ${p.place} [${p.standing}]` : `passage ${e.passage}?`}: "${shown}"`);
    }
  }
  const lists: [string, string[]][] = [["assumes", body.assumptions], ["missing", body.missing], ["otherwise", body.alternatives], ["confirm with", body.escalations.map((e) => `${e.role}: ${e.reason}`)], ["do not say", body.forbidden]];
  for (const [title, items] of lists) for (const item of items) console.log(`   ${title}: ${item}`);
}

const scores = tally(run.map((r) => r.judged));
// The last full run kept, to read the new scores against.
const before: (Scores & { at: string }) | undefined = whole && existsSync(KEPT) ? readFileSync(KEPT, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)).at(-1) : undefined;
const count = ([met, of]: Tally) => `${met} of ${of}${of ? ` (${Math.round((100 * met) / of)}%)` : ""}`;
const MEASURES = [
  ["citationCorrectness", "Citation correctness: quotes found in the stored text of the passage named or of its provision"],
  ["citationCompleteness", "Citation completeness: expected places the answers quote"],
  ["retrievalRecall", "Retrieval recall: expected places among the passages given to the model"],
  ["obsoleteRejection", "Rejection of obsolete law: rules not in force named as such, in a sentence of their own"],
  ["abstentionAccuracy", "Abstention accuracy: answered or abstained as expected"],
  ["abstentions", "   of these, abstained where the library holds no answer"],
] as const;
console.log(`\n${scores.passed} of ${scores.questions} questions came out as expected${before ? `; in the run of ${torontoDay(new Date(before.at))}, ${before.passed} of ${before.questions}` : ""}.`);
for (const [measure, title] of MEASURES) console.log(`   ${title}: ${count(scores[measure])}${before ? `; the run before: ${count(before[measure])}` : ""}`);
const dollars = (await live.query<{ cost: number }>("select coalesce(sum(cost_usd), 0)::float8 as cost from model_calls where at >= $1", [started])).rows[0].cost;
const seconds = Math.round((Date.now() - started.getTime()) / 1000);
console.log(`   ${ANSWERING_MODEL}, ${ANSWER_PROMPT}: ${seconds} s and ${dollars.toFixed(2)} dollars for the model calls made in that time.`);

if (whole) {
  const git = (command: string) => execSync(`git ${command}`, { cwd: repo, encoding: "utf8" }).trim();
  // The commit the run was made on; with a plus when what answers, or the questions, had changes not yet committed.
  const commit = `${git("rev-parse --short HEAD")}${git("status --porcelain -- src evals/answers.json") ? "+" : ""}`;
  const missed = run.flatMap(({ reference, judged }) => (judged.problems.length ? [{ ask: reference.ask, problems: judged.problems }] : []));
  appendFileSync(KEPT, `${JSON.stringify({ at: started.toISOString(), commit, model: ANSWERING_MODEL, prompt: ANSWER_PROMPT, ...scores, dollars: Number(dollars.toFixed(2)), seconds, missed })}\n`);
  console.log("   Kept as a line of evals/scores.jsonl.");
}
process.exit(0);
