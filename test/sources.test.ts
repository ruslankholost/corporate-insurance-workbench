import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { freshDb } from "./db";
import { loadCollected } from "../scripts/load-sources";
import { addSourceVersion, getSource, listSources, parseCard, publisherGroups, setVisibility } from "@/lib/sources";

let db: PGlite;
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.close(); });

// sha256 of the five bytes "hello", from `printf hello | shasum -a 256`.
const HELLO = Buffer.from("hello");
const HELLO_SHA = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

function card(over: Record<string, unknown> = {}) {
  return {
    id: "cra-test-page",
    url: "https://www.canada.ca/en/revenue-agency/test.html",
    title: "Test page",
    publisher: "Canada Revenue Agency",
    publisher_group: "CRA",
    authority_level: "B1_CRA",
    status: "CURRENT",
    jurisdiction: ["CA"],
    topics: ["corporate-surplus"],
    currency_note: "Page details 2026-10-20",
    covers: "A page used in tests.",
    final_url: "https://www.canada.ca/en/revenue-agency/test.html",
    content_type: "text/html",
    last_modified: null,
    bytes: 5,
    sha256: HELLO_SHA,
    retrieved_at: "2026-11-12T19:37:05.552Z",
    file: "sources/raw/cra-test-page.html",
    ...over,
  };
}

describe("source library", () => {
  it("a collected source appears in the library with the card's hash and retrieval time", async () => {
    await addSourceVersion(db, parseCard(card()), HELLO);

    const source = await getSource(db, "cra-test-page");
    expect(source).toMatchObject({
      title: "Test page",
      publisher: "Canada Revenue Agency",
      url: "https://www.canada.ca/en/revenue-agency/test.html",
      authorityLevel: "B1_CRA",
      status: "CURRENT",
      visibility: "PRIVATE",
    });
    expect(source!.versions).toHaveLength(1);
    expect(source!.versions[0]).toMatchObject({
      sha256: HELLO_SHA,
      byteSize: 5,
      currencyNote: "Page details 2026-10-20",
      retrievedAt: new Date("2026-11-12T19:37:05.552Z"),
    });
  });

  it("adding the same copy a second time creates nothing new", async () => {
    const again = await addSourceVersion(db, parseCard(card()), HELLO);

    expect(again).toEqual({ sourceCreated: false, versionCreated: false });
    expect((await getSource(db, "cra-test-page"))!.versions).toHaveLength(1);
  });

  it("refuses a file that does not match the hash on its card", async () => {
    const other = parseCard(card({ id: "cra-other-page" }));

    await expect(addSourceVersion(db, other, Buffer.from("hellp"))).rejects.toThrow(/cra-other-page.*does not match the hash on its card/);
    expect(await getSource(db, "cra-other-page")).toBeNull();
  });

  it("refuses a card whose authority level or status is outside the fixed lists, and says which values are allowed", () => {
    expect(() => parseCard(card({ authority_level: "A0_CONSTITUTION" }))).toThrow(
      'cra-test-page: authority_level "A0_CONSTITUTION" is not allowed; use one of A1_STATUTE, A2_CASELAW, B1_CRA, B2_REGULATOR, C1_INDUSTRY, C2_CARRIER, D1_MGA, D2_SECONDARY',
    );
    expect(() => parseCard(card({ status: "IN_FORCE" }))).toThrow(
      'cra-test-page: status "IN_FORCE" is not allowed; use one of CURRENT, PROPOSED, ARCHIVED, REPEALED, SUPERSEDED, UNKNOWN',
    );
  });
});

describe("browsing the library", () => {
  let lib: PGlite;
  beforeAll(async () => {
    lib = await freshDb();
    const add = (over: Record<string, unknown>) => addSourceVersion(lib, parseCard(card(over)), HELLO);
    await add({ id: "cra-a", title: "CRA A", publisher_group: "CRA", authority_level: "B1_CRA", status: "CURRENT", topics: ["corporate-surplus"] });
    await add({ id: "cra-b", title: "CRA B", publisher_group: "CRA", authority_level: "B1_CRA", status: "ARCHIVED", topics: ["estate-liquidity", "corporate-surplus"] });
    await add({ id: "on-act", title: "Ontario Act", publisher_group: "Ontario e-Laws", authority_level: "A1_STATUTE", status: "CURRENT", topics: ["insurance-law"] });
    await add({ id: "car-x", title: "Carrier X", publisher_group: "Manulife", authority_level: "C2_CARRIER", status: "UNKNOWN", topics: ["buy-sell"] });
    await add({ id: "reg-p", title: "Draft rule", publisher_group: "FSRA", authority_level: "B2_REGULATOR", status: "PROPOSED", topics: ["licensing-conduct"] });
  });
  afterAll(async () => { await lib.close(); });

  const ids = (l: { sources: { id: string }[] }) => l.sources.map((x) => x.id).sort();

  it("lists every source with counts by authority level and by status", async () => {
    const all = await listSources(lib, {});

    expect(ids(all)).toEqual(["car-x", "cra-a", "cra-b", "on-act", "reg-p"]);
    expect(all.byAuthority).toEqual({ A1_STATUTE: 1, B1_CRA: 2, B2_REGULATOR: 1, C2_CARRIER: 1 });
    expect(all.byStatus).toEqual({ CURRENT: 2, PROPOSED: 1, ARCHIVED: 1, UNKNOWN: 1 });
  });

  it("combines filters, and the counts follow the filtered list", async () => {
    const cra = await listSources(lib, { authority: "B1_CRA", topic: "corporate-surplus" });
    expect(ids(cra)).toEqual(["cra-a", "cra-b"]);
    expect(cra.byStatus).toEqual({ CURRENT: 1, ARCHIVED: 1 });

    const craCurrent = await listSources(lib, { authority: "B1_CRA", topic: "corporate-surplus", status: "CURRENT" });
    expect(ids(craCurrent)).toEqual(["cra-a"]);

    expect(ids(await listSources(lib, { group: "Manulife" }))).toEqual(["car-x"]);
    expect(ids(await listSources(lib, { group: "Manulife", status: "CURRENT" }))).toEqual([]);
  });

  it("offers the publisher groups that are in the library", async () => {
    expect(await publisherGroups(lib)).toEqual(["CRA", "FSRA", "Manulife", "Ontario e-Laws"]);
  });
});

describe("visibility", () => {
  it("a source is private until the advisor marks it eligible for public use, and can be made private again", async () => {
    await addSourceVersion(db, parseCard(card({ id: "cra-open" })), HELLO);
    expect((await getSource(db, "cra-open"))!.visibility).toBe("PRIVATE");

    await setVisibility(db, "cra-open", "PUBLIC_ELIGIBLE");
    expect((await getSource(db, "cra-open"))!.visibility).toBe("PUBLIC_ELIGIBLE");

    await setVisibility(db, "cra-open", "PRIVATE");
    expect((await getSource(db, "cra-open"))!.visibility).toBe("PRIVATE");
  });

  it("a source held under an MGA or carrier contract cannot be marked eligible for public use", async () => {
    await addSourceVersion(db, parseCard(card({ id: "mga-manual", authority_level: "D1_MGA", contract_bound: true })), HELLO);

    await expect(setVisibility(db, "mga-manual", "PUBLIC_ELIGIBLE")).rejects.toThrow("held under an MGA or carrier contract");
    const source = await getSource(db, "mga-manual");
    expect(source).toMatchObject({ contractBound: true, visibility: "PRIVATE" });
  });

  it("a contract mark added to a card later reaches the source already in the library and makes it private", async () => {
    await addSourceVersion(db, parseCard(card({ id: "car-late" })), HELLO);
    await setVisibility(db, "car-late", "PUBLIC_ELIGIBLE");

    await addSourceVersion(db, parseCard(card({ id: "car-late", contract_bound: true })), HELLO);

    expect(await getSource(db, "car-late")).toMatchObject({ contractBound: true, visibility: "PRIVATE" });
    await expect(setVisibility(db, "car-late", "PUBLIC_ELIGIBLE")).rejects.toThrow("held under an MGA or carrier contract");
  });
});

describe("loading the collected folder", () => {
  // sha256 of the five bytes "world", from `printf world | shasum -a 256`.
  const WORLD_SHA = "486ea46224d1bb4fb680f34f7c9ad96a8f24ec88be73ea8e5a6c65260e9cb8a7";

  function folder(cards: Record<string, unknown>[]) {
    const repo = mkdtempSync(join(tmpdir(), "advisor-workbench-"));
    mkdirSync(join(repo, "sources", "meta"), { recursive: true });
    mkdirSync(join(repo, "sources", "raw"));
    writeFileSync(join(repo, "sources", "raw", "hello.html"), "hello");
    writeFileSync(join(repo, "sources", "raw", "world.html"), "world");
    for (const c of cards) writeFileSync(join(repo, "sources", "meta", `${c.id}.json`), JSON.stringify(c));
    return repo;
  }

  it("creates one source and one saved copy per card, and a second run creates nothing new", async () => {
    const lib = await freshDb();
    const repo = folder([
      card({ id: "cra-one", file: "sources/raw/hello.html" }),
      card({ id: "cra-two", file: "sources/raw/world.html", sha256: WORLD_SHA }),
    ]);

    expect(await loadCollected(lib, repo)).toEqual({ cards: 2, sourcesCreated: 2, versionsCreated: 2 });
    expect(await loadCollected(lib, repo)).toEqual({ cards: 2, sourcesCreated: 0, versionsCreated: 0 });

    expect((await listSources(lib, {})).sources).toHaveLength(2);
    expect((await getSource(lib, "cra-two"))!.versions.map((v) => v.sha256)).toEqual([WORLD_SHA]);
    await lib.close();
  });

  it("one bad card stops the run before anything is written, and the message names the card", async () => {
    const lib = await freshDb();
    const repo = folder([card({ id: "cra-one", file: "sources/raw/hello.html" }), card({ id: "cra-zzz", status: "IN_FORCE" })]);

    await expect(loadCollected(lib, repo)).rejects.toThrow(/sources\/meta\/cra-zzz\.json refused: cra-zzz: status "IN_FORCE" is not allowed/);
    expect((await listSources(lib, {})).sources).toEqual([]);
    await lib.close();
  });

  it("accepts every card collected in this repo", () => {
    const meta = join(import.meta.dirname, "..", "sources", "meta");
    const files = readdirSync(meta).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(100);
    for (const f of files) parseCard(JSON.parse(readFileSync(join(meta, f), "utf8")));
  });
});
