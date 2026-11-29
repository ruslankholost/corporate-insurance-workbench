import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { freshDb } from "./db";
import { collectPage } from "./library";
import { CLAIMS_PER_PAGE, addEvidence, claimsCiting, createClaim, deleteClaim, getClaim, listClaims, quoteIn, removeEvidence, setClaimVisibility, whyUnverified, type ClaimFilter, type NewClaim } from "@/lib/claims";
import { addMissingPassages, readUnit } from "@/lib/passages";
import { indexPassages } from "@/lib/search";

// A typographic space of the kind sources print: between a number and its unit, after a defined term.
const NBSP = String.fromCharCode(0xa0);
const EN_SPACE = String.fromCharCode(0x2002);

const ACT = { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE" };
const BROCHURE = { id: "made-up-brochure", title: "Made-up brochure", authority_level: "C2_CARRIER" };
// Held under an MGA contract, as the manuals of an MGA will be.
const MANUAL = { id: "made-up-manual", title: "Made-up manual", authority_level: "D1_MGA", contract_bound: true };
const MANUAL_PAGE = `<main><h1>Made-up manual</h1><h2>Underwriting</h2><p>Send the trial application before the medical.</p></main>`;
const GUIDE = { id: "made-up-guide", title: "Made-up guide", authority_level: "C1_INDUSTRY" };
const GUIDE_PAGE = `<main><h1>Made-up guide</h1><h2>Conduct</h2><p>An advisor records the reasons for a recommendation.</p></main>`;

const tax: NewClaim = { statement: "The lower rate applies to the first $500,000 of active business income.", type: "TAX", topics: ["corporate-surplus"], asOf: "2026-11-12" };

let db: PGlite;
beforeAll(async () => {
  db = await freshDb();
  await collectPage(db, ACT,
    `<main><h1>Made-up Act</h1><h2>Rates</h2>
       <p>The lower rate applies to the first $500,000${NBSP}of${EN_SPACE}active business income.</p>
       <p>A corporation that is not resident pays the general rate.</p></main>`);
  await collectPage(db, BROCHURE,
    `<main><h1>Made-up brochure</h1><h2>Tax</h2><p>The lower rate applies to the first $500,000 of active business income, our tax team says.</p></main>`);
  await collectPage(db, MANUAL, MANUAL_PAGE);
  await collectPage(db, GUIDE, GUIDE_PAGE);
  await addMissingPassages(db);
  await indexPassages(db);
});
afterAll(async () => { await db.close(); });

// The passage of a made-up page that holds these words, as the reader hands it to the screen. A made-up page is
// one page of the reader, named after its title.
async function passage(source: { id: string }, words: string) {
  const page = await readUnit(db, source.id, source.id);
  const found = page?.passages.find((p) => p.text.includes(words));
  if (!found) throw new Error(`no passage of ${source.id} holds "${words}"`);
  return found;
}

describe("a claim and its evidence", () => {
  it("a claim saved with words selected in a passage comes back with its type, its date and the quote, linked to the passage", async () => {
    const p = await passage(ACT, "lower rate");
    const quote = "The lower rate applies to the first $500,000 of active business income.";
    const id = await createClaim(db, tax, [{ passageId: p.id, relation: "SUPPORTS", quote }]);

    const claim = (await getClaim(db, id))!;
    expect(claim).toMatchObject({ id, statement: tax.statement, type: "TAX", topics: ["corporate-surplus"], asOf: "2026-11-12", visibility: "PRIVATE", sourceBacked: true });
    expect(claim.evidence).toHaveLength(1);
    expect(claim.evidence[0]).toMatchObject({
      relation: "SUPPORTS", quote, found: true,
      // The hash of the quote, worked out here a second way.
      quoteSha256: createHash("sha256").update(quote).digest("hex"),
      passageId: p.id, sourceId: "made-up-act", title: "Made-up Act", authorityLevel: "A1_STATUTE", unit: "made-up-act", anchor: p.anchor,
    });
    // The link names the saved copy the words were read in.
    const copy = await db.query<{ id: string }>(`select id from source_versions where source_id = 'made-up-act'`);
    expect(claim.evidence[0].sourceVersionId).toBe(copy.rows[0].id);
    expect(whyUnverified(claim)).toBeNull();
  });

  it("a claim with no evidence shows as unverified", async () => {
    const id = await createClaim(db, { ...tax, type: "ASSUMPTION", statement: "The owner wants the business to stay in the family." });
    const claim = (await getClaim(db, id))!;
    expect(claim.sourceBacked).toBe(false);
    expect(claim.evidence).toEqual([]);
    expect(whyUnverified(claim)).toMatch(/no evidence/i);
  });

  it("a quote that is not in the stored passage never gets the source-backed mark", async () => {
    const p = await passage(ACT, "lower rate");
    // One word changed; words that stand in the next passage and not in this one.
    for (const quote of ["The lower rate applies to the first $400,000 of active business income.", "A corporation that is not resident pays the general rate."]) {
      const id = await createClaim(db, tax, [{ passageId: p.id, relation: "SUPPORTS", quote }]);
      const claim = (await getClaim(db, id))!;
      expect(claim.evidence[0]).toMatchObject({ quote, found: false });
      expect(claim.sourceBacked).toBe(false);
      expect(whyUnverified(claim)).toMatch(/not found/i);
    }
    // The same goes for a quote added to a claim later.
    const id = await createClaim(db, tax);
    await addEvidence(db, id, [{ passageId: p.id, relation: "SUPPORTS", quote: "the first $400,000" }]);
    expect((await getClaim(db, id))!.sourceBacked).toBe(false);
  });

  it("a quote matches whatever kind of space the source prints between its words", async () => {
    const p = await passage(ACT, "lower rate");
    // The file holds a no-break space and an en space; the quote was typed with plain ones and a line break.
    expect(p.text).toContain(`$500,000${NBSP}of${EN_SPACE}active`);
    const id = await createClaim(db, tax, [{ passageId: p.id, relation: "SUPPORTS", quote: "the first $500,000 of\nactive   business income" }]);
    expect((await getClaim(db, id))!.sourceBacked).toBe(true);
    // Words selected across the cells and the rows of a table come with a tab between cells, as the table's text has.
    await collectPage(db, { id: "made-up-rates", title: "Made-up rates", authority_level: "B1_CRA" },
      `<main><h1>Made-up rates</h1><h2>Rates</h2><table><tr><th>Province</th><th>Lower rate</th><th>Higher rate</th></tr><tr><td>Ontario</td><td>3.2%</td><td>11.5%</td></tr><tr><td>Quebec</td><td>3.2%</td><td>11.5%</td></tr></table></main>`);
    await addMissingPassages(db);
    const table = await passage({ id: "made-up-rates" }, "Ontario");
    expect(table.kind).toBe("table");
    const rows = await createClaim(db, tax, [{ passageId: table.id, relation: "SUPPORTS", quote: "Ontario\t3.2%\t11.5%\t\nQuebec\t3.2%" }]);
    expect((await getClaim(db, rows))!.sourceBacked).toBe(true);
    const wrongCell = await createClaim(db, tax, [{ passageId: table.id, relation: "SUPPORTS", quote: "Ontario\t11.5%" }]);
    expect((await getClaim(db, wrongCell))!.sourceBacked).toBe(false);
    // Words run together are not the words of the passage.
    const run = await createClaim(db, tax, [{ passageId: p.id, relation: "SUPPORTS", quote: "activebusiness income" }]);
    expect((await getClaim(db, run))!.sourceBacked).toBe(false);

    // A screen that marks the quote inside the passage finds it where the system does, and nowhere else.
    expect(quoteIn(p.text, " the first $500,000 of\nactive   business income")).toEqual(["The lower rate applies to ", `the first $500,000${NBSP}of${EN_SPACE}active business income`, "."]);
    expect(quoteIn(table.text, "Ontario\t3.2%\t11.5%\t\nQuebec\t3.2%")?.[1]).toBe("Ontario\t3.2%\t11.5%\nQuebec\t3.2%");
    for (const quote of ["activebusiness income", "the first $400,000", "Ontario\t11.5%", "   "]) expect(quoteIn(`${p.text}\n${table.text}`, quote)).toBeNull();
    // Two words of the quote are two words of the passage, with a space between them.
    expect(quoteIn("The lower rate applies to activebusiness income.", "active business income")).toBeNull();
  });

  it("a legal or tax claim whose only evidence is commentary cannot be source-backed", async () => {
    const said = "The lower rate applies to the first $500,000 of active business income";
    const brochure = { passageId: (await passage(BROCHURE, "lower rate")).id, relation: "SUPPORTS" as const, quote: said };
    for (const type of ["TAX", "LEGAL"] as const) {
      const id = await createClaim(db, { ...tax, type }, [brochure]);
      const claim = (await getClaim(db, id))!;
      // The quote is in the brochure, word for word, and still the claim is not source-backed.
      expect(claim.evidence[0]).toMatchObject({ found: true, backs: false, authorityLevel: "C2_CARRIER" });
      expect(claim.sourceBacked).toBe(false);
      expect(whyUnverified(claim)).toMatch(/law/i);
    }
    // What a carrier says about its own product is the source for a product claim.
    const product = await createClaim(db, { ...tax, type: "PRODUCT" }, [brochure]);
    expect((await getClaim(db, product))!.sourceBacked).toBe(true);

    // The same tax claim gets the mark once the Act itself is quoted beside the brochure.
    const id = await createClaim(db, tax, [brochure]);
    await addEvidence(db, id, [{ passageId: (await passage(ACT, "lower rate")).id, relation: "SUPPORTS", quote: said }]);
    const claim = (await getClaim(db, id))!;
    expect(claim.sourceBacked).toBe(true);
    expect(claim.evidence.map((e) => [e.authorityLevel, e.backs])).toEqual([["C2_CARRIER", false], ["A1_STATUTE", true]]);
  });

  it("of the eight kinds of source, four can back a legal or tax claim", async () => {
    const said = "The deduction is claimed in the year the premium is paid.";
    const levels = { A1_STATUTE: true, A2_CASELAW: true, B1_CRA: true, B2_REGULATOR: true, C1_INDUSTRY: false, C2_CARRIER: false, D1_MGA: false, D2_SECONDARY: false };
    for (const level of Object.keys(levels)) {
      const id = `made-up-${level.toLowerCase().replace("_", "-")}`;
      await collectPage(db, { id, title: id, authority_level: level }, `<main><h1>${id}</h1><h2>Deductions</h2><p>${said}</p></main>`);
    }
    await addMissingPassages(db);
    const backed: Record<string, boolean> = {};
    for (const level of Object.keys(levels)) {
      const id = `made-up-${level.toLowerCase().replace("_", "-")}`;
      const claim = await createClaim(db, tax, [{ passageId: (await passage({ id }, "deduction is claimed")).id, relation: "SUPPORTS", quote: said }]);
      backed[level] = (await getClaim(db, claim))!.sourceBacked;
    }
    expect(backed).toEqual(levels);
  });

  it("only a passage said to support the claim carries the mark", async () => {
    const p = await passage(ACT, "not resident");
    for (const relation of ["QUALIFIES", "CONTRADICTS", "HISTORICAL_CONTEXT"] as const) {
      const id = await createClaim(db, tax, [{ passageId: p.id, relation, quote: "pays the general rate" }]);
      const claim = (await getClaim(db, id))!;
      expect(claim.evidence[0]).toMatchObject({ relation, found: true, backs: false });
      expect(claim.sourceBacked).toBe(false);
      expect(whyUnverified(claim)).toMatch(/supporting/i);
    }
  });
});

describe("who may see a claim", () => {
  const conduct: NewClaim = { statement: "The reasons for a recommendation are put on file.", type: "REGULATORY", topics: ["licensing-conduct"], asOf: "2026-11-12" };
  const fromGuide = async () => ({ passageId: (await passage(GUIDE, "records the reasons")).id, relation: "SUPPORTS" as const, quote: "records the reasons for a recommendation" });
  const fromManual = async () => ({ passageId: (await passage(MANUAL, "trial application")).id, relation: "SUPPORTS" as const, quote: "Send the trial application before the medical." });
  const visibility = async (id: number) => (await getClaim(db, id))!.visibility;

  it("a claim is private until it is marked as eligible for public use", async () => {
    const id = await createClaim(db, conduct, [await fromGuide()]);
    expect(await visibility(id)).toBe("PRIVATE");
    await setClaimVisibility(db, id, "PUBLIC_ELIGIBLE");
    expect(await visibility(id)).toBe("PUBLIC_ELIGIBLE");
    await setClaimVisibility(db, id, "PRIVATE");
    expect(await visibility(id)).toBe("PRIVATE");
    await expect(setClaimVisibility(db, id, "EVERYONE" as never)).rejects.toThrow(/not allowed/);
    await expect(setClaimVisibility(db, 999_999, "PRIVATE")).rejects.toThrow(/no claim/i);
  });

  it("a claim that rests on contract-bound material cannot be made eligible for public use", async () => {
    // Whatever the passage does for the claim: its words are in the claim's record either way.
    for (const relation of ["SUPPORTS", "HISTORICAL_CONTEXT"] as const) {
      const id = await createClaim(db, { ...conduct, type: "PRODUCT" }, [await fromGuide(), { ...(await fromManual()), relation }]);
      expect((await getClaim(db, id))!.evidence.map((e) => e.contractBound)).toEqual([false, true]);
      await expect(setClaimVisibility(db, id, "PUBLIC_ELIGIBLE")).rejects.toThrow(/contract.*stays private/);
      expect(await visibility(id)).toBe("PRIVATE");
      // The table itself refuses, whatever code asks.
      await expect(db.query(`update claims set visibility = 'PUBLIC_ELIGIBLE' where id = $1`, [id])).rejects.toThrow(/stays private/);
    }
  });

  it("a quote from contract-bound material takes a public-eligible claim private", async () => {
    const id = await createClaim(db, conduct, [await fromGuide()]);
    await setClaimVisibility(db, id, "PUBLIC_ELIGIBLE");
    await addEvidence(db, id, [await fromManual()]);
    expect(await visibility(id)).toBe("PRIVATE");
    // With the quote removed the claim rests on open material again, and it is the advisor who marks it once more.
    const manual = (await getClaim(db, id))!.evidence.find((e) => e.contractBound)!;
    await removeEvidence(db, id, manual.id);
    expect(await visibility(id)).toBe("PRIVATE");
    await setClaimVisibility(db, id, "PUBLIC_ELIGIBLE");
    expect(await visibility(id)).toBe("PUBLIC_ELIGIBLE");
  });

  it("when a quoted source is marked as held under contract, the claims that quote it become private", async () => {
    // A source of this test's own, so that the tests above do not depend on running before it.
    const NOTE = { id: "made-up-note", title: "Made-up note", authority_level: "D1_MGA" };
    const NOTE_PAGE = `<main><h1>Made-up note</h1><h2>Files</h2><p>Keep the reasons for a recommendation on file.</p></main>`;
    await collectPage(db, NOTE, NOTE_PAGE);
    await addMissingPassages(db);
    const quoting = await createClaim(db, conduct, [{ passageId: (await passage(NOTE, "on file")).id, relation: "SUPPORTS", quote: "Keep the reasons for a recommendation on file." }]);
    const other = await createClaim(db, conduct, [{ passageId: (await passage(ACT, "lower rate")).id, relation: "SUPPORTS", quote: "The lower rate" }]);
    await setClaimVisibility(db, quoting, "PUBLIC_ELIGIBLE");
    await setClaimVisibility(db, other, "PUBLIC_ELIGIBLE");
    // The loader meets the note's card again, this time with the contract mark on it.
    await collectPage(db, { ...NOTE, contract_bound: true }, NOTE_PAGE);
    expect(await visibility(quoting)).toBe("PRIVATE");
    expect(await visibility(other)).toBe("PUBLIC_ELIGIBLE");
    await expect(setClaimVisibility(db, quoting, "PUBLIC_ELIGIBLE")).rejects.toThrow(/stays private/);
  });
});

describe("the list of claims and the reader", () => {
  let lib: PGlite;
  const asOf = "2026-11-12";
  let act: string, brochure: string;
  beforeAll(async () => {
    lib = await freshDb();
    await collectPage(lib, ACT, `<main><h1>Made-up Act</h1><h2>Rates</h2><p>The lower rate applies to active business income.</p><p>The general rate applies to everything else.</p></main>`);
    await collectPage(lib, BROCHURE, `<main><h1>Made-up brochure</h1><h2>Plans</h2><p>The plan pays a death benefit to the corporation.</p></main>`);
    await addMissingPassages(lib);
    const reads = async (source: { id: string }, words: string) => (await readUnit(lib, source.id, source.id))!.passages.find((p) => p.text.includes(words))!.id;
    act = await reads(ACT, "lower rate");
    brochure = await reads(BROCHURE, "death benefit");
  });
  afterAll(async () => { await lib.close(); });

  it("the list filters by type, by mark and by topic", async () => {
    const backed = await createClaim(lib, { statement: "The lower rate is for active business income.", type: "TAX", topics: ["corporate-surplus"], asOf },
      [{ passageId: act, relation: "SUPPORTS", quote: "The lower rate applies to active business income." }]);
    const bare = await createClaim(lib, { statement: "The owners plan to sell within five years.", type: "ASSUMPTION", topics: ["buy-sell", "key-person"], asOf });
    const product = await createClaim(lib, { statement: "The death benefit goes to the corporation.", type: "PRODUCT", topics: ["key-person"], asOf },
      [{ passageId: brochure, relation: "SUPPORTS", quote: "pays a death benefit to the corporation" }]);
    const taxOnBrochure = await createClaim(lib, { statement: "The death benefit is received tax-free.", type: "TAX", topics: ["key-person"], asOf },
      [{ passageId: brochure, relation: "SUPPORTS", quote: "pays a death benefit to the corporation" }]);

    const ids = async (filter: ClaimFilter) => (await listClaims(lib, filter)).claims.map((c) => c.id);
    // Newest first.
    expect(await ids({})).toEqual([taxOnBrochure, product, bare, backed]);
    expect((await listClaims(lib, {})).claims.map((c) => c.sourceBacked)).toEqual([false, true, false, true]);
    expect(await ids({ type: "TAX" })).toEqual([taxOnBrochure, backed]);
    expect(await ids({ mark: "source-backed" })).toEqual([product, backed]);
    expect(await ids({ mark: "unverified" })).toEqual([taxOnBrochure, bare]);
    expect(await ids({ topic: "key-person" })).toEqual([taxOnBrochure, product, bare]);
    expect(await ids({ type: "TAX", mark: "unverified", topic: "key-person" })).toEqual([taxOnBrochure]);
    expect(await ids({ type: "TAX", mark: "source-backed", topic: "key-person" })).toEqual([]);
    // A value from the address bar that nothing has matches nothing.
    expect(await ids({ type: "POETRY" })).toEqual([]);
    expect(await ids({ mark: "blessed" })).toEqual([]);
    expect(await ids({ topic: "weather" })).toEqual([]);
  });

  it("the list comes a page at a time, with the counts over every claim that passes the filters", async () => {
    const many = await freshDb();
    const made: number[] = [];
    for (let n = 1; n <= CLAIMS_PER_PAGE + 3; n++) {
      made.push(await createClaim(many, { statement: `Assumption ${n}.`, type: n % 2 ? "ASSUMPTION" : "PRODUCT", topics: ["buy-sell"], asOf: "2026-11-12" }));
    }
    const newestFirst = [...made].reverse();
    const first = await listClaims(many, {});
    expect(first.claims.map((c) => c.id)).toEqual(newestFirst.slice(0, CLAIMS_PER_PAGE));
    expect(first.counts).toEqual({ total: CLAIMS_PER_PAGE + 3, sourceBacked: 0, readByAdvisor: 0, specialistConfirmed: 0, flagged: 0, needsReverification: 0 });
    const second = await listClaims(many, {}, 2);
    expect(second.claims.map((c) => c.id)).toEqual(newestFirst.slice(CLAIMS_PER_PAGE));
    expect(second.counts.total).toBe(CLAIMS_PER_PAGE + 3);
    // A page past the end is empty; a page number that is no number is the first page.
    expect((await listClaims(many, {}, 9)).claims).toEqual([]);
    expect((await listClaims(many, {}, Number("x"))).claims).toHaveLength(CLAIMS_PER_PAGE);
    // The filters come before the pages.
    const products = await listClaims(many, { type: "PRODUCT" });
    expect(products.counts.total).toBe(Math.floor((CLAIMS_PER_PAGE + 3) / 2));
    expect(products.claims.every((c) => c.type === "PRODUCT")).toBe(true);
    await many.close();
  });

  it("the reader learns, for the passages of a page, every claim that relies on each", async () => {
    const page = (await readUnit(lib, "made-up-act", "made-up-act"))!;
    const general = page.passages.find((p) => p.text.includes("general rate"))!.id;
    const qualified = await createClaim(lib, { statement: "Only active business income gets the lower rate.", type: "TAX", topics: ["general-tax"], asOf }, [
      { passageId: act, relation: "SUPPORTS", quote: "The lower rate applies to active business income." },
      { passageId: general, relation: "QUALIFIES", quote: "The general rate applies to everything else." },
    ]);
    const citing = await claimsCiting(lib, page.passages.map((p) => p.id));
    const on = (passageId: string) => citing.filter((c) => c.passageId === passageId).map((c) => [c.statement, c.relation, c.sourceBacked]);
    // The first claim of the test above and this one both rest on the passage about the lower rate.
    expect(on(act)).toEqual([
      ["The lower rate is for active business income.", "SUPPORTS", true],
      ["Only active business income gets the lower rate.", "SUPPORTS", true],
    ]);
    expect(on(general)).toEqual([["Only active business income gets the lower rate.", "QUALIFIES", true]]);
    expect(citing.find((c) => c.passageId === general)!.id).toBe(qualified);
    // The headings of the page carry no claim, and a page nothing quotes gives an empty list.
    expect(citing).toHaveLength(3);
    expect(await claimsCiting(lib, [])).toEqual([]);
  });

  it("the same words of the same passage are attached to a claim once", async () => {
    const link = { passageId: act, relation: "SUPPORTS" as const, quote: "The lower rate" };
    const id = await createClaim(lib, { statement: "There is a lower rate.", type: "TAX", topics: ["general-tax"], asOf }, [link, link]);
    await addEvidence(lib, id, [link, { ...link, quote: "  The lower rate " }]);
    expect((await getClaim(lib, id))!.evidence).toHaveLength(1);
  });

  it("a removed quote takes the mark with it, and a deleted claim takes its evidence", async () => {
    const id = await createClaim(lib, { statement: "There is a general rate.", type: "TAX", topics: ["general-tax"], asOf },
      [{ passageId: act, relation: "SUPPORTS", quote: "The lower rate" }]);
    const other = await createClaim(lib, { statement: "Another claim on the same words.", type: "TAX", topics: ["general-tax"], asOf },
      [{ passageId: act, relation: "SUPPORTS", quote: "The lower rate" }]);
    const link = (await getClaim(lib, id))!.evidence[0];
    // A link is removed from its own claim and from no other.
    await expect(removeEvidence(lib, other, link.id)).rejects.toThrow(/no such quote/);
    expect((await getClaim(lib, id))!.evidence).toHaveLength(1);
    await removeEvidence(lib, id, link.id);
    expect(await getClaim(lib, id)).toMatchObject({ sourceBacked: false, evidence: [] });

    await deleteClaim(lib, other);
    expect(await getClaim(lib, other)).toBeNull();
    expect((await listClaims(lib, {})).claims.map((c) => c.id)).not.toContain(other);
    expect((await claimsCiting(lib, [act])).map((c) => c.id)).not.toContain(other);
    // Its evidence went with it.
    expect((await lib.query(`select 1 from claim_evidence where claim_id = $1`, [other])).rows).toEqual([]);
  });
});

describe("what the claims tables refuse", () => {
  const fine: NewClaim = { statement: "A statement.", type: "TAX", topics: ["general-tax"], asOf: "2026-11-12" };

  it("a claim or a quote that is not filled in properly is refused, and nothing is stored", async () => {
    const before = (await listClaims(db, {})).counts.total;
    const p = await passage(ACT, "lower rate");
    const link = { passageId: p.id, relation: "SUPPORTS" as const, quote: "The lower rate" };
    await expect(createClaim(db, { ...fine, statement: "   " })).rejects.toThrow(/needs a statement/);
    await expect(createClaim(db, { ...fine, statement: "x".repeat(2001) })).rejects.toThrow(/at most 2000/);
    await expect(createClaim(db, { ...fine, type: "OPINION" as never })).rejects.toThrow(/type "OPINION" is not allowed/);
    await expect(createClaim(db, { ...fine, topics: [] })).rejects.toThrow(/topics/);
    await expect(createClaim(db, { ...fine, topics: ["weather" as never] })).rejects.toThrow(/topics/);
    for (const asOf of ["", "yesterday", "2026-02-31", "2026-13-01"]) await expect(createClaim(db, { ...fine, asOf })).rejects.toThrow(/as-of date/);
    // A good claim with one bad link is not stored either.
    await expect(createClaim(db, fine, [link, { ...link, relation: "PROVES" as never }])).rejects.toThrow(/relation "PROVES" is not allowed/);
    await expect(createClaim(db, fine, [link, { ...link, quote: ` ${NBSP} ` }])).rejects.toThrow(/quote cannot be empty/);
    await expect(createClaim(db, fine, [link, { ...link, passageId: "89-1" }])).rejects.toThrow(/not a passage/);
    await expect(createClaim(db, fine, [link, { ...link, passageId: "00000000-0000-4000-8000-000000000000" }])).rejects.toThrow(/no passage/);
    expect((await listClaims(db, {})).counts.total).toBe(before);

    // The same holds when the checks pass and it is the database that refuses a link: here the passage is
    // vouched for by a database that answers the check wrongly, and is not there when the claim is stored.
    const gone = "00000000-0000-4000-8000-000000000000";
    const vouching = { query: <T>(text: string, params?: unknown[]) => (text.startsWith("select id from passages") ? Promise.resolve({ rows: [{ id: p.id }, { id: gone }] as T[] }) : db.query<T>(text, params)) };
    await expect(createClaim(vouching, fine, [link, { ...link, passageId: gone }])).rejects.toThrow(/null value in column/);
    expect((await listClaims(db, {})).counts.total).toBe(before);

    await expect(addEvidence(db, 999_999, [link])).rejects.toThrow(/no claim 999999/i);
    await expect(addEvidence(db, 1.5, [link])).rejects.toThrow(/no claim 1.5/i);
    await expect(removeEvidence(db, 999_999, 1)).rejects.toThrow(/no such quote/i);
    await expect(deleteClaim(db, 999_999)).rejects.toThrow(/no claim 999999/i);
  });

  it("the app cannot reword a saved claim or a saved quote", async () => {
    const p = await passage(ACT, "lower rate");
    const id = await createClaim(db, fine, [{ passageId: p.id, relation: "SUPPORTS", quote: "The lower rate" }]);
    await expect(db.query(`update claims set statement = 'Another statement.' where id = $1`, [id])).rejects.toThrow(/permission denied/);
    await expect(db.query(`update claims set type = 'PRODUCT' where id = $1`, [id])).rejects.toThrow(/permission denied/);
    await expect(db.query(`update claim_evidence set quote = 'The higher rate' where claim_id = $1`, [id])).rejects.toThrow(/permission denied/);
    await expect(db.query(`update claim_evidence set relation = 'CONTRADICTS' where claim_id = $1`, [id])).rejects.toThrow(/permission denied/);
  });

  it("a quote stored with a hash that is not its own is refused by the table itself", async () => {
    const p = await passage(ACT, "lower rate");
    const id = await createClaim(db, fine);
    await expect(db.query(
      `insert into claim_evidence (claim_id, source_version_id, passage_id, relation, quote, quote_sha256)
       select $1, source_version_id, id, 'SUPPORTS', 'The lower rate', encode(sha256('The higher rate'::bytea), 'hex') from passages where id = $2`, [id, p.id],
    )).rejects.toThrow(/quote_matches_hash/);
  });
});
