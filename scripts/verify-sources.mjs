#!/usr/bin/env node
// Checks every saved source: the file exists, its bytes still match the recorded hash,
// and the phrases recorded at download time are still in it.
// Usage: node scripts/verify-sources.mjs [id-prefix]
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const prefix = process.argv[2] || "";
const norm = (s) => s.replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;| /g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").toLowerCase();

let bad = 0, count = 0;
const byStatus = {};
for (const f of readdirSync(join(repo, "sources", "meta")).filter((f) => f.startsWith(prefix) && f.endsWith(".json"))) {
  const m = JSON.parse(readFileSync(join(repo, "sources", "meta", f), "utf8"));
  const problems = [];
  const path = join(repo, m.file);
  if (!existsSync(path)) problems.push("file missing");
  else {
    const bytes = readFileSync(path);
    if (createHash("sha256").update(bytes).digest("hex") !== m.sha256) problems.push("bytes changed since download");
    const ext = m.file.split(".").pop();
    if (ext === "pdf") { if (bytes.subarray(0, 5).toString() !== "%PDF-") problems.push("not a PDF"); }
    else if (ext !== "doc" && ext !== "docx") {
      let body = bytes.toString("utf8");
      try { const strings = []; JSON.parse(body, (_, v) => (typeof v === "string" && strings.push(v), v)); body = strings.join(" "); } catch {}
      const text = norm(body);
      if (text.length < 500) problems.push(`only ${text.length} characters of text`);
      const missing = (m.must_contain || []).filter((p) => !text.includes(norm(p)));
      if (missing.length) problems.push(`phrases not found: ${JSON.stringify(missing)}`);
      if (!m.must_contain?.length) problems.push("no check phrases recorded");
    }
  }
  count++;
  byStatus[m.status] = (byStatus[m.status] || 0) + 1;
  if (problems.length) { bad++; console.log(`PROBLEM ${m.id}: ${problems.join("; ")}`); }
}
console.log(`${count} sources checked, ${bad} with problems. By status: ${JSON.stringify(byStatus)}`);
process.exit(bad ? 1 : 0);
