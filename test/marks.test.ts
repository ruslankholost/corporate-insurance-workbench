import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";
import { collectPage } from "./library";
import { addEvidence, createClaim, deleteClaim, getClaim, listClaims, removeEvidence, type NewClaim, type NewEvidence } from "@/lib/claims";
import { Refused, confirmBySpecialist, flagClaim, markHistory, markRead, putOff, readingQueue, removeMark, standing } from "@/lib/marks";
import { reviewQueue } from "@/lib/review";
import { addMissingPassages, readUnit } from "@/lib/passages";

// The address the advisor signed in with, as the screens hand it to every operation.
const ADVISOR = "advisor@example.test";

const tax: NewClaim = { statement: "The lower rate applies to active business income.", type: "TAX", topics: ["corporate-surplus"], asOf: "2026-11-12" };

let db: PGlite;
// Words of the made-up Act, as links a claim can rest on.
let lower: NewEvidence, general: NewEvidence;
beforeAll(async () => {
  db = await freshDb();
  await collectPage(db, { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE" },
    `<main><h1>Made-up Act</h1><h2>Rates</h2><p>The lower rate applies to active business income.</p><p>The general rate applies to everything else.</p></main>`);
  await addMissingPassages(db);
  const page = (await readUnit(db, "made-up-act", "made-up-act"))!;
  const link = (words: string): NewEvidence => ({ passageId: page.passages.find((p) => p.text.includes(words))!.id, relation: "SUPPORTS", quote: words });
  lower = link("The lower rate applies to active business income.");
  general = link("The general rate applies to everything else.");
});
afterAll(async () => { await db.close(); });

// What the screen that shows a claim's passages sends back with the button: the quotes it showed.
const shownFor = async (id: number) => (await getClaim(db, id))!.evidence.map((e) => e.id);

describe("read by advisor", () => {
  it("the read mark is set only from the screen that shows the claim's passages", async () => {
    const id = await createClaim(db, tax, [lower]);
    const other = await createClaim(db, tax, [general]);
    expect((await getClaim(db, id))!.readByAdvisor).toBe(false);

    // Nothing was shown; the passage of another claim was shown.
    await expect(markRead(db, id, ADVISOR, [])).rejects.toThrow(/screen that shows the passages/);
    await expect(markRead(db, id, ADVISOR, await shownFor(other))).rejects.toThrow(/screen that shows the passages/);
    // The screen was drawn, and then one more passage was attached: the advisor has not seen that one.
    const drawn = await shownFor(id);
    await addEvidence(db, id, [general]);
    await expect(markRead(db, id, ADVISOR, drawn)).rejects.toThrow(/screen that shows the passages/);
    expect((await getClaim(db, id))!.readByAdvisor).toBe(false);
    expect(await markHistory(db, id)).toEqual([expect.objectContaining({ mark: "SOURCE_BACKED" })]);

    // From the screen as the claim stands now.
    const before = Date.now();
    await markRead(db, id, ADVISOR, await shownFor(id));
    expect((await getClaim(db, id))!.readByAdvisor).toBe(true);
    const [line] = await markHistory(db, id);
    expect(line).toMatchObject({ mark: "READ_BY_ADVISOR", action: "SET", who: ADVISOR, stands: true });
    expect(line.at.getTime()).toBeGreaterThanOrEqual(before - 1000);
    // The other claim is not touched.
    expect((await getClaim(db, other))!.readByAdvisor).toBe(false);
    // A second press of the button changes nothing.
    await markRead(db, id, ADVISOR, await shownFor(id));
    expect((await markHistory(db, id)).filter((e) => e.mark === "READ_BY_ADVISOR")).toHaveLength(1);
  });

  it("a passage attached after the claim was read takes the read mark off", async () => {
    const id = await createClaim(db, tax, [lower]);
    await markRead(db, id, ADVISOR, await shownFor(id));
    // The same words again are no new passage: the mark stays.
    await addEvidence(db, id, [lower]);
    expect((await getClaim(db, id))!.readByAdvisor).toBe(true);
    // A passage the advisor has not read the claim against: the mark goes, and the history says why.
    await addEvidence(db, id, [general]);
    expect((await getClaim(db, id))!.readByAdvisor).toBe(false);
    expect((await markHistory(db, id))[0]).toMatchObject({ mark: "READ_BY_ADVISOR", action: "REMOVED", who: "system", note: "A passage was attached after the claim was read." });
    // Read again, against both; a quote taken away leaves the mark, since what is left was read.
    await markRead(db, id, ADVISOR, await shownFor(id));
    await removeEvidence(db, id, (await shownFor(id))[1]);
    expect((await getClaim(db, id))!.readByAdvisor).toBe(true);
  });

  it("a claim with no passage cannot be marked as read, and neither can a claim that is not there", async () => {
    const bare = await createClaim(db, { ...tax, type: "ASSUMPTION" });
    await expect(markRead(db, bare, ADVISOR, [])).rejects.toThrow(/no passage to read it against/);
    // A refusal the claim's own screen explains is told apart from any other failure.
    await expect(markRead(db, bare, ADVISOR, [])).rejects.toBeInstanceOf(Refused);
    await expect(markRead(db, 999_999, ADVISOR, [1])).rejects.not.toBeInstanceOf(Refused);
    await expect(markRead(db, 999_999, ADVISOR, [1])).rejects.toThrow(/no claim 999999/i);
    await expect(markRead(db, Number("x"), ADVISOR, [1])).rejects.toThrow(/no claim/i);
  });
});

describe("specialist-confirmed", () => {
  it("a specialist's confirmation is recorded with a role and a date; a name and a note are optional", async () => {
    const id = await createClaim(db, tax, [lower]);
    expect((await getClaim(db, id))!.confirmedBy).toEqual([]);

    await confirmBySpecialist(db, id, ADVISOR, { role: "CPA", confirmedOn: "2026-11-10" });
    expect((await getClaim(db, id))!.confirmedBy).toEqual(["CPA"]);
    expect((await markHistory(db, id))[0]).toMatchObject({
      mark: "SPECIALIST_CONFIRMED", action: "SET", who: ADVISOR, role: "CPA", confirmedOn: "2026-11-10", name: null, note: null, stands: true,
    });

    // A second specialist stands behind the same claim; both confirmations stand.
    await confirmBySpecialist(db, id, ADVISOR, { role: "TAX_LAWYER", confirmedOn: "2026-11-12", name: " A. Specialist ", note: "Agreed by phone." });
    expect((await getClaim(db, id))!.confirmedBy).toEqual(["CPA", "TAX_LAWYER"]);
    expect(standing(await markHistory(db, id)).confirmations.map((e) => [e.role, e.confirmedOn, e.name, e.note])).toEqual([
      ["TAX_LAWYER", "2026-11-12", "A. Specialist", "Agreed by phone."],
      ["CPA", "2026-11-10", null, null],
    ]);

    // Withdrawn: the claim carries no confirmation, and the history still shows who had given one.
    await removeMark(db, id, "SPECIALIST_CONFIRMED", ADVISOR);
    expect((await getClaim(db, id))!.confirmedBy).toEqual([]);
    const history = (await markHistory(db, id)).filter((e) => e.mark === "SPECIALIST_CONFIRMED");
    expect(history.map((e) => [e.action, e.role, e.stands])).toEqual([["REMOVED", null, false], ["SET", "TAX_LAWYER", false], ["SET", "CPA", false]]);
    // A confirmation given after that stands alone.
    await confirmBySpecialist(db, id, ADVISOR, { role: "CARRIER", confirmedOn: "2026-11-13" });
    expect((await getClaim(db, id))!.confirmedBy).toEqual(["CARRIER"]);
  });

  it("a confirmation with no role or no real date is refused", async () => {
    const id = await createClaim(db, tax, [lower]);
    await expect(confirmBySpecialist(db, id, ADVISOR, { role: "" as never, confirmedOn: "2026-11-10" })).rejects.toThrow(/role "" is not allowed/);
    await expect(confirmBySpecialist(db, id, ADVISOR, { role: "ACCOUNTANT" as never, confirmedOn: "2026-11-10" })).rejects.toThrow(/role "ACCOUNTANT" is not allowed/);
    for (const confirmedOn of ["", "last week", "2026-02-31"]) {
      await expect(confirmBySpecialist(db, id, ADVISOR, { role: "CPA", confirmedOn })).rejects.toThrow(/date of the confirmation/);
    }
    await expect(confirmBySpecialist(db, id, ADVISOR, { role: "CPA", confirmedOn: "2999-01-01" })).rejects.toThrow(/cannot be later than today/);
    await expect(confirmBySpecialist(db, id, ADVISOR, { role: "CPA", confirmedOn: "2026-11-10", note: "x".repeat(2001) })).rejects.toThrow(/at most 2000/);
    await expect(confirmBySpecialist(db, 999_999, ADVISOR, { role: "CPA", confirmedOn: "2026-11-10" })).rejects.toThrow(/no claim 999999/i);
    expect((await getClaim(db, id))!.confirmedBy).toEqual([]);
    // The table itself holds the rule, whatever code writes to it.
    await expect(db.query(`insert into claim_events (claim_id, mark, action, who) values ($1, 'SPECIALIST_CONFIRMED', 'SET', 'someone')`, [id])).rejects.toThrow(/confirmation_has_role_and_date/);
    await expect(db.query(`insert into claim_events (claim_id, mark, action, who, role, confirmed_on) values ($1, 'SPECIALIST_CONFIRMED', 'SET', 'someone', 'NOTARY', '2026-11-10')`, [id])).rejects.toThrow(/role_check/);
  });
});

describe("the flag and the review queue", () => {
  it("a claim flagged as not said by its passage appears in the review queue with the note", async () => {
    const first = await createClaim(db, tax, [lower]);
    const second = await createClaim(db, { ...tax, statement: "The general rate applies to active business income." }, [general]);
    const unflagged = await createClaim(db, tax, [lower]);
    await flagClaim(db, second, ADVISOR, "  The passage gives the general rate to everything else, not to active income. ");
    await flagClaim(db, first, ADVISOR, "Says nothing about a limit.");
    expect((await getClaim(db, second))!.flagged).toBe(true);
    expect((await getClaim(db, unflagged))!.flagged).toBe(false);

    // The claim flagged first is reviewed first.
    const queue = (await reviewQueue(db)).filter((c) => [first, second, unflagged].includes(c.id));
    expect(queue.map((c) => [c.id, c.flag!.note, c.flag!.who, c.flagged])).toEqual([
      [second, "The passage gives the general rate to everything else, not to active income.", ADVISOR, true],
      [first, "Says nothing about a limit.", ADVISOR, true],
    ]);
    expect(queue[0]).toMatchObject({ statement: "The general rate applies to active business income.", type: "TAX", sourceBacked: true });
    expect(queue[0].flag!.at).toBeInstanceOf(Date);

    // A flagged claim is not marked as read until the flag is cleared.
    await expect(markRead(db, first, ADVISOR, await shownFor(first))).rejects.toThrow(/flagged for review/);
    await removeMark(db, first, "FLAGGED", ADVISOR);
    expect((await reviewQueue(db)).map((c) => c.id)).not.toContain(first);
    await markRead(db, first, ADVISOR, await shownFor(first));
    expect(await getClaim(db, first)).toMatchObject({ flagged: false, readByAdvisor: true });
    // The note stays in the history.
    expect((await markHistory(db, first)).find((e) => e.mark === "FLAGGED" && e.action === "SET")).toMatchObject({ note: "Says nothing about a limit.", stands: false });
  });

  it("a flag needs a note", async () => {
    const id = await createClaim(db, tax, [lower]);
    for (const note of ["", "   ", undefined as never]) await expect(flagClaim(db, id, ADVISOR, note)).rejects.toThrow(/needs a note/);
    await expect(flagClaim(db, id, ADVISOR, "x".repeat(2001))).rejects.toThrow(/at most 2000/);
    await expect(flagClaim(db, 999_999, ADVISOR, "Wrong.")).rejects.toThrow(/no claim 999999/i);
    expect((await getClaim(db, id))!.flagged).toBe(false);
    await expect(db.query(`insert into claim_events (claim_id, mark, action, who, note) values ($1, 'FLAGGED', 'SET', 'someone', ' ')`, [id])).rejects.toThrow(/flag_has_note/);
  });

  it("flagging a claim the advisor had read takes the read mark off", async () => {
    const id = await createClaim(db, tax, [lower]);
    await markRead(db, id, ADVISOR, await shownFor(id));
    await flagClaim(db, id, ADVISOR, "On a second reading, the passage does not say this.");
    expect(await getClaim(db, id)).toMatchObject({ flagged: true, readByAdvisor: false, sourceBacked: true });
    // A second press of the button adds nothing.
    await flagClaim(db, id, ADVISOR, "Pressed twice.");
    expect((await markHistory(db, id)).map((e) => [e.mark, e.action])).toEqual([
      ["READ_BY_ADVISOR", "REMOVED"], ["FLAGGED", "SET"], ["READ_BY_ADVISOR", "SET"], ["SOURCE_BACKED", "SET"],
    ]);
    expect(standing(await markHistory(db, id))).toMatchObject({ flag: { note: "On a second reading, the passage does not say this." }, read: undefined, confirmations: [] });
  });
});

describe("the three marks together", () => {
  const marks = async (id: number) => {
    const c = (await getClaim(db, id))!;
    return [c.sourceBacked, c.readByAdvisor, c.confirmedBy.length > 0];
  };

  it("the three marks are independent: each is set and taken off without touching the other two", async () => {
    // The first quote is not in the passage, so on its own it earns no mark from the system; the second does.
    const unfound: NewEvidence = { ...lower, quote: "The lower rate applies to all income." };
    const id = await createClaim(db, tax, [unfound]);
    expect(await marks(id)).toEqual([false, false, false]);
    await markRead(db, id, ADVISOR, await shownFor(id));
    expect(await marks(id)).toEqual([false, true, false]);
    await confirmBySpecialist(db, id, ADVISOR, { role: "CPA", confirmedOn: "2026-11-10" });
    expect(await marks(id)).toEqual([false, true, true]);
    await removeMark(db, id, "READ_BY_ADVISOR", ADVISOR);
    expect(await marks(id)).toEqual([false, false, true]);
    await removeMark(db, id, "SPECIALIST_CONFIRMED", ADVISOR);
    expect(await marks(id)).toEqual([false, false, false]);

    // A claim that carries all three.
    const all = await createClaim(db, tax, [lower, unfound]);
    expect(await marks(all)).toEqual([true, false, false]);
    await confirmBySpecialist(db, all, ADVISOR, { role: "TAX_LAWYER", confirmedOn: "2026-11-10" });
    expect(await marks(all)).toEqual([true, false, true]);
    await markRead(db, all, ADVISOR, await shownFor(all));
    expect(await marks(all)).toEqual([true, true, true]);
    // The system's mark goes with the quote that earned it; the other two stay.
    await removeEvidence(db, all, (await getClaim(db, all))!.evidence.find((e) => e.backs)!.id);
    expect(await marks(all)).toEqual([false, true, true]);
    await removeMark(db, all, "SPECIALIST_CONFIRMED", ADVISOR);
    expect(await marks(all)).toEqual([false, true, false]);

    // A specialist's confirmation needs neither of the other two, and gives neither.
    const bare = await createClaim(db, { ...tax, type: "ASSUMPTION" });
    await confirmBySpecialist(db, bare, ADVISOR, { role: "MGA_SPECIALIST", confirmedOn: "2026-11-10" });
    expect(await marks(bare)).toEqual([false, false, true]);
  });

  it("the list of claims filters by each mark", async () => {
    const lib = await freshDb();
    try {
      await collectPage(lib, { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE" }, `<main><h1>Made-up Act</h1><h2>Rates</h2><p>The lower rate applies to active business income.</p></main>`);
      await addMissingPassages(lib);
      const link: NewEvidence = { ...lower, passageId: (await readUnit(lib, "made-up-act", "made-up-act"))!.passages.find((p) => p.text.includes("lower rate"))!.id };
      const read = await createClaim(lib, tax, [link]);
      const confirmed = await createClaim(lib, tax, [link]);
      const flagged = await createClaim(lib, tax, [link]);
      const bare = await createClaim(lib, { ...tax, type: "ASSUMPTION" });
      await markRead(lib, read, ADVISOR, (await getClaim(lib, read))!.evidence.map((e) => e.id));
      await confirmBySpecialist(lib, confirmed, ADVISOR, { role: "CPA", confirmedOn: "2026-11-10" });
      await flagClaim(lib, flagged, ADVISOR, "Wrong.");
      const ids = async (mark: string) => (await listClaims(lib, { mark })).claims.map((c) => c.id);
      expect(await ids("read")).toEqual([read]);
      expect(await ids("unread")).toEqual([bare, flagged, confirmed]);
      expect(await ids("specialist-confirmed")).toEqual([confirmed]);
      expect(await ids("flagged")).toEqual([flagged]);
      expect(await ids("source-backed")).toEqual([flagged, confirmed, read]);
      expect(await ids("unverified")).toEqual([bare]);
      expect((await listClaims(lib, { mark: "flagged", type: "TAX" })).claims.map((c) => [c.flagged, c.readByAdvisor, c.confirmedBy])).toEqual([[true, false, []]]);
    } finally {
      await lib.close();
    }
  });

  it("the history lists who and when for every mark set or removed, and the app cannot rewrite it", async () => {
    const id = await createClaim(db, tax);
    expect(await markHistory(db, id)).toEqual([]);
    const started = Date.now();
    await addEvidence(db, id, [lower]);
    await markRead(db, id, ADVISOR, await shownFor(id));
    await confirmBySpecialist(db, id, ADVISOR, { role: "CORPORATE_LAWYER", confirmedOn: "2026-11-10" });
    await flagClaim(db, id, ADVISOR, "The passage does not say this.");
    await removeMark(db, id, "FLAGGED", ADVISOR);
    await removeMark(db, id, "SPECIALIST_CONFIRMED", ADVISOR);
    await removeEvidence(db, id, (await shownFor(id))[0]);

    const history = (await markHistory(db, id)).reverse();
    expect(history.map((e) => [e.mark, e.action, e.who])).toEqual([
      ["SOURCE_BACKED", "SET", "system"],
      ["READ_BY_ADVISOR", "SET", ADVISOR],
      ["SPECIALIST_CONFIRMED", "SET", ADVISOR],
      ["FLAGGED", "SET", ADVISOR],
      ["READ_BY_ADVISOR", "REMOVED", ADVISOR],
      ["FLAGGED", "REMOVED", ADVISOR],
      ["SPECIALIST_CONFIRMED", "REMOVED", ADVISOR],
      ["SOURCE_BACKED", "REMOVED", "system"],
    ]);
    expect(history.every((e) => e.at.getTime() >= started - 1000 && e.at.getTime() <= Date.now() + 1000)).toBe(true);
    expect(history.some((e) => e.stands)).toBe(false);

    // The system's mark is not taken off by hand.
    await expect(removeMark(db, id, "SOURCE_BACKED" as never, ADVISOR)).rejects.toThrow(/cannot be removed by hand/);
    // A mark the claim does not carry is not "removed" a second time.
    await removeMark(db, id, "FLAGGED", ADVISOR);
    expect(await markHistory(db, id)).toHaveLength(8);
    // Lines are added and never changed.
    await expect(db.query(`update claim_events set who = 'someone else' where claim_id = $1`, [id])).rejects.toThrow(/permission denied/);
    await expect(db.query(`delete from claim_events where claim_id = $1`, [id])).rejects.toThrow(/permission denied/);
    // They go only with the claim itself.
    await deleteClaim(db, id);
    expect(await markHistory(db, id)).toEqual([]);
  });
});

describe("the reading queue", () => {
  it("hands out the unread claims one at a time, remembers where the advisor stopped and says how many are left", async () => {
    const lib = await freshDb();
    try {
      await collectPage(lib, { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE" }, `<main><h1>Made-up Act</h1><h2>Rates</h2><p>The lower rate applies to active business income.</p></main>`);
      await addMissingPassages(lib);
      const link: NewEvidence = { ...lower, passageId: (await readUnit(lib, "made-up-act", "made-up-act"))!.passages.find((p) => p.text.includes("lower rate"))!.id };
      const read = async (id: number) => markRead(lib, id, ADVISOR, (await getClaim(lib, id))!.evidence.map((e) => e.id));
      expect(await readingQueue(lib)).toEqual({ next: null, left: 0, reverify: 0, readToday: 0 });

      const a = await createClaim(lib, tax, [link]);
      // A claim with no passage has nothing to be read against, so it never waits in the queue.
      await createClaim(lib, { ...tax, type: "ASSUMPTION" });
      const b = await createClaim(lib, tax, [link]);
      const c = await createClaim(lib, tax, [link]);
      expect(await readingQueue(lib)).toEqual({ next: a, left: 3, reverify: 0, readToday: 0 });
      // Asking again does not move the queue: an interrupted sitting starts at the same claim.
      expect((await readingQueue(lib)).next).toBe(a);

      // The advisor puts a off. It goes to the back, and the place is kept in the database, not in the browser.
      await putOff(lib, a);
      expect((await readingQueue(lib)).next).toBe(b);
      await read(b);
      expect(await readingQueue(lib)).toEqual({ next: c, left: 2, reverify: 0, readToday: 1 });
      // c is put off too: the claim put off first comes back first.
      await putOff(lib, c);
      expect((await readingQueue(lib)).next).toBe(a);
      // A claim made since is read before the ones put off.
      const d = await createClaim(lib, tax, [link]);
      expect(await readingQueue(lib)).toEqual({ next: d, left: 3, reverify: 0, readToday: 1 });
      await read(d);
      // A flagged claim leaves the reading queue for the review queue.
      await flagClaim(lib, a, ADVISOR, "Wrong.");
      expect(await readingQueue(lib)).toEqual({ next: c, left: 1, reverify: 0, readToday: 2 });
      // With the flag cleared it waits to be read again; so does a claim whose read mark was taken off.
      await removeMark(lib, a, "FLAGGED", ADVISOR);
      await removeMark(lib, b, "READ_BY_ADVISOR", ADVISOR);
      expect(await readingQueue(lib)).toEqual({ next: b, left: 3, reverify: 0, readToday: 2 });
      await read(b);
      await read(a);
      await read(c);
      // Four claims were read today: b, d, a and c. A claim read twice counts once.
      expect(await readingQueue(lib)).toEqual({ next: null, left: 0, reverify: 0, readToday: 4 });
      await expect(putOff(lib, 999_999)).rejects.toThrow(/no claim 999999/i);
      await expect(putOff(lib, Number("x"))).rejects.toThrow(/no claim/i);
    } finally {
      await lib.close();
    }
  });
});
