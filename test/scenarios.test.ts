import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { templateFiles } from "../scripts/load-scenarios";
import { freshDb } from "./db";
import { REPO, cardOf, collectPage } from "./library";
import { createClaim } from "@/lib/claims";
import { addMissingPassages, readUnit } from "@/lib/passages";
import { getTemplate, listTemplates, loadTemplates, parseTemplate, type Plain, type Template } from "@/lib/scenarios";
import { addSourceVersion, parseCard } from "@/lib/sources";

const ACT = { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE" };
const ACT_PAGE = `<main><h1>Made-up Act</h1><h2>Shares</h2>
  <p>A corporation shall not pay for its own shares while it cannot pay its debts.</p>
  <p>Proceeds of a policy count only above the cost basis of the policy.</p></main>`;
const BROCHURE = { id: "made-up-brochure", title: "Made-up brochure", authority_level: "C2_CARRIER" };
const BROCHURE_PAGE = `<main><h1>Made-up brochure</h1><h2>Tax</h2><p>Proceeds of a policy count only above the cost basis of the policy, our tax team says.</p></main>`;

const DEBTS = "A corporation shall not pay for its own shares while it cannot pay its debts.";
const BASIS = "Proceeds of a policy count only above the cost basis of the policy.";

let db: PGlite;
// Where the words of the made-up Act stand: the address of each passage, as the splitter gave it.
let debts: string, basis: string, brochure: string;
beforeAll(async () => {
  db = await freshDb();
  await collectPage(db, ACT, ACT_PAGE);
  await collectPage(db, BROCHURE, BROCHURE_PAGE);
  await addMissingPassages(db);
  debts = await placeOf(ACT.id, "cannot pay its debts");
  basis = await placeOf(ACT.id, "cost basis");
  brochure = await placeOf(BROCHURE.id, "cost basis");
});
afterAll(async () => { await db.close(); });

// A made-up page is one page of the reader, named after its source.
async function passageOf(source: string, words: string) {
  const found = (await readUnit(db, source, source))?.passages.find((p) => p.text.includes(words));
  if (!found) throw new Error(`no passage of ${source} holds "${words}"`);
  return found;
}
const placeOf = async (source: string, words: string) => (await passageOf(source, words)).anchor;

// A whole template over the made-up Act. Each test changes one thing in it.
const template = (): Template => ({
  id: "made-up-buy-out",
  title: "A made-up buy-out",
  topic: "buy-sell",
  trigger: "Two shareholders, and nothing says who buys the shares of one who dies.",
  required_facts: [
    { id: "ownership", fact: "Who holds what percentage of each share class", critical: true },
    { id: "ages", fact: "The ages of the shareholders", critical: false },
  ],
  red_flags: [
    { id: "thin-cash", flag: "The corporation has heavy debt.", law: ["solvency"] },
    { id: "old-agreement", flag: "The agreement is older than the present ownership.", law: [] },
  ],
  alternatives: [
    { id: "redemption", title: "The corporation buys the shares back", how: "The corporation owns the policy and pays the estate.", addresses: "The estate is paid at once.",
      cash: "Premiums, paid by the corporation.", facts: ["ownership", "ages"], reviews: ["CPA", "CORPORATE_LAWYER"], illustration: true, law: ["solvency", "basis"] },
    { id: "no-insurance", title: "No insurance", how: "The buyers pay from what they have or can borrow when it happens.", addresses: "Nothing is paid now.",
      cash: "The whole price at the death.", facts: ["ownership"], reviews: ["CPA"], illustration: false, law: [] },
  ],
  escalations: [{ id: "agreement", role: "CORPORATE_LAWYER", when: "There is no agreement, or it is older than the present ownership." }],
  forbidden: [{ id: "all-proceeds-count", statement: "All of the proceeds count.", law: ["basis"] }],
  sources: [
    { id: "solvency", point: "A corporation may not pay for its own shares while it cannot pay its debts.", passages: [{ source: ACT.id, place: debts, words: DEBTS }] },
    { id: "basis", point: "Proceeds count only above the cost basis of the policy.", passages: [{ source: ACT.id, place: basis, words: "count only above the cost basis" }] },
  ],
  waiting: [{ point: "How the buy-out is taxed in the hands of the estate.", needs: "The made-up Act says nothing of it." }],
  calculators: [{ id: "cda-life-insurance-proceeds", alternatives: ["redemption"] }],
});
// What a file holds, as the loader is handed it.
const file = (t: Record<string, unknown>) => ({ name: `${t.id}.json`, raw: structuredClone(t) });
const without = (part: string) => { const { [part]: _, ...rest } = template() as Record<string, unknown>; return rest; };
// The app cannot remove a template, so the tests clear the table as the owner of the database.
const empty = () => db.exec(`reset role; delete from scenario_templates; set role app_server`);
const stored = async () => (await db.query<{ id: string }>(`select id from scenario_templates order by id`)).rows.map((r) => r.id);

describe("a template file is read", () => {
  it("a template with every part comes back as it was written", () => {
    expect(parseTemplate(template())).toEqual(template());
  });

  it.each(["id", "title", "topic", "trigger", "required_facts", "red_flags", "alternatives", "escalations", "forbidden", "sources"])(
    "a template with no %s is refused, and the reason names the part", (part) => {
      expect(() => parseTemplate(without(part))).toThrow(new RegExp(part));
    });

  it.each(["required_facts", "red_flags", "alternatives", "escalations", "forbidden", "sources"])("an empty %s counts as a missing part", (part) => {
    expect(() => parseTemplate({ ...template(), [part]: [] })).toThrow(new RegExp(part));
  });

  it("every problem of a file is named at once", () => {
    expect(() => parseTemplate({ ...without("trigger"), title: " " })).toThrow(/title.*trigger|trigger.*title/s);
  });

  it("an unknown topic is refused with the topics there are", () => {
    expect(() => parseTemplate({ ...template(), topic: "buy-out" })).toThrow(/topic "buy-out" is not allowed; use one of buy-sell, key-person/);
  });

  it("an unknown role is refused, in an escalation rule and among the reviews of an alternative", () => {
    const t = template();
    t.escalations[0].role = "LAWYER" as never;
    expect(() => parseTemplate(t)).toThrow(/role "LAWYER" is not allowed; use one of CPA, TAX_LAWYER, CORPORATE_LAWYER, MGA_SPECIALIST, CARRIER/);
    const u = template();
    u.alternatives[0].reviews = ["CPA", "ACTUARY" as never];
    expect(() => parseTemplate(u)).toThrow(/redemption.*"ACTUARY" is not allowed/s);
  });

  it("a template without No insurance among its alternatives is refused", () => {
    const t = template();
    t.alternatives = t.alternatives.filter((a) => a.id !== "no-insurance");
    expect(() => parseTemplate(t)).toThrow(/no-insurance/);
  });

  it("the table refuses a template without No insurance too, whatever wrote it, and a row that does not agree with its template", async () => {
    const write = (id: string, topic: string, body: Template) => db.query(`insert into scenario_templates (id, topic, body, sha256) values ($1, $2, $3, $4)`, [id, topic, JSON.stringify(body), "0".repeat(64)]);
    const t = template();
    t.alternatives = t.alternatives.filter((a) => a.id !== "no-insurance");
    await expect(write(t.id, t.topic, t)).rejects.toThrow(/no_insurance_is_an_alternative/);
    await expect(write("made-up-other", "buy-sell", template())).rejects.toThrow(/row_and_body_agree/);
    await expect(write("made-up-buy-out", "key-person", template())).rejects.toThrow(/row_and_body_agree/);
  });

  it("No insurance is not an alternative that waits for a carrier illustration", () => {
    const t = template();
    t.alternatives[1].illustration = true;
    expect(() => parseTemplate(t)).toThrow(/no-insurance.*illustration/s);
  });

  it.each(["title", "how", "addresses", "cash", "facts", "reviews", "illustration"])("an alternative that does not say its %s is refused: a comparison has that row for every alternative", (row) => {
    const t = template();
    delete (t.alternatives[1] as Record<string, unknown>)[row];
    expect(() => parseTemplate(t)).toThrow(new RegExp(`no-insurance.*${row}`, "s"));
  });

  it("an alternative names the required facts it turns on: one at least, each a required fact of the template, none twice", () => {
    const t = template();
    t.alternatives[1].facts = [];
    expect(() => parseTemplate(t)).toThrow(/no-insurance.*facts is required/s);
    const u = template();
    u.alternatives[0].facts = ["ownership", "solvency"];
    expect(() => parseTemplate(u)).toThrow(/alternatives "redemption": facts names "solvency", which is not among the required facts/);
    const v = template();
    v.alternatives[0].facts = ["ages", "ownership", "ages"];
    expect(() => parseTemplate(v)).toThrow(/redemption.*facts names a fact twice/s);
  });

  it("a template that marks no required fact as critical is refused", () => {
    const t = template();
    t.required_facts[0].critical = false;
    expect(() => parseTemplate(t)).toThrow(/critical/);
    const u = template();
    delete (u.required_facts[1] as Record<string, unknown>).critical;
    expect(() => parseTemplate(u)).toThrow(/ages.*critical/s);
  });

  it("a forbidden statement names the point of law it goes against", () => {
    const t = template();
    t.forbidden[0].law = [];
    expect(() => parseTemplate(t)).toThrow(/all-proceeds-count.*law/s);
  });

  it("a red flag and an alternative say what law they rest on, if only that they rest on none", () => {
    for (const part of ["red_flags", "alternatives"] as const) {
      const t = template();
      delete (t[part][1] as Record<string, unknown>).law;
      expect(() => parseTemplate(t)).toThrow(new RegExp(`${part} "${t[part][1].id}": law is required`));
    }
    const t = template();
    t.alternatives[0].law = ["solvency", "basis", "solvency"];
    expect(() => parseTemplate(t)).toThrow(/redemption.*law names a point twice/s);
  });

  it("a red flag, an alternative or a forbidden statement that rests on a point the template does not have is refused", () => {
    for (const part of ["red_flags", "alternatives", "forbidden"] as const) {
      const t = template();
      t[part][0].law = ["stop-loss"];
      expect(() => parseTemplate(t)).toThrow(/"stop-loss".*sources/s);
    }
  });

  it("a point of law with no place or no words is refused", () => {
    for (const lacking of ["source", "place", "words"]) {
      const t = template();
      delete (t.sources[0].passages[0] as Record<string, unknown>)[lacking];
      expect(() => parseTemplate(t)).toThrow(new RegExp(`solvency.*${lacking}`, "s"));
    }
    const t = template();
    t.sources[0].passages = [];
    expect(() => parseTemplate(t)).toThrow(/solvency.*passages/s);
  });

  it("two parts of one kind with one id are refused", () => {
    const t = template();
    t.red_flags[1].id = "thin-cash";
    expect(() => parseTemplate(t)).toThrow(/red_flags.*"thin-cash" twice/s);
  });

  it("a part the form does not have is refused, so a slip of the hand is not passed over in silence", () => {
    expect(() => parseTemplate({ ...template(), red_flag: [] })).toThrow(/red_flag/);
    const t = template();
    (t.red_flags[0] as Record<string, unknown>).laws = ["solvency"];
    expect(() => parseTemplate(t)).toThrow(/thin-cash.*laws/s);
  });

  it("a template names the calculators that apply to it, each with the alternatives it belongs to; one that names none has none", () => {
    expect(parseTemplate(template()).calculators).toEqual([{ id: "cda-life-insurance-proceeds", alternatives: ["redemption"] }]);
    expect(parseTemplate(without("calculators")).calculators).toEqual([]);
    // A calculator may belong to No insurance as to any other alternative.
    expect(parseTemplate({ ...template(), calculators: [{ id: "federal-business-limit", alternatives: ["no-insurance", "redemption"] }] }).calculators).toEqual([{ id: "federal-business-limit", alternatives: ["no-insurance", "redemption"] }]);
  });

  it.each([
    [[{ id: "premium-projection", alternatives: ["redemption"] }], /calculators "premium-projection": id "premium-projection" is not allowed; use one of federal-business-limit, cda-life-insurance-proceeds/],
    [[{ id: "cda-life-insurance-proceeds", alternatives: ["cross-purchase"] }], /calculators "cda-life-insurance-proceeds": alternatives names "cross-purchase", which is not among the alternatives of the template/],
    [[{ id: "cda-life-insurance-proceeds", alternatives: [] }], /calculators "cda-life-insurance-proceeds": alternatives is required/],
    [[{ id: "cda-life-insurance-proceeds", alternatives: ["redemption", "redemption"] }], /alternatives names an alternative twice/],
    [[{ id: "cda-life-insurance-proceeds", alternatives: ["redemption"] }, { id: "cda-life-insurance-proceeds", alternatives: ["no-insurance"] }], /calculators has "cda-life-insurance-proceeds" twice/],
    [[{ id: "cda-life-insurance-proceeds", alternatives: ["redemption"], inputs: {} }], /"inputs" is not a part of the form/],
    ["cda-life-insurance-proceeds", /calculators must be a list/],
    [["cda-life-insurance-proceeds"], /calculators item 1: must be an object/],
  ])("calculators given as %j are refused with the reason", (calculators, reason) => {
    expect(() => parseTemplate({ ...template(), calculators })).toThrow(reason);
  });

  it("what is not a template at all is refused", () => {
    for (const raw of [null, "a template", [template()]]) expect(() => parseTemplate(raw)).toThrow();
  });

  // Whatever a file holds, the answer is a refusal that names the part, never a failure of the loader itself.
  it.each([
    ["id", 5, /id is required/],
    ["topic", ["buy-sell"], /topic \["buy-sell"\] is not allowed/],
    ["required_facts", "ownership", /required_facts is required/],
    ["required_facts", ["ownership"], /required_facts item 1: must be an object/],
    ["red_flags", [{ id: "thin-cash", flag: "The corporation has heavy debt.", law: "solvency" }], /red_flags "thin-cash": law is required/],
    ["red_flags", [{ id: 7, flag: "The corporation has heavy debt.", law: [] }], /red_flags item 1: id is required/],
    ["escalations", [{ id: "agreement", role: 5, when: "Always." }], /escalations "agreement": role 5 is not allowed/],
    ["sources", [{ id: "solvency", point: "A point.", passages: ["made-up-act"] }, { id: "basis", point: "A point.", passages: "made-up-act" }], /sources "solvency": passage 1: source is required.*sources "basis": passages is required/s],
    ["waiting", ["how the estate is taxed"], /waiting item 1: point is required/],
    ["waiting", "how the estate is taxed", /waiting must be a list/],
  ])("%s given as %j is refused with the reason", (part, value, reason) => {
    expect(() => parseTemplate({ ...template(), [part]: value })).toThrow(reason);
  });
});

describe("the loader looks every point of law up in the library", () => {
  it("a template whose places and words are found is stored, and the loader says what it did", async () => {
    const done = await loadTemplates(db, [file(template())]);
    expect(done).toEqual({ read: 1, created: ["made-up-buy-out"], changed: [], unchanged: 0, notInRepo: [] });
    expect(await stored()).toEqual(["made-up-buy-out"]);
    await empty();
  });

  it("words are found as a quote of a claim is: the kind of space between them does not matter", async () => {
    const t = template();
    t.sources[0].passages[0].words = `A corporation shall not pay${String.fromCharCode(0xa0)}for\n   its own shares`;
    await loadTemplates(db, [file(t)]);
    expect(await stored()).toEqual(["made-up-buy-out"]);
    await empty();
  });

  it("a source that is not in the library refuses the template, and the reason names the file and the source", async () => {
    const t = template();
    t.sources[0].passages[0].source = "made-up-regulation";
    await expect(loadTemplates(db, [file(t)])).rejects.toThrow(/scenarios\/made-up-buy-out\.json refused: .*solvency.*no source "made-up-regulation"/s);
    expect(await stored()).toEqual([]);
  });

  it("a place the source does not have refuses the template", async () => {
    const t = template();
    t.sources[0].passages[0].place = "shares-p-99";
    await expect(loadTemplates(db, [file(t)])).rejects.toThrow(/solvency.*made-up-act has no place "shares-p-99"/s);
    expect(await stored()).toEqual([]);
  });

  it("words that are not at the place named refuse the template, even when they stand elsewhere in the same source", async () => {
    const t = template();
    t.sources[0].passages[0].words = "A corporation shall not pay for its own shares while it is insolvent.";
    await expect(loadTemplates(db, [file(t)])).rejects.toThrow(/solvency.*the words "A corporation shall not pay for its own shares while it is insolvent\." are not at .* of made-up-act/s);
    const u = template();
    u.sources[0].passages[0].words = BASIS;
    await expect(loadTemplates(db, [file(u)])).rejects.toThrow(/solvency.*are not at/s);
    expect(await stored()).toEqual([]);
  });

  it("a point of law does not rest on a carrier's page, though the words are there", async () => {
    const t = template();
    t.sources[1].passages = [{ source: BROCHURE.id, place: brochure, words: "count only above the cost basis" }];
    await expect(loadTemplates(db, [file(t)])).rejects.toThrow(/basis.*made-up-brochure is Carrier material.*primary/s);
    expect(await stored()).toEqual([]);
  });

  it("one refused file stops the run with nothing loaded, and every refused file is named", async () => {
    const bad = { ...template(), id: "made-up-key-person", topic: "key-people" };
    const worse = { ...without("trigger"), id: "made-up-estate" };
    await expect(loadTemplates(db, [file(template()), file(bad), file(worse)])).rejects.toThrow(/made-up-key-person\.json refused.*made-up-estate\.json refused/s);
    expect(await stored()).toEqual([]);
  });

  it("a file is named after its template", async () => {
    await expect(loadTemplates(db, [{ name: "buy-out.json", raw: template() }])).rejects.toThrow(/buy-out\.json refused: .*made-up-buy-out\.json/s);
  });

  it("loading the same files again changes nothing; a changed file changes its template and no other", async () => {
    const other = { ...template(), id: "made-up-other", title: "Another made-up buy-out" };
    await loadTemplates(db, [file(template()), file(other)]);
    const before = await db.query<{ id: string; sha256: string; at: Date }>(`select id, sha256, loaded_at as at from scenario_templates order by id`);

    // The same template with its parts written in another order is the same template.
    const reordered = Object.fromEntries(Object.entries(template()).reverse());
    expect(await loadTemplates(db, [file(reordered), file(other)])).toEqual({ read: 2, created: [], changed: [], unchanged: 2, notInRepo: [] });
    const again = await db.query<{ id: string; sha256: string; at: Date }>(`select id, sha256, loaded_at as at from scenario_templates order by id`);
    expect(again.rows).toEqual(before.rows);

    const edited = template();
    edited.red_flags[1].flag = "The agreement was signed before the present ownership.";
    expect(await loadTemplates(db, [file(edited), file(other)])).toEqual({ read: 2, created: [], changed: ["made-up-buy-out"], unchanged: 1, notInRepo: [] });
    expect((await getTemplate(db, "made-up-buy-out"))!.red_flags[1].flag).toBe("The agreement was signed before the present ownership.");
    const after = await db.query<{ id: string; sha256: string }>(`select id, sha256 from scenario_templates order by id`);
    expect(after.rows[0].sha256).not.toBe(before.rows[0].sha256);
    expect(after.rows[1].sha256).toBe(before.rows[1].sha256);

    // A template whose file is gone stays, and the loader says so.
    expect((await loadTemplates(db, [file(edited)])).notInRepo).toEqual(["made-up-other"]);
    expect(await stored()).toEqual(["made-up-buy-out", "made-up-other"]);
    await empty();
  });
});

describe("the library of templates as the advisor browses it", () => {
  beforeAll(async () => {
    const key = { ...template(), id: "made-up-key-person", title: "A made-up key person", topic: "key-person" };
    await loadTemplates(db, [file(template()), file(key)]);
  });
  afterAll(async () => { await empty(); });

  it("the list gives each template with its topic, its trigger and how much it holds", async () => {
    expect(await listTemplates(db)).toEqual([
      { id: "made-up-buy-out", title: "A made-up buy-out", topic: "buy-sell", trigger: template().trigger, facts: 2, critical: 1, redFlags: 2, alternatives: 2, forbidden: 1 },
      { id: "made-up-key-person", title: "A made-up key person", topic: "key-person", trigger: template().trigger, facts: 2, critical: 1, redFlags: 2, alternatives: 2, forbidden: 1 },
    ]);
  });

  it("an opened template shows every part, and each point of law with where its passage opens", async () => {
    const t = (await getTemplate(db, "made-up-buy-out"))!;
    const { sources, loadedAt, ...rest } = t;
    const { sources: _, ...written } = template();
    expect(rest).toEqual(written);
    expect(loadedAt).toBeInstanceOf(Date);
    expect(sources.map((s) => s.id)).toEqual(["solvency", "basis"]);
    expect(sources[0].passages[0]).toMatchObject({
      source: ACT.id, place: debts, words: DEBTS, found: true, title: "Made-up Act", authorityLevel: "A1_STATUTE", status: "CURRENT", unit: ACT.id, notInForce: false, isPdf: false,
      claims: [],
    });
    expect(await getTemplate(db, "made-up-nothing")).toBeNull();
  });

  it("the claims that rest on a passage of the template are shown under it with their marks", async () => {
    const p = await passageOf(ACT.id, "cost basis");
    const backed = await createClaim(db, { statement: "Only the proceeds above the cost basis count.", type: "TAX", topics: ["buy-sell"], asOf: "2026-11-14" }, [{ passageId: p.id, relation: "SUPPORTS", quote: BASIS }]);
    const unverified = await createClaim(db, { statement: "All of the proceeds count.", type: "TAX", topics: ["buy-sell"], asOf: "2026-11-14" }, [{ passageId: p.id, relation: "SUPPORTS", quote: "All of the proceeds count." }]);
    const t = (await getTemplate(db, "made-up-buy-out"))!;
    expect(t.sources[1].passages[0].claims).toMatchObject([
      { id: backed, statement: "Only the proceeds above the cost basis count.", relation: "SUPPORTS", sourceBacked: true, readByAdvisor: false, confirmedBy: [], flagged: false },
      { id: unverified, statement: "All of the proceeds count.", sourceBacked: false },
    ]);
    expect(t.sources[0].passages[0].claims).toEqual([]);
  });

  it("when a newer copy of a source no longer holds the words, the opened template says so in place of pointing at them", async () => {
    await collectPage(db, { ...ACT, retrieved_at: "2026-12-01T00:00:00Z" }, ACT_PAGE.replace("while it cannot pay its debts", "while it is insolvent"));
    await addMissingPassages(db);
    const t = (await getTemplate(db, "made-up-buy-out"))!;
    expect(t.sources[0].passages[0]).toMatchObject({ found: false, words: DEBTS });
    expect(t.sources[1].passages[0].found).toBe(true);
    // And the loader, run again over the same file, now refuses it.
    const edited = template();
    edited.title = "A made-up buy-out, edited";
    await expect(loadTemplates(db, [file(edited)])).rejects.toThrow(/solvency.*are not at/s);
  });
});

// The plain layer of the made-up template: what a client reads of it, in both languages.
const plain = (): Plain => ({
  problems: [
    { id: "company-can-pay", order: 20, shows: { red_flags: ["thin-cash"], facts: ["ownership"] }, picture: "questions", asks: ["ownership"], who: ["agreement"], calculator: "cda-life-insurance-proceeds",
      en: { title: "Nobody has checked that the company can pay", text: "The plan is that the company pays the family for the shares." },
      ru: { title: "Никто не проверил, что компания сможет заплатить", text: "По плану компания платит семье за долю." } },
    { id: "old-agreement", order: 10, shows: { red_flags: ["old-agreement"], facts: [] }, picture: "none", asks: [], who: ["agreement"],
      en: { title: "The agreement is older than the ownership", text: "It was signed before the shares changed hands." },
      ru: { title: "Соглашение старше нынешних владельцев", text: "Его подписали до того, как доли сменили хозяев." } },
  ],
  questions: [
    { id: "ownership", en: "Who holds what part of the company?", ru: "У кого какая доля компании?" },
    { id: "ages", en: "How old is each owner?", ru: "Сколько лет каждому владельцу?" },
  ],
  escalations: [{ id: "agreement", en: { who: "Your lawyer", ask: "To read the agreement." }, ru: { who: "Ваш юрист", ask: "Прочитать соглашение." } }],
  alternatives: [
    { id: "redemption", today: "company",
      path: [{ from: "insurer", to: "company", moves: "insurance" }, { from: "company", to: "family", moves: "price" }, { from: "family", to: "company", moves: "shares" }],
      en: { name: "The company buys the shares", text: "The insurer pays the company, and the company buys the shares from the family.", funds: "The insurer pays the company", pays: "The company pays the premiums", waits: "At once" },
      ru: { name: "Долю выкупает компания", text: "Страховая платит компании, а компания выкупает долю у семьи.", funds: "Страховая платит компании", pays: "Взносы платит компания", waits: "Сразу" } },
    { id: "no-insurance", today: "nobody",
      path: [{ from: "lender", to: "owner", moves: "price" }, { from: "owner", to: "family", moves: "part-of-price" }],
      en: { name: "No insurance", text: "The buyers pay from what they have on the day.", funds: "Savings or a loan", pays: "Nobody", waits: "The family waits" },
      ru: { name: "Без страховки", text: "Покупатели платят из того, что у них будет в этот день.", funds: "Сбережения или заём", pays: "Никто", waits: "Семья ждёт" } },
  ],
});
const withPlain = (change: (p: Plain) => void = () => {}) => {
  const layer = plain();
  change(layer);
  return { ...template(), plain: layer };
};

describe("the plain layer of a template", () => {
  it("is taken with the template, in both languages, part by part", () => {
    expect(parseTemplate(withPlain()).plain).toEqual(plain());
  });

  it("is left out of a template that has none yet: such a template stays as it was", () => {
    expect("plain" in parseTemplate(template())).toBe(false);
  });

  it.each<[string, (p: Plain) => void, RegExp]>([
    ["a problem with no Russian", (p) => { delete (p.problems[0] as Partial<Plain["problems"][number]>).ru; }, /problems "company-can-pay": ru is required/],
    ["a problem with no English title", (p) => { p.problems[0].en.title = " "; }, /problems "company-can-pay": en: title is required/],
    ["a problem with no text in Russian", (p) => { p.problems[1].ru.text = ""; }, /problems "old-agreement": ru: text is required/],
    ["a question with one language only", (p) => { p.questions[1].ru = ""; }, /questions "ages": ru is required/],
    ["an escalation that does not say what to ask", (p) => { p.escalations[0].en.ask = ""; }, /escalations "agreement": en: ask is required/],
    ["a required fact with no question", (p) => { p.questions.pop(); }, /questions has none for "ages"/],
    ["an escalation with no plain name", (p) => { p.escalations = []; }, /escalations/],
    ["a question for a fact the template does not have", (p) => { p.questions.push({ id: "price", en: "What is the price?", ru: "Какая цена?" }); }, /questions "price": the template has no such required fact/],
    ["an escalation the template does not have", (p) => { p.escalations.push({ ...p.escalations[0], id: "tax" }); }, /escalations "tax": the template has no such escalation/],
    ["a problem that shows on a red flag the template does not have", (p) => { p.problems[0].shows.red_flags = ["no-cash"]; }, /problems "company-can-pay": shows names the red flag "no-cash", which the template does not have/],
    ["a problem that shows on a fact the template does not have", (p) => { p.problems[0].shows.facts = ["price"]; }, /problems "company-can-pay": shows names the required fact "price", which the template does not have/],
    ["a problem that asks for a fact the template does not have", (p) => { p.problems[0].asks = ["price"]; }, /problems "company-can-pay": asks names the required fact "price", which the template does not have/],
    ["a problem sent to an escalation the template does not have", (p) => { p.problems[0].who = ["tax"]; }, /problems "company-can-pay": who names the escalation "tax", which the template does not have/],
    ["a problem with a calculator the template does not name", (p) => { p.problems[0].calculator = "ontario-small-business-rate" as never; }, /problems "company-can-pay": calculator "ontario-small-business-rate" is not among the calculators of the template/],
    ["a problem with a picture there is none of", (p) => { p.problems[0].picture = "pie" as never; }, /picture "pie" is not allowed; use one of bar, questions, split, none/],
    ["a problem that shows on nothing", (p) => { p.problems[1].shows = { red_flags: [], facts: [] }; }, /problems "old-agreement": shows is required/],
    ["a problem nobody can answer", (p) => { p.problems[0].who = []; }, /problems "company-can-pay": who is required/],
    ["a list of open questions that asks for nothing", (p) => { p.problems[0].asks = []; }, /problems "company-can-pay": asks is required for the picture "questions"/],
    ["a problem with no order", (p) => { p.problems[0].order = 1.5; }, /problems "company-can-pay": order is required: a whole number above zero/],
    ["a red flag that no problem shows on", (p) => { p.problems.pop(); }, /the red flag "old-agreement" is shown by no problem/],
    ["a part the layer does not have", (p) => { (p as Record<string, unknown>).answers = []; }, /plain: "answers" is not a part of the form/],
    ["an alternative of the template with no plain words", (p) => { p.alternatives.shift(); }, /alternatives has none for "redemption": every alternative of the template is said in plain words/],
    ["an alternative the template does not have", (p) => { p.alternatives.push({ ...p.alternatives[0], id: "cross-purchase", today: "owners" }); }, /alternatives "cross-purchase": the template has no such alternative/],
    ["an alternative with no plain name in Russian", (p) => { p.alternatives[0].ru.name = ""; }, /alternatives "redemption": ru: name is required/],
    ["an alternative with a row of the comparison left empty", (p) => { p.alternatives[1].en.waits = " "; }, /alternatives "no-insurance": en: waits is required/],
    ["an alternative with no sentence in English", (p) => { delete (p.alternatives[0].en as Partial<Plain["alternatives"][number]["en"]>).text; }, /alternatives "redemption": en: text is required/],
    ["a path through a station there is none of", (p) => { p.alternatives[0].path[1].to = "broker" as never; }, /alternatives "redemption": path step 2: to "broker" is not allowed; use one of insurer, company, owner, family, lender, bank, reserve/],
    ["a path that starts at a station there is none of", (p) => { p.alternatives[0].path[0].from = "carrier" as never; }, /alternatives "redemption": path step 1: from "carrier" is not allowed/],
    ["a path that moves what nothing is called", (p) => { p.alternatives[0].path[0].moves = "dividend" as never; }, /alternatives "redemption": path step 1: moves "dividend" is not allowed; use one of insurance, price, part-of-price, shares/],
    ["a step that goes nowhere", (p) => { p.alternatives[0].path[1].to = "company"; }, /alternatives "redemption": path step 2: a step goes from one station to another/],
    ["a step with a part a step does not have", (p) => { (p.alternatives[0].path[0] as Record<string, unknown>).amount = "premium"; }, /alternatives "redemption": path step 1: "amount" is not a part of the form/],
    ["an alternative with no path", (p) => { p.alternatives[1].path = []; }, /alternatives "no-insurance": path is required/],
    ["no insurance with insurance money on its path", (p) => { p.alternatives[1].path[0] = { from: "insurer", to: "owner", moves: "insurance" }; }, /alternatives "no-insurance": path moves insurance money: with no insurance there is none/],
    ["a rule for the plan of today there is none of", (p) => { p.alternatives[0].today = "bank" as never; }, /alternatives "redemption": today "bank" is not allowed; use one of company, owners, nobody, never/],
    ["no insurance that is the plan of today while somebody holds a policy", (p) => { p.alternatives[1].today = "never"; }, /alternatives "no-insurance": today must be "nobody"/],
    ["an insured alternative that is the plan of today with no policy", (p) => { p.alternatives[0].today = "nobody"; }, /alternatives "redemption": today must not be "nobody"/],
    ["two alternatives that are the plan of today for the same holder of the policies", (p) => { p.alternatives.push({ ...p.alternatives[0], id: "hybrid" }); }, /alternatives "hybrid": today is "company", as it is for "redemption"/],
  ])("%s is refused, and the reason names it", (_what, change, reason) => {
    expect(() => parseTemplate(withPlain(change))).toThrow(reason);
  });

  it("a layer that is no object is refused", () => {
    expect(() => parseTemplate({ ...template(), plain: [] })).toThrow(/plain must be an object with problems, questions, escalations and alternatives/);
  });
});

describe("the templates of this repo", () => {
  const files = templateFiles(REPO);

  it("every file is a whole template", () => {
    for (const f of files) expect(() => parseTemplate(f.raw), f.name).not.toThrow();
  });

  it("buy-sell is there in full: cross-purchase, redemption by the corporation, the hybrid, and the buy-out meeting the capital dividend account", () => {
    const buySell = files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "buy-sell");
    expect(buySell.map((t) => t.id)).toEqual(["buy-sell-capital-dividend-account", "buy-sell-corporate-redemption", "buy-sell-cross-purchase", "buy-sell-hybrid"]);
    for (const t of buySell) {
      // Each compares the three designs with no insurance at all.
      expect(t.alternatives.map((a) => a.id), t.id).toEqual(expect.arrayContaining(["cross-purchase", "corporate-redemption", "hybrid", "no-insurance"]));
    }
    // And each rests on the provisions its design turns on.
    const cites = (id: string) => buySell.find((t) => t.id === id)!.sources.flatMap((s) => s.passages.map((p) => `${p.source} ${p.place}`));
    expect(cites("buy-sell-cross-purchase")).toEqual(expect.arrayContaining(["ca-ita-full 70-5-a", "ca-ita-full 148-9-disposition-j", "on-insurance-act 178-1", "on-insurance-act 179-a-v"]));
    expect(cites("buy-sell-corporate-redemption")).toEqual(expect.arrayContaining(["ca-ita-full 84-3-a", "on-business-corporations-act 30-2-a", "on-business-corporations-act 32-1", "ca-cbca-full 34-2-a", "on-insurance-act 179-b-i"]));
    expect(cites("buy-sell-hybrid")).toEqual(expect.arrayContaining(["ca-ita-full 84-3-a", "ca-ita-full 110.6-2.1", "ca-ita-full 83-2.1"]));
    expect(cites("buy-sell-capital-dividend-account")).toEqual(expect.arrayContaining([
      "ca-ita-full 89-1-capital-dividend-account-d-ii", "ca-ita-full 89-1-capital-dividend-account-d-iii", "ca-ita-full 83-2", "ca-ita-full 184-2", "ca-ita-full 112-3.2-a-iii", "ca-ita-full 164-6-c",
    ]));
  });

  it("each buy-sell template names the capital dividend account credit for the alternatives in which the corporation receives the insurance money, and for no other", () => {
    const credit = (...alternatives: string[]) => [{ id: "cda-life-insurance-proceeds", alternatives }];
    const named = Object.fromEntries(files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "buy-sell").map((t) => [t.id, t.calculators]));
    expect(named).toEqual({
      "buy-sell-capital-dividend-account": credit("corporate-redemption", "partial-capital-dividend", "hybrid"),
      "buy-sell-corporate-redemption": credit("corporate-redemption", "hybrid"),
      "buy-sell-cross-purchase": credit("corporate-redemption", "hybrid"),
      "buy-sell-hybrid": credit("hybrid", "corporate-redemption"),
    });
  });

  it("key person is there in full: a sole owner the business depends on, and a key shareholder among several", () => {
    const keyPerson = files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "key-person");
    expect(keyPerson.map((t) => t.id)).toEqual(["key-person-key-shareholder", "key-person-sole-owner"]);
    for (const t of keyPerson) {
      // Each sets insurance on the key person against cover for the debt alone, a reserve, a successor and nothing at all.
      expect(t.alternatives.map((a) => a.id), t.id).toEqual(["key-person-insurance", "debt-cover", "reserve", "succession", "no-insurance"]);
      // The credit to the capital dividend account is offered where the corporation receives the insurance money.
      expect(t.calculators, t.id).toEqual([{ id: "cda-life-insurance-proceeds", alternatives: ["key-person-insurance", "debt-cover"] }]);
      // The statements never made about such a case.
      expect(t.forbidden.map((f) => f.id), t.id).toEqual(["any-death-payment-is-tax-free", "whole-benefit-is-tax-free-dividend", "pay-it-out-as-a-dividend", "lender-makes-premiums-deductible", "anyone-can-be-insured"]);
      // Each sends the case to the accountant, the corporate lawyer, the MGA and the carrier.
      expect(new Set(t.escalations.map((e) => e.role)), t.id).toEqual(new Set(["CPA", "CORPORATE_LAWYER", "MGA_SPECIALIST", "CARRIER"]));
      const cites = t.sources.flatMap((s) => s.passages.map((p) => `${p.source} ${p.place}`));
      // Who may insure whose life, as the Insurance Act has it, and what the rest of the template turns on.
      expect(cites, t.id).toEqual(expect.arrayContaining([
        "on-insurance-act 178-1", "on-insurance-act 178-2-b", "on-insurance-act 179-b-i", "on-insurance-act 179-b-ii", "on-insurance-act 196-2", "on-insurance-act 200-2",
        "ca-ita-full 148-9-disposition-j", "ca-ita-full 89-1-capital-dividend-account-d-iii", "ca-ita-full 20-1-e.2-i-a", "ca-ita-full 148-7-a", "ca-ita-full 125-5.1", "ca-ita-full 70-5.3",
      ]));
    }
    const [several, sole] = keyPerson;
    // What only one of the two asks: who runs a corporation whose one owner has died, and what an agreement among several says.
    expect(sole.sources.map((s) => s.id)).toEqual(expect.arrayContaining(["management-ontario", "management-federal"]));
    expect(sole.required_facts.filter((f) => f.critical).map((f) => f.id)).toEqual(["ownership", "dependence", "loss", "debt", "after-the-death", "insurance", "reserves"]);
    expect(several.required_facts.filter((f) => f.critical).map((f) => f.id)).toEqual(["ownership", "dependence", "loss", "purpose", "agreement", "debt", "insurance", "reserves"]);
  });

  it("corporate surplus is there in full: cash an operating company does not need, money in a holding company, passive income and the small business deduction, the refundable tax accounts", () => {
    const surplus = Object.fromEntries(files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "corporate-surplus").map((t) => [t.id.replace("corporate-surplus-", ""), t]));
    expect(Object.keys(surplus)).toEqual(["holding-company", "operating-company", "passive-income", "refundable-tax"]);
    const { "operating-company": opco, "holding-company": holdco, "passive-income": passive, "refundable-tax": refundable } = surplus;
    // What each sets beside a policy: investing the money, in the corporation's own name or through a segregated
    // fund contract, is a column of its own, and so is doing nothing.
    expect(opco.alternatives.map((a) => a.id)).toEqual(["corporate-investing", "segregated-funds", "corporate-owned-policy", "debt-repayment", "pay-out", "holding-company", "no-insurance"]);
    expect(holdco.alternatives.map((a) => a.id)).toEqual(["corporate-investing", "segregated-funds", "corporate-owned-policy", "pay-out", "no-insurance"]);
    expect(passive.alternatives.map((a) => a.id)).toEqual(["corporate-investing", "segregated-funds", "corporate-owned-policy", "debt-repayment", "pay-out", "no-insurance"]);
    expect(refundable.alternatives.map((a) => a.id)).toEqual(["pay-out", "corporate-investing", "corporate-owned-policy", "no-insurance"]);
    for (const t of Object.values(surplus)) {
      // The plan sends each of the four to the accountant; a policy goes to the MGA and the carrier as well.
      expect(t.escalations.map((e) => e.role), t.id).toEqual(expect.arrayContaining(["CPA", "MGA_SPECIALIST", "CARRIER"]));
      // Only a policy waits for a carrier's illustration.
      expect(t.alternatives.filter((a) => a.illustration).map((a) => a.id), t.id).toEqual(["corporate-owned-policy"]);
    }
    // The critical facts the plan names for each: how long the money can stay, the structure, the investment
    // income of the associated group, the type of dividend.
    const critical = (t: (typeof opco)) => t.required_facts.filter((f) => f.critical).map((f) => f.id);
    expect(critical(opco)).toEqual(["surplus", "business-needs", "horizon", "purpose", "ownership", "debt"]);
    expect(critical(holdco)).toEqual(["structure", "ownership", "holdings", "horizon", "purpose", "investment-income", "associated"]);
    expect(critical(passive)).toEqual(["investment-income", "associated", "year-end", "business-income", "ownership"]);
    expect(critical(refundable)).toEqual(["refundable-accounts", "dividends", "dividend-accounts", "ownership"]);
    // And each rests on the provisions it turns on.
    const cites = (t: (typeof opco)) => t.sources.flatMap((s) => s.passages.map((p) => `${p.source} ${p.place}`));
    expect(cites(opco)).toEqual(expect.arrayContaining(["ca-ita-full 125-5.1", "ca-ita-full 123.3", "ca-ita-full 129-1-a-i-a", "ca-ita-full 138.1-1-f", "ca-ita-full 12.2-1-a", "ca-ita-full 148-9-disposition-b", "ca-ita-full 112-1", "ca-ita-full 55-2.1-c", "on-business-corporations-act 38-3-a", "ca-cbca-full 42-a"]));
    expect(cites(holdco)).toEqual(expect.arrayContaining(["ca-ita-full 256-1-a", "ca-ita-full 125-5.1-b-formula-e", "ca-ita-full 125-5.2-c", "ca-ita-full 186-1-b", "ca-ita-full 89-1-capital-dividend-account-d-iii-b"]));
    expect(cites(passive)).toEqual(expect.arrayContaining(["ca-ita-full 125-5.1-b-formula", "ca-ita-full 125-7-adjusted-aggregate-investment-income-a-a-i", "ca-ita-full 129-4-aggregate-investment-income-b", "on-taxation-act-2007 31-1-b", "cra-ontario-sbd ontario-small-business-deduction-p-5"]));
    expect(cites(refundable)).toEqual(expect.arrayContaining(["ca-ita-full 129-1-a-ii-a-ii", "ca-ita-full 129-4-eligible-refundable-dividend-tax-on-hand-a-i", "ca-ita-full 129-4-non-eligible-refundable-dividend-tax-on-hand-a-i-formula-a", "ca-ita-full 186-1-a", "ca-ita-full 89-14", "ca-ita-full 185.1-1-a"]));
  });

  it("each corporate surplus template names the business limit, federal and Ontario, for the alternatives in which the corporation goes on earning investment income, and the capital dividend account credit for the policy", () => {
    const named = Object.fromEntries(files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "corporate-surplus").map((t) => [t.id.replace("corporate-surplus-", ""), Object.fromEntries(t.calculators.map((c) => [c.id, c.alternatives]))]));
    expect(named).toEqual({
      "operating-company": { "federal-business-limit": ["corporate-investing", "segregated-funds", "holding-company", "no-insurance"], "cda-life-insurance-proceeds": ["corporate-owned-policy"] },
      "holding-company": { "federal-business-limit": ["corporate-investing", "segregated-funds", "no-insurance"], "cda-life-insurance-proceeds": ["corporate-owned-policy"] },
      "passive-income": { "federal-business-limit": ["corporate-investing", "segregated-funds", "no-insurance"], "cda-life-insurance-proceeds": ["corporate-owned-policy"] },
      "refundable-tax": { "federal-business-limit": ["corporate-investing", "no-insurance"], "cda-life-insurance-proceeds": ["corporate-owned-policy"] },
    });
  });

  it("each corporate surplus template lists what is never said about such a case", () => {
    const never = Object.fromEntries(files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "corporate-surplus").map((t) => [t.id.replace("corporate-surplus-", ""), t.forbidden.map((f) => f.id)]));
    expect(never).toEqual({
      "operating-company": ["investment-income-at-the-small-business-rate", "ontario-rate-lost-too", "only-interest-counts", "holding-company-keeps-the-limit", "dividend-up-is-always-free", "refundable-tax-always-comes-back", "policy-money-comes-out-free", "any-death-payment-is-tax-free", "whole-benefit-is-tax-free-dividend", "pay-it-out-as-a-dividend", "segregated-fund-value-guaranteed", "segregated-fund-beyond-creditors", "segregated-fund-income-waits"],
      "holding-company": ["holding-company-keeps-the-limit", "dividend-up-is-always-free", "investment-income-at-the-small-business-rate", "ontario-rate-lost-too", "only-interest-counts", "refundable-tax-always-comes-back", "policy-money-comes-out-free", "any-death-payment-is-tax-free", "whole-benefit-is-tax-free-dividend", "pay-it-out-as-a-dividend", "segregated-fund-value-guaranteed", "segregated-fund-beyond-creditors", "segregated-fund-income-waits"],
      "passive-income": ["ontario-rate-lost-too", "only-interest-counts", "holding-company-keeps-the-limit", "investment-income-at-the-small-business-rate", "refundable-tax-always-comes-back", "policy-money-comes-out-free", "any-death-payment-is-tax-free", "whole-benefit-is-tax-free-dividend", "pay-it-out-as-a-dividend", "segregated-fund-value-guaranteed", "segregated-fund-income-waits"],
      "refundable-tax": ["refundable-tax-always-comes-back", "any-dividend-any-account", "every-dividend-can-be-eligible", "pay-it-out-as-a-dividend", "investment-income-at-the-small-business-rate", "policy-money-comes-out-free", "any-death-payment-is-tax-free", "whole-benefit-is-tax-free-dividend"],
    });
  });

  it("each alternative of a corporate surplus template turns on the required facts that bear on it", () => {
    const turnsOn = Object.fromEntries(files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "corporate-surplus").map((t) => [t.id.replace("corporate-surplus-", ""), Object.fromEntries(t.alternatives.map((a) => [a.id, a.facts]))]));
    expect(turnsOn).toEqual({
      "operating-company": {
        "corporate-investing": ["surplus", "business-needs", "horizon", "purpose", "investment-income", "associated", "year-end", "business-income"],
        "segregated-funds": ["surplus", "horizon", "purpose", "investment-income", "associated", "claims"],
        "corporate-owned-policy": ["surplus", "horizon", "purpose", "ownership", "insurance", "need-at-death", "underwriting", "heirs", "sale"],
        "debt-repayment": ["surplus", "business-needs", "debt"],
        "pay-out": ["surplus", "ownership", "debt", "personal-income", "incorporation"],
        "holding-company": ["surplus", "ownership", "investment-income", "associated", "sale", "claims"],
        "no-insurance": ["surplus", "business-needs", "horizon", "purpose", "need-at-death"],
      },
      "holding-company": {
        "corporate-investing": ["holdings", "horizon", "purpose", "investment-income", "associated", "operating-company", "year-end"],
        "segregated-funds": ["holdings", "horizon", "purpose", "investment-income", "associated", "claims"],
        "corporate-owned-policy": ["structure", "ownership", "holdings", "horizon", "purpose", "insurance", "owner-and-beneficiary", "need-at-death", "underwriting", "heirs"],
        "pay-out": ["ownership", "holdings", "personal-income", "incorporation"],
        "no-insurance": ["holdings", "horizon", "purpose", "need-at-death"],
      },
      "passive-income": {
        "corporate-investing": ["investment-income", "associated", "year-end", "business-income", "business-limit", "investments", "gains-expected", "horizon"],
        "segregated-funds": ["investment-income", "associated", "investments", "horizon", "purpose"],
        "corporate-owned-policy": ["investment-income", "ownership", "horizon", "purpose", "insurance"],
        "debt-repayment": ["investment-income", "debt"],
        "pay-out": ["investment-income", "ownership", "purpose"],
        "no-insurance": ["investment-income", "associated", "business-income", "purpose"],
      },
      "refundable-tax": {
        "pay-out": ["refundable-accounts", "dividends", "dividend-accounts", "ownership", "recipients", "personal-income", "debt", "incorporation"],
        "corporate-investing": ["refundable-accounts", "dividends-received", "investment-income", "year-end", "purpose"],
        "corporate-owned-policy": ["dividend-accounts", "ownership", "purpose", "insurance"],
        "no-insurance": ["refundable-accounts", "investment-income", "purpose"],
      },
    });
  });

  it("investing a surplus is told by its tax mechanics alone: passive income, the refundable tax accounts and how a segregated fund differs; which investments to buy is no part of a template", () => {
    const surplus = files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "corporate-surplus");
    const places = (t: (typeof surplus)[number], alternative: string) => {
      const law = t.alternatives.find((a) => a.id === alternative)!.law;
      return t.sources.filter((s) => law.includes(s.id)).flatMap((s) => s.passages.map((p) => `${p.source} ${p.place}`));
    };
    for (const t of surplus) {
      // The tax on investment income, the two refundable accounts and the refund, and the business limit.
      expect(places(t, "corporate-investing"), t.id).toEqual(expect.arrayContaining([
        "ca-ita-full 129-4-aggregate-investment-income", "ca-ita-full 123.3", "ca-ita-full 129-4-non-eligible-refundable-dividend-tax-on-hand-a-i-formula-a",
        "ca-ita-full 129-4-eligible-refundable-dividend-tax-on-hand-a-i", "ca-ita-full 129-1-a-ii-a-i", "ca-ita-full 186-1-a", "ca-ita-full 125-5.1-b-formula", "on-taxation-act-2007 31-1-b",
      ]));
      expect(t.alternatives.find((a) => a.id === "corporate-investing")!.how, t.id).toContain("Which investments are bought is the dealer’s work and is no part of this comparison");
      // Neither investing column waits for an illustration, and neither is the business of an MGA.
      for (const a of t.alternatives.filter((a) => ["corporate-investing", "segregated-funds"].includes(a.id))) expect([a.illustration, a.reviews.includes("MGA_SPECIALIST")], `${a.id} in ${t.id}`).toEqual([false, false]);
    }
    for (const t of surplus.filter((t) => t.alternatives.some((a) => a.id === "segregated-funds"))) {
      // An insurance contract by Ontario's Act, a trust for income tax whose income and gains are the
      // policyholder's, and no promise of what a fund will be worth.
      expect(places(t, "segregated-funds"), t.id).toEqual(expect.arrayContaining([
        "on-insurance-act 110-1-variable-insurance-contract", "ca-ita-full 138.1-1-b", "ca-ita-full 138.1-1-f", "ca-ita-full 138.1-3", "ca-ita-full 108-5-a",
        "on-reg-132-97-variable-insurance-contracts 5-a-i", "on-insurance-act 196-2", "ca-ita-full 125-5.1-b-formula",
      ]));
      expect(t.alternatives.find((a) => a.id === "segregated-funds")!.how, t.id).toContain("Which funds are chosen is no part of this comparison");
    }
  });

  // The four estate liquidity templates, by the part of their name that tells them apart.
  const estate = () => Object.fromEntries(files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "estate-liquidity").map((t) => [t.id.replace("estate-liquidity-", ""), t]));

  it("estate liquidity is there in full: tax at the death of a sole owner, spouses with a joint last-to-die policy, and the two routes an estate may take after the death", () => {
    const all = estate();
    expect(Object.keys(all)).toEqual(["joint-last-to-die", "loss-carry-back", "pipeline", "sole-owner"]);
    const { "sole-owner": sole, "joint-last-to-die": joint, pipeline, "loss-carry-back": carryBack } = all;
    // What each sets beside a policy; doing nothing is a column of every one.
    expect(sole.alternatives.map((a) => a.id)).toEqual(["corporate-owned-insurance", "personally-owned-insurance", "liquid-reserve", "asset-sale", "tax-by-instalments", "no-insurance"]);
    expect(joint.alternatives.map((a) => a.id)).toEqual(["joint-last-to-die", "corporate-owned-insurance", "personally-owned-insurance", "liquid-reserve", "no-insurance"]);
    expect(pipeline.alternatives.map((a) => a.id)).toEqual(["pipeline", "loss-carry-back", "no-insurance"]);
    expect(carryBack.alternatives.map((a) => a.id)).toEqual(["loss-carry-back", "pipeline", "no-insurance"]);
    // Only a policy waits for a carrier's illustration: nothing an estate does after the death waits for one.
    expect(Object.values(all).map((t) => [t.id, t.alternatives.filter((a) => a.illustration).map((a) => a.id)])).toEqual([
      ["estate-liquidity-joint-last-to-die", ["joint-last-to-die", "corporate-owned-insurance", "personally-owned-insurance"]],
      ["estate-liquidity-loss-carry-back", []],
      ["estate-liquidity-pipeline", []],
      ["estate-liquidity-sole-owner", ["corporate-owned-insurance", "personally-owned-insurance"]],
    ]);
    // The critical facts the plan names for each: the value and the cost of the shares, who owns what and who is
    // to receive it, the timeline of the estate, and whether it is a graduated rate estate.
    const critical = (t: (typeof sole)) => t.required_facts.filter((f) => f.critical).map((f) => f.id);
    expect(critical(sole)).toEqual(["ownership", "value", "cost-of-shares", "heirs", "other-property", "insurance"]);
    expect(critical(joint)).toEqual(["ownership", "spouse", "both-wills", "insurance", "policy-owner"]);
    expect(critical(pipeline)).toEqual(["estate-timeline", "estate-holds", "estate-cost-of-shares", "gain-at-death", "corporation-holds", "business-after"]);
    expect(critical(carryBack)).toEqual(["estate-timeline", "estate-holds", "estate-cost-of-shares", "gain-at-death", "corporation-holds"]);
    // Who each goes to, rule by rule: the plan sends the owner to the accountant, the spouses to a lawyer, the
    // pipeline to a tax lawyer and the loss carried back to the accountant and a lawyer.
    const goesTo = (t: (typeof sole)) => t.escalations.map((e) => `${e.id} ${e.role}`);
    expect(goesTo(sole)).toEqual(["tax-at-death CPA", "who-acts CORPORATE_LAWYER", "spouse-and-trust TAX_LAWYER", "steps-after-the-death TAX_LAWYER", "policy-ownership CPA", "underwriting MGA_SPECIALIST", "illustration CARRIER"]);
    expect(goesTo(joint)).toEqual(["wills-and-trust TAX_LAWYER", "tax-at-each-death CPA", "policy-ownership CPA", "underwriting MGA_SPECIALIST", "illustration CARRIER"]);
    expect(goesTo(pipeline)).toEqual(["tax-opinion TAX_LAWYER", "figures CPA", "corporate-steps CORPORATE_LAWYER", "carrier-figure CARRIER"]);
    expect(goesTo(carryBack)).toEqual(["election CPA", "limits TAX_LAWYER", "solvency CORPORATE_LAWYER", "carrier-figure CARRIER"]);
    // And each rests on the provisions it turns on.
    const cites = (t: (typeof sole)) => t.sources.flatMap((s) => s.passages.map((p) => `${p.source} ${p.place}`));
    expect(cites(sole)).toEqual(expect.arrayContaining(["ca-ita-full 70-5-a", "ca-ita-full 248-1-balance-due-day-b", "ca-ita-full 159-5", "ca-ita-full 159-3-a", "ca-ita-full 70-6-d-ii", "on-estate-administration-tax-act 2-6.1", "on-succession-law-reform-act 72-1-f", "on-insurance-act 190-1"]));
    expect(cites(joint)).toEqual(expect.arrayContaining(["ca-ita-full 70-6-b", "ca-ita-full 70-6.2", "ca-ita-full 104-4-a-iii", "cra-folio-s6-f4-c1 1.33", "on-succession-law-reform-act 17-3", "on-family-law-act 6-1", "on-family-law-act 6-7-1"]));
    expect(cites(pipeline)).toEqual(expect.arrayContaining(["ca-ita-full 70-5-b", "ca-ita-full 84.1-1-b-formula-e-ii", "ca-ita-full 84.1-2-a.1-ii", "ca-ita-full 84-2-b", "ca-ita-full 245-4.1"]));
    expect(cites(carryBack)).toEqual(expect.arrayContaining(["ca-ita-full 164-6-c", "ca-ita-full 248-1-graduated-rate-estate-d", "ca-ita-full 249-1-b", "ca-ita-full 40-3.61", "ca-ita-full 112-3.2-a-iii-b", "ca-ita-full 54-proceeds-of-disposition-j", "cra-t3-guide-2025 graduated-rate-estate-elections-losses-p-2", "ca-fin-2025-11-notes-c15 clause-78-p-19"]));
  });

  it("the routes an estate may take after the death are alternatives that need the accountant and a tax lawyer, and every such case goes to both", () => {
    const { "sole-owner": sole, pipeline, "loss-carry-back": carryBack } = estate();
    for (const t of [pipeline, carryBack]) {
      expect(Object.fromEntries(t.alternatives.map((a) => [a.id, [...a.reviews].sort()])), t.id).toEqual({ pipeline: ["CPA", "TAX_LAWYER"], "loss-carry-back": ["CPA", "TAX_LAWYER"], "no-insurance": ["CPA"] });
      // What a route leads to is never told in a cell: the cell sends it to the two of them.
      for (const a of t.alternatives.filter((x) => x.id !== "no-insurance")) expect(a.how, a.id).toMatch(/(are|is) for the (accountant and the tax lawyer|tax lawyer and the accountant)\.$/);
    }
    // What each route rests on, the same in both templates: for a pipeline the cost of the shares to the estate
    // and the three rules it meets; for the loss carried back the buy-back, the election, the estate that may
    // make it, the rules that cut the loss, what CRA and Finance say of the three years, and solvency.
    for (const t of [pipeline, carryBack]) {
      const restsOn = (id: string) => t.alternatives.find((a) => a.id === id)!.law;
      expect(restsOn("pipeline"), t.id).toEqual(["estate-cost", "sale-to-a-related-corporation", "distribution-on-winding-up", "general-anti-avoidance-rule"]);
      expect(restsOn("loss-carry-back"), t.id).toEqual([
        "capital-dividend-election", "taxable-dividend-in-income", "buy-back-is-a-dividend", "proceeds-less-the-deemed-dividend", "estate-loss-carried-back", "graduated-rate-estate",
        "estate-taxation-year", "affiliated-loss-and-the-election", "estate-loss-and-capital-dividends", "cra-on-the-three-years", "cra-on-filing-the-election", "finance-on-the-three-years",
        "solvency-ontario", "solvency-federal",
      ]);
    }
    // A pipeline goes to a tax lawyer and to the accountant whatever the case shows; a loss carried back to the
    // accountant always, and to a tax lawyer when it nears one of the limits of the rule.
    const always = (t: (typeof sole)) => t.escalations.filter((e) => e.when.startsWith("Always")).map((e) => e.role);
    expect(always(pipeline)).toEqual(["TAX_LAWYER", "CPA"]);
    expect(always(carryBack)).toEqual(["CPA"]);
    expect(carryBack.escalations.find((e) => e.role === "TAX_LAWYER")!.when).toBe("A capital dividend is to be elected on the buy-back, the buy-back may fall near or after the end of the estate’s third taxation year, the death was before August 12, 2024, or the estate is to hold shares afterwards.");
    // An owner who is alive and counts on one of the routes is flagged and sent to a tax lawyer, on the same points.
    expect(sole.red_flags.find((f) => f.id === "counts-on-steps-after-the-death")).toEqual({
      id: "counts-on-steps-after-the-death", flag: "The plan counts on steps the estate is to take after the death: a buy-back of shares with the estate’s loss carried back, or a pipeline.",
      law: ["estate-loss-carried-back", "graduated-rate-estate", "sale-to-a-related-corporation", "distribution-on-winding-up"],
    });
    expect(sole.escalations.find((e) => e.id === "steps-after-the-death")).toMatchObject({ role: "TAX_LAWYER", when: "The plan counts on steps the estate is to take after the death: a buy-back of shares with the estate’s loss carried back, or a pipeline." });
    // What CRA asks of a pipeline is in no saved source: it is a question, and nothing rests on it.
    expect(pipeline.waiting.map((w) => w.point)).toContain("What the Canada Revenue Agency requires before it treats the repayment of the note in a pipeline as something other than a dividend on a winding-up.");
  });

  it("each estate liquidity template names the capital dividend account credit for the alternatives in which a corporation receives insurance money, and for no other", () => {
    expect(Object.fromEntries(Object.entries(estate()).map(([name, t]) => [name, t.calculators]))).toEqual({
      "sole-owner": [{ id: "cda-life-insurance-proceeds", alternatives: ["corporate-owned-insurance"] }],
      "joint-last-to-die": [{ id: "cda-life-insurance-proceeds", alternatives: ["joint-last-to-die", "corporate-owned-insurance"] }],
      pipeline: [{ id: "cda-life-insurance-proceeds", alternatives: ["loss-carry-back"] }],
      "loss-carry-back": [{ id: "cda-life-insurance-proceeds", alternatives: ["loss-carry-back"] }],
    });
  });

  it("each estate liquidity template lists what is never said about such a case", () => {
    const [onInsuranceMoney, onABuyBack, onTheSpouse, onTheDeadline] = [
      ["Any payment from a life insurance policy on a death is free of tax, whatever the policy.", "The insurance proceeds are added to the capital dividend account in full, whatever the adjusted cost basis of the policy.", "The corporation can simply pay the insurance money out as a tax-free dividend."],
      "A buy-back of the shares by the corporation is always tax-free for the estate.",
      "Leaving the shares to a spouse means the tax on them is never paid.",
      "Any estate can carry its loss back, however long after the death the shares are bought back.",
    ] as const;
    expect(Object.fromEntries(Object.entries(estate()).map(([name, t]) => [name, t.forbidden.map((f) => f.statement)]))).toEqual({
      "sole-owner": [
        "No tax falls due on the shares at the owner’s death until the heirs sell them.",
        "Two thirds of a capital gain at death is taxed once the gain passes a threshold.",
        "The capital gains deduction will cover the gain at death, whatever the shares and whatever the amount.",
        onTheSpouse,
        "The estate can always spread the tax at death over ten years, with no security and no interest.",
        "Life insurance money never counts in the value of the estate for Ontario’s estate administration tax.",
        "A policy the corporation owns on the owner’s life has no effect on what the shares are worth at the death.",
        ...onInsuranceMoney,
      ],
      "joint-last-to-die": [
        onTheSpouse,
        "Any trust for a spouse puts the tax off until the spouse dies, whatever its terms.",
        "A separation or a divorce changes nothing in who receives the property under the will.",
        "A surviving spouse has to take what the will gives.",
        ...onInsuranceMoney,
      ],
      pipeline: [
        "The Income Tax Act gives an estate a pipeline as a relief, so it needs no tax opinion.",
        "Because the estate’s shares cost it their value at the death, the corporation’s money can be paid to the estate with no further tax.",
        onTheDeadline,
        onABuyBack,
      ],
      "loss-carry-back": [
        "The estate’s loss on the buy-back always cancels the tax on the gain at death.",
        onABuyBack,
        onTheDeadline,
        "The estate’s loss goes back to the final return by itself: nothing has to be elected or filed.",
        "The estate has its first three taxation years for the election whenever the person died.",
        "Once the insurance is paid, the corporation can always buy the shares back.",
        ...onInsuranceMoney.slice(1),
      ],
    });
    // Each goes against a point of the template it stands in.
    for (const t of Object.values(estate())) for (const f of t.forbidden) expect(f.law.length, `${f.id} in ${t.id}`).toBeGreaterThan(0);
  });

  it("each alternative of an estate liquidity template turns on the required facts that bear on it", () => {
    const AFTER_THE_DEATH = ["estate-timeline", "estate-holds", "estate-cost-of-shares", "gain-at-death", "corporation-holds"];
    expect(Object.fromEntries(Object.entries(estate()).map(([name, t]) => [name, Object.fromEntries(t.alternatives.map((a) => [a.id, a.facts]))]))).toEqual({
      "sole-owner": {
        "corporate-owned-insurance": ["ownership", "value", "cost-of-shares", "heirs", "insurance", "tax-estimate", "underwriting", "incorporation"],
        "personally-owned-insurance": ["heirs", "other-property", "insurance", "tax-estimate", "spouse", "underwriting"],
        "liquid-reserve": ["other-property", "tax-estimate", "business-after", "debts"],
        "asset-sale": ["value", "heirs", "other-property", "business-after", "debts"],
        "tax-by-instalments": ["value", "cost-of-shares", "other-property", "tax-estimate", "business-after"],
        "no-insurance": ["value", "cost-of-shares", "heirs", "other-property", "tax-estimate", "deduction", "debts", "residence"],
      },
      "joint-last-to-die": {
        "joint-last-to-die": ["ownership", "spouse", "both-wills", "insurance", "policy-owner", "tax-estimate", "first-death-needs", "underwriting", "residence"],
        "corporate-owned-insurance": ["ownership", "both-wills", "insurance", "tax-estimate", "first-death-needs", "underwriting", "incorporation"],
        "personally-owned-insurance": ["spouse", "both-wills", "insurance", "first-death-needs", "children", "underwriting"],
        "liquid-reserve": ["tax-estimate", "first-death-needs", "other-property"],
        "no-insurance": ["spouse", "both-wills", "value", "cost-of-shares", "tax-estimate", "first-death-needs"],
      },
      pipeline: {
        pipeline: [...AFTER_THE_DEATH, "business-after", "history-of-shares", "steps-taken", "beneficiaries"],
        "loss-carry-back": [...AFTER_THE_DEATH, "steps-taken", "returns-filed", "incorporation"],
        "no-insurance": ["estate-holds", "estate-cost-of-shares", "corporation-holds", "business-after"],
      },
      "loss-carry-back": {
        "loss-carry-back": [...AFTER_THE_DEATH, "shares", "policy-cost-basis", "steps-taken", "returns-filed", "finances", "incorporation"],
        pipeline: [...AFTER_THE_DEATH, "steps-taken", "beneficiaries"],
        "no-insurance": ["estate-holds", "estate-cost-of-shares", "corporation-holds"],
      },
    });
  });

  it("an alternative of one id reads the same in every template of a topic: a comparison shows it once", () => {
    const worded = new Map<string, string>();
    for (const t of files.map((f) => parseTemplate(f.raw))) {
      for (const { id, title, how, addresses, cash, reviews, illustration } of t.alternatives) {
        const words = JSON.stringify([title, how, addresses, cash, reviews, illustration]);
        expect(worded.get(`${t.topic} ${id}`) ?? words, `${id} in ${t.id}`).toBe(words);
        worded.set(`${t.topic} ${id}`, words);
      }
    }
  });

  it("a required fact of one id reads the same in every template of a topic: a case is asked for it once", () => {
    const worded = new Map<string, string>();
    for (const t of files.map((f) => parseTemplate(f.raw))) {
      for (const { id, fact } of t.required_facts) {
        expect(worded.get(`${t.topic} ${id}`) ?? fact, `${id} in ${t.id}`).toBe(fact);
        worded.set(`${t.topic} ${id}`, fact);
      }
    }
  });

  it("no alternative states a figure: a comparison shows no premium and no policy value, which come only from a carrier’s illustration", () => {
    for (const t of files.map((f) => parseTemplate(f.raw))) {
      for (const a of t.alternatives) expect(`${a.title} ${a.how} ${a.addresses} ${a.cash}`, `${a.id} in ${t.id}`).not.toMatch(/[$%\d]/);
    }
  });

  it("the buy-sell, the corporate surplus and the key person templates carry the plain layer; a problem two of them share reads the same in both, whatever their topic", () => {
    const all = files.map((f) => parseTemplate(f.raw));
    expect(all.filter((t) => t.plain).map((t) => t.id)).toEqual([
      "buy-sell-capital-dividend-account", "buy-sell-corporate-redemption", "buy-sell-cross-purchase", "buy-sell-hybrid",
      "corporate-surplus-holding-company", "corporate-surplus-operating-company", "corporate-surplus-passive-income", "corporate-surplus-refundable-tax",
      "key-person-key-shareholder", "key-person-sole-owner",
    ]);
    const worded = new Map<string, string>();
    for (const t of all) {
      for (const { shows: _, asks: __, who: ___, ...said } of t.plain?.problems ?? []) {
        const words = JSON.stringify(said);
        expect(worded.get(said.id) ?? words, `${said.id} in ${t.id}`).toBe(words);
        worded.set(said.id, words);
      }
    }
  });

  it("they say every alternative in plain words, the same in every template of a topic that lists it, with No insurance the plan of today when there is no policy", () => {
    const said = new Map<string, string>();
    for (const t of files.map((f) => parseTemplate(f.raw)).filter((t) => t.plain)) {
      expect(t.plain!.alternatives.map((a) => a.id), t.id).toEqual(t.alternatives.map((a) => a.id));
      for (const a of t.plain!.alternatives) {
        const words = JSON.stringify(a);
        expect(said.get(`${t.topic} ${a.id}`) ?? words, `${a.id} in ${t.id}`).toBe(words);
        said.set(`${t.topic} ${a.id}`, words);
      }
    }
    const plans = Object.fromEntries([...said].map(([id, words]) => [id, JSON.parse(words).today]));
    expect(plans).toEqual({
      "buy-sell no-insurance": "nobody", "buy-sell corporate-redemption": "company", "buy-sell cross-purchase": "owners", "buy-sell hybrid": "never", "buy-sell partial-capital-dividend": "never",
      // With a key person the plan of today is the policy the company holds on that person, or none.
      "key-person no-insurance": "nobody", "key-person key-person-insurance": "company", "key-person debt-cover": "never", "key-person reserve": "never", "key-person succession": "never",
      // With money left in the company the plan of today is to leave it as it is, unless the company already holds a policy.
      "corporate-surplus no-insurance": "nobody", "corporate-surplus corporate-owned-policy": "company", "corporate-surplus corporate-investing": "never", "corporate-surplus segregated-funds": "never",
      "corporate-surplus debt-repayment": "never", "corporate-surplus pay-out": "never", "corporate-surplus holding-company": "never",
    });
  });

  it("the corporate surplus templates ask in plain words for every critical fact through some problem, and put the calculator of the business limit inside one", () => {
    const surplus = files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "corporate-surplus");
    expect(surplus).toHaveLength(4);
    for (const t of surplus) {
      // An open question shows a card: every critical fact brings up a problem when it is not known, and is asked for there.
      const [shows, asks] = [new Set(t.plain!.problems.flatMap((p) => p.shows.facts)), new Set(t.plain!.problems.flatMap((p) => p.asks))];
      for (const f of t.required_facts.filter((f) => f.critical)) expect(shows.has(f.id) && asks.has(f.id), `${f.id} in ${t.id}`).toBe(true);
      expect(t.calculators.map((c) => c.id), t.id).toEqual(["federal-business-limit", "cda-life-insurance-proceeds"]);
    }
    // The card of the limit, with its figure, is in every template that turns on investment income; the one
    // about the refundable accounts turns on balances, and carries no figure.
    const carried = Object.fromEntries(surplus.map((t) => [t.id, t.plain!.problems.filter((p) => p.calculator).map((p) => [p.id, p.calculator, p.picture])]));
    const LIMIT = [["investment-income-to-measure", "federal-business-limit", "questions"]];
    expect(carried).toEqual({ "corporate-surplus-holding-company": LIMIT, "corporate-surplus-operating-company": LIMIT, "corporate-surplus-passive-income": LIMIT, "corporate-surplus-refundable-tax": [] });
  });

  it("the path of every way to deal with money left in the company starts at the company, and only a policy brings money back", () => {
    const paths = new Map<string, string>();
    for (const t of files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "corporate-surplus")) {
      for (const a of t.plain!.alternatives) paths.set(a.id, a.path.map((step) => `${step.from} → ${step.to}: ${step.moves}`).join("; "));
    }
    expect(Object.fromEntries(paths)).toEqual({
      "no-insurance": "company → reserve: surplus", "corporate-investing": "company → investments: surplus", "segregated-funds": "company → insurer: surplus",
      "corporate-owned-policy": "company → insurer: premiums; insurer → company: insurance", "debt-repayment": "company → bank: debt",
      "pay-out": "company → shareholders: surplus", "holding-company": "company → holding: surplus",
    });
  });

  it("the key person templates ask in plain words for every critical fact through some problem, and put the calculator they name inside one", () => {
    for (const t of files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "key-person")) {
      const asked = new Set(t.plain!.problems.flatMap((p) => [...p.asks, ...p.shows.facts]));
      for (const f of t.required_facts.filter((f) => f.critical)) expect(asked.has(f.id), `${f.id} in ${t.id}`).toBe(true);
      // An open question shows a card: every critical fact brings up a problem when it is not known.
      const shows = new Set(t.plain!.problems.flatMap((p) => p.shows.facts));
      for (const f of t.required_facts.filter((f) => f.critical)) expect(shows.has(f.id), `${f.id} shows in ${t.id}`).toBe(true);
      expect(t.plain!.problems.filter((p) => p.calculator).map((p) => [p.id, p.calculator, p.picture]), t.id).toEqual([["money-in-the-company", "cda-life-insurance-proceeds", "split"]]);
      expect(t.calculators.map((c) => c.id)).toEqual(["cda-life-insurance-proceeds"]);
    }
  });

  it("no plain word of a problem or an alternative of a key person or a corporate surplus template names a law, a tax or a figure", () => {
    for (const t of files.map((f) => parseTemplate(f.raw)).filter((t) => t.topic === "key-person" || t.topic === "corporate-surplus")) {
      const words = JSON.stringify([t.plain!.problems.map((p) => [p.en, p.ru]), t.plain!.alternatives.map((a) => [a.en, a.ru])]);
      expect(words, t.id).not.toMatch(/[$%\d]|\b(tax|Act|CRA|dividend|deduct\w*)\b|налог|(?<![а-яё])закон(?:а|у|е|ом|ы|ов|ам)?(?![а-яё])|дивиденд|вычет/i);
    }
  });

  it("no plain word of an alternative states a figure: no premium and no policy value is shown, in either language", () => {
    for (const t of files.map((f) => parseTemplate(f.raw))) {
      for (const a of t.plain?.alternatives ?? []) expect(JSON.stringify([a.en, a.ru]), `${a.id} in ${t.id}`).not.toMatch(/[$%\d]/);
    }
  });

  it("every point of law in them is found, place and words, in the sources collected in this repo", async () => {
    const real = await freshDb();
    const cited = new Set(files.flatMap((f) => parseTemplate(f.raw).sources.flatMap((s) => s.passages.map((p) => p.source))));
    for (const id of cited) {
      const card = parseCard(cardOf(id));
      await addSourceVersion(real, card, readFileSync(join(REPO, card.file)));
    }
    await addMissingPassages(real);
    const done = await loadTemplates(real, files);
    expect(done.created).toHaveLength(files.length);
    // Loaded a second time, nothing changes.
    expect(await loadTemplates(real, files)).toMatchObject({ created: [], changed: [], unchanged: files.length });
    await real.close();
  }, 120_000);
});
