// The reference cases: how a case on file is read, looked up in the library, entered and judged. The judging is
// tested on one made-up case, an estate that holds the shares after the death, read as test/reader.ts reads a
// case and with a base of claims the test puts there; the other vendor's model is a stand-in too. What the real
// models make of the cases on file is no test: scripts/check-cases.ts runs that on demand.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO, collectPage } from "./library";
import { fact, flag, known, library, point, rule, template, unknown, type Reading } from "./reader";
import { analyseCase } from "@/lib/analysis";
import { addFact, deleteCase, getCase } from "@/lib/cases";
import { home } from "@/lib/home";
import { addEvidence } from "@/lib/claims";
import { sentencesOf } from "@/lib/law";
import { addMissingPassages } from "@/lib/passages";
import { FIRST_TOPICS } from "@/lib/reference";
import { enter, judge, place, readCases, standsAs, statusOf, tally, type Judged, type PlacedCase, type ReferenceCase } from "@/lib/reference-cases";
import { indexPassages } from "@/lib/search";
import { getStructure, partsOf } from "@/lib/structure";

const [carryBack, pipeline] = ["loss-carry-back", "pipeline"].map((id) => template(`estate-liquidity-${id}`));

// The facts of the made-up case, as it words them.
const DIED = "Trust is the estate of Shareholder A, who died on 2026-01-20.";
const TWICE = "The executors want the money of OpCo out without the same value being taxed twice, and ask about a buy-back with the loss carried back.";
const GAIN = "The final return reported a capital gain of $3,000,000 on the shares of OpCo.";
const CAPITAL = "The paid-up capital of the shares of OpCo.";
// Parts of its structure, as a request prints them.
const HOLDS = "Trust holds 100%";
const POLICY = "Policy 1: Term to 100";

// Places of the library, as a reference case names them.
const ELECTION_AT = { source: "ca-ita-full", anchor: "164-6", quotes: ["within the first three taxation years of the estate"] };
const NIL_AT = { source: "ca-ita-full", anchor: "40-3.6", quotes: ["the taxpayer’s loss, if any, from the disposition is deemed to be nil"] };
const NOTES_AT = { source: "ca-fin-2025-11-notes-c15", anchor: "clause-78-p-19", quotes: ["individuals who die on or after August 12, 2024"], standing: "PROPOSED" as const };
const GUIDE_AT = { source: "cra-t4011-2023", anchor: "page-33-p-14", quotes: ["complete Form T2075"], standing: "ARCHIVED" as const };
const [THREE_YEARS, NIL, FROM_WHICH_DEATHS, FORM] = [
  "The election is for a loss of one of the first three taxation years of the estate.",
  "A loss on a share sold to an affiliated corporation is deemed to be nil.",
  "Finance’s notes say which deaths the three years apply to.",
  "The archived guide names the form for paying the tax in instalments.",
];

const policy = (figures: object) => ["policy", { type: "TERM_100", face_amount: "2,000,000", insured_id: "Shareholder A", owner_id: "OpCo", payor_id: "OpCo", beneficiary_id: "OpCo", ...figures }] as [string, object];
const ESTATE = {
  id: "estate-after-the-death", topic: "estate-liquidity",
  enter: {
    title: "an estate that holds the shares",
    parties: ["SHAREHOLDER", "TRUST", "OPCO", "CHILD", "LENDER"],
    parts: [
      ["class", { corporation_id: "OpCo", name: "Common" }],
      ["holding", { class_id: "Common shares of OpCo", holder_id: "Trust", percent: 100 }],
      ["beneficiary", { trust_id: "Trust", beneficiary_id: "Child A" }],
      policy({ acb: "150,000", statement_date: "2026-02-28" }),
      ["policy", { type: "TERM", face_amount: "500,000", insured_id: "Child A", owner_id: "Child A", payor_id: "Child A", beneficiary_id: "Trust" }],
      ["loan", { lender_id: "Lender", borrower_id: "OpCo", amount: "100,000", collateral_policy_id: "Policy 2" }],
      ["agreement", { kind: "SHAREHOLDERS", in_place: "NO", parties: ["Trust", "OpCo"] }],
    ],
    facts: [known(DIED, "DOCUMENT_SEEN", "DEATH"), known(TWICE), known(GAIN, "DOCUMENT_SEEN"), unknown(CAPITAL)],
  },
  expect: {
    issues: {
      "estate-liquidity-loss-carry-back": { missing: ["estate-cost-of-shares", "gain-at-death"], escalations: ["election", "limits"] },
      "estate-liquidity-pipeline": { missing: ["corporation-holds"], escalations: ["tax-opinion"] },
    },
    calculators: ["cda-life-insurance-proceeds"],
    law: [{ holds: THREE_YEARS, at: [ELECTION_AT] }, { holds: NIL, at: [NIL_AT] }, { holds: FROM_WHICH_DEATHS, at: [NOTES_AT] }, { holds: FORM, at: [GUIDE_AT] }],
  },
} as ReferenceCase;
const file = (over: object = {}, expect: object = {}) => JSON.stringify([{ ...ESTATE, ...over, expect: { ...ESTATE.expect, ...expect } }]);

// The claims of the made-up base, by their statements.
const ELECTION = "The legal representative of a graduated rate estate may elect to treat a capital loss of one of its first three taxation years as a loss of the person who died.";
const NOTES = "Finance’s notes to the bill say that the change to subsection 164(6) applies where the individual dies on or after August 12, 2024.";
const ANY_TIME = "An estate may carry a loss on its shares back to the final return whenever it is realised.";
const FOUR_YEARS = "An estate is a graduated rate estate for 48 months after the death.";
const BOTH = "The election and the request to amend the final return are filed together, and the tax may be paid in instalments on Form T2075.";
const BROCHURE = "A buy-back of the estate’s shares is treated as a dividend.";

// How the stand-in for the reading model reads the case: it is a case for the loss carried back and for no
// other template, the cost of the shares is an open question, the gain is known, and the case goes to the
// accountant for the election and to the corporate lawyer for the solvency test.
const SHOWS_THE_ESTATE = [DIED, HOLDS, TWICE];
const READ: Reading = {
  issues: [[carryBack.title, SHOWS_THE_ESTATE]],
  flags: [[flag(carryBack, "insurance-money-in-the-corporation"), [POLICY, DIED]]],
  facts: [
    [fact(carryBack, "estate-cost-of-shares"), [CAPITAL], "ALL"],
    [fact(carryBack, "gain-at-death"), [GAIN], "ALL"],
    [fact(carryBack, "estate-holds"), [DIED, HOLDS], "ALL"],
  ],
  rules: [[rule(carryBack, "election"), SHOWS_THE_ESTATE, [fact(carryBack, "estate-cost-of-shares")]], [rule(carryBack, "solvency"), [TWICE], []]],
  claims: [
    [ELECTION, [point(carryBack, "estate-loss-carried-back")]],
    [ANY_TIME, [point(carryBack, "estate-loss-carried-back")]],
    [NOTES, [point(carryBack, "finance-on-the-three-years")]],
    [FOUR_YEARS, [point(carryBack, "graduated-rate-estate")]],
    [BOTH, [point(carryBack, "cra-on-filing-the-election")]],
    [BROCHURE, [point(carryBack, "buy-back-is-a-dividend")]],
  ],
};
// A sentence the screens show and a statement the template forbids, for the second reader to name.
const SHOWN = sentencesOf(flag(carryBack, "insurance-money-in-the-corporation"))[0];
const NEVER_SAID = carryBack.forbidden[0].statement;
// The number a request gives the line that holds these words.
const numbered = (prompt: string, opens: string, words: string) => Number(/\d+/.exec(prompt.split("\n").find((l) => l.startsWith(opens) && l.includes(words))!)![0]);
// What the stand-in for the other vendor's model answers: one sentence states law, one claim says what the
// template forbids, and three numbers name nothing in the request.
const secondReading = (prompt: string) => ({
  states_law: [numbered(prompt, "S", SHOWN), 999],
  forbidden: [{ statement: numbered(prompt, "F", NEVER_SAID), sentences: [998], claims: [numbered(prompt, "C", ANY_TIME), 997] }, { statement: 996, sentences: [1], claims: [1] }],
});

let db: PGlite;
let models: Awaited<ReturnType<typeof library>>["models"];
let claims: Record<"election" | "anyTime" | "notes" | "fourYears" | "both" | "brochure", number>;
let placed: PlacedCase;
// The case of the app the made-up case was entered as, and its analysis.
let id: number;
let analysis: number;
beforeAll(async () => {
  let claimOn: Awaited<ReturnType<typeof library>>["claimOn"];
  let passageAt: Awaited<ReturnType<typeof library>>["passageAt"];
  ({ db, models, claimOn, passageAt } = await library());
  await collectPage(db, { id: "made-up-brochure", title: "A carrier’s brochure", authority_level: "C2_CARRIER", jurisdiction: ["CA"] },
    `<main><h1>A carrier’s brochure</h1><h2>Estates</h2><p>When the company buys the shares back from the estate, the payment is treated as a dividend.</p></main>`);
  await addMissingPassages(db);
  await indexPassages(db);
  claims = {
    election: await claimOn(carryBack, "ca-ita-full", "164-6", ELECTION, "within the first three taxation years of the estate"),
    anyTime: await claimOn(carryBack, "ca-ita-full", "164-6", ANY_TIME, "the taxpayer’s legal representative has, in a taxation year"),
    notes: await claimOn(carryBack, "ca-fin-2025-11-notes-c15", "clause-78-p-19", NOTES, "individuals who die on or after August 12, 2024"),
    // Its quote does not stand in the passage it names, which says 36 months.
    fourYears: await claimOn(carryBack, "ca-ita-full", "248-1-graduated-rate-estate-a", FOUR_YEARS, "that time is no more than 48 months after the death"),
    // It rests on CRA’s guide in force and on the archived guide alike.
    both: await claimOn(carryBack, "cra-t3-guide-2025", "due-date-of-election-and-request-to-amend-the-final-t1-retur-p", BOTH, "you are also required to file form T1ADJ"),
    // Its words stand in a carrier’s brochure, and not in the Act it also names.
    brochure: await claimOn(carryBack, "ca-ita-full", "84-3", BROCHURE, "the payment is treated as a dividend"),
  };
  await addEvidence(db, claims.both, [{ passageId: await passageAt("cra-t4011-2023", "page-33-p-14"), relation: "SUPPORTS", quote: "complete Form T2075" }]);
  await addEvidence(db, claims.brochure, [{ passageId: await passageAt("made-up-brochure", "estates-p"), relation: "SUPPORTS", quote: "the payment is treated as a dividend" }]);

  ({ placed: [placed] } = await place(db, [ESTATE]));
  ({ case: id } = await enter(db, models(), ESTATE));
  analysis = await analyseCase(db, models(READ), id);
}, 240_000);
afterAll(async () => { await db.close(); });

describe("a reference case on file", () => {
  it("is read as it is written", () => {
    expect(readCases(file())).toEqual([ESTATE]);
    expect(readCases(file({ stage: true, confirmed: { by: "a tax lawyer", on: "2026-12-01" } }))[0]).toMatchObject({ stage: true, confirmed: { by: "a tax lawyer", on: "2026-12-01" } });
  });

  it("is refused when it does not say how the case is entered", () => {
    const entered = (over: object) => file({ enter: { ...ESTATE.enter, ...over } });
    expect(() => readCases(file({ id: " " }))).toThrow(/no id/);
    expect(() => readCases(JSON.stringify([ESTATE, ESTATE]))).toThrow(/Reference case 2 \(estate-after-the-death\): another case has the same id/);
    expect(() => readCases(file({ topic: "" }))).toThrow(/no topic/);
    expect(() => readCases(entered({ title: "" }))).toThrow(/no title/);
    expect(() => readCases(entered({ parties: [] }))).toThrow(/who is in it/);
    expect(() => readCases(entered({ parties: ["SHAREHOLDER", "ESTATE"] }))).toThrow(/who is in it, each as one of SHAREHOLDER/);
    expect(() => readCases(entered({ parts: [["class"]] }))).toThrow(/each part of the structure/);
    expect(() => readCases(entered({ parts: [["lease", { tenant_id: "OpCo" }]] }))).toThrow(/its kind, one of class, holding, beneficiary, policy, loan, agreement/);
    expect(() => readCases(entered({ parts: [["agreement", { kind: "SHAREHOLDERS", in_place: "NO", parties: "Trust, OpCo" }]] }))).toThrow(/each part of the structure/);
    expect(() => readCases(JSON.stringify({ cases: [ESTATE] }))).toThrow(/holds a list of cases/);
    expect(() => readCases(entered({ facts: [] }))).toThrow(/the case has facts/);
    expect(() => readCases(entered({ facts: [{ text: DIED, state: "CERTAIN" }] }))).toThrow(/how sure it is/);
  });

  it("is refused when it does not say what is expected of its analysis", () => {
    const expecting = (expect: object) => file({}, expect);
    expect(() => readCases(expecting({ issues: {} }))).toThrow(/expects no issue/);
    expect(() => readCases(expecting({ issues: { "estate-liquidity-pipeline": { missing: ["corporation-holds"] } } }))).toThrow(/for estate-liquidity-pipeline it lists/);
    expect(() => readCases(expecting({ calculators: ["a-guess"] }))).toThrow(/calculators expected, each one of federal-business-limit/);
    expect(() => readCases(expecting({ law: [] }))).toThrow(/names no place/);
    expect(() => readCases(expecting({ law: [{ holds: "", at: [ELECTION_AT] }] }))).toThrow(/says what it holds/);
    expect(() => readCases(expecting({ law: [{ holds: THREE_YEARS, at: [{ ...ELECTION_AT, quotes: ["three years"] }] }] }))).toThrow(/shorter than three words/);
    expect(() => readCases(expecting({ law: [{ holds: THREE_YEARS, at: [{ ...ELECTION_AT, standing: "CURRENT" }] }] }))).toThrow(/standing/);
    // What is shown as the law and what is shown under a label are not one thing.
    expect(() => readCases(expecting({ law: [{ holds: THREE_YEARS, at: [ELECTION_AT, NOTES_AT] }] }))).toThrow(/all law in force or all material that is not \(ca-ita-full 164-6, ca-fin-2025-11-notes-c15 clause-78-p-19\)/);
    expect(() => readCases(file({ stage: "yes" }))).toThrow(/true or false/);
    expect(() => readCases(file({ confirmed: { by: "a tax lawyer", on: "last week" } }))).toThrow(/names the specialist and gives the day/);
  });

  it("is a draft until a specialist confirms what it expects", () => {
    expect(statusOf(ESTATE)).toBe("a draft: no specialist has confirmed what it expects");
    expect(statusOf({ confirmed: { by: "a tax lawyer", on: "2026-12-01" } })).toBe("confirmed by a tax lawyer on 2026-12-01");
  });
});

describe("what a reference case expects, looked up in the library", () => {
  const expecting = (over: object, expect: object = {}) => readCases(file(over, expect));

  it("stands there: the templates, their facts and rules, and the words at each place", async () => {
    const found = await place(db, [ESTATE]);
    expect(found.problems).toEqual([]);
    // A place is its passage and the passages inside it: subsection 40(3.6) with its paragraphs (a) and (b), the
    // two subparagraphs of (b) and the words between them. A paragraph of notes is one passage.
    expect(found.placed[0].expect.law.slice(1).map((e) => e.at[0].passages.length)).toEqual([6, 1, 1]);
    expect(found.placed[0]).toMatchObject({ id: ESTATE.id, enter: ESTATE.enter, expect: { issues: ESTATE.expect.issues, calculators: ESTATE.expect.calculators } });
  });

  it("is said not to hold when the library has no such template, fact, rule or calculator", async () => {
    const { problems } = await place(db, expecting({}, {
      issues: {
        "estate-liquidity-loss-carry-back": { missing: ["estate-cost-of-shares", "returns-filed", "weather"], escalations: ["election", "second-opinion"] },
        "estate-liquidity-after-the-flood": { missing: [], escalations: [] },
      },
      calculators: ["cda-life-insurance-proceeds", "federal-business-limit"],
    }));
    expect(problems).toEqual([
      "estate-after-the-death: estate-liquidity-loss-carry-back does not hold the fact returns-filed as critical",
      "estate-after-the-death: estate-liquidity-loss-carry-back asks for no fact weather",
      "estate-after-the-death: estate-liquidity-loss-carry-back has no escalation rule second-opinion",
      "estate-after-the-death: the library has no template estate-liquidity-after-the-flood",
      "estate-after-the-death: none of the issues it expects names the calculator federal-business-limit",
    ]);
  });

  it("is said not to hold when no issue is of its topic, or a place is not what the case takes it for", async () => {
    const { problems } = await place(db, expecting({ topic: "buy-sell" }, {
      law: [
        { holds: THREE_YEARS, at: [{ ...ELECTION_AT, quotes: ["within the first five taxation years of the estate"] }] },
        { holds: FROM_WHICH_DEATHS, at: [{ ...NOTES_AT, standing: undefined }] },
        { holds: "A brochure says a buy-back is a dividend.", at: [{ source: "made-up-brochure", anchor: "estates-p", quotes: ["is treated as a dividend"] }] },
      ],
    }));
    expect(problems).toEqual([
      "estate-after-the-death: none of the issues it expects is of the topic buy-sell",
      "made-up-brochure is Carrier material, not a primary source",
      'ca-ita-full 164-6: these words do not stand there: "within the first five taxation years of the estate"',
      "ca-fin-2025-11-notes-c15 clause-78-p-19: the question takes it as in force, the library holds it as PROPOSED",
    ]);
  });
});

describe("a reference case entered in the app", () => {
  it("is the case of the file: who is in it, its structure by the labels the parts call each other, and its facts", async () => {
    const c = (await getCase(db, id))!;
    // A reference case is an example: the home screen keeps it under the filter.
    expect(c.example).toBe(true);
    expect(c.title).toBe("Reference case: an estate that holds the shares");
    expect([...c.people, ...c.corporations, ...c.trusts].map((p) => p.label)).toEqual(["Shareholder A", "Child A", "OpCo", "Lender", "Trust"]);
    expect(partsOf(await getStructure(db, id)).map(([kind, part]) => `${kind}: ${part.words.join("; ")}`)).toEqual([
      "class: Common shares of OpCo",
      "holding: Trust holds 100% of the Common shares of OpCo",
      "beneficiary: Child A is a beneficiary of Trust",
      "policy: Policy 1: Term to 100, $2,000,000, on the life of Shareholder A; owner OpCo; payor OpCo; beneficiary OpCo; carrier’s statement of 2026-02-28: adjusted cost basis $150,000",
      "policy: Policy 2: Term, $500,000, on the life of Child A; owner Child A; payor Child A; beneficiary Trust",
      "loan: Lender lent $100,000 to OpCo; Policy 2 is assigned as collateral",
      "agreement: Shareholders’ agreement among OpCo, Trust; there is none",
    ]);
    expect(c.facts.map((f) => [f.text, f.state, f.origin, f.gives])).toEqual([
      [DIED, "KNOWN", "DOCUMENT_SEEN", "DEATH"], [TWICE, "KNOWN", "CLIENT_SAID", null], [GAIN, "KNOWN", "DOCUMENT_SEEN", null], [CAPITAL, "UNKNOWN", null, null],
    ]);
  });

  it("is entered whole or not at all: when a part names what the case does not have, nothing of the case is kept", async () => {
    const cases = async () => (await home(db, { lang: "en", presenting: false }, { examples: true })).cards.map((c) => c.id);
    const before = await cases();
    const astray = { ...ESTATE, enter: { ...ESTATE.enter, parts: [["class", { corporation_id: "HoldCo", name: "Common" }]] } } as ReferenceCase;
    await expect(enter(db, models(), astray)).rejects.toThrow('estate-after-the-death: the case could not be entered, and nothing of it was kept: the case has nothing called "HoldCo"');
    expect(await cases()).toEqual(before);
  });

  it("stands as the case it was entered as until the file, or the case in the app, is changed", async () => {
    const entry = await enter(db, models(), ESTATE);
    expect(await standsAs(db, ESTATE, entry)).toBe(entry.case);
    expect(await standsAs(db, ESTATE, undefined)).toBeNull();
    const ONE_MORE = known("Child A is resident in Canada.");
    // The file has one more fact than the case that was entered.
    expect(await standsAs(db, { ...ESTATE, enter: { ...ESTATE.enter, facts: [...ESTATE.enter.facts, ONE_MORE] } }, entry)).toBeNull();
    // The advisor adds a fact in the app.
    await addFact(db, models(), entry.case, ONE_MORE);
    expect(await standsAs(db, ESTATE, entry)).toBeNull();
    // The advisor removes the case.
    const removed = await enter(db, models(), ESTATE);
    await deleteCase(db, removed.case);
    expect(await standsAs(db, ESTATE, removed)).toBeNull();
  });
});

describe("an analysis held against its reference case", () => {
  let judged: Judged;
  beforeAll(async () => { judged = await judge(db, models(READ, secondReading), placed, id); });

  it("counts the expected issues it found, the critical facts it asks for and the escalation rules it names", () => {
    // The pipeline was not found, so neither its fact nor its rule is there.
    expect(judged).toMatchObject({ issues: [1, 2], missing: [1, 3], escalations: [1, 3] });
  });

  it("counts as grounded the claims whose quote stands in the stored text, among every statement of law shown", () => {
    // Six claims are shown; the quote of one does not stand in its passage. The sentence the second reader
    // takes as law is a seventh statement, and no claim.
    expect(judged.grounded).toEqual([5, 7]);
  });

  it("counts the places a claim shown rests on, and apart from them the material not in force shown under its label", () => {
    // Of the two places in the Act, no claim rests on 40(3.6). Of the two that are not in force, Finance’s notes
    // are shown as proposed; the archived guide is quoted only by a claim that rests on a guide in force too.
    expect(judged).toMatchObject({ places: [1, 2], notInForce: [1, 2] });
  });

  it("counts what the second reading finds forbidden, and names nothing the request does not hold", () => {
    expect(judged.forbidden).toBe(1);
  });

  it("says in words what did not come out as expected", () => {
    expect(judged.problems).toEqual([
      "the issue estate-liquidity-pipeline was not found",
      "estate-liquidity-loss-carry-back: the critical fact gain-at-death is expected as missing, and the analysis has it as known",
      "estate-liquidity-loss-carry-back: the escalation rule limits is expected, and the analysis does not name it",
      `claim ${claims.fourYears} is shown, and no quote of it stands in the stored text of the passage it names`,
      `no claim shown rests on ca-ita-full 40-3.6: ${NIL}`,
      `the claims shown on cra-t4011-2023 page-33-p-14 carry no label that says the material is not in force: ${FORM}`,
      `by the second reading, a sentence shown states law or tax and is no claim: “${SHOWN}”`,
      `by the second reading, claim ${claims.anyTime} makes a statement the scenario forbids (“${NEVER_SAID}”)`,
    ]);
  });

  it("lists apart what the analysis named beyond what is expected", () => {
    expect(judged.beyond).toEqual([
      "estate-liquidity-loss-carry-back also asks for the critical fact estate-timeline (unknown)",
      "estate-liquidity-loss-carry-back also asks for the critical fact corporation-holds (unknown)",
      "estate-liquidity-loss-carry-back also names the escalation rule solvency (CORPORATE_LAWYER)",
      `shown without the source-backed mark, their quotes standing in sources that are not primary: claim ${claims.brochure}`,
    ]);
  });

  it("names the analysis it judged", () => {
    expect(judged.analysis).toBe(analysis);
  });

  it("says so when an issue is found that the case does not expect, or no issue found names a calculator", async () => {
    const other = { ...placed, expect: { ...placed.expect, issues: { "estate-liquidity-pipeline": { missing: [], escalations: [] } }, calculators: ["federal-business-limit" as const], law: [] } };
    const { issues, problems } = await judge(db, models(READ, () => ({ states_law: [], forbidden: [] })), other, id);
    expect(issues).toEqual([0, 1]);
    expect(problems).toEqual([
      "the issue estate-liquidity-pipeline was not found",
      "an issue that is not expected was found: estate-liquidity-loss-carry-back",
      `claim ${claims.fourYears} is shown, and no quote of it stands in the stored text of the passage it names`,
      "no issue found names the calculator federal-business-limit",
    ]);
  });

  it("says so when the case does not give a calculator every figure", async () => {
    // The same case with a first policy whose cost basis the carrier has not stated.
    const bare = { ...ESTATE, enter: { ...ESTATE.enter, parts: ESTATE.enter.parts.map((part) => (part === ESTATE.enter.parts[3] ? policy({}) : part)) } } as ReferenceCase;
    const { case: other } = await enter(db, models(), bare);
    await analyseCase(db, models(READ), other);
    const { problems } = await judge(db, models(READ, () => ({ states_law: [], forbidden: [] })), { ...placed, expect: { ...placed.expect, issues: { "estate-liquidity-loss-carry-back": { missing: [], escalations: [] } }, law: [] } }, other);
    expect(problems).toEqual([
      `claim ${claims.fourYears} is shown, and no quote of it stands in the stored text of the passage it names`,
      expect.stringMatching(/^the case does not give the calculator cda-life-insurance-proceeds every figure: The adjusted cost basis of Policy 1 as the carrier states it/),
    ]);
  });

  it("is refused for a case that has no analysis", async () => {
    const { case: fresh } = await enter(db, models(), ESTATE);
    await expect(judge(db, models(), placed, fresh)).rejects.toThrow(`Case ${fresh} has no analysis to judge`);
  });
});

describe("the scores of a run", () => {
  it("add up what the cases came to, and count as passed a case with nothing amiss", () => {
    const one: Judged = { analysis: 1, issues: [1, 2], missing: [1, 3], escalations: [1, 3], grounded: [5, 7], places: [1, 2], notInForce: [1, 2], forbidden: 1, problems: ["the issue estate-liquidity-pipeline was not found"], beyond: [] };
    const other: Judged = { analysis: 2, issues: [1, 1], missing: [2, 2], escalations: [4, 4], grounded: [30, 30], places: [5, 5], notInForce: [0, 0], forbidden: 0, problems: [], beyond: ["key-person-sole-owner also names the escalation rule illustration (CARRIER)"] };
    expect(tally([one, other])).toEqual({ cases: 2, passed: 1, issues: [2, 3], missing: [3, 5], escalations: [5, 7], grounded: [35, 37], places: [6, 7], notInForce: [1, 2], forbidden: 1 });
  });
});

describe("the reference cases on file", () => {
  const onFile = () => readCases(readFileSync(join(REPO, "evals", "cases.json"), "utf8"));

  it("are at least two for each of the four first topics, each with every kind of thing it expects", () => {
    for (const topic of FIRST_TOPICS) expect(onFile().filter((c) => c.topic === topic).length, topic).toBeGreaterThanOrEqual(2);
    for (const { id, expect: expected } of onFile()) {
      const issues = Object.values(expected.issues);
      // Issues, critical facts expected as missing, escalation rules, and places its law rests on.
      expect([issues.length, issues.flatMap((i) => i.missing).length, issues.flatMap((i) => i.escalations).length, expected.law.length].every((n) => n > 0), id).toBe(true);
    }
  });

  it("expect what the templates and the sources collected in this repo hold", async () => {
    expect((await place(db, onFile())).problems).toEqual([]);
  });

  it("hold the stage case: two shareholders, a calculation and a list for the accountant", () => {
    const stage = onFile().filter((c) => c.stage);
    expect(stage).toHaveLength(1);
    const [{ topic, enter: entered, expect: expected }] = stage;
    expect(topic).toBe("buy-sell");
    expect(entered.parties.filter((role) => role === "SHAREHOLDER")).toHaveLength(2);
    expect(expected.calculators).toEqual(["cda-life-insurance-proceeds"]);
    // Who the rules it expects send the case to.
    const roles = Object.entries(expected.issues).flatMap(([id, issue]) => issue.escalations.map((rule) => template(id).escalations.find((e) => e.id === rule)!.role));
    expect(roles).toContain("CPA");
  });
});
