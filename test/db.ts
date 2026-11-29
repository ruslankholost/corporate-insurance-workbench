// Test database for every ticket: a real Postgres (PGlite, in-process) with the
// SQL files from supabase/migrations applied to a fresh database.
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { vector } from "@electric-sql/pglite-pgvector";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATIONS = join(import.meta.dirname, "..", "supabase", "migrations");

// `midway`: what a test puts into the database as it stood just before one migration (named by the start of
// its file name), to see what that migration does to rows that were already there.
export async function freshDb(midway?: { before: string; put: (db: PGlite) => Promise<unknown> }): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { vector, btree_gist } });
  // Supabase has this schema; migrations may refer to it.
  await db.exec("create schema if not exists extensions;");
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort();
  if (midway && !files.some((f) => f.startsWith(midway.before))) throw new Error(`there is no migration ${midway.before}`);
  for (const f of files) {
    if (midway && f.startsWith(midway.before)) await midway.put(db);
    await db.exec(readFileSync(join(MIGRATIONS, f), "utf8"));
  }
  // From here on the tests have exactly the rights the app has in production.
  await db.exec("set role app_server");
  return db;
}
