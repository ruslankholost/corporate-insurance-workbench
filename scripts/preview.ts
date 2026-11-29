#!/usr/bin/env node
// The local preview: the app on this machine without sign-in, on a throwaway database. The database is built in
// memory from the real migrations each time, as the tests build theirs; it gets the sources the templates and the
// rules rest on, the rules, the scenario templates, the reference cases of evals/cases.json (examples, the stage
// case first), two made-up examples with policies the owners hold themselves, three made-up cases of the
// advisor's own for the home screen, and four cases entered by the interview: one answered as the stage case,
// one half-way, one just started, and one with the answers the others do not have. The reference cases are
// reviewed as the file expects them read, and two of the interviews as a reader would leave them, so that the
// second step has something to show: three problems, more than three, issues with no plain words yet, a case
// with nothing wrong and, on an empty case, a review that fails. The base holds the claims the stage case
// expects, so a problem has rules behind it, and the stage case gives a calculator every input, so one of its
// problems carries a figure; a made-up example lacks the inputs and says which. For the third step, one made-up
// example lacks nothing, so its recommendation is open, and a second has one on record. For the last step, the
// review of the accountant is recorded on the first of the interviews, and the made-up examples are sent to
// nobody. After them come five cases about a key person, entered by the interview: an owner alone and three
// owners, both reviewed, one half-way, one just started, and one with the answers the others do not have. Then
// two partners who have settled nothing, entered by the interview and reviewed. Last come five cases about
// money left in the company, entered by the interview: money in the company that runs the business and money
// in a holding company, both reviewed, one half-way, one just started, and one whose owner is sure of nothing.
// It is gone when this command stops. The app reaches it as it reaches any Postgres, so nothing of the app is edited for it.
// The production database is not touched: DATABASE_URL is set here, and a variable that is set wins over
// .env.local, which the app still reads for the rest.
// The model keys are put out of use, so no screen of the preview can spend money; --models leaves them as
// .env.local has them, for a try with the real models.
// It refuses to start in production, and there the switch it sets does nothing either (src/lib/access.ts).
// Usage: pnpm preview [--models]     then: pnpm screens /cases /cases/1
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { previewing } from "../src/lib/access.ts";
import { recommend } from "../src/lib/alternatives.ts";
import { analyseCase } from "../src/lib/analysis.ts";
import { answer, startInterview } from "../src/lib/case-interview.ts";
import { review } from "../src/lib/case-path.ts";
import { addFact, addParty, createCase, setOutcome, type Role } from "../src/lib/cases.ts";
import { torontoDay } from "../src/lib/checks.ts";
import { createClaim } from "../src/lib/claims.ts";
import { recordReview } from "../src/lib/escalations.ts";
import type { Ask, Gateway } from "../src/lib/gateway.ts";
import { addMissingPassages } from "../src/lib/passages.ts";
import { enter, readCases, type ReferenceCase } from "../src/lib/reference-cases.ts";
import { loadRules } from "../src/lib/rules.ts";
import { loadTemplates, parseTemplate } from "../src/lib/scenarios.ts";
import { indexPassages } from "../src/lib/search.ts";
import { addSourceVersion, parseCard } from "../src/lib/sources.ts";
import { savePart } from "../src/lib/structure.ts";
import { freshDb } from "../test/db.ts";
import { ruleFiles } from "./load-rules.ts";
import { templateFiles } from "./load-scenarios.ts";

const REPO = join(import.meta.dirname, "..");
const SWITCH = { PREVIEW_WITHOUT_LOGIN: "1" };
// Where the app and the database listen. scripts/screens.ts opens the app there.
const PORT = "3100";
const DB_PORT = 54329;

// How a case is read in the preview, in place of the reading model: the templates it calls for, each with the
// required facts the case gives, the red flags it shows and the escalation rules it comes under, by their ids.
// A fact two templates word alike is one fact to a reader, so it is given only when no template lacks it.
type Told = Record<string, { gives: string[]; flags?: string[]; rules?: string[] }>;
const TEMPLATES = templateFiles(REPO).map((f) => parseTemplate(f.raw));
const noModel = { generate: async (_purpose: string, ask: Ask) => (ask.work === "analysing" ? { issues: [], red_flags: [], required_facts: [], escalations: [] } : { hits: [] }) } as unknown as Gateway;
function reads(told: Told): Gateway {
  const read = Object.entries(told).map(([id, said]) => ({ t: TEMPLATES.find((t) => t.id === id)!, ...said }));
  const analysing = (prompt: string) => {
    // The number a request printed before a line that holds these words. Everything is tied to the first
    // line of the case.
    const numbered = (opens: string, closes: string, words: string) => {
      const line = prompt.split("\n").find((l) => l.startsWith(opens) && l.includes(words));
      if (!line) throw new Error(`the request has no line that opens with ${opens} and holds "${words}"`);
      return Number(line.slice(opens.length, line.indexOf(closes)));
    };
    return {
      issues: read.map(({ t }) => ({ template: numbered("Template T", ":", t.title), raised_by: [1] })),
      red_flags: read.flatMap(({ t, flags = [] }) => flags.map((id) => ({ flag: numbered("R", ".", t.red_flags.find((f) => f.id === id)!.flag), matched_by: [1] }))),
      required_facts: read.flatMap(({ t, gives }) => gives.map((id) => ({ fact: numbered("Q", ".", t.required_facts.find((f) => f.id === id)!.fact), stated_by: [1], gives: "ALL" }))),
      escalations: read.flatMap(({ t, rules = [] }) => rules.map((id) => ({ rule: numbered("E", ".", t.escalations.find((e) => e.id === id)!.when), shown_by: [1], waits_on: [] }))),
    };
  };
  // The law is brought under an issue as a careful reader would at least: a claim that quotes a passage of a
  // point is picked for that point. The request says which those are, in the line of each claim.
  const grounding = (prompt: string) => {
    const picked = new Map<number, number[]>();
    for (const [, claim, points] of prompt.matchAll(/^C(\d+) \(quotes a passage of ([^)]+)\):/gm)) {
      for (const [, point] of points.matchAll(/P(\d+)/g)) picked.set(Number(point), [...(picked.get(Number(point)) ?? []), Number(claim)]);
    }
    return { points: [...picked].map(([point, claims]) => ({ point, claims })), states_law: [], forbidden: [] };
  };
  return { generate: async (_purpose: string, ask: Ask) => (ask.work === "analysing" ? analysing(ask.prompt) : ask.work === "grounding" ? grounding(ask.prompt) : { hits: [] }) } as unknown as Gateway;
}
// A reference case as its file expects it read: its issues, with every required fact but those it expects to
// be missing, and the escalation rules it expects.
function asExpected(c: ReferenceCase): Told {
  const expected = Object.entries(c.expect.issues).map(([id, issue]) => ({ t: TEMPLATES.find((t) => t.id === id)!, ...issue }));
  const wording = (t: (typeof TEMPLATES)[number], id: string) => t.required_facts.find((f) => f.id === id)!.fact;
  const missing = new Set(expected.flatMap(({ t, missing }) => missing.map((id) => wording(t, id))));
  return Object.fromEntries(expected.map(({ t, escalations }) => [t.id, { gives: t.required_facts.filter((f) => !missing.has(f.fact)).map((f) => f.id), rules: escalations }]));
}

// The red flags a careful reader sees in a reference case beyond what its file expects, by template: the
// policy of the three owners is assigned to the lender, and their agreement does not mention it. They bring
// up the problem that carries the calculator of the topic.
// The owner of the operating company looks at a policy only as a place for the money, and the company earns
// investment income while it claims the small business deduction; the owner of the holding company counts on
// the whole refund from one dividend.
const FLAGS: Record<string, Record<string, string[]>> = {
  "key-person-three-owners": { "key-person-key-shareholder": ["policy-assigned-to-lender", "agreement-silent"] },
  "surplus-operating-company": { "corporate-surplus-operating-company": ["no-need-at-death", "earns-investment-income"] },
  "surplus-holding-company": { "corporate-surplus-refundable-tax": ["counts-on-the-whole-refund"] },
};
// The escalation rules the reading model put the stage case under in production, by template.
const STAGE_RULES = {
  "buy-sell-capital-dividend-account": ["account", "timing-and-residence", "cost-basis-figure", "owner-and-lender"],
  "buy-sell-corporate-redemption": ["agreement-and-articles", "solvency", "tax-of-the-buy-back", "after-the-death", "underwriting", "illustration"],
};

// The throwaway database, filled.
async function previewDb() {
  const db = await freshDb();
  // Only the sources a template or a rule quotes: the whole library is 92 MB and no screen of a case needs it.
  const quoted = new Set<string>();
  for (const dir of ["scenarios", "rules"])
    for (const f of readdirSync(join(REPO, dir)).filter((f) => f.endsWith(".json")))
      for (const [, id] of readFileSync(join(REPO, dir, f), "utf8").matchAll(/"source":\s*"([^"]+)"/g)) quoted.add(id);
  for (const id of [...quoted].sort()) {
    const card = parseCard(JSON.parse(readFileSync(join(REPO, "sources", "meta", `${id}.json`), "utf8")));
    await addSourceVersion(db, card, readFileSync(join(REPO, card.file)));
  }
  const cut = await addMissingPassages(db);
  if (cut.refused.length) throw new Error(cut.refused.map((r) => `${r.sourceId} was not cut into passages: ${r.reason}`).join("\n"));
  await indexPassages(db);
  await loadRules(db, ruleFiles(REPO));
  await loadTemplates(db, templateFiles(REPO));
  // The stage case is a file of this repo and holds no identifying data, so no model reads it here: the stand-in
  // finds no identifying data in a text, and reads a case as one that raises nothing unless it is told how.
  const cases = readCases(readFileSync(join(REPO, "evals", "cases.json"), "utf8"));
  const stage = cases.find((c) => c.stage);
  if (!stage) throw new Error("evals/cases.json has no stage case");
  // The stage case first, then the other reference cases, so that a drawing can be looked at for every shape
  // of case the repo knows: one owner, three owners, a holding company, a trust. Each is reviewed as its file
  // expects: the buy-sell cases show problems in plain words, the others their issues under English titles.
  // The base gets the law the stage case expects, each statement as a claim that quotes the passages the file
  // names, so that a problem of a reviewed case has rules behind it.
  for (const law of stage.expect.law) {
    const quotes = [];
    for (const pin of law.at) {
      const { rows } = await db.query<{ id: string }>(`select p.id from passages p join source_versions v on v.id = p.source_version_id where v.source_id = $1 and p.anchor = $2`, [pin.source, pin.anchor]);
      for (const quote of pin.quotes) quotes.push({ passageId: rows[0].id, relation: "SUPPORTS" as const, quote });
    }
    await createClaim(db, { statement: law.holds, type: "TAX", topics: ["buy-sell"], asOf: torontoDay(new Date()) }, quotes);
  }
  // A review here is what the second step asks for: the analysis, and the figures the case gives every input for.
  // The file of the stage case names the escalation rules it expects at the least. The reading model names
  // more: the stage case is read here with the rules it was sent under in production on 2026-11-16, five kinds
  // of specialist with ten things to ask, so that the last step and the summary are looked at as full as
  // they come.
  const asRead: Told = { ...asExpected(stage) };
  for (const [id, rules] of Object.entries(STAGE_RULES)) asRead[id] = { ...asRead[id], rules };
  let entered: Awaited<ReturnType<typeof enter>> | undefined;
  for (const c of [stage, ...cases.filter((c) => c !== stage)]) {
    const one = await enter(db, noModel, c);
    entered ??= one;
    const told = c === stage ? asRead : asExpected(c);
    for (const [id, flags] of Object.entries(FLAGS[c.id] ?? {})) told[id] = { ...told[id], flags };
    await review(db, reads(told), one.case);
  }
  // Two made-up examples for what no reference case has: policies the owners hold themselves. Two partners who
  // each hold a policy on the other, under an agreement of this year; and three partners, where one policy is
  // the company's and one a partner's.
  const made = async (title: string, roles: Role[], shares: number[], policies: [insured: number, owner: number, amount: string][], agreedIn?: number) => {
    // Entered the old way, under no topic: a case under a topic is asked about, question by question.
    const id = await createCase(db, noModel, title, { example: true });
    const who: number[] = [];
    for (const role of roles) who.push((await addParty(db, id, role)).id);
    const common = await savePart(db, noModel, id, "class", { corporation_id: who.at(-1), name: "Common" });
    for (const [i, percent] of shares.entries()) await savePart(db, noModel, id, "holding", { class_id: common, holder_id: who[i], percent });
    for (const [insured, owner, amount] of policies) await savePart(db, noModel, id, "policy", { type: "TERM", face_amount: amount, insured_id: who[insured], owner_id: who[owner] });
    if (agreedIn) await savePart(db, noModel, id, "agreement", { kind: "BUY_SELL", in_place: "YES", updated_year: agreedIn, parties: who.slice(0, -1) });
    return id;
  };
  // The first of them is reviewed as a purchase by the survivors that lacks nothing, and every review its
  // options need is recorded: the third step has nothing missing, and the recommendation is the advisor's to
  // write.
  const settled = async (title: string) => {
    const id = await made(title, ["SHAREHOLDER", "SHAREHOLDER", "OPCO"], [60, 40], [[1, 0, "1,000,000"], [0, 1, "1,500,000"]], new Date().getFullYear());
    await review(db, reads({ "buy-sell-cross-purchase": { gives: ["ownership", "agreement", "price", "value", "insurance", "payor", "means"] } }), id);
    for (const role of ["CPA", "TAX_LAWYER", "CORPORATE_LAWYER", "MGA_SPECIALIST"] as const) await recordReview(db, noModel, id, { role, reviewedOn: torontoDay(new Date()), note: "Read the case as it stands." });
    return id;
  };
  const open = await settled("Two partners who insure each other");
  await made("Three partners, one policy of the company and one of a partner", ["SHAREHOLDER", "SHAREHOLDER", "SHAREHOLDER", "OPCO"], [33.34, 33.33, 33.33], [[1, 3, "750,000"], [0, 2, "500,000"], [2, 3, "750,000"]]);
  // The second of them is reviewed as a plan that counts on the capital dividend account. Nobody is on record
  // as paid by a policy, and no day of death is assumed: the figure cannot be worked out, and the card says
  // what the case lacks.
  const lacking = (await db.query<{ id: number }>(`select max(id)::int as id from cases`)).rows[0].id;
  await review(db, reads({ "buy-sell-capital-dividend-account": { gives: ["ownership", "agreement", "owner-and-beneficiary"], rules: ["account"] } }), lacking);
  // Cases of the advisor's own for the home screen: one of each outcome, the newest of them reviewed.
  await setOutcome(db, await createCase(db, noModel, "Money left in the company after a good year", { topic: "SURPLUS" }), "CLOSED");
  await setOutcome(db, await createCase(db, noModel, "A key person, one owner", { topic: "KEY_PERSON" }), "WENT_ON");
  const reviewed = await createCase(db, noModel, "Two partners, a buy-back paid with insurance", { topic: "PARTNERS" });
  await addFact(db, noModel, reviewed, { text: "The two shareholders have no written agreement.", state: "KNOWN", origin: "CLIENT_SAID" });
  await analyseCase(db, noModel, reviewed);
  // Cases entered by the interview, through the operation the screen calls. The answers of the stage case, all
  // given; three owners, asked as far as the agreement; a case nobody has answered a question of; and the
  // answers the stage case does not give: more than three owners, policies the owners hold, an amount typed.
  const asked = async (answers: [string, string][], topic: Parameters<typeof startInterview>[1] = "PARTNERS") => {
    const id = await startInterview(db, topic);
    for (const [question, value] of answers) await answer(db, id, question, value);
    return id;
  };
  const interviews = [
    await asked([["owners", "2"], ["split", "EQUAL"], ["agreement", "OLDER"], ["insurance", "COMPANY"], ["amount", "2000000"], ["value", "EARLIER"]]),
    await asked([["owners", "3"], ["split", "EQUAL"], ["agreement", "NONE"]]),
    await asked([]),
    await asked([["owners", "MORE"], ["split", "UNEQUAL"], ["agreement", "RECENT"], ["insurance", "OWNERS"], ["amount", "750000"], ["value", "NEVER"]]),
  ];
  // What a reader would make of two of them. The answers of the stage case leave the agreement, the price, the
  // company and the policies open: four problems, one more than the screen shows at once. The last case shows
  // two red flags besides, eight problems in all.
  await review(db, reads({ "buy-sell-corporate-redemption": { gives: ["ownership"], rules: ["agreement-and-articles", "solvency", "tax-of-the-buy-back", "after-the-death", "underwriting"] } }), interviews[0]);
  await review(db, reads({ "buy-sell-cross-purchase": { gives: [], flags: ["many-shareholders", "uneven-cost"], rules: ["agreement", "price-and-tax", "underwriting"] } }), interviews[3]);
  // The accountant has looked at the first of them: the last step marks that specialist with the day.
  await recordReview(db, noModel, interviews[0], { role: "CPA", reviewedOn: torontoDay(new Date()), note: "Read the page for the accountant. Wants the cost base of the shares before the buy-back is worked out." });
  // The last case of the preview, so that the others keep their numbers: two partners with nothing missing
  // and the advisor's recommendation on record.
  const recommended = await settled("Two partners who insure each other, with a recommendation");
  await recommend(db, noModel, recommended, "buy-sell", { alternative: "cross-purchase", reasons: "The owners already hold the policies on each other, and the agreement of this year says the survivor buys.\nThe insurance on record covers the price the agreement sets." });
  // Cases about a key person, after every other so that those keep their numbers. An owner alone who brings
  // in the sales, with a loan the owner guaranteed and no insurance; three owners, the client insured by the
  // company; two owners asked as far as who the business depends on; a case nobody has answered a question
  // of; and the answers the others do not give.
  const keyPeople = [
    await asked([["owners", "1"], ["dependence", "SALES"], ["debt", "GUARANTEED"], ["insurance", "NONE"], ["after", "NOT_SURE"]], "KEY_PERSON"),
    await asked([["owners", "3"], ["split", "UNEQUAL"], ["who", "ME"], ["dependence", "SKILL"], ["debt", "OWED"], ["insurance", "COMPANY"], ["amount", "1500000"], ["purpose", "NOT_SURE"], ["agreement", "OLDER"]], "KEY_PERSON"),
    await asked([["owners", "2"], ["split", "EQUAL"], ["who", "PARTNER"]], "KEY_PERSON"),
    await asked([], "KEY_PERSON"),
    await asked([["owners", "MORE"], ["split", "NOT_SURE"], ["who", "EACH"], ["dependence", "RUNNING"], ["debt", "GUARANTEED"], ["insurance", "PERSON"], ["amount", "750000"], ["purpose", "BOTH"], ["agreement", "NONE"]], "KEY_PERSON"),
  ];
  // The first two are read as the reading model read such answers on 2026-11-16. The answers of an owner
  // alone leave the loss, the rest of the debt, what happens to the business and the reserves open; the
  // guarantee is a red flag. Three owners with an agreement and a policy of the company call for the buy-back
  // by the company as well, so the case has two comparisons; the answers give only what the business depends
  // on its key person for, and a company that owes money and holds the policy is a red flag.
  await review(db, reads({ "key-person-sole-owner": { gives: ["ownership", "dependence", "insurance"], flags: ["debt-guaranteed"], rules: ["underwriting", "loss-and-tax", "who-acts", "lender"] } }), keyPeople[0]);
  await review(db, reads({
    "key-person-key-shareholder": { gives: ["dependence"], flags: ["creditors"], rules: ["agreement", "loss-and-tax", "underwriting", "lender", "policy-ownership", "illustration"] },
    "buy-sell-corporate-redemption": { gives: [], rules: ["agreement-and-articles", "solvency", "tax-of-the-buy-back", "after-the-death", "underwriting", "illustration"] },
  }), keyPeople[1]);
  // Two partners with nothing settled: no agreement, no insurance, shares never valued and not split
  // equally. A client answered so in production on 2026-11-16 and the review raised nothing: the case said
  // nowhere that the owners hold the company. It is read here as the reading model read these answers once
  // the interview said so: a purchase by the survivors, with nothing known but that there is no agreement.
  const unsettled = await asked([["owners", "2"], ["split", "UNEQUAL"], ["agreement", "NONE"], ["insurance", "NONE"], ["value", "NEVER"]]);
  await review(db, reads({ "buy-sell-cross-purchase": { gives: ["agreement"], flags: ["no-agreement", "money-not-tied-to-purchase"], rules: ["agreement", "price-and-tax", "corporation-pays", "related-or-spouse", "underwriting", "illustration"] } }), unsettled);
  // Cases about money left in the company, after every other so that those keep their numbers. An owner
  // alone whose company has held $900,000 it does not need for years, invested; two owners whose holding
  // company holds $500,000 in the bank; an owner asked as far as how much there is; a case nobody has answered
  // a question of; and an owner who is sure of nothing.
  const money = [
    await asked([["owners", "1"], ["where", "OPERATING"], ["surplus", "900000"], ["needs", "SPARE"], ["debt", "NONE"], ["invested", "INVESTED"], ["rate", "YES"], ["horizon", "LATER"], ["purpose", "RETIREMENT"]], "SURPLUS"),
    await asked([["owners", "2"], ["split", "EQUAL"], ["where", "HOLDING"], ["surplus", "500000"], ["invested", "CASH"], ["horizon", "NOT_SURE"], ["purpose", "FAMILY"]], "SURPLUS"),
    await asked([["owners", "3"], ["split", "UNEQUAL"], ["where", "HOLDING"]], "SURPLUS"),
    await asked([], "SURPLUS"),
    await asked([["owners", "NOT_SURE"], ["where", "NOT_SURE"], ["surplus", "NOT_SURE"], ["needs", "NOT_SURE"], ["debt", "NOT_SURE"], ["invested", "NOT_SURE"], ["rate", "NOT_SURE"], ["horizon", "NOT_SURE"], ["purpose", "NOT_SURE"]], "SURPLUS"),
  ];
  // Three of them are read as the reading model read such answers on 2026-11-16. The owner alone leaves open
  // only how much is really spare, and what the money earns: the company claims the small business deduction
  // and earns investment income, which is a red flag and calls for the template about passive income too.
  // The holding company leaves open who owns it, what it holds, how long the money can stay, and what it
  // earns. An owner who is sure of nothing leaves every critical fact open.
  await review(db, reads({
    "corporate-surplus-operating-company": { gives: ["business-needs", "horizon", "purpose", "ownership", "debt"], flags: ["earns-investment-income"], rules: ["tax"] },
    "corporate-surplus-passive-income": { gives: ["ownership", "horizon", "purpose"], rules: ["investment-income-figure", "tax"] },
  }), money[0]);
  await review(db, reads({ "corporate-surplus-holding-company": { gives: ["purpose"], rules: ["tax", "between-corporations", "sale"] } }), money[1]);
  await review(db, reads({ "corporate-surplus-operating-company": { gives: [], rules: ["tax", "lender"] } }), money[4]);
  return { db, sources: quoted.size, stageCase: entered!.case, interviews, open, recommended, keyPeople, unsettled, money };
}

if (!previewing({ ...process.env, ...SWITCH })) {
  console.error("The preview does not start in production or on the host.");
  process.exit(1);
}
const started = Date.now();
console.log("Building the throwaway database…");
const { db, sources, stageCase, interviews, open, recommended, keyPeople, unsettled, money } = await previewDb();
// One backend behind every connection: the app's pool, and a new pool each time the dev server reloads a file.
const server = new PGLiteSocketServer({ db, port: DB_PORT, host: "127.0.0.1", maxConnections: 100 });
await server.start();
console.log(`Ready in ${Math.round((Date.now() - started) / 1000)} s: ${sources} sources, the rules, the templates and the stage case (/cases/${stageCase}). Entered by the interview: ${interviews.map((id) => `/cases/${id}`).join(", ")}. Nothing missing for a recommendation: /cases/${open}/options; one on record: /cases/${recommended}/options. The last step and the two pages: /cases/${stageCase}/next, /cases/${stageCase}/summary, /cases/${stageCase}/memo. About a key person: ${keyPeople.map((id) => `/cases/${id}`).join(", ")}. Two partners with nothing settled: /cases/${unsettled}. About money left in the company: ${money.map((id) => `/cases/${id}`).join(", ")}.`);
const env = { ...process.env, ...SWITCH, DATABASE_URL: `postgres://postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable` };
// A key the provider refuses. An empty one would not do for Anthropic: its client then looks for a sign-in
// kept on this machine.
if (!process.argv.includes("--models")) Object.assign(env, { ANTHROPIC_API_KEY: "off-in-the-preview", GEMINI_API_KEY: "" });
// Nobody signs in here, so the app answers this machine only.
const app = spawn(join(REPO, "node_modules", ".bin", "next"), ["dev", "-H", "127.0.0.1", "-p", PORT], { cwd: REPO, env, stdio: "inherit" });
const stop = () => app.kill("SIGTERM");
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
app.on("exit", async (code) => {
  await server.stop().catch(() => {});
  process.exit(code ?? 0);
});
