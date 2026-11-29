#!/usr/bin/env node
// Loads the scenario templates (scenarios/<id>.json) into the database. Every file is checked first: the whole
// form, and each point of law or tax against the library, place and words. One refused file stops the run with
// nothing loaded and with the reason for each refused file.
// Safe to run again: a template whose file has not changed is left as it is.
// The sources a template cites have to be in the library already: scripts/load-sources.ts.
// Usage: node --env-file=.env.local scripts/load-scenarios.ts
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTemplates } from "../src/lib/scenarios.ts";

// What the files hold. A file that is not JSON is handed on as it is, and the loader refuses it by name.
export function templateFiles(repo: string) {
  const dir = join(repo, "scenarios");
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
    const done = await loadTemplates(db(), templateFiles(join(dirname(fileURLToPath(import.meta.url)), "..")));
    console.log(`${done.read} templates read: ${done.created.length} created, ${done.changed.length} changed, ${done.unchanged} left as they were.`);
    for (const id of done.created) console.log(`created: ${id}`);
    for (const id of done.changed) console.log(`changed: ${id}`);
    for (const id of done.notInRepo) console.log(`in the database with no file in the repo, left in place: ${id}`);
    process.exit(0);
  } catch (e) {
    console.error(`NOT LOADED\n${(e as Error).message}`);
    process.exit(1);
  }
}
