#!/usr/bin/env node
// Loads every collected source (a card in sources/meta with its file in sources/raw) into the database,
// then cuts into passages every saved copy that has none yet and that a splitter knows (laws, web pages, PDFs),
// then makes those passages searchable by their words. When a source that was there already got a new copy, the
// claims that quote it are carried over to that copy, or left to be verified again where their passage changed.
// Having the embedding model read new passages, so they are found by meaning too, costs money and is a step of
// its own: scripts/embed-passages.ts.
// Safe to run again: a source, a saved copy or a copy's passages that are already there are left as they are.
// Usage: node --env-file=.env.local scripts/load-sources.ts
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db } from "../src/lib/db.ts";
import { addMissingPassages } from "../src/lib/passages.ts";
import { indexPassages, waitingToEmbed } from "../src/lib/search.ts";
import { addSourceVersion, parseCard } from "../src/lib/sources.ts";
import { carryOver } from "../src/lib/versions.ts";

export async function loadCollected(db: Db, repo: string) {
  const meta = join(repo, "sources", "meta");
  // Every card is checked before anything is written, so one bad card stops the run with nothing half-loaded.
  const cards = readdirSync(meta).filter((f) => f.endsWith(".json")).sort().map((f) => {
    try {
      return parseCard(JSON.parse(readFileSync(join(meta, f), "utf8")));
    } catch (e) {
      throw new Error(`sources/meta/${f} refused: ${(e as Error).message}`);
    }
  });
  let sourcesCreated = 0, versionsCreated = 0;
  for (const card of cards) {
    const added = await addSourceVersion(db, card, readFileSync(join(repo, card.file)));
    sourcesCreated += Number(added.sourceCreated);
    versionsCreated += Number(added.versionCreated);
  }
  return { cards: cards.length, sourcesCreated, versionsCreated };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { db } = await import("../src/lib/db.ts");
  try {
    const done = await loadCollected(db(), join(dirname(fileURLToPath(import.meta.url)), ".."));
    console.log(`${done.cards} cards read: ${done.sourcesCreated} sources and ${done.versionsCreated} saved copies created, the rest were already there.`);
    const cut = await addMissingPassages(db());
    for (const c of cut.added) console.log(`${c.sourceId}: cut into ${c.passages} passages.`);
    for (const c of cut.refused) console.error(`${c.sourceId}: NOT CUT INTO PASSAGES: ${c.reason}`);
    if (cut.added.length + cut.refused.length === 0) console.log("No saved copy was waiting to be cut into passages.");
    const indexed = await indexPassages(db());
    console.log(indexed ? `${indexed} passages made searchable.` : "Every passage was searchable already.");
    const again = await db().query<{ id: string }>(`select source_id as id from source_versions group by source_id having count(*) > 1 order by 1`);
    for (const { id } of again.rows) {
      const carried = await carryOver(db(), id);
      if (carried.carried + carried.reverify) console.log(`${id}: ${carried.carried} quotes carried over to its newest copy; ${carried.reverify} claims need re-verification.`);
    }
    const waiting = await waitingToEmbed(db());
    if (waiting.passages) console.log(`${waiting.passages} passages are not found by meaning yet. To see the cost and send them to the embedding model: node --env-file=.env.local scripts/embed-passages.ts`);
    process.exit(cut.refused.length ? 1 : 0);
  } catch (e) {
    console.error(`NOT LOADED: ${(e as Error).message}`);
    process.exit(1);
  }
}
