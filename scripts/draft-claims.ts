#!/usr/bin/env node
// Has the model draft claims from every source filed under the topics named, or from one source. The claims that
// are kept wait in the reading queue. It costs money, so without --run it only says what waits and what reading it
// is expected to cost. Safe to stop (Ctrl-C lets the requests that are out come back) and to run again: a stretch
// the model has been through is not read twice.
// Usage: node --env-file=.env.local scripts/draft-claims.ts [--topic buy-sell]... [--source ca-ita-full] [--run]
// With neither a topic nor a source: the four first topics.
import { fileClaims } from "../src/lib/concepts.ts";
import { CLAIM_DRAFTING, draftClaims, waitingToDraft, type Scope } from "../src/lib/drafting.ts";
import { gateway, spend } from "../src/lib/gateway.ts";
import { TOPICS, type Topic } from "../src/lib/sources.ts";

const FIRST_FOUR: Topic[] = ["buy-sell", "key-person", "corporate-surplus", "estate-liquidity"];

const { db } = await import("../src/lib/db.ts");
const count = (n: number) => n.toLocaleString("en-CA");
// The values given after every --name on the command line.
const given = (name: string) => process.argv.flatMap((arg, i) => (arg === name && process.argv[i + 1] ? [process.argv[i + 1]] : []));
try {
  const [source] = given("--source");
  const topics = given("--topic");
  const unknown = topics.filter((t) => !Object.hasOwn(TOPICS, t));
  if (unknown.length) throw new Error(`${unknown.join(", ")}: not a topic; use one of ${Object.keys(TOPICS).join(", ")}`);
  if (source && topics.length) throw new Error("name a source or topics, not both");
  const scope: Scope = source ? { source } : { topics: topics.length ? (topics as Topic[]) : FIRST_FOUR };
  const named = "source" in scope ? scope.source : scope.topics.join(", ");

  const waiting = await waitingToDraft(db(), scope);
  if (waiting.passages === 0) {
    console.log(`Nothing waits in ${named}: no current source with passages the model has not been through.`);
    process.exit(0);
  }
  console.log(`${named}: ${count(waiting.passages)} passages of ${count(waiting.sources)} sources wait, about ${count(waiting.requests)} requests to ${waiting.model}.`);
  console.log(`Estimated: ${(waiting.inputTokens / 1e6).toFixed(2)} million tokens in, ${(waiting.outputTokens / 1e6).toFixed(2)} million out, about $${waiting.cost.toFixed(2)}.`);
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
  let said = 0;
  const report = await draftClaims(db(), gateway(db()), scope, () => stopping, (so) => {
    if (so.stretches - said < 20) return;
    said = so.stretches;
    console.log(`${count(so.stretches)} stretches read, ${count(so.kept)} claims kept of ${count(so.proposed)} proposed, ${count(so.failed)} failed, ${Math.round((Date.now() - started) / 1000)} s.`);
  });
  const line = (await spend(db())).lines.find((l) => l.purpose === CLAIM_DRAFTING);
  console.log(`${stopping ? "Stopped" : "Done"} in ${Math.round((Date.now() - started) / 1000)} s: ${count(report.stretches)} stretches read, ${count(report.proposed)} statements proposed, ${count(report.kept)} kept.`);
  console.log(`Discarded: ${count(report.unquoted)} whose quote is not in the passage, ${count(report.unbacked)} that would not be source-backed, ${count(report.duplicates)} already there.`);
  if (report.failed) console.log(`The model failed on ${count(report.failed)} stretches (${report.failure}). They were not read; run again to read them.`);
  // What was kept is filed under concepts, with whatever else waits to be filed.
  if (report.kept > 0) {
    const filed = await fileClaims(db(), gateway(db()), () => stopping);
    console.log(`Filed under concepts: ${count(filed.claims)} claims in ${count(filed.links)} places${filed.failed ? `; ${count(filed.failed)} requests failed (${filed.failure}), their claims wait` : ""}.`);
  }
  console.log(`Claim drafting this month: ${count(line?.calls ?? 0)} calls, ${count(line?.inputTokens ?? 0)} tokens in, ${count(line?.outputTokens ?? 0)} out, $${(line?.cost ?? 0).toFixed(2)}.`);
  const left = await waitingToDraft(db(), scope);
  if (left.passages > 0) console.log(`${count(left.passages)} passages still wait, about $${left.cost.toFixed(2)}. Run again to go on.`);
  process.exit(0);
} catch (e) {
  console.error(`STOPPED: ${(e as Error).message}`);
  process.exit(1);
}
