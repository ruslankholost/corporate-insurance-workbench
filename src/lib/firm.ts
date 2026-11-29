// The name of the firm, as the header and the browser tab of every screen show it; the pages a client takes
// away will carry it too. It is one setting in the database and is written nowhere else: the name is not final,
// and the day it is, the owner changes it on the Settings screen. Until he gives one, the app shows a neutral
// name, which is also what the sign-in page shows, since that page is open to anyone.
import type { Db } from "./db.ts";

export const NEUTRAL_NAME = "Advisor Workbench";
// What still stands in the header of a phone beside the mark.
export const LONGEST_NAME = 60;

export async function firmName(db: Db): Promise<string> {
  const { rows } = await db.query<{ value: string }>(`select value from settings where name = 'firm_name'`);
  return rows[0]?.value ?? NEUTRAL_NAME;
}

// Gives the firm a name. An empty one takes the name away, and the neutral name is shown again.
export async function renameFirm(db: Db, name: string): Promise<void> {
  const given = name.trim();
  if (given.length > LONGEST_NAME) throw new Error(`The name of the firm is ${LONGEST_NAME} characters or fewer.`);
  if (!given) await db.query(`delete from settings where name = 'firm_name'`);
  else await db.query(`insert into settings (name, value) values ('firm_name', $1) on conflict (name) do update set value = excluded.value, changed_at = now()`, [given]);
}
