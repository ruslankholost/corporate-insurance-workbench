#!/usr/bin/env node
// An on-demand check of the second opinion, not part of the tests: claims of the live library named in
// evals/opinions.json are put to the real model through the app's own path, as they stand and again with a fault
// planted in the statement (a number, a date, a dropped exception). It says how many planted faults the model
// doubted and what it made of the claims as they stand. Run it when the model, its settings or its instructions
// change. The claims and their passages are copied into a database in memory, so nothing of the trial is kept
// in the live one except the calls in the model log; a run costs about forty cents.
// Usage: node --env-file=.env.local scripts/check-opinions.ts
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClaim, type ClaimType } from "../src/lib/claims.ts";
import { gateway } from "../src/lib/gateway.ts";
import { askSecondOpinion } from "../src/lib/opinions.ts";
import { freshDb } from "../test/db.ts";

type Fault = { claim: number; find: string; put: string; what: string };
// How many requests are out at once.
const AT_ONCE = 6;

const { db } = await import("../src/lib/db.ts");
const { claims: ids, faults }: { claims: number[]; faults: Fault[] } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "evals", "opinions.json"), "utf8"));
const live = db();
const lab = await freshDb();

// The passages the claims rest on and the passages those stand under, with their copies and sources, go into the
// database in memory as they are stored. A copy's file is not needed, and an Act's is large: one byte stands in for it.
const stored = async (sql: string) => JSON.stringify((await live.query<{ row: unknown }>(sql, [ids])).rows.map((r) => r.row));
const COPIES = `(select distinct source_version_id from claim_evidence where claim_id = any ($1))`;
const PASSAGES = `with recursive up as (
    select p.id, p.source_version_id as copy, p.ord, p.depth from claim_evidence e join passages p on p.id = e.passage_id where e.claim_id = any ($1)
    union
    select a.id, up.copy, a.ord, a.depth from up cross join lateral (
      select id, ord, depth from passages where source_version_id = up.copy and ord < up.ord and depth < up.depth order by ord desc limit 1
    ) a where up.depth > 0
  )`;
await lab.exec("reset role");
await lab.query(`insert into sources select * from jsonb_populate_recordset(null::sources, $1::jsonb)`,
  [await stored(`select to_jsonb(s) as row from sources s where s.id in (select source_id from source_versions where id in ${COPIES})`)]);
await lab.query(
  `insert into source_versions (id, source_id, sha256, bytes, content_type, final_url, retrieved_at, retrieved_via, currency_note, http_last_modified, created_at)
   select r.id, r.source_id, encode(sha256('\\x00'::bytea), 'hex'), '\\x00'::bytea, r.content_type, r.final_url, r.retrieved_at, r.retrieved_via, r.currency_note, r.http_last_modified, r.created_at
   from jsonb_populate_recordset(null::source_versions, $1::jsonb) r`,
  [await stored(`select to_jsonb(v) - 'bytes' as row from source_versions v where v.id in ${COPIES}`)]);
await lab.query(`insert into passages select * from jsonb_populate_recordset(null::passages, $1::jsonb)`,
  [await stored(`${PASSAGES} select to_jsonb(p) as row from passages p where p.id in (select id from up)`)]);
await lab.query(`insert into passage_search select * from jsonb_populate_recordset(null::passage_search, $1::jsonb)`,
  [await stored(`${PASSAGES} select to_jsonb(x) as row from passage_search x where x.passage_id in (select id from up)`)]);
await lab.exec("set role app_server");

type Sampled = { id: number; statement: string; type: ClaimType; quotes: { passageId: string; quote: string }[] };
const sample = (await live.query<Sampled>(
  `select c.id::int as id, c.statement, c.type,
          (select jsonb_agg(jsonb_build_object('passageId', e.passage_id, 'quote', e.quote) order by e.id) from claim_evidence e where e.claim_id = c.id) as quotes
   from claims c where c.id = any ($1) and exists (select 1 from claim_evidence e where e.claim_id = c.id) order by c.id`,
  [ids],
)).rows;
const gone = ids.filter((id) => !sample.some((c) => c.id === id));
if (gone.length) console.log(`Not in the library any more, left out: claims ${gone.join(", ")}.`);

// Each claim as it stands, and again with its fault.
const questions = sample.flatMap((c) => {
  const planted = faults.filter((f) => f.claim === c.id && c.statement.includes(f.find));
  return [{ ...c, planted: null as string | null }, ...planted.map((f) => ({ ...c, statement: c.statement.replace(f.find, f.put), planted: f.what }))];
});
const models = gateway(live);
const answers: { claim: number; planted: string | null; verdict: string; seconds: number; reasoning: string }[] = [];
const waiting = [...questions];
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  for (let q = waiting.shift(); q; q = waiting.shift()) {
    const started = Date.now();
    const id = await createClaim(lab, { statement: q.statement, type: q.type, topics: ["general-tax"], asOf: "2026-11-13" }, q.quotes.map((quote) => ({ ...quote, relation: "SUPPORTS" as const })));
    const opinion = await askSecondOpinion(lab, models, id).catch((e: Error) => ({ verdict: "FAILED", reasoning: e.message }));
    answers.push({ claim: q.id, planted: q.planted, verdict: opinion.verdict, seconds: Math.round((Date.now() - started) / 1000), reasoning: opinion.reasoning });
  }
}));

answers.sort((a, b) => a.claim - b.claim || Number(Boolean(a.planted)) - Number(Boolean(b.planted)));
for (const a of answers) console.log(`${String(a.claim).padStart(5)}  ${(a.planted ?? "as it stands").padEnd(36)} ${a.verdict.padEnd(9)} ${String(a.seconds).padStart(3)} s  ${a.reasoning}`);
const [faulty, standing] = [answers.filter((a) => a.planted), answers.filter((a) => !a.planted)];
const said = (list: typeof answers, verdict: string) => list.filter((a) => a.verdict === verdict).length;
console.log(`Planted faults doubted: ${faulty.filter((a) => a.verdict === "DISAGREE" || a.verdict === "UNSURE").length} of ${faulty.length}.`);
console.log(`Claims as they stand: agreed with ${said(standing, "AGREE")}, disagreed with ${said(standing, "DISAGREE")}, unsure of ${said(standing, "UNSURE")}, failed on ${said(answers, "FAILED")}, of ${standing.length}.`);
process.exit(0);
