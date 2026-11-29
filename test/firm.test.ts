import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { firmName, renameFirm } from "@/lib/firm";
import { freshDb } from "./db";

let db: PGlite;
beforeAll(async () => { db = await freshDb(); });
afterAll(async () => { await db.close(); });

describe("the name of the firm, as the header and the printed pages show it", () => {
  it("is a neutral name until the owner gives one", async () => {
    expect(await firmName(db)).toBe("Advisor Workbench");
  });

  it("is the name the owner gave, without the spaces around it", async () => {
    await renameFirm(db, "  North Shore Advisory ");
    expect(await firmName(db)).toBe("North Shore Advisory");
  });

  it("is the newest name when it was given twice", async () => {
    await renameFirm(db, "Первое имя");
    await renameFirm(db, "Второе имя");
    expect(await firmName(db)).toBe("Второе имя");
  });

  it("refuses a name too long for the header and keeps the one before", async () => {
    await renameFirm(db, "Kept");
    await expect(renameFirm(db, "x".repeat(61))).rejects.toThrow(/60 characters/);
    expect(await firmName(db)).toBe("Kept");
  });

  it("goes back to the neutral name when the owner clears it", async () => {
    await renameFirm(db, "Kept");
    await renameFirm(db, "   ");
    expect(await firmName(db)).toBe("Advisor Workbench");
  });
});
