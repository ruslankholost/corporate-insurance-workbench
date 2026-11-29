#!/usr/bin/env node
// Has the embedding model read every searchable passage it has not read yet, so the search can find by meaning.
// It costs money, so it runs apart from the loader. Without --run it only says how much waits and what that
// will cost. Safe to run again, and to stop: what has come back is stored.
// Usage: node --env-file=.env.local scripts/embed-passages.ts [--run]
import { EMBEDDING_MODEL, PRICE, gateway, spend } from "../src/lib/gateway.ts";
import { PASSAGE_EMBEDDING, embedPassages, waitingToEmbed } from "../src/lib/search.ts";

const { db } = await import("../src/lib/db.ts");
const count = (n: number) => n.toLocaleString("en-CA");
try {
  const waiting = await waitingToEmbed(db());
  if (waiting.passages === 0) {
    console.log("No passage is waiting: the embedding model has read every searchable passage with words of its own.");
    process.exit(0);
  }
  // ponytail: 3.5 characters to a token, so the estimate runs a little high (Google counted 3.7 when it read 3,719
  // passages of this library).
  const tokens = Math.ceil(waiting.characters / 3.5);
  const price = PRICE[EMBEDDING_MODEL].in;
  console.log(`${count(waiting.passages)} passages wait to be read by ${EMBEDDING_MODEL}: about ${(tokens / 1e6).toFixed(1)} million tokens, about $${((tokens * price) / 1e6).toFixed(2)} at $${price.toFixed(2)} per million.`);
  if (!process.argv.includes("--run")) {
    console.log("Nothing was sent. Run again with --run to send them.");
    process.exit(0);
  }
  const started = Date.now();
  let said = 0;
  const read = await embedPassages(db(), gateway(db()), (done) => {
    if (done - said < 5000) return;
    said = done;
    console.log(`${count(done)} of ${count(waiting.passages)} read, ${Math.round((Date.now() - started) / 1000)} s.`);
  });
  const line = (await spend(db())).lines.find((l) => l.purpose === PASSAGE_EMBEDDING);
  console.log(`${count(read)} passages read in ${Math.round((Date.now() - started) / 1000)} s. Passage embedding this month: ${count(line?.inputTokens ?? 0)} tokens, $${(line?.cost ?? 0).toFixed(2)}.`);
  process.exit(0);
} catch (e) {
  console.error(`STOPPED: ${(e as Error).message}`);
  process.exit(1);
}
