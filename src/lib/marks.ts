// Marks module: who has checked a claim, the history of that, and the reading queue.
// "Source-backed" is the system's and is worked out in src/lib/claims.ts. This file holds what people do:
// the advisor's read mark, a specialist's confirmation, and the advisor's flag that sends a claim to review.
// Each is a line added to the claim's history (claim_events); what stands now is read off the history and
// stored nowhere else.
import { isDay, outside } from "./checks.ts";
import type { Db } from "./db.ts";

// What a line of the history is about, with the wording the screens show: the three marks, and the flag.
// The check in supabase/migrations repeats the codes.
export const MARKS = {
  SOURCE_BACKED: "Source-backed",
  READ_BY_ADVISOR: "Read by advisor",
  SPECIALIST_CONFIRMED: "Specialist-confirmed",
  FLAGGED: "Flagged for review",
} as const;
export type Mark = keyof typeof MARKS;

// Who can stand behind a claim. The check in supabase/migrations repeats the codes.
export const SPECIALIST_ROLES = {
  CPA: "CPA",
  TAX_LAWYER: "Tax lawyer",
  CORPORATE_LAWYER: "Corporate lawyer",
  MGA_SPECIALIST: "MGA specialist",
  CARRIER: "Carrier",
} as const;
export type SpecialistRole = keyof typeof SPECIALIST_ROLES;

// What a person can take off a claim: the read mark, the specialists' confirmations (all of them at once), the flag.
// "Source-backed" is not among them: the system alone decides it, from the texts.
const REMOVABLE = ["READ_BY_ADVISOR", "SPECIALIST_CONFIRMED", "FLAGGED"] as const;
export type Removable = (typeof REMOVABLE)[number];

// One line of a claim's history.
export type MarkEvent = {
  id: number;
  mark: Mark;
  action: "SET" | "REMOVED";
  // "system", or the address the advisor signed in with.
  who: string;
  at: Date;
  // A specialist's confirmation: the role, the day of the confirmation (2026-11-12), and the name when it was given.
  role: SpecialistRole | null;
  confirmedOn: string | null;
  name: string | null;
  note: string | null;
  // The line set a mark that the claim still carries.
  stands: boolean;
};

// SQL: a line of the history still stands. It set a mark, and nothing after it took the mark off. A later line
// that sets the same mark takes its place, except for a specialist's: two specialists can stand behind one
// claim, and both lines stand. `line` is the name the query gives the row of claim_events.
export const stands = (line: string) => `(${line}.action = 'SET' and not exists (select 1 from claim_events later
  where later.claim_id = ${line}.claim_id and later.mark = ${line}.mark and later.id > ${line}.id
    and (later.action = 'REMOVED' or ${line}.mark <> 'SPECIALIST_CONFIRMED')))`;
// SQL: the claim carries the mark now. Both arguments are SQL: a column or a parameter; a quoted code or a parameter.
export const carries = (claimId: string, mark: string) =>
  `exists (select 1 from claim_events carried where carried.claim_id = ${claimId} and carried.mark = ${mark} and ${stands("carried")})`;

// SQL: the claim (its id given as SQL) needs re-verification. It quotes a passage that a newer copy of its
// source no longer holds as it was (src/lib/versions.ts). Until each such quote is settled (quoted anew from
// the newer copy, or taken off) the claim carries none of the three marks, and none can be set.
export const outdated = (claimId: string) =>
  `exists (select 1 from claim_evidence left_behind where left_behind.claim_id = ${claimId} and left_behind.outdated_by is not null)`;

const READ = carries("c.id", "'READ_BY_ADVISOR'");
const FLAGGED = carries("c.id", "'FLAGGED'");
const OUTDATED = outdated("c.id");
// The quotes a claim rests on, by number, in order.
const QUOTES = `array(select e.id from claim_evidence e where e.claim_id = c.id order by e.id)`;

// A note or a name is free text of a sensible length.
const LONGEST_NOTE = 2000;
const tooLong = (field: string, text: string) => (text.length > LONGEST_NOTE ? [`${field} is at most ${LONGEST_NOTE} characters`] : []);

// How a claim stands right now, for the reasons an operation gives when it refuses. Throws when there is no such claim.
async function claimAsItStands(db: Db, claimId: number) {
  const { rows } = Number.isSafeInteger(claimId)
    ? await db.query<{ read: boolean; flagged: boolean; outdated: boolean; quotes: number }>(
        `select ${READ} as read, ${FLAGGED} as flagged, ${OUTDATED} as outdated, cardinality(${QUOTES}) as quotes from claims c where c.id = $1`,
        [claimId],
      )
    : { rows: [] };
  if (!rows[0]) throw new Error(`There is no claim ${claimId}`);
  return rows[0];
}

// What an operation says when it will not set a mark on a claim that needs re-verification.
const stillOutdated = (claimId: number) => `A newer copy of a source changed a passage claim ${claimId} quotes. Settle that quote`;

// The read mark was refused for a reason the claim's own screen shows: it has no passage, it is flagged, a newer
// copy of a source changed a passage it quotes, or its passages are no longer the ones that were shown.
export class Refused extends Error {}

// Records that the advisor has read a claim against its passages. `shown` is what the screen that shows the
// passages sends back with its button: the quotes it showed. The mark is set only when those are all the quotes
// the claim rests on as it stands now, so it cannot be set from a screen that shows no passage, nor after a
// passage the advisor has not seen was attached. That is as far as an operation can go: it holds the request to
// the passages the screen drew, and cannot know that eyes were on them.
export async function markRead(db: Db, claimId: number, who: string, shown: number[]): Promise<void> {
  const seen = [...new Set(shown)].filter(Number.isSafeInteger).sort((a, b) => a - b);
  const set = Number.isSafeInteger(claimId)
    ? await db.query(
        `insert into claim_events (claim_id, mark, action, who)
         select c.id, 'READ_BY_ADVISOR', 'SET', $2 from claims c
         where c.id = $1 and not ${READ} and not ${FLAGGED} and not ${OUTDATED} and cardinality($3::bigint[]) > 0 and ${QUOTES} = $3::bigint[]
         returning id`,
        [claimId, who, seen],
      )
    : { rows: [] };
  if (set.rows.length > 0) return;
  // Nothing was written. Say why, or say nothing when the mark is already there.
  const claim = await claimAsItStands(db, claimId);
  if (claim.quotes === 0) throw new Refused(`Claim ${claimId} has no passage to read it against`);
  if (claim.flagged) throw new Refused(`Claim ${claimId} is flagged for review. Clear the flag before marking it as read`);
  if (claim.outdated) throw new Refused(`${stillOutdated(claimId)} before marking it as read`);
  if (!claim.read) throw new Refused(`The read mark is set from the screen that shows the passages of claim ${claimId} as they stand now. Open the claim there and read it again`);
}

// What the advisor enters about a specialist's confirmation. There is no specialist login: the advisor records
// what the specialist told them.
export type Confirmation = { role: SpecialistRole; confirmedOn: string; name?: string; note?: string };

// Records that a specialist stands behind a claim. Another specialist's confirmation is added beside it.
export async function confirmBySpecialist(db: Db, claimId: number, who: string, confirmation: Confirmation): Promise<void> {
  const name = confirmation.name?.trim() || null;
  const note = confirmation.note?.trim() || null;
  const problems = [...tooLong("a name", name ?? ""), ...tooLong("a note", note ?? "")];
  if (!Object.hasOwn(SPECIALIST_ROLES, confirmation.role)) problems.push(outside("role", confirmation.role, SPECIALIST_ROLES));
  if (!isDay(confirmation.confirmedOn)) problems.push("the date of the confirmation must be a day such as 2026-11-12");
  if (problems.length) throw new Error(problems.join("; "));
  // A specialist confirms a claim as it stands on the newest text, so not while a quote of it is left behind.
  if ((await claimAsItStands(db, claimId)).outdated) throw new Error(`${stillOutdated(claimId)} before recording a confirmation`);
  // A confirmation is of a day that has come, as Toronto counts days.
  const recorded = await db.query(
    `insert into claim_events (claim_id, mark, action, who, role, confirmed_on, name, note)
     select $1::bigint, 'SPECIALIST_CONFIRMED', 'SET', $2::text, $3::text, $4::date, $5::text, $6::text
     where $4::date <= (now() at time zone 'America/Toronto')::date
     returning id`,
    [claimId, who, confirmation.role, confirmation.confirmedOn, name, note],
  );
  if (recorded.rows.length === 0) throw new Error("the date of the confirmation cannot be later than today");
}

// Says that the passage does not say what the claim says, with a note on what is wrong. The claim goes to the
// review queue. The read mark means "read, and the passage says this", so if the claim carried it, it comes off
// in the same stroke. Nothing is written when the claim is flagged already.
export async function flagClaim(db: Db, claimId: number, who: string, note: string): Promise<void> {
  const said = typeof note === "string" ? note.trim() : "";
  const problems = said ? tooLong("a note", said) : ["a flag needs a note that says what the passage does not say"];
  if (problems.length) throw new Error(problems.join("; "));
  await claimAsItStands(db, claimId);
  await db.query(
    `insert into claim_events (claim_id, mark, action, who, note)
     select c.id, entry.mark, entry.action, $2, entry.note
     from claims c, (values (1, 'FLAGGED', 'SET', $3::text), (2, 'READ_BY_ADVISOR', 'REMOVED', 'Flagged: the passage does not say this.')) as entry (ord, mark, action, note)
     where c.id = $1 and not ${FLAGGED} and (entry.mark = 'FLAGGED' or ${READ})
     order by entry.ord`,
    [claimId, who, said],
  );
}

// Takes a mark off a claim. The lines that set it stay in the history, and this adds one that says who took it
// off and when. Nothing is written when the claim does not carry the mark.
export async function removeMark(db: Db, claimId: number, mark: Removable, who: string): Promise<void> {
  if (!REMOVABLE.includes(mark)) throw new Error(`"${mark}" cannot be removed by hand; use one of ${REMOVABLE.join(", ")}`);
  await claimAsItStands(db, claimId);
  await db.query(
    `insert into claim_events (claim_id, mark, action, who) select c.id, $2, 'REMOVED', $3 from claims c where c.id = $1 and ${carries("c.id", "$2")}`,
    [claimId, mark, who],
  );
}

// Every time a mark of a claim was set or removed, newest first.
export async function markHistory(db: Db, claimId: number): Promise<MarkEvent[]> {
  const { rows } = await db.query<MarkEvent>(
    `select m.id::int as id, m.mark, m.action, m.who, m.at, m.role, to_char(m.confirmed_on, 'YYYY-MM-DD') as "confirmedOn", m.name, m.note, ${stands("m")} as stands
     from claim_events m where m.claim_id = $1 order by m.id desc`,
    [claimId],
  );
  return rows;
}

// What a claim carries now, picked out of its history: the flag, the read mark, the specialists' confirmations.
export const standing = (history: MarkEvent[]) => ({
  flag: history.find((e) => e.mark === "FLAGGED" && e.stands),
  read: history.find((e) => e.mark === "READ_BY_ADVISOR" && e.stands),
  confirmations: history.filter((e) => e.mark === "SPECIALIST_CONFIRMED" && e.stands),
});

// The reading queue at one moment: the claim to read next, how many wait to be read, how many of those need
// re-verification, and how many the advisor read today (as Toronto counts days).
export type ReadingQueue = { next: number | null; left: number; reverify: number; readToday: number };

// The reading queue: the claims that rest on at least one passage and that the advisor has neither read nor
// flagged, one at a time. The claims that need re-verification come before all others: the text under them has
// moved. Within each group, claims never put off come first, oldest first; then the ones put off, the one put off
// longest ago first. The place is kept with the claims themselves, so the next sitting, on any device, goes on
// where the last one stopped.
export async function readingQueue(db: Db): Promise<ReadingQueue> {
  const { rows } = await db.query<ReadingQueue>(
    `with waiting as (
       select c.id, c.put_off_at, ${OUTDATED} as outdated from claims c
       where exists (select 1 from claim_evidence e where e.claim_id = c.id) and not ${READ} and not ${FLAGGED}
     )
     select (select id::int from waiting order by outdated desc, put_off_at nulls first, id limit 1) as "next",
            (select count(*)::int from waiting) as "left",
            (select count(*)::int from waiting where outdated) as "reverify",
            (select count(distinct m.claim_id)::int from claim_events m
             where m.mark = 'READ_BY_ADVISOR' and m.action = 'SET'
               and (m.at at time zone 'America/Toronto')::date = (now() at time zone 'America/Toronto')::date) as "readToday"`,
  );
  return rows[0];
}

// Leaves a claim for later: it goes to the back of the reading queue.
export async function putOff(db: Db, claimId: number): Promise<void> {
  const put = Number.isSafeInteger(claimId) ? await db.query(`update claims set put_off_at = now() where id = $1 returning id`, [claimId]) : { rows: [] };
  if (put.rows.length === 0) throw new Error(`There is no claim ${claimId}`);
}
