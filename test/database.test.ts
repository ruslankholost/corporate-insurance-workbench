import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";

let db: PGlite;
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.close(); });

describe("test database", () => {
  it("applies the migrations to a fresh database", async () => {
    const r = await db.query<{ ok: number }>("select 1 as ok");
    expect(r.rows[0].ok).toBe(1);
  });

  it("every table in the public schema has row-level security on", async () => {
    const r = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity`,
    );
    expect(r.rows.map((x) => x.relname)).toEqual([]);
  });

  it("guard catches a table without row-level security", async () => {
    const other = await freshDb();
    await other.exec("reset role; create table public.leak (id int)");
    const r = await other.query(
      `select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity`,
    );
    expect(r.rows.length).toBe(1);
    await other.close();
  });

  it("the app cannot change or remove a saved copy of a source", async () => {
    await db.exec(`
      insert into sources (id, url, title, publisher, publisher_group, authority_level, status, jurisdiction, topics)
        values ('a-b', 'https://example.org/a', 'A', 'P', 'P', 'B1_CRA', 'CURRENT', '{CA}', '{general-tax}');
      insert into source_versions (source_id, sha256, bytes, content_type, final_url, retrieved_at, retrieved_via, currency_note)
        values ('a-b', encode(sha256('hello'::bytea), 'hex'), 'hello', 'text/html', 'https://example.org/a', now(), 'script', '');`);
    await expect(db.exec("update source_versions set currency_note = 'edited'")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from source_versions")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from sources")).rejects.toThrow(/permission denied/);
  });

  it("a saved copy whose bytes do not match its hash is refused by the table itself", async () => {
    await expect(
      db.exec(`insert into source_versions (source_id, sha256, bytes, content_type, final_url, retrieved_at, retrieved_via, currency_note)
               values ('a-b', encode(sha256('hello'::bytea), 'hex'), 'hellp', 'text/html', 'https://example.org/a', now(), 'script', '')`),
    ).rejects.toThrow(/bytes_match_hash/);
  });

  it("supports full-text search and vector similarity (later tickets need both)", async () => {
    const fts = await db.query<{ hit: boolean }>(
      "select to_tsvector('english', 'capital dividend account') @@ plainto_tsquery('english', 'dividends') as hit",
    );
    expect(fts.rows[0].hit).toBe(true);
    // The migrations put pgvector in the extensions schema, as Supabase does, and let the app use it.
    const v = await db.query<{ d: number }>("select '[1,2,3]'::extensions.vector operator(extensions.<->) '[1,2,4]'::extensions.vector as d");
    expect(v.rows[0].d).toBe(1);
  });
});
