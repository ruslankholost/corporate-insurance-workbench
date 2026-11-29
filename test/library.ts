// How the tests fill the library: with documents collected in this repo, or with a made-up page.
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { addSourceVersion, parseCard } from "@/lib/sources";
import { addMissingPassages } from "@/lib/passages";
import { indexPassages } from "@/lib/search";

export const REPO = join(import.meta.dirname, "..");
export const cardOf = (id: string) => JSON.parse(readFileSync(join(REPO, "sources", "meta", `${id}.json`), "utf8"));

// Puts documents collected in this repo into the library, cut into passages and made searchable, as the loader does.
export async function collect(db: PGlite, ...ids: string[]) {
  for (const id of ids) {
    const card = parseCard(cardOf(id));
    await addSourceVersion(db, card, readFileSync(join(REPO, card.file)));
  }
  await addMissingPassages(db);
  return indexPassages(db);
}

// A made-up page with a card of its own, as the loader would store it.
export async function collectPage(db: PGlite, over: Record<string, unknown>, body: string) {
  const bytes = Buffer.from(body);
  await addSourceVersion(db, parseCard({ ...cardOf("cra-ontario-sbd"), status: "CURRENT", ...over, sha256: createHash("sha256").update(bytes).digest("hex") }), bytes);
}
