#!/usr/bin/env node
// Has the model file under concepts every claim it has not been through yet. It costs money, so without --run it
// only says how many claims wait and what filing them is expected to cost. Safe to stop (Ctrl-C lets the requests
// that are out come back) and to run again: a claim the model has been through is not asked about twice.
// Usage: node --env-file=.env.local scripts/file-claims.ts [--run]
import { CONCEPT_FILING, fileClaims, waitingToFile } from "../src/lib/concepts.ts";
import { gateway, spend } from "../src/lib/gateway.ts";

const { db } = await import("../src/lib/db.ts");
const count = (n: number) => n.toLocaleString("en-CA");
try {
  const waiting = await waitingToFile(db());
  if (waiting.claims === 0) {
    console.log("Nothing waits: the model has been through every claim.");
    process.exit(0);
  }
  console.log(`${count(waiting.claims)} claims wait to be filed under concepts: about ${count(waiting.requests)} requests to ${waiting.model}, about $${waiting.cost.toFixed(2)}.`);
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
  const report = await fileClaims(db(), gateway(db()), () => stopping);
  // Every model that has filed has a line of its own in the month's spend; the month is the sum of them.
  const lines = (await spend(db())).lines.filter((l) => l.purpose === CONCEPT_FILING);
  const sum = (of: (l: (typeof lines)[number]) => number) => lines.reduce((n, l) => n + of(l), 0);
  console.log(`${stopping ? "Stopped" : "Done"} in ${Math.round((Date.now() - started) / 1000)} s: the model went through ${count(report.claims)} claims and filed them in ${count(report.links)} places.`);
  if (report.failed) console.log(`${count(report.failed)} requests failed (${report.failure}). Their claims still wait; run again to file them.`);
  console.log(`Concept filing this month: ${count(sum((l) => l.calls))} calls, ${count(sum((l) => l.inputTokens))} tokens in, ${count(sum((l) => l.outputTokens))} out, $${sum((l) => l.cost).toFixed(2)}.`);
  const left = await waitingToFile(db());
  if (left.claims > 0) console.log(`${count(left.claims)} claims still wait.`);
  process.exit(0);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
