#!/usr/bin/env node
// An on-demand check with the real models, not part of the tests and no gate for a commit: the stage case,
// entered through the interview as a client would answer it, is reviewed as the second step of a case reviews
// it, and what the review raises is held against the stage case entered the old way (evals/cases.json, as the
// live app holds it: evals/cases.entered.json, which scripts/check-cases.ts writes).
// The interview asks six questions and writes no free text, so the case it enters holds less than the one
// entered by hand. The check says which issues and which problems both ways raise, and which only one does.
// The case is entered in the app once, through the operations the screens call, and stays in the list of
// cases as an example under a title that says what it is; a later run reviews it anew.
// What the run will cost is printed before the model is asked. One review: about twenty cents and half a minute.
// Run it when the questions of the interview, the templates, the model or what it is told change.
// Usage: node --env-file=.env.local scripts/check-interview.ts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ANALYSIS_PROMPT, analyseCase, asItStands, getAnalysis } from "../src/lib/analysis.ts";
import { answer } from "../src/lib/case-interview.ts";
import { casePath, workOut } from "../src/lib/case-path.ts";
import { OWN_WORDS, createCase } from "../src/lib/cases.ts";
import { ANALYSING_MODEL, WORK, gateway } from "../src/lib/gateway.ts";
import { readCases, type Entry } from "../src/lib/reference-cases.ts";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const TITLE = "Reference case: the stage case, entered by the interview";
// What the owners of the stage case would answer: two owners with half each, an agreement older than two
// years, policies of the company for two million each, and shares last valued more than two years ago.
const ANSWERS: [question: string, value: string][] = [["owners", "2"], ["split", "EQUAL"], ["agreement", "OLDER"], ["insurance", "COMPANY"], ["amount", "2000000"], ["value", "EARLIER"]];
const WORKING = { lang: "en", presenting: false } as const;

const stage = readCases(readFileSync(join(repo, "evals", "cases.json"), "utf8")).find((c) => c.stage);
if (!stage) throw new Error("evals/cases.json has no stage case");
const entries: Record<string, Entry> = JSON.parse(readFileSync(join(repo, "evals", "cases.entered.json"), "utf8"));
const { db } = await import("../src/lib/db.ts");
const live = db();

// The stage case entered the old way, with the analysis the app keeps of it.
const oldWay = entries[stage.id]?.case;
const kept = oldWay === undefined ? null : await getAnalysis(live, oldWay);
if (!oldWay || !kept) {
  console.log("The stage case entered the old way has no analysis in this database: run scripts/check-cases.ts first.");
  process.exit(1);
}

// The same case through the interview. It is looked for by its title, and entered when it is not there: an
// example from the start, since the app lets nobody make an example of a case afterwards, under a title of
// the app's own words, and then answered question by question through the operation the screens call.
async function enterIt(): Promise<number> {
  const id = await createCase(live, OWN_WORDS, TITLE, { topic: "PARTNERS", example: true });
  for (const [question, value] of ANSWERS) await answer(live, id, question, value);
  console.log(`Entered through the interview as case ${id}: no model is asked for that.`);
  return id;
}
const found = (await live.query<{ id: number }>(`select id::int as id from cases where title = $1 order by id desc limit 1`, [TITLE])).rows[0];
const asked = found?.id ?? (await enterIt());

const { cost, refusal } = await asItStands(live, asked);
if (refusal) {
  console.log(`The case cannot be reviewed: ${refusal}`);
  process.exit(1);
}
console.log(`This run will cost about ${cost.toFixed(2)} US dollars: one analysis by ${ANALYSING_MODEL} with the law brought by ${WORK.grounding.model}.`);

const started = Date.now();
const spentBefore = (await live.query<{ cost: number }>(`select coalesce(sum(cost_usd), 0)::float8 as cost from model_calls where case_id = $1`, [asked])).rows[0].cost;
// Reviewed as the step reviews it: the analysis, paid for the case, and then the figures the case gives every
// input for. A provider that fails is asked once more.
const analyse = () => analyseCase(live, gateway(live).forCase(asked), asked);
await analyse().catch(analyse);
await workOut(live, asked);
const spent = (await live.query<{ cost: number }>(`select coalesce(sum(cost_usd), 0)::float8 as cost from model_calls where case_id = $1`, [asked])).rows[0].cost - spentBefore;

const [mine, theirs] = [(await getAnalysis(live, asked))!, kept];
const shown = async (id: number) => (await casePath(live, id, WORKING))?.review ?? null;
const [stepAsked, stepOld] = [await shown(asked), await shown(oldWay)];
const list = (items: string[]) => (items.length > 0 ? items.join(", ") : "none");
const apart = (a: string[], b: string[]) => a.filter((item) => !b.includes(item));
const compare = (what: string, old: string[], now: string[]) => {
  console.log(`\n${what}`);
  console.log(`   entered the old way (case ${oldWay}): ${list(old)}`);
  console.log(`   entered by the interview (case ${asked}): ${list(now)}`);
  const [onlyOld, onlyNow] = [apart(old, now), apart(now, old)];
  console.log(onlyOld.length + onlyNow.length === 0 ? "   The same." : `   Only the old way: ${list(onlyOld)}. Only the interview: ${list(onlyNow)}.`);
  return onlyOld.length + onlyNow.length === 0;
};
const sameIssues = compare("Issues (the templates the case calls for)", theirs.issues.map((i) => i.template), mine.issues.map((i) => i.template));
if (stepAsked && stepOld) {
  compare("Problems the second step shows", stepOld.problems.map((p) => p.id), stepAsked.problems.map((p) => p.id));
  const counted = (c: NonNullable<typeof stepAsked>["counters"]) => `${c.problems} problems, ${c.questions} open questions, ${c.specialists} specialists`;
  console.log(`\nCounters\n   the old way: ${counted(stepOld.counters)}\n   the interview: ${counted(stepAsked.counters)}`);
} else {
  console.log(`\nThe second step has no review to show for ${stepAsked ? `case ${oldWay}: it changed since its analysis` : `case ${asked}`}.`);
}
console.log(`\nRed flags the interview case matched: ${list(mine.issues.flatMap((i) => i.redFlags.map((f) => `${i.template}/${f.id}`)))}`);
console.log(`What the checks dropped of what the model named: ${mine.dropped.length}`);
console.log(`\n${sameIssues ? "The interview raises the same issues as the case entered by hand." : "The interview does not raise the same issues as the case entered by hand."} Reading ${ANALYSIS_PROMPT}; the analysis of the old way was made under ${theirs.promptVersion} on ${theirs.madeAt.toISOString().slice(0, 10)}.`);
console.log(`Spent ${spent.toFixed(2)} US dollars in ${Math.round((Date.now() - started) / 1000)} seconds.`);
process.exit(0);
