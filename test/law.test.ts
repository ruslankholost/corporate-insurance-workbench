import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { templateFiles } from "../scripts/load-scenarios";
import { freshDb } from "./db";
import { REPO, collectPage } from "./library";
import { scripted } from "./models";
import { compare } from "@/lib/alternatives";
import { analyseCase, getAnalysis, listAnalyses, notEstablished, type Analysis } from "@/lib/analysis";
import { addFact, addParty, createCase } from "@/lib/cases";
import { addEvidence, createClaim, getClaim, removeEvidence } from "@/lib/claims";
import { gateway, type Ask } from "@/lib/gateway";
import { WITHHELD, claimsShown, onPoints, sentencesOf, type Shown } from "@/lib/law";
import { flagClaim, removeMark } from "@/lib/marks";
import { addMissingPassages, readUnit } from "@/lib/passages";
import { parseTemplate, type Template } from "@/lib/scenarios";
import { embedPassages, indexPassages } from "@/lib/search";
import { fetchAgain } from "@/lib/versions";

const ADVISOR = "advisor@example.test";

// Words of the made-up library, as its documents print them.
const BASIS = "The capital dividend account takes in the proceeds of a policy only above the cost basis of the policy.";
const SOLVENCY = "A corporation shall not buy its own shares while it cannot pay its debts as they fall due.";
const DIVIDEND = "The amount paid for the shares above their paid-up capital is deemed to be a dividend.";
const DIRECTORS = "Directors who vote for a payment the Act forbids are liable to restore it.";
const VESTING = "The agency holds that shares under an agreement vest when the agreement and the will both say so.";
const PREMIUMS = "In the view of the agency, premiums for a policy that funds a buy-out are not deductible.";
const PROPOSED = "The government proposes that premiums for a policy that funds a buy-out become deductible from 2030 onward.";
const NOTICE = "The agency reminds corporations that a buy-back of shares waits until the debts can be paid.";
const notice = (words: string) => `<main><h1>Made-up Notice</h1><h2>Reminders</h2><p>${words}</p></main>`;

// The buy-back template, and a second one of the same topic that shares a point and an alternative with it.
const TITLE = "A made-up buy-back by the corporation";
// The model stand-in holds these to mean the same thing: a search for the issue by its title lies next to the
// guide's paragraph on premiums, which no template names.
const ALIKE = [[TITLE, "premiums for a policy that funds a buy-out"]];

// Sentences of the template that the screens of a case show. Two of them state the law themselves, and one says
// what the template forbids.
const LAW_IN_A_FLAG = "A corporation may never buy its shares while it is insolvent.";
const LAW_IN_A_RULE = "The Act forbids a buy-back by a corporation that cannot pay its debts.";
const FORBIDDEN_IN_A_CELL = "The whole of the insurance money then reaches the estate free of tax.";
const NOT_SAID = "All of the proceeds of a policy are added to the capital dividend account.";

const POINTS = {
  basis: "Proceeds of a policy enter the capital dividend account only above the cost basis of the policy.",
  solvency: "A corporation may not buy its own shares while it cannot pay its debts as they fall due.",
  dividend: "What a corporation pays for its shares above their paid-up capital is deemed to be a dividend.",
  directors: "Directors who vote for a forbidden payment are liable to restore it.",
  vesting: "The agency says, in a bulletin it has since archived, that shares under an agreement vest when the agreement and the will say so.",
} as const;
const WAITING = "Whether premiums for a policy that funds a buy-out can be deducted.";

let db: PGlite;
let place: Record<keyof typeof POINTS | "premiums" | "proposed" | "notice", { id: string; anchor: string }>;
const buyBack = (): Template => parseTemplate({
  id: "made-up-buy-back",
  title: TITLE,
  topic: "buy-sell",
  trigger: "A corporation has two or more shareholders, and it is to buy back the shares of one who dies.",
  required_facts: [{ id: "ownership", fact: "Who holds what percentage of each share class", critical: true }],
  red_flags: [
    { id: "thin", flag: `The corporation carries heavy debt. ${LAW_IN_A_FLAG}`, law: ["solvency", "directors"] },
    { id: "no-agreement", flag: "There is no written agreement.", law: [] },
  ],
  alternatives: [
    { id: "redemption", title: "The corporation buys the shares back", how: "The corporation owns the policies and pays the estate.", addresses: `The estate is paid at once. ${FORBIDDEN_IN_A_CELL}`,
      cash: "Premiums, paid by the corporation.", facts: ["ownership"], reviews: ["CPA"], illustration: true, law: ["basis", "dividend", "solvency"] },
    { id: "no-insurance", title: "No insurance", how: "No policy is bought. The buyers pay when it happens.", addresses: "Nothing is paid now.",
      cash: "The whole price at the death.", facts: ["ownership"], reviews: [], illustration: false, law: ["solvency"] },
  ],
  escalations: [
    { id: "tax", role: "CPA", when: "Always before a recommendation: how the buy-back is taxed in the hands of the estate." },
    { id: "debt", role: "CORPORATE_LAWYER", when: `The corporation has heavy debt. ${LAW_IN_A_RULE}` },
  ],
  forbidden: [{ id: "all-counts", statement: NOT_SAID, law: ["basis"] }],
  sources: [
    { id: "basis", point: POINTS.basis, passages: [{ source: "made-up-act", place: place.basis.anchor, words: "only above the cost basis" }] },
    { id: "solvency", point: POINTS.solvency, passages: [{ source: "made-up-act", place: place.solvency.anchor, words: "while it cannot pay its debts" }] },
    { id: "dividend", point: POINTS.dividend, passages: [{ source: "made-up-act", place: place.dividend.anchor, words: "deemed to be a dividend" }] },
    { id: "directors", point: POINTS.directors, passages: [{ source: "made-up-act", place: place.directors.anchor, words: "liable to restore it" }] },
    { id: "vesting", point: POINTS.vesting, passages: [{ source: "made-up-bulletin", place: place.vesting.anchor, words: "vest when the agreement and the will both say so" }] },
  ],
  waiting: [{ point: WAITING, needs: "A statement of the agency on such premiums." }],
});

// The claims of the made-up base, by what the tests call them.
let claims: Record<"basis" | "all" | "solvency" | "flagged" | "vesting" | "both" | "premiums" | "elsewhere" | "against", number>;
const claim = (statement: string, on: { id: string }, quote: string, relation: "SUPPORTS" | "CONTRADICTS" = "SUPPORTS") =>
  createClaim(db, { statement, type: "TAX", topics: ["buy-sell"], asOf: "2026-11-14" }, [{ passageId: on.id, relation, quote }]);

// Every request the stand-in for the model that brings the law received, and what it writes back: a function of
// the request, since the numbers it answers with are the ones the request printed.
let asks: Ask[];
let brings: (prompt: string) => unknown;
// The model that reads the case names no template.
let nothingRaised = false;
const numbered = (opens: string) => (prompt: string, words: string) => {
  const line = prompt.split("\n").find((l) => l.startsWith(opens) && l.includes(words));
  if (!line) throw new Error(`the request has no line that opens with ${opens} and holds "${words}"`);
  return Number(line.slice(opens.length, line.indexOf(".")));
};
const point = numbered("P");
const sentence = numbered("S");
const statement = numbered("F");
// A model that reads the buy-back well: it ties each point to the claim that states it, names the sentences
// that state law and the sentence and the claim that say what the template forbids.
const well = (p: string) => ({
  points: [
    { point: point(p, POINTS.basis), claims: [claims.basis, claims.all] },
    { point: point(p, POINTS.solvency), claims: [claims.solvency, claims.both] },
    { point: point(p, POINTS.vesting), claims: [claims.vesting] },
    { point: point(p, WAITING), claims: [claims.premiums] },
  ],
  states_law: [sentence(p, LAW_IN_A_FLAG), sentence(p, LAW_IN_A_RULE)],
  forbidden: [{ statement: statement(p, NOT_SAID), sentences: [sentence(p, FORBIDDEN_IN_A_CELL)], claims: [claims.all] }],
});
const NOTHING = { points: [], states_law: [], forbidden: [] };
const models = () => gateway(db, scripted({
  alike: ALIKE,
  answer: (prompt, ask) => {
    // The model that reads the case names every template of the library, raised by the first line of the case.
    if (ask.work === "analysing") return { issues: nothingRaised ? [] : prompt.split("\n").flatMap((l) => /^Template T(\d+):/.exec(l)?.[1] ?? []).map((n) => ({ template: Number(n), raised_by: [1] })), red_flags: prompt.split("\n").flatMap((l) => /^R(\d+)\./.exec(l)?.[1] ?? []).map((n) => ({ flag: Number(n), matched_by: [1] })), required_facts: [], escalations: prompt.split("\n").flatMap((l) => /^E(\d+)\./.exec(l)?.[1] ?? []).map((n) => ({ rule: Number(n), shown_by: [1], waits_on: [] })) };
    if (ask.work === "grounding") return asks.push(ask), brings(prompt);
    return { hits: [] };
  },
}));

async function library(...templates: Template[]) {
  await db.exec(`reset role; delete from scenario_templates; set role app_server`);
  const rows = templates.map((t) => ({ id: t.id, topic: t.topic, body: t, sha256: createHash("sha256").update(JSON.stringify(t)).digest("hex") }));
  await db.query(`insert into scenario_templates (id, topic, body, sha256) select id, topic, body, sha256 from jsonb_to_recordset($1::jsonb) as t(id text, topic text, body jsonb, sha256 text)`, [JSON.stringify(rows)]);
}
// Two shareholders and their company, analysed; and the analysis with the claims a screen may show for it.
async function analysed() {
  const id = await createCase(db, models(), "Two partners and a buy-back");
  for (const role of ["SHAREHOLDER", "SHAREHOLDER", "OPCO"] as const) await addParty(db, id, role);
  await addFact(db, models(), id, { text: "The corporation is to buy back the shares of a shareholder who dies.", state: "KNOWN", origin: "CLIENT_SAID" });
  const analysis = await analyseCase(db, models(), id);
  const open = async () => {
    const a = (await getAnalysis(db, id, analysis)) as Analysis;
    return { a, shown: await claimsShown(db, a.issues.flatMap((i) => i.law.flatMap((p) => p.claims))) };
  };
  return { id, analysis, open, ...(await open()) };
}
// The claims a screen shows for these points, by their numbers, and the points it names as not established.
const said = (a: Analysis, shown: Map<number, Shown>, ids?: string[]) => {
  const { claims, open } = onPoints(a.issues[0].law.filter((p) => !ids || (p.id !== null && ids.includes(p.id))), shown);
  return { claims: claims.map((c) => c.id), open: open.map((p) => p.point) };
};

beforeAll(async () => {
  db = await freshDb();
  // An Act, an archived bulletin of the agency, and a guide of the agency that no template names.
  await collectPage(db, { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE", jurisdiction: ["CA"] },
    `<main><h1>Made-up Act</h1><h2>Shares</h2><p>${BASIS}</p><p>${SOLVENCY}</p><p>${DIVIDEND}</p><p>${DIRECTORS}</p></main>`);
  await collectPage(db, { id: "made-up-bulletin", title: "Made-up Bulletin", authority_level: "B1_CRA", jurisdiction: ["CA"], status: "ARCHIVED" },
    `<main><h1>Made-up Bulletin</h1><h2>Agreements</h2><p>${VESTING}</p></main>`);
  await collectPage(db, { id: "made-up-guide", title: "Made-up Guide", authority_level: "B1_CRA", jurisdiction: ["CA"] },
    `<main><h1>Made-up Guide</h1><h2>Premiums</h2><p>${PREMIUMS}</p></main>`);
  // A proposal: the search for an issue reads the law in force, so nothing leads to it.
  await collectPage(db, { id: "made-up-proposal", title: "Made-up Proposal", authority_level: "B2_REGULATOR", jurisdiction: ["CA"], status: "PROPOSED" },
    `<main><h1>Made-up Proposal</h1><h2>Premiums</h2><p>${PROPOSED}</p></main>`);
  await collectPage(db, { id: "made-up-notice", title: "Made-up Notice", authority_level: "B1_CRA", jurisdiction: ["CA"], must_contain: ["Made-up Notice"] }, notice(NOTICE));
  await addMissingPassages(db);
  await indexPassages(db);
  await embedPassages(db, gateway(db, scripted({ alike: ALIKE })));
  const at = async (source: string, words: string) => {
    const found = (await readUnit(db, source, source))!.passages.find((p) => p.text.includes(words))!;
    return { id: found.id, anchor: found.anchor };
  };
  place = {
    basis: await at("made-up-act", "cost basis"), solvency: await at("made-up-act", "cannot pay its debts"), dividend: await at("made-up-act", "deemed to be a dividend"),
    directors: await at("made-up-act", "liable to restore"), vesting: await at("made-up-bulletin", "vest when"), premiums: await at("made-up-guide", "not deductible"),
    proposed: await at("made-up-proposal", "from 2030 onward"), notice: await at("made-up-notice", "waits until"),
  };
  claims = {
    basis: await claim("Only the proceeds of a policy above its cost basis are added to the capital dividend account.", place.basis, "only above the cost basis of the policy"),
    // A claim of the base that says what the template forbids.
    all: await claim("The proceeds of a policy are added to the capital dividend account in full.", place.basis, "takes in the proceeds of a policy"),
    solvency: await claim("A corporation cannot buy its own shares while it cannot pay its debts as they fall due.", place.solvency, "while it cannot pay its debts as they fall due"),
    flagged: await claim("The amount paid above paid-up capital is a dividend.", place.dividend, "deemed to be a dividend"),
    vesting: await claim("The agency holds that shares under an agreement vest when the agreement and the will both say so.", place.vesting, "vest when the agreement and the will both say so"),
    // A claim that rests on the Act in force and on the archived bulletin.
    both: await claim("A buy-back waits until the corporation can pay its debts, and the agency reads agreements with the will.", place.solvency, "shall not buy its own shares"),
    premiums: await claim("The agency's view is that premiums for a policy that funds a buy-out are not deductible.", place.premiums, "are not deductible"),
    // On a passage no template names and no search for the issue finds.
    elsewhere: await claim("Premiums for a policy that funds a buy-out would become deductible from 2030.", place.proposed, "become deductible from 2030 onward"),
    // The passage is said to contradict it: it is no claim to build on.
    against: await claim("Directors are never liable for a buy-back.", place.directors, "liable to restore it", "CONTRADICTS"),
  };
  await addEvidence(db, claims.both, [{ passageId: place.vesting.id, relation: "SUPPORTS", quote: "vest when the agreement and the will both say so" }]);
  // The Act's passage on solvency is quoted twice for one claim; the archived bulletin only gives context to another.
  await addEvidence(db, claims.solvency, [{ passageId: place.solvency.id, relation: "SUPPORTS", quote: "shall not buy its own shares" }]);
  await addEvidence(db, claims.basis, [{ passageId: place.vesting.id, relation: "HISTORICAL_CONTEXT", quote: "The agency holds" }]);
  await flagClaim(db, claims.flagged, ADVISOR, "The passage speaks of the amount above paid-up capital only.");
});
beforeEach(async () => {
  asks = [];
  nothingRaised = false;
  brings = well;
  await library(buyBack());
});
afterAll(async () => { await db.close(); });

describe("the law and tax of an analysis", () => {
  it("offers the model the claims on the passages the template names and those a search for the issue finds, and no other", async () => {
    await analysed();
    expect(asks).toHaveLength(1);
    const { system, prompt } = asks[0];
    // Everything from the library stands in blocks of its own, apart from what the model is told.
    expect(prompt).toMatch(/^<templates>\n[\s\S]+\n<\/templates>\n\n<claims>\n[\s\S]+\n<\/claims>$/);
    for (const words of [POINTS.basis, WAITING, NOT_SAID, "There is no written agreement."]) expect(system).not.toContain(words);
    const offered = prompt.split("\n").flatMap((l) => /^C(\d+)[ :(]/.exec(l)?.[1] ?? []).map(Number);
    // On a named passage: said with the point whose passage it quotes. Found by the search: said with none.
    expect(offered).toEqual([claims.basis, claims.all, claims.solvency, claims.vesting, claims.both, claims.premiums]);
    expect(prompt).toContain(`C${claims.basis} (quotes a passage of P${point(prompt, POINTS.basis)}): Only the proceeds`);
    expect(prompt).toContain(`C${claims.premiums}: The agency's view`);
    // Not offered: the flagged claim, the one its passage contradicts, and the one on a passage nothing led to.
    for (const id of [claims.flagged, claims.against, claims.elsewhere]) expect(offered).not.toContain(id);
    // Each point once, the ones that wait for a source among them; each sentence the screens show; each statement never made.
    expect(point(prompt, POINTS.directors)).toBeGreaterThan(0);
    expect(point(prompt, WAITING)).toBeGreaterThan(0);
    expect(sentence(prompt, "There is no written agreement.")).toBeGreaterThan(0);
    expect(sentence(prompt, "Premiums, paid by the corporation.")).toBeGreaterThan(0);
    expect(statement(prompt, NOT_SAID)).toBe(1);
  });

  it("shows under an issue, a red flag and an alternative the claims the model picked for their points, with the marks and the sources they have when the screen is opened", async () => {
    const { a, shown } = await analysed();
    const issue = a.issues[0];
    // The points of the template, those that wait for a source last, each with the claims picked for it.
    expect(issue.law.map((p) => [p.id, p.claims])).toEqual([["basis", [claims.basis]], ["solvency", [claims.solvency, claims.both]], ["dividend", []], ["directors", []], ["vesting", [claims.vesting]], [null, [claims.premiums]]]);
    expect(said(a, shown)).toEqual({ claims: [claims.basis, claims.solvency, claims.both, claims.vesting, claims.premiums], open: [POINTS.dividend, POINTS.directors] });
    // Under a red flag and under an alternative: the points each names.
    expect(issue.redFlags.map((f) => [f.id, f.law])).toEqual([["thin", ["solvency", "directors"]], ["no-agreement", []]]);
    expect(said(a, shown, issue.redFlags[0].law)).toEqual({ claims: [claims.solvency, claims.both], open: [POINTS.directors] });
    expect(said(a, shown, issue.alternatives[0].law)).toEqual({ claims: [claims.basis, claims.solvency, claims.both], open: [POINTS.dividend] });

    // A claim is shown in its own words, with its marks as they stand and each source it rests on.
    expect(shown.get(claims.solvency)).toEqual({
      id: claims.solvency, statement: "A corporation cannot buy its own shares while it cannot pay its debts as they fall due.", type: "TAX",
      sourceBacked: true, readByAdvisor: false, confirmedBy: [], flagged: false, needsReverification: false, notInForce: null,
      sources: [{ sourceId: "made-up-act", title: "Made-up Act", authorityLevel: "A1_STATUTE", status: "CURRENT", standing: "CURRENT", unit: "made-up-act", anchor: place.solvency.anchor, place: expect.any(String), isPdf: false, saved: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) }],
    });
    // A point the base has no claim for is named with where the template rests it.
    expect(issue.law[2]).toEqual({ id: "dividend", template: "made-up-buy-back", point: POINTS.dividend, claims: [], restsOn: [{ source: "made-up-act", title: "Made-up Act", unit: "made-up-act", place: place.dividend.anchor, where: expect.any(String), isPdf: false }] });
    expect(issue.law[5]).toEqual({ id: null, template: "made-up-buy-back", point: WAITING, claims: [claims.premiums], restsOn: [] });

    // Over what is kept: the template's own reading of a point stands nowhere but where the point is named, and
    // every statement of law a screen shows is a claim with a source.
    const kept = (await db.query<{ body: { issues: Record<string, unknown>[] } }>(`select body from case_analyses where id = $1`, [a.id])).rows[0].body;
    const besides = JSON.stringify({ ...kept, issues: kept.issues.map(({ law: _, ...rest }) => rest) });
    for (const reading of Object.values(POINTS)) expect(besides).not.toContain(reading);
    for (const shownClaim of shown.values()) expect(shownClaim.sources.length).toBeGreaterThan(0);
    // Every point reaches a screen as claims with their sources, as the question of a point that waits for a
    // source, or as the passage the template rests it on: never as the template's reading of the law.
    for (const p of issue.law) {
      const stated = onPoints([p], shown).claims;
      if (stated.length > 0) for (const c of stated) expect(c.sources.length).toBeGreaterThan(0);
      else if (p.id === null) expect(p.point).toMatch(/^Whether /);
      else expect(p.restsOn.length).toBeGreaterThan(0);
    }
  });

  it("does not show a claim that was not offered, however the model names it", async () => {
    brings = (p) => ({ ...NOTHING, points: [{ point: point(p, POINTS.dividend), claims: [claims.flagged, claims.elsewhere, claims.against, 999_999] }, { point: 99, claims: [claims.basis] }, { point: point(p, POINTS.basis), claims: [claims.all] }, { point: point(p, POINTS.basis), claims: [claims.basis, claims.basis] }] });
    const { a, shown } = await analysed();
    // A point named twice has what both said of it, each claim once, in the order of their numbers.
    expect(a.issues[0].law.map((p) => p.claims)).toEqual([[claims.basis, claims.all], [], [], [], [], []]);
    expect([...shown.keys()]).toEqual([claims.basis, claims.all]);
    expect(a.dropped).toEqual([
      `“${POINTS.dividend}”: the model named claims C${claims.flagged}, C${claims.elsewhere}, C${claims.against}, C999999, which were not offered to it`,
      "The model named point P99, and no template has one of that number",
    ]);
  });

  it("stops showing a claim that is flagged for review after the analysis, and the point it stated is open again", async () => {
    const c = await analysed();
    await flagClaim(db, claims.basis, ADVISOR, "The passage says more than this.");
    try {
      const { a, shown } = await c.open();
      // The analysis keeps what was picked; the screen shows what may be shown now.
      expect(a.issues[0].law[0].claims).toEqual([claims.basis]);
      expect(shown.has(claims.basis)).toBe(false);
      expect(said(a, shown, ["basis"])).toEqual({ claims: [], open: [POINTS.basis] });
      expect(notEstablished(a.issues, shown).map((p) => p.point)).toEqual([POINTS.basis, POINTS.dividend, POINTS.directors]);
      // The screen of the case counts as the page of the analysis does.
      expect((await listAnalyses(db, c.id))[0].notEstablished).toBe(3);
    } finally {
      await removeMark(db, claims.basis, "FLAGGED", ADVISOR);
    }
    expect((await c.open()).shown.has(claims.basis)).toBe(true);
    expect((await listAnalyses(db, c.id))[0].notEstablished).toBe(2);
  });

  it("does not show a claim that no passage is said to support any more", async () => {
    const bare = await claim("A buy-back waits on what the corporation owes.", place.solvency, "while it cannot pay its debts");
    brings = (p) => ({ ...NOTHING, points: [{ point: point(p, POINTS.solvency), claims: [bare] }] });
    const c = await analysed();
    expect(c.shown.get(bare)!.sources).toHaveLength(1);
    await removeEvidence(db, bare, (await getClaim(db, bare))!.evidence[0].id);
    const { a, shown } = await c.open();
    // A statement with no source is none for a screen of a case.
    expect(shown.has(bare)).toBe(false);
    expect(said(a, shown, ["solvency"])).toEqual({ claims: [], open: [POINTS.solvency] });
  });

  it("labels a claim that rests only on material not in force with its status", async () => {
    const { shown } = await analysed();
    expect(shown.get(claims.vesting)).toMatchObject({ notInForce: "ARCHIVED", sources: [{ sourceId: "made-up-bulletin", status: "ARCHIVED", standing: "ARCHIVED" }] });
    // One that also rests on the law in force is not of that kind; its archived source still says what it is.
    expect(shown.get(claims.both)).toMatchObject({ notInForce: null, sources: [{ standing: "CURRENT" }, { standing: "ARCHIVED" }] });
    // A passage that only gives a claim context is no source of it.
    expect(shown.get(claims.basis)).toMatchObject({ notInForce: null, sources: [{ sourceId: "made-up-act" }] });
  });

  it("withholds a sentence of a template that states law or tax, and says how many were withheld", async () => {
    const { a, id } = await analysed();
    const issue = a.issues[0];
    expect(a.withheld).toMatchObject({ law: 2, forbidden: 1 });
    expect(issue.redFlags[0].flag).toBe(`The corporation carries heavy debt. ${WITHHELD.LAW}`);
    expect(issue.escalations.find((e) => e.id === "debt")!.when).toBe(`The corporation has heavy debt. ${WITHHELD.LAW}`);
    // What states no law stands as the template wrote it.
    expect(issue.redFlags[1].flag).toBe("There is no written agreement.");
    expect(issue.escalations.find((e) => e.id === "tax")!.when).toBe("Always before a recommendation: how the buy-back is taxed in the hands of the estate.");
    // Nothing kept of the analysis holds the words that were withheld, and neither does the comparison drawn from it.
    const kept = JSON.stringify((await db.query(`select body from case_analyses where case_id = $1`, [id])).rows);
    for (const words of [LAW_IN_A_FLAG, LAW_IN_A_RULE, FORBIDDEN_IN_A_CELL]) expect(kept).not.toContain(words);
    expect(JSON.stringify(await compare(db, id))).not.toContain(FORBIDDEN_IN_A_CELL);
  });

  it("withholds a sentence and a claim that make a statement the template forbids, and lists what is never said", async () => {
    const { a, shown, id } = await analysed();
    const issue = a.issues[0];
    expect(issue.alternatives[0].addresses).toBe(`The estate is paid at once. ${WITHHELD.FORBIDDEN}`);
    // The claim that says it is shown under no point, though the model picked it for one.
    expect(issue.law[0].claims).toEqual([claims.basis]);
    expect(shown.has(claims.all)).toBe(false);
    expect(a.withheld).toEqual({ law: 2, forbidden: 1, claims: [{ claim: claims.all, statement: NOT_SAID }] });
    // What is never said about such a case is kept with the issue, and the case lists it.
    expect(issue.forbidden).toEqual([{ id: "all-counts", statement: NOT_SAID, law: ["basis"] }]);
    expect((await listAnalyses(db, id))[0]).toMatchObject({ notToSay: [NOT_SAID], notEstablished: 2 });
    // A sentence named as both is withheld as what the template forbids.
    brings = (p) => ({ ...NOTHING, states_law: [sentence(p, FORBIDDEN_IN_A_CELL), 77], forbidden: [{ statement: statement(p, NOT_SAID), sentences: [sentence(p, FORBIDDEN_IN_A_CELL), 88], claims: [claims.elsewhere] }, { statement: 9, sentences: [], claims: [] }] });
    const again = await analysed();
    expect(again.a.withheld).toEqual({ law: 0, forbidden: 1, claims: [] });
    expect(again.a.dropped).toEqual([
      "The model named sentence S88, and no template has one of that number",
      `The model named claim C${claims.elsewhere} as making a forbidden statement, and it was not offered to it`,
      "The model named statement F9, and no template has one of that number",
      "The model named sentence S77, and no template has one of that number",
    ]);
  });

  it("names the points the base does not establish, each once, with the issues they belong to", async () => {
    // A second template of the topic shares the point on solvency and has one of its own.
    const second = parseTemplate({ ...structuredClone(buyBack()), id: "made-up-hybrid", title: "A made-up hybrid", sources: buyBack().sources.filter((s) => ["basis", "solvency", "dividend", "directors"].includes(s.id)), waiting: [],
      red_flags: [{ id: "no-agreement", flag: "There is no written agreement.", law: [] }], forbidden: [{ id: "all-counts", statement: NOT_SAID, law: ["basis"] }] });
    await library(buyBack(), second);
    brings = (p) => ({ ...NOTHING, points: [{ point: point(p, POINTS.solvency), claims: [claims.solvency] }, { point: point(p, POINTS.basis), claims: [claims.basis] }] });
    const { a, shown, id } = await analysed();
    expect(a.issues.map((i) => i.title)).toEqual([TITLE, "A made-up hybrid"]);
    // A point two templates word alike has one number, and what is picked for it stands under both issues.
    expect(asks[0].prompt.split("\n").filter((l) => l.includes(POINTS.solvency))).toHaveLength(2);
    expect(a.issues.map((i) => i.law.find((p) => p.id === "solvency")!.claims)).toEqual([[claims.solvency], [claims.solvency]]);
    // Each point says which template names it: the way to the template's reading of it leads there.
    expect(a.issues.map((i) => [...new Set(i.law.map((p) => p.template))])).toEqual([["made-up-buy-back"], ["made-up-hybrid"]]);
    expect(notEstablished(a.issues, shown).map((p) => [p.point, p.issues])).toEqual([
      [POINTS.dividend, [TITLE, "A made-up hybrid"]], [POINTS.directors, [TITLE, "A made-up hybrid"]], [POINTS.vesting, [TITLE]], [WAITING, [TITLE]],
    ]);
    expect((await listAnalyses(db, id))[0]).toMatchObject({ notEstablished: 4, notToSay: [NOT_SAID] });
    // The comparison shows under an alternative the points both issues name for it, each once.
    const [nothing, redemption] = (await compare(db, id)).comparisons[0].alternatives;
    expect(nothing.law.map((p) => [p.id, p.claims])).toEqual([["solvency", [claims.solvency]]]);
    expect(redemption.law.map((p) => [p.id, p.claims])).toEqual([["basis", [claims.basis]], ["solvency", [claims.solvency]], ["dividend", []]]);
  });

  it("asks no model for the law of a case that raises no issue, and keeps nothing when the model that brings the law fails", async () => {
    await library();
    const id = await createCase(db, models(), "Nothing to read it against");
    await addParty(db, id, "SHAREHOLDER");
    await expect(analyseCase(db, models(), id)).rejects.toThrow(/no template/);
    expect(asks).toHaveLength(0);
    await library(buyBack());
    // The case meets no template: the analysis is kept, and nobody is asked for the law of it.
    nothingRaised = true;
    const empty = (await getAnalysis(db, id, await analyseCase(db, models(), id))) as Analysis;
    expect(empty).toMatchObject({ issues: [], withheld: { law: 0, forbidden: 0, claims: [] } });
    expect(asks).toHaveLength(0);
    nothingRaised = false;
    brings = () => { throw new Error("the provider is down"); };
    await expect(analyseCase(db, models(), id)).rejects.toThrow(/provider is down/);
    expect(await listAnalyses(db, id)).toHaveLength(1);
    brings = () => ({ points: "all of them" });
    await expect(analyseCase(db, models(), id)).rejects.toThrow(/does not fit the schema/);
    expect(await listAnalyses(db, id)).toHaveLength(1);
  });

  it("reads an analysis kept before the app brought the law as one with no points, nothing withheld and nothing listed as never said, and as out of date", async () => {
    const c = await analysed();
    // As the app kept an analysis then: under the earlier version, with no law under its issues or its red flags.
    await db.query(
      `insert into case_analyses (case_id, model, prompt_version, case_state, library_state, body)
       select case_id, model, 'analysis-2', case_state, library_state,
              jsonb_set(body - 'withheld', '{issues}', (select jsonb_agg(jsonb_set(i - 'law' - 'forbidden', '{redFlags}', (select jsonb_agg(f - 'law') from jsonb_array_elements(i->'redFlags') f))) from jsonb_array_elements(body->'issues') i))
       from case_analyses where id = $1`, [c.analysis]);
    const old = (await getAnalysis(db, c.id)) as Analysis;
    expect(old).toMatchObject({ promptVersion: "analysis-2", outOfDate: { theCase: false, library: false, reading: true }, withheld: { law: 0, forbidden: 0, claims: [] } });
    expect(old.issues[0]).toMatchObject({ law: [], forbidden: [], redFlags: [{ id: "thin", law: [] }, { id: "no-agreement", law: [] }] });
    expect(notEstablished(old.issues, new Map())).toEqual([]);
    expect((await listAnalyses(db, c.id)).map((l) => [l.promptVersion, l.notEstablished, l.notToSay])).toEqual([["analysis-2", 0, []], ["analysis-3", 2, [NOT_SAID]]]);
    expect((await compare(db, c.id)).comparisons[0].alternatives.map((x) => x.law)).toEqual([[], []]);
  });

  it("does not offer or show a claim that awaits re-verification", async () => {
    // A claim on the Act's words on solvency and on the agency's notice.
    const stale = await claim("A buy-back waits until the corporation can pay its debts, as the agency's notice repeats.", place.solvency, "while it cannot pay its debts");
    await addEvidence(db, stale, [{ passageId: place.notice.id, relation: "SUPPORTS", quote: "waits until the debts can be paid" }]);
    brings = (p) => ({ ...NOTHING, points: [{ point: point(p, POINTS.solvency), claims: [stale] }] });
    const c = await analysed();
    expect(asks[0].prompt).toContain(`C${stale} (`);
    expect(c.shown.has(stale)).toBe(true);
    // A newer copy of the notice no longer holds the words the claim quotes.
    const served = { status: 200, contentType: "text/html", finalUrl: "https://example.test/notice", lastModified: null, bytes: Buffer.from(notice("The agency reminds corporations to read the Act before a buy-back of shares is paid for.")) };
    expect(await fetchAgain(db, "made-up-notice", async () => served)).toMatchObject({ outcome: "CHANGED" });
    const { a, shown } = await c.open();
    expect(shown.has(stale)).toBe(false);
    expect(said(a, shown, ["solvency"])).toEqual({ claims: [], open: [POINTS.solvency] });
    // An analysis made now is not offered it, though the Act's passage it quotes is named by the template.
    asks = [];
    await analysed();
    expect(asks[0].prompt).not.toContain(`C${stale}`);
    expect(asks[0].prompt).toContain(`C${claims.solvency} (`);
  });

  it("cuts a text into the sentences it checks", () => {
    expect(sentencesOf("The estate is paid at once. Who pays? The buyers (if they can). “Never,” they say.")).toEqual(["The estate is paid at once.", "Who pays?", "The buyers (if they can).", "“Never,” they say."]);
    expect(sentencesOf("Premiums, paid by the corporation: one policy for each shareholder.")).toHaveLength(1);
  });
});

// The templates of this repo. Their passages are not in the made-up library, so no claim is on offer: the test
// is over what an analysis keeps of them and what a screen reads of it.
describe("a buy-sell case analysed against the templates of this repo", () => {
  it("has no statement of law or tax without a source: a point stands only as claims of the base or as what the base does not establish", async () => {
    const templates = templateFiles(REPO).map((f) => parseTemplate(f.raw));
    expect(templates.length).toBeGreaterThanOrEqual(4);
    await library(...templates);
    brings = () => NOTHING;
    const { a, shown, id } = await analysed();
    expect(a.issues).toHaveLength(templates.length);
    for (const issue of a.issues) {
      const t = templates.find((x) => x.id === issue.template)!;
      expect(issue.law.map((p) => p.point)).toEqual([...t.sources.map((s) => s.point), ...t.waiting.map((w) => w.point)]);
      // With no claim picked, every point is shown as what the base does not establish.
      expect(onPoints(issue.law, shown)).toEqual({ claims: [], open: issue.law });
      // Whatever names law under a flag, an alternative or a statement never made names points of the issue.
      for (const named of [...issue.redFlags, ...issue.alternatives, ...issue.forbidden].flatMap((part) => part.law)) expect(issue.law.map((p) => p.id)).toContain(named);
    }
    // A point that waits for a source is a question: it states nothing.
    for (const w of templates.flatMap((t) => t.waiting)) expect(w.point).toMatch(/^(Whether|What|How|Which|When|Who)\b/);
    expect((await listAnalyses(db, id))[0].notToSay).toHaveLength(new Set(templates.flatMap((t) => t.forbidden.map((f) => f.statement))).size);
  });
});
