import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { lastBackup } from "@/lib/backups";
import { freshDb } from "./db";

const HASH = "a".repeat(64);

// The nightly job's last step, as the job does it: under its own role, one line for a backup that went through.
async function record(db: PGlite, file: string, ago: string, bytes = 150_000_000) {
  await db.exec("set role backup_taker");
  await db.query("insert into backups (taken_at, file, bytes, sha256) values (now() - $1::interval, $2, $3, $4)", [ago, file, bytes, HASH]);
  await db.exec("set role app_server");
}

let db: PGlite;
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.close(); });

describe("the last backup, as Settings shows it", () => {
  it("is nothing until a backup went through", async () => {
    expect(await lastBackup(db)).toBeNull();
  });

  it("is the newest one, whatever order the lines were written in", async () => {
    await record(db, "tuesday.dump", "50 hours");
    await record(db, "thursday.dump", "2 hours", 151_000_000);
    await record(db, "wednesday.dump", "26 hours");
    const last = await lastBackup(db);
    expect(last).toMatchObject({ file: "thursday.dump", bytes: 151_000_000, late: false });
    expect(Date.now() - last!.at.getTime()).toBeGreaterThan(2 * 3600_000 - 60_000);
    expect(Date.now() - last!.at.getTime()).toBeLessThan(2 * 3600_000 + 60_000);
  });

  it("is late once a night was missed: a day and a half without a backup", async () => {
    const other = await freshDb();
    await record(other, "a.dump", "35 hours");
    expect((await lastBackup(other))!.late).toBe(false);
    const missed = await freshDb();
    await record(missed, "a.dump", "37 hours");
    expect((await lastBackup(missed))!.late).toBe(true);
    await other.close();
    await missed.close();
  });
});

describe("who may do what with backups", () => {
  it("the app reads the list of backups and cannot write, change or remove a line", async () => {
    await expect(db.exec(`insert into backups (taken_at, file, bytes, sha256) values (now(), 'made-up.dump', 1, '${HASH}')`)).rejects.toThrow(/permission denied/);
    await expect(db.exec("update backups set taken_at = now()")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from backups")).rejects.toThrow(/permission denied/);
  });

  it("a line without a file, a size and a hash is refused by the table itself", async () => {
    await db.exec("set role backup_taker");
    await expect(db.exec(`insert into backups (taken_at, file, bytes, sha256) values (now(), '', 1, '${HASH}')`)).rejects.toThrow(/check/);
    await expect(db.exec(`insert into backups (taken_at, file, bytes, sha256) values (now(), 'a.dump', 0, '${HASH}')`)).rejects.toThrow(/check/);
    await expect(db.exec("insert into backups (taken_at, file, bytes, sha256) values (now(), 'a.dump', 1, 'not a hash')")).rejects.toThrow(/check/);
    await db.exec("set role app_server");
  });

  it("the backup's role sees every row, though no policy names it", async () => {
    await db.exec(`insert into sources (id, url, title, publisher, publisher_group, authority_level, status, jurisdiction, topics)
                   values ('a-b', 'https://example.org/a', 'A', 'P', 'P', 'B1_CRA', 'CURRENT', '{CA}', '{general-tax}')`);
    await db.exec("set role backup_taker");
    expect((await db.query<{ n: number }>("select count(*)::int as n from sources")).rows[0].n).toBe(1);
    await db.exec("set role app_server");
  });

  it("the backup's role can read every table and sequence of the app, so a dump is never short of one", async () => {
    const unread = await db.query<{ relname: string }>(
      `select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace
       and case when c.relkind in ('r', 'p') then not has_table_privilege('backup_taker', c.oid, 'select')
                when c.relkind = 'S' then not has_sequence_privilege('backup_taker', c.oid, 'select')
                else false end`,
    );
    expect(unread.rows.map((row) => row.relname)).toEqual([]);
  });

  it("a table made by a later migration is readable by the backup's role from the start", async () => {
    const other = await freshDb();
    await other.exec("reset role; create table public.later (id bigint generated always as identity primary key)");
    const can = await other.query<{ rows: boolean; counter: boolean }>(
      "select has_table_privilege('backup_taker', 'public.later', 'select') as rows, has_sequence_privilege('backup_taker', 'public.later_id_seq', 'select') as counter",
    );
    expect(can.rows[0]).toEqual({ rows: true, counter: true });
    await other.close();
  });

  it("the backup's role changes nothing but the list of backups", async () => {
    const mayChange = await db.query<{ relname: string; may: string }>(
      `select c.relname, p.may from pg_class c cross join (values ('insert'), ('update'), ('delete'), ('truncate')) p(may)
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and has_table_privilege('backup_taker', c.oid, p.may)
       order by 1, 2`,
    );
    expect(mayChange.rows).toEqual([{ relname: "backups", may: "insert" }]);
    await db.exec("set role backup_taker");
    await expect(db.exec("update backups set taken_at = now()")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from backups")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from sources")).rejects.toThrow(/permission denied/);
    await db.exec("set role app_server");
  });
});
