// The backups of the database (docs/restore.md). They are taken outside the app, by a nightly job that writes a
// line into the database for every backup that went through. The app only shows the newest line.
import type { Db } from "./db.ts";

export type Backup = { at: Date; file: string; bytes: number; late: boolean };

// The last backup that went through, or nothing when none has yet. It is late once a night was missed: the job
// runs once a day, so a day and a half without a line means the last run did not finish.
export async function lastBackup(db: Db): Promise<Backup | null> {
  const { rows } = await db.query<Backup>(
    `select taken_at as at, file, bytes::float8 as bytes, taken_at < now() - interval '36 hours' as late
     from backups order by taken_at desc limit 1`,
  );
  return rows[0] ?? null;
}
