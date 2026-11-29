#!/usr/bin/env node
// Saves one official source exactly as published, plus a metadata file.
// Usage:  node scripts/fetch-source.mjs <<'JSON'
//         { "id": "...", "url": "...", ... }
//         JSON
// The source text is never typed by a person or a model: only downloaded bytes are stored.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { descriptionProblems, missingPhrases } from "../src/lib/sources.ts";

const EXT = { "text/xml": "xml", "application/xml": "xml", "text/html": "html", "application/pdf": "pdf", "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx", "text/plain": "txt", "application/json": "json" };
const TEXT_EXT = ["xml", "html", "txt", "json"];

// Returns a list of problems; empty means the request is acceptable.
export function validate(s) {
  const p = descriptionProblems(s);
  if (s.must_contain !== undefined && (!Array.isArray(s.must_contain) || s.must_contain.some((m) => typeof m !== "string" || m.length < 12))) p.push("must_contain must be a list of phrases of 12+ characters");
  return p;
}

async function main() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  const s = JSON.parse(raw);
  const problems = validate(s);
  if (problems.length) throw new Error(problems.join("; "));

  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "sources");
  const metaPath = join(root, "meta", `${s.id}.json`);
  if (existsSync(metaPath) && !s.replace) throw new Error(`${s.id} already saved; pick another id or pass "replace": true`);

  // "local_file": a copy that the owner's browser downloaded from s.url, for sites that refuse scripted requests.
  const res = s.local_file ? null : await fetch(s.url, { redirect: "follow", signal: AbortSignal.timeout(180_000), headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15", Accept: "*/*" } });
  if (res && res.status !== 200) throw new Error(`HTTP ${res.status} for ${s.url}`);
  const bytes = res ? Buffer.from(await res.arrayBuffer()) : readFileSync(s.local_file);
  if (bytes.length < 1500) throw new Error(`only ${bytes.length} bytes: not a document`);

  const type = res ? (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() : "";
  const ext = EXT[type] || ((s.local_file || s.url.split("?")[0]).match(/\.([a-z0-9]{2,5})$/i)?.[1] || "bin").toLowerCase();
  if (TEXT_EXT.includes(ext)) {
    if (!s.must_contain?.length) throw new Error("must_contain is required for html/xml/txt: give 1-3 phrases the real document has to contain");
    const missing = missingPhrases(bytes, s.must_contain, ext === "json"); // e-Laws API: law text sits inside JSON strings
    if (missing.length) throw new Error(`downloaded page does not contain: ${missing.map((m) => JSON.stringify(m)).join(", ")} (a block page or the wrong document?)`);
  } else if (ext === "pdf" && bytes.subarray(0, 5).toString() !== "%PDF-") {
    throw new Error("expected a PDF but the file does not start with %PDF-");
  }

  const file = join("sources", "raw", `${s.id}.${ext}`);
  mkdirSync(join(root, "raw"), { recursive: true });
  mkdirSync(join(root, "meta"), { recursive: true });
  writeFileSync(join(root, "raw", `${s.id}.${ext}`), bytes);
  const { replace, local_file, ...fields } = s;
  const meta = { ...fields, final_url: res?.url ?? s.url, content_type: type, last_modified: res?.headers.get("last-modified") ?? null, retrieved_via: res ? "script" : "browser download", bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex"), retrieved_at: new Date().toISOString(), file };
  writeFileSync(metaPath, JSON.stringify(meta, null, 2) + "\n");
  console.log(`saved ${s.id}  ${bytes.length} bytes  ${file}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(`NOT SAVED: ${e.message}`); process.exit(1); });
