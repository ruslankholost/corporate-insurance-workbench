#!/usr/bin/env node
// Asks the other vendor's model for a second opinion on every claim that rests on a passage and has no opinion
// yet. The claims it disagrees with or is unsure of then wait in the review queue. It costs money, so without
// --run it only says how many claims wait and what asking is expected to cost. Safe to stop (Ctrl-C lets the
// requests that are out come back) and to run again: a claim that has an opinion is not asked about twice.
// Usage: node --env-file=.env.local scripts/second-opinions.ts [--topic buy-sell]... [--first 50] [--run]
import { SECOND_OPINION_MODEL, gateway, spend } from "../src/lib/gateway.ts";
import { SECOND_OPINION, askSecondOpinion, opinionsCost, withoutOpinion } from "../src/lib/opinions.ts";
import { TOPICS, type Topic } from "../src/lib/sources.ts";

// How many requests are out at once.
const AT_ONCE = 4;

const { db } = await import("../src/lib/db.ts");
const count = (n: number) => n.toLocaleString("en-CA");
// The values given after every --name on the command line.
const given = (name: string) => process.argv.flatMap((arg, i) => (arg === name && process.argv[i + 1] ? [process.argv[i + 1]] : []));
try {
  const topics = given("--topic");
  const unknown = topics.filter((t) => !Object.hasOwn(TOPICS, t));
  if (unknown.length) throw new Error(`${unknown.join(", ")}: not a topic; use one of ${Object.keys(TOPICS).join(", ")}`);
  const first = given("--first").map(Number)[0];
  if (first !== undefined && !(Number.isSafeInteger(first) && first > 0)) throw new Error("--first takes a number of claims");

  const all = await withoutOpinion(db(), topics as Topic[]);
  const waiting = all.slice(0, first);
  if (waiting.length === 0) {
    console.log("Nothing waits: every claim that rests on a passage has a second opinion.");
    process.exit(0);
  }
  console.log(`${count(all.length)} claims have no second opinion yet${topics.length ? ` in ${topics.join(", ")}` : ""}${first ? `; the first ${count(waiting.length)} are asked about` : ""}.`);
  console.log(`Estimated: ${count(waiting.length)} requests to ${SECOND_OPINION_MODEL}, about $${opinionsCost(waiting.length).toFixed(2)}.`);
  if (!process.argv.includes("--run")) {
    console.log("Nothing was sent. Run again with --run to send them.");
    process.exit(0);
  }

  let stopping = false;
  process.on("SIGINT", () => {
    if (stopping) process.exit(130);
    stopping = true;
    console.log("Stopping once the requests that are out have come back. Ctrl-C again to stop at once.");
  });
  const started = Date.now();
  const models = gateway(db());
  const tally = { AGREE: 0, DISAGREE: 0, UNSURE: 0, failed: 0 };
  let failure: string | null = null;
  const asked = () => tally.AGREE + tally.DISAGREE + tally.UNSURE + tally.failed;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let id = waiting.shift(); id !== undefined && !stopping; id = waiting.shift()) {
      const verdict = await askSecondOpinion(db(), models, id).then((opinion) => opinion.verdict, (e: Error) => ((failure ??= e.message), "failed" as const));
      tally[verdict]++;
      if (asked() % 50 === 0) console.log(`${count(asked())} asked: ${count(tally.AGREE)} agreed, ${count(tally.DISAGREE)} disagreed, ${count(tally.UNSURE)} unsure, ${count(tally.failed)} failed, ${Math.round((Date.now() - started) / 1000)} s.`);
    }
  }));
  const line = (await spend(db())).lines.find((l) => l.purpose === SECOND_OPINION);
  console.log(`${stopping ? "Stopped" : "Done"} in ${Math.round((Date.now() - started) / 1000)} s: ${count(asked())} claims asked about. The model agreed with ${count(tally.AGREE)}, disagreed with ${count(tally.DISAGREE)} and was unsure of ${count(tally.UNSURE)}.`);
  if (tally.failed) console.log(`It failed on ${count(tally.failed)} (${failure}). They have no opinion; run again to ask about them.`);
  console.log(`Second opinions this month: ${count(line?.calls ?? 0)} calls, ${count(line?.inputTokens ?? 0)} tokens in, ${count(line?.outputTokens ?? 0)} out, $${(line?.cost ?? 0).toFixed(2)}.`);
  const left = (await withoutOpinion(db(), topics as Topic[])).length;
  if (left > 0) console.log(`${count(left)} claims still have no opinion, about $${opinionsCost(left).toFixed(2)}. Run again to go on.`);
  process.exit(0);
} catch (e) {
  console.error(`STOPPED: ${(e as Error).message}`);
  process.exit(1);
}
