#!/usr/bin/env node
// Loads the rules the calculators work from (rules/<id>.json) into the database. Every file is checked first:
// the whole form, and each quote of each version's claim against the library, place and words. One refused file
// stops the run with nothing loaded and with the reason for each refused file. Then the claim of each version
// is filed in the base (the claim that already says the words is kept), and the table of versions is made
// equal to the files.
// Safe to run again: a version whose file has not changed is left as it is.
// The sources a claim quotes have to be in the library already: scripts/load-sources.ts.
// Usage: node --env-file=.env.local scripts/load-rules.ts
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadRules } from "../src/lib/rules.ts";

// What the files hold. A file that is not JSON is handed on as it is, and the loader refuses it by name.
export function ruleFiles(repo: string) {
  const dir = join(repo, "rules");
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((name) => {
    const written = readFileSync(join(dir, name), "utf8");
    try {
      return { name, raw: JSON.parse(written) as unknown };
    } catch {
      return { name, raw: written };
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { db } = await import("../src/lib/db.ts");
  try {
    const done = await loadRules(db(), ruleFiles(join(dirname(fileURLToPath(import.meta.url)), "..")));
    console.log(`${done.read} rule versions read: ${done.created.length} created, ${done.changed.length} changed, ${done.unchanged} left as they were, ${done.removed.length} removed.`);
    for (const name of done.created) console.log(`created: ${name}`);
    for (const name of done.changed) console.log(`changed: ${name}`);
    for (const name of done.removed) console.log(`removed, its file no longer has it: ${name}`);
    process.exit(0);
  } catch (e) {
    console.error(`NOT LOADED\n${(e as Error).message}`);
    process.exit(1);
  }
}
