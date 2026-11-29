#!/usr/bin/env node
// An on-demand check of the search by meaning, not part of the tests: it asks the live library the plain-language
// questions in evals/search.json through the real models and says where the expected passages came out.
// Each question costs a fraction of a cent and lands in the model log like any other search.
// Usage: node --env-file=.env.local scripts/check-search.ts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gateway } from "../src/lib/gateway.ts";
import { search } from "../src/lib/search.ts";

type Question = { ask: string; expect: { source: string; anchor: string }[] };
// The passages expected for a question may come out among this many first results.
const WITHIN = 10;

const { db } = await import("../src/lib/db.ts");
const questions: Question[] = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "evals", "search.json"), "utf8"));
let passed = 0;
for (const question of questions) {
  const started = Date.now();
  const found = await search(db(), question.ask, {}, gateway(db()));
  // An expected passage, or a passage inside it: "83-2" is met by 83(2) and by 83(2)(b).
  const places = question.expect.map((e) => found.hits.findIndex((h) => h.sourceId === e.source && (h.anchor === e.anchor || h.anchor.startsWith(`${e.anchor}-`))) + 1);
  const ok = places.some((place) => place >= 1 && place <= WITHIN);
  passed += Number(ok);
  console.log(`${ok ? "found " : "MISSED"} ${question.ask}`);
  console.log(`       ${question.expect.map((e, i) => `${e.source} ${e.anchor}: ${places[i] ? `no. ${places[i]}` : "not on the first page"}`).join("; ")}`);
  console.log(`       first: ${found.hits[0] ? `${found.hits[0].title} ${found.hits[0].place}`.trim() : "nothing"}; meaning ${found.meaning}, ${found.reranked ? "ordered by the model" : "not ordered by the model"}, ${Date.now() - started} ms`);
}
console.log(`${passed} of ${questions.length} questions brought an expected passage into the first ${WITHIN}.`);
process.exit(passed === questions.length ? 0 : 1);
