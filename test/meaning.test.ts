import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { freshDb } from "./db";
import { collectPage } from "./library";
import { scripted } from "./models";
import { EMBEDDING_MODEL, READING_MODEL, gateway, spend } from "@/lib/gateway";
import { addMissingPassages } from "@/lib/passages";
import { PAGE_SIZE, embedPassages, indexPassages, search, waitingToEmbed, type Hit } from "@/lib/search";

describe("the Model Gateway keeps a record of every call", () => {
  let db: PGlite;
  beforeAll(async () => { db = await freshDb(); });
  afterAll(async () => { await db.close(); });

  it("a call is logged with its model, its purpose, its tokens, how long it took and what it cost", async () => {
    const models = gateway(db, scripted({ answer: () => ({ a: 1 }) }));
    // 4,000 characters: the stand-in counts 1,000 tokens. Google's price for the embedding model is $0.20 per million.
    const embedded = await models.embed("passage embedding", "passage", [{ text: "x".repeat(4000) }]);
    expect(embedded.model).toBe(EMBEDDING_MODEL);
    expect(embedded.vectors).toHaveLength(1);
    const answer = await models.generate("search rerank", { work: "reading", system: "s".repeat(4000), prompt: "p".repeat(4000), schema: { type: "object" } });
    expect(answer).toEqual({ a: 1 });

    const { rows } = await db.query<Record<string, unknown>>(`select model, purpose, input_tokens, output_tokens, latency_ms, cost_usd::float8 as cost, error from model_calls order by id`);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ model: EMBEDDING_MODEL, purpose: "passage embedding", input_tokens: 1000, output_tokens: 0, cost: 0.0002, error: null });
    // Anthropic's price for the model that reads search results: $2 per million tokens in, $10 per million out.
    // 2,000 tokens in and 2 out ({"a":1} is 7 characters).
    expect(rows[1]).toMatchObject({ model: READING_MODEL, purpose: "search rerank", input_tokens: 2000, output_tokens: 2, cost: 0.00402, error: null });
    for (const row of rows) expect(row.latency_ms).toBeGreaterThanOrEqual(0);
  });

  it("a call that fails is logged with the reason, and the failure reaches the caller", async () => {
    const models = gateway(db, scripted({ down: "the provider is not answering" }));
    await expect(models.embed("search query", "query", [{ text: "anything" }])).rejects.toThrow("the provider is not answering");
    const { rows } = await db.query<Record<string, unknown>>(`select purpose, input_tokens, cost_usd::float8 as cost, error from model_calls order by id desc limit 1`);
    expect(rows[0]).toEqual({ purpose: "search query", input_tokens: 0, cost: 0, error: "the provider is not answering" });
  });

  it("a call the provider answered but the app could not use is logged with what it used", async () => {
    // The provider counted the tokens before the answer turned out to be unusable, so they are owed.
    await expect(gateway(db, scripted({ dimensions: 3 })).embed("search query", "query", [{ text: "x".repeat(400) }])).rejects.toThrow(/one vector of the agreed size/);
    await expect(gateway(db, scripted({ babble: "I would rather not say." })).generate("search rerank", { work: "reading", system: "s".repeat(4000), prompt: "p".repeat(4000), schema: { type: "object" } })).rejects.toThrow(/not the JSON/);
    const { rows } = await db.query<Record<string, unknown>>(`select purpose, input_tokens, output_tokens, cost_usd::float8 as cost, error is not null as failed from model_calls order by id desc limit 2`);
    expect(rows).toEqual([
      { purpose: "search rerank", input_tokens: 2000, output_tokens: 6, cost: 0.00406, failed: true },
      { purpose: "search query", input_tokens: 100, output_tokens: 0, cost: 0.00002, failed: true },
    ]);
  });

  it("when the log cannot be written, an answer that was paid for still reaches the caller", async () => {
    const away = { query: <T>(text: string, params?: unknown[]) => (text.includes("insert into model_calls") ? Promise.reject(new Error("the database is away")) : db.query<T>(text, params)) };
    const embedded = await gateway(away, scripted()).embed("search query", "query", [{ text: "anything" }]);
    expect(embedded.vectors).toHaveLength(1);
  });

  it("the spend for the month counts this month's calls and leaves out last month's", async () => {
    // A call from forty days ago, as the gateway would have written it.
    await db.query(`insert into model_calls (at, model, purpose, input_tokens, output_tokens, latency_ms, cost_usd) values (now() - interval '40 days', $1, 'passage embedding', 5000000, 0, 900, 1)`, [EMBEDDING_MODEL]);
    const month = await spend(db);
    // The five calls the tests above logged: two that answered, one the provider refused, two that came back unusable.
    expect(month.calls).toBe(5);
    expect(month.cost).toBeCloseTo(0.0083, 9);
    expect(month.lines).toEqual([
      { purpose: "passage embedding", model: EMBEDDING_MODEL, calls: 1, failed: 0, inputTokens: 1000, outputTokens: 0, cost: 0.0002 },
      { purpose: "search query", model: EMBEDDING_MODEL, calls: 2, failed: 2, inputTokens: 100, outputTokens: 0, cost: 0.00002 },
      { purpose: "search rerank", model: READING_MODEL, calls: 2, failed: 1, inputTokens: 4000, outputTokens: 8, cost: 0.00808 },
    ]);
  });

  it("the app cannot change or remove the record", async () => {
    await expect(db.exec("update model_calls set cost_usd = 0")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from model_calls")).rejects.toThrow(/permission denied/);
  });
});

// What the stand-in holds to mean the same thing: a text with a phrase of a group lies next to the others of that group.
const ALIKE = [
  ["death benefit", "free of tax", "insurance money out of a company"],
  ["account is reduced by", "what lowers the credit"],
];
const said = (hit: Hit) => hit.snippet.map((s) => s.text).join("");

// A small library of made-up pages: an Act, an Ontario Act, an insurer's brochure and a proposal.
async function library(db: PGlite) {
  await collectPage(db, { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE", jurisdiction: ["CA"] },
    `<main><h1>Made-up Act</h1><h2>Capital dividends</h2>
     <p>The death benefit under a life insurance policy is added to the dividend account of the corporation that owned the policy.</p>
     <p>On the death of the insured the dividend account of the corporation grows, to the benefit of its shareholders.</p>
     <p>Insurance money can reach the shareholders free of tax when the corporation chooses to pay it out that way.</p>
     <p>The account is reduced by the following amounts:</p>
     <ul><li>the adjusted cost basis of the policy to the corporation immediately before the death,</li><li>any dividend already paid.</li><li>or nil.</li></ul>
     <p>Repealed.</p></main>`);
  await collectPage(db, { id: "made-up-ontario-act", title: "Made-up Ontario Act", authority_level: "A1_STATUTE", jurisdiction: ["ON"] },
    `<main><h1>Made-up Ontario Act</h1><h2>Beneficiaries</h2><p>Where a beneficiary is named, the death benefit is not part of the estate and creditors cannot claim it.</p></main>`);
  await collectPage(db, { id: "made-up-brochure", title: "A brochure", authority_level: "C2_CARRIER", jurisdiction: ["CA"] },
    `<main><h1>A brochure</h1><h2>Why it matters</h2><p>With a death benefit the owners can take money out of the company without paying tax on it.</p></main>`);
  await collectPage(db, { id: "made-up-proposal", title: "A proposal", authority_level: "A1_STATUTE", jurisdiction: ["CA"], status: "PROPOSED" },
    `<main><h1>A proposal</h1><h2>Proposed change</h2><p>The government proposes that a death benefit paid to a company would be taxed from 2030 onward.</p></main>`);
  await addMissingPassages(db);
  await indexPassages(db);
}

describe("passages are read by the embedding model once, with what stands above them", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    await library(db);
  });
  afterAll(async () => { await db.close(); });

  it("what waits to be read is counted before anything is sent, so its cost can be told", async () => {
    // Seven passages have sixty characters or more of their own: four in the Act (three sentences and the first
    // item of the list) and one in each of the other three. The second item of the list is short, and is read
    // too: it carries on the sentence it stands under. No heading is read, nor "Repealed.", which stands under
    // nothing, nor the item "or nil.", which is a word or two.
    const waiting = await waitingToEmbed(db);
    expect(waiting.passages).toBe(8);
    expect(waiting.characters).toBeGreaterThan(7 * 60);
    const { calls } = await spend(db);
    expect(calls).toBe(0);
  });

  it("every passage with words of its own is read once", async () => {
    const models = gateway(db, scripted({ alike: ALIKE }));
    expect(await embedPassages(db, models)).toBe(8);
    expect(await embedPassages(db, models)).toBe(0);
    expect(await waitingToEmbed(db)).toEqual({ passages: 0, characters: 0 });
    const { lines } = await spend(db);
    expect(lines).toMatchObject([{ purpose: "passage embedding", model: EMBEDDING_MODEL, failed: 0 }]);
  });

  it("the app cannot change or remove what the model read", async () => {
    await expect(db.exec("update passage_embeddings set model = 'edited'")).rejects.toThrow(/permission denied/);
    await expect(db.exec("delete from passage_embeddings")).rejects.toThrow(/permission denied/);
  });
});

describe("one box finds by the words typed and by what they mean", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    await library(db);
    await embedPassages(db, gateway(db, scripted({ alike: ALIKE })));
  });
  afterAll(async () => { await db.close(); });

  const ask = (typed: string, filter = {}, script = {}) => search(db, typed, filter, gateway(db, scripted({ alike: ALIKE, ...script })));
  const PLAIN = "getting insurance money out of a company tax-free";
  const address = (h: Hit) => `${h.sourceId} ${h.anchor}`;

  it("a plain description finds the passages that say it in other words, the law before the brochure", async () => {
    // No passage holds these words.
    expect((await search(db, PLAIN)).total).toBe(0);

    const found = await ask(PLAIN);
    expect(found.meaning).toBe("used");
    for (const hit of found.hits) expect(hit.byMeaning).toBe(true);
    // Three passages of the two Acts and one of the brochure say it; the Acts come first.
    expect(found.hits.slice(0, 3).map(said).sort()).toEqual([
      "Insurance money can reach the shareholders free of tax when the corporation chooses to pay it out that way.",
      "The death benefit under a life insurance policy is added to the dividend account of the corporation that owned the policy.",
      "Where a beneficiary is named, the death benefit is not part of the estate and creditors cannot claim it.",
    ]);
    const brochure = found.hits.find((h) => h.sourceId === "made-up-brochure")!;
    expect(brochure).toMatchObject({ authorityLevel: "C2_CARRIER", standing: "CURRENT", place: "" });
    expect(found.hits.indexOf(brochure)).toBeGreaterThan(2);
    expect(found.total).toBe(found.hits.length);
    // A passage too short to mean anything was never read by the model, so it is not found this way.
    expect(found.hits.map(said)).not.toContain("Repealed.");
  });

  it("a proposal is not returned as current law by its meaning either", async () => {
    expect((await ask(PLAIN)).hits.map((h) => h.sourceId)).not.toContain("made-up-proposal");
    const asked = await ask(PLAIN, { standings: ["CURRENT", "UNKNOWN", "PROPOSED"] });
    expect(asked.hits.find((h) => h.sourceId === "made-up-proposal")).toMatchObject({ status: "PROPOSED", standing: "PROPOSED", byMeaning: true });
  });

  it("a passage is read together with what it sits under", async () => {
    // "The account is reduced by the following amounts:" stands above the list; the item itself does not say it.
    const found = await ask("what lowers the credit");
    // Both items of the list are found, the short one as well: neither says what the list is of. Nothing lies
    // nearer to what was typed than they do.
    const items = ["any dividend already paid.", "the adjusted cost basis of the policy to the corporation immediately before the death,"];
    expect(items).toContain(said(found.hits[0]));
    expect(found.hits.filter((hit) => items.includes(said(hit))).map((hit) => hit.byMeaning)).toEqual([true, true]);
    // An item of a word or two was not read, and neither was the short sentence that stands under nothing.
    for (const words of ["or nil.", "Repealed."]) expect(found.hits.map(said)).not.toContain(words);
  });

  it("a passage found both by its words and by its meaning comes before one found one way", async () => {
    const found = await ask("dividend account death benefit");
    const both = "The death benefit under a life insurance policy is added to the dividend account of the corporation that owned the policy.";
    expect(found.hits[0]).toMatchObject({ sourceId: "made-up-act", byMeaning: false });
    expect(said(found.hits[0])).toBe(both);
    // The second sentence of the Act holds the words apart and means something else to the stand-in; the third
    // means the same and holds none of them.
    expect(found.hits.find((h) => said(h).startsWith("On the death of the insured"))).toMatchObject({ byMeaning: false });
    expect(found.hits.find((h) => said(h).startsWith("Insurance money can reach"))).toMatchObject({ byMeaning: true });
    // The typed words are marked where a passage holds them.
    expect(found.hits[0].snippet.filter((s) => s.marked).map((s) => s.text.toLowerCase())).toEqual(expect.arrayContaining(["death", "benefit", "dividend", "account"]));
  });

  it("the filters hold for what is found by meaning", async () => {
    expect((await ask(PLAIN, { jurisdiction: "ON" })).hits.map((h) => h.sourceId)).toEqual(["made-up-ontario-act"]);
    expect((await ask(PLAIN, { authority: "C2_CARRIER" })).hits.map((h) => h.sourceId)).toEqual(["made-up-brochure"]);
    expect((await ask(PLAIN, { authority: "B1_CRA" })).total).toBe(0);
  });

  it("a model puts the first page in order, and what it answers is checked", async () => {
    // The stand-in names nothing unless told to: the order stands, and the answer says the model found nothing.
    const as = await ask(PLAIN);
    expect(as.hits.length).toBeGreaterThan(3);
    expect(as).toMatchObject({ reranked: false, nothingBears: true });

    const turned = await ask(PLAIN, {}, { answer: () => ({ order: [3, 1] }) });
    expect(turned).toMatchObject({ reranked: true, nothingBears: false });
    expect(turned.hits.map(address)).toEqual([as.hits[2], as.hits[0], as.hits[1], ...as.hits.slice(3)].map(address));

    // Whatever order the model names them in, the law comes before the brochure.
    const brochure = as.hits.findIndex((h) => h.sourceId === "made-up-brochure");
    const lawLast = await ask(PLAIN, {}, { answer: () => ({ order: [brochure + 1, 2] }) });
    expect(lawLast.hits.map(address)).toEqual([as.hits[1], as.hits[brochure], ...as.hits.filter((_, i) => i !== 1 && i !== brochure)].map(address));

    // Numbers the model repeats or makes up are dropped.
    const sloppy = await ask(PLAIN, {}, { answer: () => ({ order: [99, 2, 2, 0, -1, 1] }) });
    expect(sloppy.hits.map(address)).toEqual([as.hits[1], as.hits[0], ...as.hits.slice(2)].map(address));

    // An answer that is not an order of whole numbers is refused by the gateway, and the passages stay as they were.
    for (const answer of ["no idea", { order: [2, 1.5, "1"] }, { order: [2, 1], best: 2 }]) {
      const nonsense = await ask(PLAIN, {}, { answer: () => answer });
      expect(nonsense).toMatchObject({ reranked: false, nothingBears: false });
      expect(nonsense.hits.map(address)).toEqual(as.hits.map(address));
    }
  });

  it("when the models do not answer, the words typed still find their passages", async () => {
    const found = await search(db, "dividend account death benefit", {}, gateway(db, scripted({ down: "the provider is not answering" })));
    expect(found).toMatchObject({ meaning: "unavailable", reranked: false, total: 2 });
    expect(found.hits.map((h) => h.byMeaning)).toEqual([false, false]);
    // Both failures are in the log.
    const { rows } = await db.query<{ purpose: string }>(`select purpose from model_calls where error = 'the provider is not answering' order by id desc limit 2`);
    expect(rows.map((r) => r.purpose).sort()).toEqual(["search query", "search rerank"]);
  });

  it("quotes, a minus, or nothing typed ask no model", async () => {
    const before = (await spend(db)).calls;
    for (const typed of ['"death benefit"', "death -benefit", "", "   ", "()"]) expect((await ask(typed)).meaning).toBe("not asked");
    expect((await ask('"death benefit"')).hits.length).toBeGreaterThan(0);
    expect((await spend(db)).calls).toBe(before);
  });
});

describe("search by meaning over saved copies and over pages", () => {
  it("the day asked about decides which saved copy is searched by meaning", async () => {
    const db = await freshDb();
    const guide = { id: "made-up-guide", title: "A guide" };
    await collectPage(db, { ...guide, retrieved_at: "2026-03-01T15:00:00.000Z" }, "<main><h1>A guide</h1><h2>Limits</h2><p>In the spring a death benefit was counted in full toward the account of the company.</p></main>");
    await collectPage(db, { ...guide, retrieved_at: "2026-09-01T15:00:00.000Z" }, "<main><h1>A guide</h1><h2>Limits</h2><p>Since the autumn a death benefit is counted only in part toward the account of the company.</p></main>");
    await addMissingPassages(db);
    await indexPassages(db);
    const models = gateway(db, scripted({ alike: ALIKE }));
    expect(await embedPassages(db, models)).toBe(2);

    const now = await search(db, "insurance money out of a company", {}, models);
    expect(now.hits.map((h) => [said(h), h.newest])).toEqual([["Since the autumn a death benefit is counted only in part toward the account of the company.", true]]);
    const june = await search(db, "insurance money out of a company", { asOf: "2026-06-30" }, models);
    expect(june.hits.map((h) => [said(h), h.newest])).toEqual([["In the spring a death benefit was counted in full toward the account of the company.", false]]);
    await db.close();
  });

  it("results come a page at a time; a model reads the first page only when the words did not fill it", async () => {
    const db = await freshDb();
    const lines = Array.from({ length: 45 }, (_, i) => `<p>Rule ${i + 1}: a death benefit paid under policy number ${i + 1} is counted toward the account of the company.</p>`);
    await collectPage(db, { id: "made-up-guide", title: "A guide" }, `<main><h1>A guide</h1><h2>Rules</h2>${lines.join("")}</main>`);
    await addMissingPassages(db);
    await indexPassages(db);
    const models = gateway(db, scripted({ alike: ALIKE }));
    await embedPassages(db, models);

    // All forty-five rules hold the words; the ones nearest in meaning are among them. The words filled a page,
    // so no model is asked to read it.
    const pages = [];
    for (const page of [1, 2]) pages.push(await search(db, "death benefit company", { page }, models));
    expect(pages.map((p) => [p.total, p.hits.length, p.meaning, p.reranked])).toEqual([[45, PAGE_SIZE, "used", false], [45, 45 - PAGE_SIZE, "used", false]]);
    expect(new Set(pages.flatMap((p) => p.hits.map((h) => h.anchor))).size).toBe(45);

    // A description that no rule holds in its words: ten of the guide's rules have a seat, and a model reads the page.
    const plain = await search(db, "insurance money out of a company", {}, gateway(db, scripted({ alike: ALIKE, answer: () => ({ order: [2] }) })));
    expect([plain.total, plain.hits.length, plain.reranked]).toEqual([10, 10, true]);
    const { lines: spent } = await spend(db);
    expect(spent.map((l) => [l.purpose, l.calls])).toEqual([["passage embedding", 1], ["search query", 3], ["search rerank", 1]]);
    await db.close();
  });

  it("a plain question reaches the law through the passages that explain it in plain words", async () => {
    const db = await freshDb();
    // The brochure says it in the words of the question and names the term of the Act; the Act only has the term.
    // To the stand-in the question lies next to the brochure, a little way toward the Act's twenty rules on
    // returns (they share "for the year"), and nowhere near the provision on the capital dividend account.
    const alike = [["take money out of the company"], ["capital dividend account"]];
    const faint = [["for the year"]];
    const explained = ["first", "second", "third"].map((n) => `<p>The ${n} way to take money out of the company is the capital dividend account, when the balance allows it.</p>`);
    await collectPage(db, { id: "made-up-brochure", title: "A brochure", authority_level: "C2_CARRIER" }, `<main><h1>A brochure</h1><h2>Why it matters</h2>${explained.join("")}</main>`);
    const rules = Array.from({ length: 20 }, (_, i) => `<p>Rule ${i + 1}: a return for the year is filed by the corporation with the Minister on or before day ${i + 1}.</p>`);
    const provision = "The capital dividend account of a private corporation is computed under this section at any time.";
    await collectPage(db, { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE" }, `<main><h1>Made-up Act</h1><h2>Dividends</h2>${rules.join("")}<p>${provision}</p></main>`);
    await addMissingPassages(db);
    await indexPassages(db);
    const models = gateway(db, scripted({ alike, faint }));
    expect(await embedPassages(db, models)).toBe(24);

    const found = await search(db, "how do I take money out of the company for the year", {}, models);
    const law = found.hits.filter((h) => h.sourceId === "made-up-act");
    // The law has twelve seats among the passages found by meaning. By the question alone every one of the twenty
    // rules lies nearer than the provision, which would be left without a seat; it has one because it lies
    // nearest to the centre of the passages nearest to the question, the brochure's among them.
    expect(law).toHaveLength(12);
    expect(law.map(said)).toContain(provision);
    expect(found.hits.filter((h) => h.sourceId === "made-up-brochure")).toHaveLength(3);
    await db.close();
  });
});
