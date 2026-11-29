import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { ruleFiles } from "../scripts/load-rules";
import { freshDb } from "./db";
import { REPO, collect, collectPage } from "./library";
import { CALCULATORS, ESTIMATE, asEntered, businessLimit, cdaCredit, federalAndOntario, getRun, listRuns, ontarioSmallBusiness, runBusinessLimit, runCdaCredit, type BusinessLimitEntered, type Calculator, type CdaEntered, type Run } from "@/lib/calculations";
import { deleteClaim, getClaim, removeEvidence } from "@/lib/claims";
import { flagClaim, removeMark } from "@/lib/marks";
import { decimal, hundredths, money } from "@/lib/money";
import { addMissingPassages } from "@/lib/passages";
import { RULES, figuresOf, inEffect, listVersions, loadRules, parseRule, readBy, versionFor, versionsOver, type Held, type RuleId, type RuleStatus, type Version } from "@/lib/rules";
import { indexPassages } from "@/lib/search";

// A made-up Act. Its figures are not those of any real one, so a test that passes on them has read them from
// the rule and not from the code.
const LIMIT_300 = "The limit of a corporation for a taxation year is $300,000.";
const LIMIT_400 = "For taxation years that begin after 2014, the limit of a corporation for a taxation year is $400,000.";
const REDUCED = "The limit is reduced by D/$400,000 × 4(E − $40,000).";
const SINCE = "The reduction applies to taxation years that begin after 2011.";
const PROPOSAL = "The government proposes that the limit become $900,000.";
const LIMIT_450 = "By a later amendment the limit of a corporation for a taxation year that begins after 2014 is $450,000.";
const ACCOUNT = "Where a death occurs after June 30, 2010, the account takes the proceeds of the policy less the cost basis of the interest in it.";
const act = `<main><h1>Made-up Tax Act</h1><h2>Limit</h2><p>${LIMIT_300}</p><p>${LIMIT_400}</p><p>${LIMIT_450}</p><h2>Reduction</h2><p>${REDUCED}</p><p>${SINCE}</p><h2>Proposals</h2><p>${PROPOSAL}</p><h2>Account</h2><p>${ACCOUNT}</p></main>`;
// And a made-up Act of a province, which has a limit and rates of its own and takes one thing from the Act above.
const P_LIMIT = "The provincial limit of a corporation for a taxation year is $350,000, multiplied by the percentage assigned to it in the agreement under the Made-up Tax Act.";
const P_WHO = "A corporation may deduct the provincial deduction if it would have had the federal one with its limit determined without the reduction.";
const P_RATE_6 = "The provincial deduction rate is 6 per cent for the days of a taxation year that are before July 1, 2020.";
const P_RATE_66 = "The provincial deduction rate is 6.6 per cent for the days of a taxation year that are after June 30, 2020.";
const P_BASIC = "The provincial basic rate is 10 per cent.";
// Its headings are those of the Act above on purpose, so that a place of the one has the name of a place of the
// other, and only the source tells them apart.
const provincialAct = `<main><h1>Made-up Provincial Act</h1><h2>Limit</h2><p>${P_LIMIT}</p><p>${P_WHO}</p><h2>Reduction</h2><p>${P_RATE_6}</p><p>${P_RATE_66}</p><p>${P_BASIC}</p></main>`;
const PROVINCE = "made-up-provincial-act";

let place: Record<"limit300" | "limit400" | "limit450" | "reduced" | "since" | "proposal" | "account" | "pLimit" | "pWho" | "pRate6" | "pRate66" | "pBasic", string>;
async function madeUpLibrary(): Promise<PGlite> {
  const db = await freshDb();
  await collectPage(db, { id: "made-up-tax-act", title: "Made-up Tax Act", authority_level: "A1_STATUTE", file: "sources/raw/made-up-tax-act.html" }, act);
  await collectPage(db, { id: PROVINCE, title: "Made-up Provincial Act", authority_level: "A1_STATUTE", file: "sources/raw/made-up-provincial-act.html" }, provincialAct);
  await addMissingPassages(db);
  await indexPassages(db);
  const passages = (await db.query<{ anchor: string; text: string }>(`select anchor, text from passages`)).rows;
  const at = (words: string) => passages.find((p) => p.text.includes(words))!.anchor;
  place = { limit300: at(LIMIT_300), limit400: at(LIMIT_400), limit450: at(LIMIT_450), reduced: at(REDUCED), since: at(SINCE), proposal: at(PROPOSAL), account: at(ACCOUNT), pLimit: at(P_LIMIT), pWho: at(P_WHO), pRate6: at(P_RATE_6), pRate66: at(P_RATE_66), pBasic: at(P_BASIC) };
  return db;
}

const claim = (statement: string, passages: { source?: string; place: string; words: string }[]) =>
  ({ statement, type: "TAX", topics: ["general-tax"], as_of: "2026-11-14", passages: passages.map((p) => ({ source: "made-up-tax-act", ...p })) });
// The two rules as files: the limit has been $300,000 from 2005 and $400,000 from 2015, with a proposal to
// raise it lying over the same years; the reduction has one version, from 2012.
const limitFile = () => ({
  id: "federal-business-limit",
  versions: [
    { id: "from-2005", status: "ENACTED", effective_from: "2005-01-01", effective_to: "2015-01-01", figures: { limit: "300000" }, claim: claim("The limit of a corporation for a taxation year is $300,000.", [{ place: place.limit300, words: "is $300,000" }]) },
    { id: "from-2015", status: "ENACTED", effective_from: "2015-01-01", effective_to: null, figures: { limit: "400000" }, claim: claim("From taxation years that begin after 2014 the limit is $400,000.", [{ place: place.limit400, words: "is $400,000" }]) },
    { id: "proposed-900", status: "PROPOSED", effective_from: "2020-01-01", effective_to: null, figures: { limit: "900000" }, claim: claim("The government proposes a limit of $900,000.", [{ place: place.proposal, words: "become $900,000" }]) },
  ],
});
const reductionFile = () => ({
  id: "federal-passive-income-reduction",
  versions: [
    { id: "from-2012", status: "ENACTED", effective_from: "2012-01-01", effective_to: null, figures: { divisor: "400000", multiplier: "4", threshold: "40000" },
      claim: claim("The limit is reduced by D/$400,000 × 4(E − $40,000), for taxation years that begin after 2011.", [{ place: place.reduced, words: "D/$400,000 × 4(E − $40,000)" }, { place: place.since, words: "begin after 2011" }]) },
  ],
});
// The rule of the account as a file: one version, for deaths after June 30, 2010.
const accountFile = () => ({
  id: "federal-cda-life-insurance-proceeds",
  versions: [{ id: "from-2010-07", status: "ENACTED", effective_from: "2010-07-01", effective_to: null, figures: {}, claim: claim("For a death after June 30, 2010 the account takes the proceeds less the cost basis.", [{ place: place.account, words: "the proceeds of the policy less the cost basis" }]) }],
});
// The limit file after the later amendment: the version from 2015 holds $450,000 and quotes the words that say so.
const amendedLimitFile = () => {
  const amended = limitFile();
  amended.versions[1].figures.limit = "450000";
  amended.versions[1].claim = claim("From taxation years that begin after 2014 the limit is $450,000.", [{ place: place.limit450, words: "is $450,000" }]);
  return amended;
};
// The four rules of the province as files: a limit of $350,000 that takes the percentage of the federal
// agreement, a deduction that leaves the federal reduction out, a deduction rate of 6 per cent that becomes
// 6.6 on July 1, 2020, and a basic rate of 10 per cent.
const provinceFiles = () => {
  const always = { status: "ENACTED", effective_from: "2001-01-01", effective_to: null as string | null };
  const quote = (at: string, words: string) => ({ source: PROVINCE, place: at, words });
  return [
    { id: "ontario-business-limit", versions: [{ id: "from-2001", ...always, figures: { limit: "350000" },
      federal: [{ provision: "The agreement", taken: true, how: "The percentage assigned to the corporation.", by: { source: PROVINCE, place: place.pLimit }, at: { source: "made-up-tax-act", place: place.limit400 } }],
      claim: claim("The provincial limit is $350,000, shared by the percentages of the federal agreement.", [quote(place.pLimit, "is $350,000"), { place: place.limit400, words: "the limit of a corporation" }]) }] },
    { id: "ontario-small-business-deduction", versions: [{ id: "from-2001", ...always, figures: {},
      federal: [{ provision: "The reduction", taken: false, how: "The provincial deduction is allowed as if the federal limit had not been reduced.", by: { source: PROVINCE, place: place.pWho }, at: { source: "made-up-tax-act", place: place.reduced } }],
      claim: claim("The provincial deduction is allowed where the federal one would be without the reduction.", [quote(place.pWho, "determined without the reduction"), { place: place.reduced, words: "The limit is reduced" }]) }] },
    { id: "ontario-small-business-deduction-rate", versions: [
      { id: "to-2020-06", ...always, effective_to: "2020-07-01", figures: { rate: "6" }, claim: claim("The provincial deduction rate is 6 per cent before July 1, 2020.", [quote(place.pRate6, "is 6 per cent")]) },
      { id: "from-2020-07", ...always, effective_from: "2020-07-01", figures: { rate: "6.6" }, claim: claim("The provincial deduction rate is 6.6 per cent after June 30, 2020.", [quote(place.pRate66, "is 6.6 per cent")]) },
    ] },
    { id: "ontario-basic-rate", versions: [{ id: "from-2001", ...always, figures: { rate: "10" }, claim: claim("The provincial basic rate is 10 per cent.", [quote(place.pBasic, "is 10 per cent")]) }] },
  ];
};
const files = (...rules: { id: string }[]) => rules.map((raw) => ({ name: `${raw.id}.json`, raw }));

// Versions as the base would hold them, for the arithmetic alone: the real figures of the Act, source-backed.
const held = (rule: Version["rule"], version: string, from: string, to: string | null, figures: Record<string, string>, status: RuleStatus = "ENACTED", unverified = false): Held =>
  ({ rule, version, status, from, to, figures, federal: [], unverified, claim: { id: 1, statement: "A statement.", sourceBacked: !unverified, readByAdvisor: false, confirmedBy: [], flagged: false, needsReverification: false } });
const ACT = [
  held("federal-business-limit", "from-2009", "2009-01-01", null, { limit: "500000" }),
  held("federal-passive-income-reduction", "from-2019", "2019-01-01", null, { divisor: "500000", multiplier: "5", threshold: "50000" }),
];
// Ontario's rules as the Taxation Act, 2007 has them: the limit of s. 31(5), the rates of s. 31(4)(d), (e) and
// (f), and the basic rate of s. 29(2)(c).
const ONTARIO = [
  held("ontario-business-limit", "from-2010-05", "2010-05-18", null, { limit: "500000" }),
  held("ontario-small-business-deduction", "from-2018-06", "2018-06-21", null, {}),
  held("ontario-small-business-deduction-rate", "from-2018", "2018-01-01", "2020-01-01", { rate: "8" }),
  held("ontario-small-business-deduction-rate", "from-2020", "2020-01-01", "2026-07-01", { rate: "8.3" }),
  held("ontario-small-business-deduction-rate", "from-2026-07", "2026-07-01", null, { rate: "9.3" }),
  held("ontario-basic-rate", "from-2011-07", "2011-07-01", null, { rate: "11.5" }),
];
const entered = (over: Partial<BusinessLimitEntered> = {}): BusinessLimitEntered => ({ yearEnd: "2025-12-31", ownIncome: "0", associatedIncome: "", limitBefore: "", ...over });
// A saved run of the business limit, for the tests that read what only such a run has.
async function limitRun(db: PGlite, id: number) {
  const run = await getRun(db, id);
  if (run?.calculator !== "federal-business-limit") throw new Error(`Run ${id} is no run of the business limit`);
  return run;
}
// The rule of the capital dividend account as the Income Tax Act has it, s. 89(1), paragraph (d) of the
// definition: for deaths after March 21, 2016.
const CDA = [held("federal-cda-life-insurance-proceeds", "from-2016-03-22", "2016-03-22", null, {})];
const cdaEntered = (over: Partial<CdaEntered> = {}): CdaEntered => ({ death: "2026-01-15", proceeds: "1,000,000", costBasis: "150,000", statementDate: "2026-02-10", ...over });

// A stream of numbers that is the same on every run: a property is tried on many inputs, and a failure can be
// run again as it was.
function numbers(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { below: (n: number) => Math.floor(next() * n), cents: (dollars: number) => decimal(BigInt(Math.floor(next() * dollars * 100))) };
}
const day = (n: number) => new Date(Date.UTC(1990, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);

describe("money is counted in cents and in whole numbers", () => {
  it("an amount is read as it is typed, with or without the dollar sign, the commas and the cents", () => {
    expect(hundredths("80,000")).toBe(8_000_000n);
    expect(hundredths("$80,000.50")).toBe(8_000_050n);
    expect(hundredths(" 80000.5 ")).toBe(8_000_050n);
    expect(hundredths("0")).toBe(0n);
    expect(hundredths("4.5")).toBe(450n);
  });

  it("what is not an amount is not read as one: a negative, a third decimal place, a misplaced comma, words, nothing", () => {
    for (const typed of ["-1", "1.234", "1,00", "80,0000", "eighty", "", "1e5", "1.", ".5", "1234567890123"]) expect(hundredths(typed), typed).toBeNull();
  });

  it("an amount is written out with its cents and shown with its commas", () => {
    expect(decimal(8_000_050n)).toBe("80000.50");
    expect(decimal(5n)).toBe("0.05");
    expect(money("80000.50")).toBe("$80,000.50");
    expect(money("500000.00")).toBe("$500,000");
    expect(money("1234567.00")).toBe("$1,234,567");
    expect(money("999.00")).toBe("$999");
    expect(money("500000")).toBe("$500,000");
    expect(money("4.5")).toBe("$4.50");
  });

  it("a sum no binary fraction holds is kept to the cent", () => {
    // 0.1 + 0.2 is 0.30000000000000004 in floating point.
    expect(businessLimit(entered({ ownIncome: "50000.10", associatedIncome: "0.20" }), ACT).result).toMatchObject({ income: "50000.30", excess: "0.30", reduction: "1.50", limit: "499998.50" });
  });
});

describe("a rule file is read", () => {
  beforeAll(async () => void (await madeUpLibrary()));

  it("a rule comes back as its versions, each with its figures, its years, its status and the claim it rests on", () => {
    const versions = parseRule(limitFile());
    expect(versions.map((v) => [v.rule, v.version, v.status, v.from, v.to, v.figures])).toEqual([
      ["federal-business-limit", "from-2005", "ENACTED", "2005-01-01", "2015-01-01", { limit: "300000" }],
      ["federal-business-limit", "from-2015", "ENACTED", "2015-01-01", null, { limit: "400000" }],
      ["federal-business-limit", "proposed-900", "PROPOSED", "2020-01-01", null, { limit: "900000" }],
    ]);
    expect(versions[0].claim).toEqual({ statement: "The limit of a corporation for a taxation year is $300,000.", type: "TAX", topics: ["general-tax"], asOf: "2026-11-14", passages: [{ source: "made-up-tax-act", place: place.limit300, words: "is $300,000" }] });
  });

  it("every problem of a file is named at once", () => {
    const bad = { id: "federal-business-limit", extra: 1, versions: [{ id: "Bad Id", status: "CURRENT", effective_from: "2019-02-30", effective_to: "soon", figures: { limit: 500000, rate: "9" }, claim: { statement: " ", type: "FACT", topics: [], as_of: "today", passages: [{ source: "made-up-tax-act" }] } }] };
    const said = (() => { try { parseRule(bad); return ""; } catch (e) { return (e as Error).message; } })();
    for (const words of ['"extra" is not a part of the form', "id is required: lowercase words joined by hyphens", 'status "CURRENT" is not allowed', "effective_from is required", "effective_to is required", '"rate" is not a part of the form',
      "figures.limit is required: a number written out as text", "claim: statement is required", 'claim: type "FACT" is not allowed', "claim: topics must be a non-empty list", "claim: as_of is required", "claim: passage 1: place is required", "claim: passage 1: words is required"]) expect(said).toContain(words);
  });

  it("a rule no calculator knows is refused with the rules there are, and so is what is not a rule at all", () => {
    expect(() => parseRule({ ...limitFile(), id: "ontario-surtax" })).toThrow(/id "ontario-surtax" is not allowed; use one of federal-business-limit, federal-passive-income-reduction, ontario-business-limit/);
    expect(() => parseRule({ versions: limitFile().versions })).toThrow(/id is required: one of federal-business-limit/);
    expect(() => parseRule({ id: "federal-business-limit", versions: [] })).toThrow(/versions is required/);
    expect(() => parseRule([limitFile()])).toThrow(/a rule is an object with id and versions/);
    expect(() => parseRule({ id: "federal-business-limit", versions: ["from-2005"] })).toThrow(/version 1: must be an object/);
  });

  it("a figure is a number written out as text, and a rule has each of its figures and no other", () => {
    const withFigures = (figures: unknown) => ({ id: "federal-passive-income-reduction", versions: [{ ...reductionFile().versions[0], figures }] });
    expect(() => parseRule(withFigures({ divisor: "400000", multiplier: "4" }))).toThrow(/figures.threshold is required/);
    expect(() => parseRule(withFigures({ divisor: "400,000", multiplier: "4", threshold: "40000" }))).toThrow(/figures.divisor is required/);
    expect(() => parseRule(withFigures({ divisor: "400000", multiplier: "-4", threshold: "40000" }))).toThrow(/figures.multiplier is required/);
    expect(() => parseRule(withFigures({ divisor: "400000", multiplier: "4.125", threshold: "40000" }))).toThrow(/figures.multiplier is required/);
    expect(() => parseRule(withFigures("400000"))).toThrow(/figures is required: divisor, multiplier, threshold/);
    const half = withFigures({ divisor: "400000", multiplier: "4.5", threshold: "40000" });
    half.versions[0].claim = claim("The reduction.", [{ place: place.reduced, words: "D/$400,000 × 4.5(E − $40,000)" }]);
    expect(parseRule(half)[0].figures.multiplier).toBe("4.5");
  });

  it("a version ends after it begins", () => {
    const ending = (to: string) => ({ id: "federal-passive-income-reduction", versions: [{ ...reductionFile().versions[0], effective_to: to }] });
    expect(() => parseRule(ending("2012-01-01"))).toThrow(/effective_to must be after effective_from/);
    expect(() => parseRule(ending("2011-06-30"))).toThrow(/effective_to must be after effective_from/);
    expect(parseRule(ending("2012-01-02"))[0].to).toBe("2012-01-02");
  });

  it("two enacted versions of a rule that share a day are refused, and so are days between two that none covers", () => {
    const [first, second, proposed] = limitFile().versions;
    const withYears = (...versions: object[]) => ({ id: "federal-business-limit", versions });
    expect(() => parseRule(withYears({ ...first, effective_to: "2015-01-02" }, second))).toThrow(/versions "from-2005" and "from-2015" are both enacted for a taxation year that begins on 2015-01-01/);
    expect(() => parseRule(withYears({ ...first, effective_to: null }, second))).toThrow(/are both enacted/);
    expect(() => parseRule(withYears({ ...first, effective_to: "2014-12-31" }, second))).toThrow(/no enacted version covers the taxation years that begin from 2014-12-31 up to 2015-01-01/);
    // Written in another order, they are read by their years.
    expect(() => parseRule(withYears(second, { ...first, effective_to: "2016-01-01" }))).toThrow(/are both enacted/);
    // A version that is not enacted lies over any days.
    expect(parseRule(withYears(first, second, proposed, { ...proposed, id: "abandoned", status: "ABANDONED", effective_from: "2001-01-01" }))).toHaveLength(4);
    expect(() => parseRule(withYears(first, second, second))).toThrow(/versions has "from-2015" twice/);
  });

  it("a figure comes from the words the claim quotes: a version whose figure stands in none of them, as the law prints it, is refused", () => {
    const limit = (written: string, ...words: string[]) => ({ id: "federal-business-limit", versions: [{ ...limitFile().versions[1], figures: { limit: written }, claim: claim("The limit.", words.map((w) => ({ place: place.limit400, words: w }))) }] });
    expect(() => parseRule(limit("900000", "is $400,000"))).toThrow('version "from-2015": claim: none of the words it quotes holds figures.limit as the law prints it, $900,000');
    // Written another way, or as a part of a longer number, it is not the figure.
    for (const words of ["is 400000", "is $400,000,000", "is $1,400,000", "is $400,000.50", "is $40,000"]) expect(() => parseRule(limit("400000", words)), words).toThrow(/none of the words it quotes holds figures.limit/);
    for (const words of ["is $400,000.", "$400,000", "($400,000)", "D/$400,000 × 4"]) expect(parseRule(limit("400000", words)), words).toHaveLength(1);
    // One quote is enough, whichever it is.
    expect(parseRule(limit("400000", "begin after 2014", "is $400,000"))).toHaveLength(1);
    // A claim that quotes nothing yet is let through: its version reads as unverified.
    expect(parseRule(limit("900000"))).toHaveLength(1);

    const reduction = (figures: Record<string, string>, words: string) => ({ id: "federal-passive-income-reduction", versions: [{ ...reductionFile().versions[0], figures, claim: claim("The reduction.", [{ place: place.reduced, words }]) }] });
    const said = (() => { try { parseRule(reduction({ divisor: "400000", multiplier: "5", threshold: "30000" }, "D/$400,000 × 4(E − $40,000)")); return ""; } catch (e) { return (e as Error).message; } })();
    expect(said).toContain("holds figures.multiplier as the law prints it, 5");
    expect(said).toContain("holds figures.threshold as the law prints it, $30,000");
    expect(said).not.toContain("figures.divisor");
    // A number that is a part of an amount or of a longer number is not the multiplier.
    for (const words of ["D/$400,000 × (E − $40,000)", "D/$400,000 × 44(E − $40,000)", "D/$400,000 × 4.5(E − $40,000)", "D/$400,000 × 0.4(E − $40,000)"]) {
      expect(() => parseRule(reduction({ divisor: "400000", multiplier: "4", threshold: "40000" }, words)), words).toThrow(/holds figures.multiplier/);
    }
    expect(parseRule(reduction({ divisor: "400000", multiplier: "4.5", threshold: "40000" }, "D/$400,000 × 4.5(E − $40,000)"))).toHaveLength(1);
  });
});

describe("a rule file of a province says what it takes from the federal Act", () => {
  beforeAll(async () => void (await madeUpLibrary()));
  const withFederal = (federal: unknown) => ({ id: "ontario-business-limit", versions: [{ ...provinceFiles()[0].versions[0], federal }] });
  const said = (federal: unknown) => { try { parseRule(withFederal(federal)); return ""; } catch (e) { return (e as Error).message; } };

  it("a version comes back with what it takes and what it leaves out, each with the place in its own Act and the place in the federal one", () => {
    const [limit, deduction] = provinceFiles().map((file) => parseRule(file));
    expect(limit[0].federal).toEqual([{ provision: "The agreement", taken: true, how: "The percentage assigned to the corporation.", by: { source: PROVINCE, place: place.pLimit }, at: { source: "made-up-tax-act", place: place.limit400 } }]);
    expect(deduction[0]).toMatchObject({ figures: {}, federal: [{ provision: "The reduction", taken: false, by: { source: PROVINCE, place: place.pWho }, at: { source: "made-up-tax-act", place: place.reduced } }] });
    // A version that names none has none, and a rule may have no figure at all.
    expect(parseRule(limitFile())[0].federal).toEqual([]);
    expect(parseRule(withFederal([]))[0].federal).toEqual([]);
  });

  it("every problem of it is named at once: a missing part, a part the form does not have, what is not a list", () => {
    expect(said("the agreement")).toContain('version "from-2001": federal must be a list');
    const bad = said([{ provision: " ", taken: "yes", by: { source: PROVINCE }, at: { source: "made-up-tax-act", place: place.limit400 }, extra: 1 }, "the reduction"]);
    for (const words of ['federal 1: "extra" is not a part of the form', "federal 1: provision is required", "federal 1: how is required", "federal 1: taken is required: true when the version takes the amount, false when it leaves it out",
      "federal 1: by is required: a source and a place in it", "federal 2: provision is required", "federal 2: at is required: a source and a place in it"]) expect(bad).toContain(words);
    expect(bad).not.toContain("federal 1: at");
  });

  it("a place the claim of the version does not quote is refused: the place of another passage, the same place of another source, a source that is not quoted", () => {
    const amount = (by: object, at: object) => [{ provision: "The agreement", taken: true, how: "The percentage.", by, at }];
    const [own, federal] = [{ source: PROVINCE, place: place.pLimit }, { source: "made-up-tax-act", place: place.limit400 }];
    expect(said(amount(own, federal))).toBe("");
    expect(said(amount({ source: PROVINCE, place: place.pBasic }, federal))).toContain(`version "from-2001": federal 1: by: the claim quotes nothing at ${place.pBasic} of ${PROVINCE}`);
    expect(said(amount(own, { source: "made-up-tax-act", place: place.proposal }))).toContain(`federal 1: at: the claim quotes nothing at ${place.proposal} of made-up-tax-act`);
    expect(said(amount({ source: "made-up-tax-act", place: place.pLimit }, federal))).toContain(`federal 1: by: the claim quotes nothing at ${place.pLimit} of made-up-tax-act`);
    expect(said(amount(own, { source: "an-act-not-saved", place: place.limit400 }))).toContain("federal 1: at: the claim quotes nothing at");
    // A claim that quotes nothing bears none of it out.
    const bare = withFederal(amount(own, federal));
    bare.versions[0].claim.passages = [];
    expect(() => parseRule(bare)).toThrow(/federal 1: by: the claim quotes nothing at .*federal 1: at: the claim quotes nothing at/);
  });
});

describe("the loader files the claim of each version in the base and stores the versions", () => {
  let db: PGlite;
  beforeEach(async () => void (db = await madeUpLibrary()));
  const refusal = async (...rules: { id: string }[]) => { try { await loadRules(db, files(...rules)); return ""; } catch (e) { return (e as Error).message; } };

  it("the versions are stored, each resting on a claim of the base that quotes the Act and is source-backed", async () => {
    expect(await loadRules(db, files(limitFile(), reductionFile()))).toEqual({
      read: 4, unchanged: 0, changed: [], removed: [],
      created: ["federal-business-limit from-2005", "federal-business-limit from-2015", "federal-business-limit proposed-900", "federal-passive-income-reduction from-2012"],
    });
    const versions = await listVersions(db);
    expect(versions.map((v) => [v.rule, v.version, v.status, v.from, v.to, v.figures, v.unverified])).toEqual([
      ["federal-business-limit", "from-2005", "ENACTED", "2005-01-01", "2015-01-01", { limit: "300000" }, false],
      ["federal-business-limit", "from-2015", "ENACTED", "2015-01-01", null, { limit: "400000" }, false],
      ["federal-business-limit", "proposed-900", "PROPOSED", "2020-01-01", null, { limit: "900000" }, false],
      ["federal-passive-income-reduction", "from-2012", "ENACTED", "2012-01-01", null, { divisor: "400000", multiplier: "4", threshold: "40000" }, false],
    ]);
    const reduction = await getClaim(db, versions[3].claim!.id);
    expect(reduction).toMatchObject({ statement: "The limit is reduced by D/$400,000 × 4(E − $40,000), for taxation years that begin after 2011.", type: "TAX", topics: ["general-tax"], asOf: "2026-11-14", sourceBacked: true, readByAdvisor: false });
    expect(reduction!.evidence.map((e) => [e.sourceId, e.relation, e.quote, e.found])).toEqual([
      ["made-up-tax-act", "SUPPORTS", "D/$400,000 × 4(E − $40,000)", true],
      ["made-up-tax-act", "SUPPORTS", "begin after 2011", true],
    ]);
  });

  it("words that are not at the place named refuse the file, with nothing loaded and no claim filed", async () => {
    const wrong = reductionFile();
    wrong.versions[0].claim.passages[0].words = "D/$400,000 × 4(E − $40,000) in every year";
    expect(await refusal(limitFile(), wrong)).toBe(`rules/federal-passive-income-reduction.json refused: version "from-2012": the words "D/$400,000 × 4(E − $40,000) in every year" are not at ${place.reduced} of made-up-tax-act`);
    expect(await listVersions(db)).toEqual([]);
    expect((await db.query(`select 1 from claims`)).rows).toEqual([]);
  });

  it("a source the library does not have, and a place the source does not have, refuse the file; every refused file is named", async () => {
    const [nowhere, noPlace] = [limitFile(), reductionFile()];
    nowhere.versions[0].claim.passages[0].source = "an-act-not-saved";
    noPlace.versions[0].claim.passages[1].place = "no-such-place";
    const said = await refusal(nowhere, noPlace);
    expect(said).toContain('rules/federal-business-limit.json refused: version "from-2005": there is no source "an-act-not-saved" in the library');
    expect(said).toContain('rules/federal-passive-income-reduction.json refused: version "from-2012": made-up-tax-act has no place "no-such-place"');
    expect(await listVersions(db)).toEqual([]);
  });

  it("a file is named after its rule", async () => {
    await expect(loadRules(db, [{ name: "limit.json", raw: limitFile() }])).rejects.toThrow('rules/limit.json refused: the file of rule "federal-business-limit" is named federal-business-limit.json');
  });

  it("loading the same files again changes nothing and files no second claim", async () => {
    await loadRules(db, files(limitFile(), reductionFile()));
    const claims = (await db.query<{ n: number }>(`select count(*)::int as n from claims`)).rows[0].n;
    expect(await loadRules(db, files(limitFile(), reductionFile()))).toEqual({ read: 4, created: [], changed: [], unchanged: 4, removed: [] });
    expect((await db.query<{ n: number }>(`select count(*)::int as n from claims`)).rows[0].n).toBe(claims);
    expect((await db.query<{ n: number }>(`select count(*)::int as n from claim_evidence`)).rows[0].n).toBe(5);
  });

  it("a changed file changes its version and no other; a version its file no longer has is removed", async () => {
    await loadRules(db, files(limitFile(), reductionFile()));
    const changed = amendedLimitFile();
    changed.versions.pop();
    expect(await loadRules(db, files(changed, reductionFile()))).toEqual({ read: 3, created: [], changed: ["federal-business-limit from-2015"], unchanged: 2, removed: ["federal-business-limit proposed-900"] });
    expect((await listVersions(db)).map((v) => [v.version, v.figures])).toEqual([["from-2005", { limit: "300000" }], ["from-2015", { limit: "450000" }], ["from-2012", { divisor: "400000", multiplier: "4", threshold: "40000" }]]);
  });

  it("the versions of a rule can change places in one load: the year one ends and the next begins moves for both", async () => {
    await loadRules(db, files(limitFile()));
    const moved = limitFile();
    moved.versions[0].effective_to = "2016-01-01";
    moved.versions[1].effective_from = "2016-01-01";
    expect((await loadRules(db, files(moved))).changed).toEqual(["federal-business-limit from-2005", "federal-business-limit from-2015"]);
    expect((await listVersions(db)).map((v) => [v.from, v.to])).toEqual([["2005-01-01", "2016-01-01"], ["2016-01-01", null], ["2020-01-01", null]]);
  });

  it("a claim of the base that already says the words is the one the version rests on, with the quotes of the file attached", async () => {
    await loadRules(db, files(reductionFile()));
    const first = (await listVersions(db))[0].claim!.id;
    const more = reductionFile();
    more.versions[0].claim.statement = "the limit is reduced by D/$400,000 × 4(E − $40,000),  for taxation years that begin after 2011";
    more.versions[0].claim.passages.push({ source: "made-up-tax-act", place: place.limit400, words: "begin after 2014" });
    await loadRules(db, files(more));
    expect((await listVersions(db))[0].claim!.id).toBe(first);
    expect((await getClaim(db, first))!.evidence.map((e) => e.quote)).toEqual(["D/$400,000 × 4(E − $40,000)", "begin after 2011", "begin after 2014"]);
  });

  it("the table itself refuses two enacted versions of a rule that share a day, whatever wrote them; one that is not enacted may lie over them", async () => {
    await loadRules(db, files(limitFile()));
    const add = (version: string, status: string, from: string, to: string | null) =>
      db.query(`insert into rule_versions (rule, version, status, effective_from, effective_to, figures) values ('federal-business-limit', $1, $2, $3, $4, '{"limit":"1"}')`, [version, status, from, to]);
    await expect(add("overlap", "ENACTED", "2014-12-31", "2015-06-01")).rejects.toThrow(/one_enacted_version_for_a_day/);
    await expect(add("inside", "ENACTED", "2030-01-01", "2031-01-01")).rejects.toThrow(/one_enacted_version_for_a_day/);
    await expect(add("before", "ENACTED", "2000-01-01", "2005-01-02")).rejects.toThrow(/one_enacted_version_for_a_day/);
    await add("earlier", "ENACTED", "2000-01-01", "2005-01-01");
    for (const status of ["PROPOSED", "REPEALED", "ABANDONED"]) await add(status.toLowerCase(), status, "2014-12-31", null);
    await expect(add("backwards", "PROPOSED", "2015-01-01", "2014-01-01")).rejects.toThrow(/check constraint/);
    await expect(add("unknown", "CURRENT", "1990-01-01", "1991-01-01")).rejects.toThrow(/check constraint/);
  });

  it("a version whose claim quotes nothing is unverified, and so is one whose claim lost its quote or is gone", async () => {
    const bare = limitFile();
    bare.versions[0].claim.passages = [];
    await loadRules(db, files(bare, reductionFile()));
    const versions = await listVersions(db);
    expect(versions.map((v) => [v.version, v.unverified, v.claim?.sourceBacked])).toEqual([["from-2005", true, false], ["from-2015", false, true], ["proposed-900", false, true], ["from-2012", false, true]]);

    const second = await getClaim(db, versions[1].claim!.id);
    await removeEvidence(db, second!.id, second!.evidence[0].id);
    await deleteClaim(db, versions[3].claim!.id);
    expect((await listVersions(db)).map((v) => [v.version, v.unverified, v.claim === null])).toEqual([["from-2005", true, false], ["from-2015", true, false], ["proposed-900", false, false], ["from-2012", true, true]]);
  });

  it("what a version takes from the federal Act is stored with it, and each place comes back as the library holds it", async () => {
    expect((await loadRules(db, files(...provinceFiles()))).created).toEqual([
      "ontario-business-limit from-2001", "ontario-small-business-deduction from-2001", "ontario-small-business-deduction-rate to-2020-06", "ontario-small-business-deduction-rate from-2020-07", "ontario-basic-rate from-2001",
    ]);
    const versions = await listVersions(db);
    expect(versions.map((v) => [v.rule, v.version, v.from, v.to, v.figures, v.federal.length, v.unverified])).toEqual([
      ["ontario-basic-rate", "from-2001", "2001-01-01", null, { rate: "10" }, 0, false],
      ["ontario-business-limit", "from-2001", "2001-01-01", null, { limit: "350000" }, 1, false],
      ["ontario-small-business-deduction", "from-2001", "2001-01-01", null, {}, 1, false],
      ["ontario-small-business-deduction-rate", "to-2020-06", "2001-01-01", "2020-07-01", { rate: "6" }, 0, false],
      ["ontario-small-business-deduction-rate", "from-2020-07", "2020-07-01", null, { rate: "6.6" }, 0, false],
    ]);
    expect(versions[1].federal).toEqual([{
      provision: "The agreement", taken: true, how: "The percentage assigned to the corporation.",
      by: { source: PROVINCE, place: place.pLimit, title: "Made-up Provincial Act", unit: PROVINCE, where: "", isPdf: false },
      at: { source: "made-up-tax-act", place: place.limit400, title: "Made-up Tax Act", unit: "made-up-tax-act", where: "", isPdf: false },
    }]);
    expect(versions[2].federal[0]).toMatchObject({ taken: false, by: { place: place.pWho, unit: PROVINCE }, at: { place: place.reduced, unit: "reduction" } });
    // The claim of the version quotes both Acts, and is source-backed.
    expect((await getClaim(db, versions[1].claim!.id))!.evidence.map((e) => [e.sourceId, e.quote, e.found])).toEqual([[PROVINCE, "is $350,000", true], ["made-up-tax-act", "the limit of a corporation", true]]);

    // Loaded again, nothing has changed; a change in what is taken changes that version and no other.
    expect(await loadRules(db, files(...provinceFiles()))).toEqual({ read: 5, created: [], changed: [], unchanged: 5, removed: [] });
    const other = provinceFiles();
    (other[1].versions[0] as { federal: { how: string }[] }).federal[0].how = "The provincial deduction does not look at the federal reduction.";
    expect(await loadRules(db, files(...other))).toMatchObject({ changed: ["ontario-small-business-deduction from-2001"], unchanged: 4 });
    expect((await listVersions(db))[2].federal[0].how).toBe("The provincial deduction does not look at the federal reduction.");
  });

  it("two places with one name in two sources are told apart by their source", async () => {
    expect([place.pLimit, place.pWho]).toEqual([place.limit300, place.limit400]);
    await loadRules(db, files(...provinceFiles()));
    const [, limit, deduction] = await listVersions(db);
    expect([limit.federal[0].by, limit.federal[0].at].map((pin) => [pin.place, pin.title])).toEqual([[place.pLimit, "Made-up Provincial Act"], [place.limit400, "Made-up Tax Act"]]);
    expect([deduction.federal[0].by, deduction.federal[0].at].map((pin) => [pin.place, pin.title])).toEqual([[place.pWho, "Made-up Provincial Act"], [place.reduced, "Made-up Tax Act"]]);
  });

  it("a place a version points to that the library no longer has comes back with no page to open, and the version stays", async () => {
    await loadRules(db, files(...provinceFiles()));
    await db.query(`update rule_versions set federal = jsonb_set(federal, '{0,at,place}', '"no-such-place"') where rule = 'ontario-business-limit'`);
    expect((await listVersions(db))[1].federal[0]).toMatchObject({ by: { unit: PROVINCE }, at: { place: "no-such-place", title: "Made-up Tax Act", unit: null } });
  });

  it("a version whose claim the advisor has flagged for review is unverified while the flag stands, though its quotes are found", async () => {
    await loadRules(db, files(limitFile(), reductionFile(), ...provinceFiles()));
    const reduction = (await listVersions(db))[3].claim!;
    await flagClaim(db, reduction.id, "advisor@example.test", "The passage gives another multiplier.");
    expect((await listVersions(db)).slice(0, 4).map((v) => [v.version, v.unverified, v.claim!.sourceBacked, v.claim!.flagged])).toEqual([
      ["from-2005", false, true, false], ["from-2015", false, true, false], ["proposed-900", false, true, false], ["from-2012", true, true, true],
    ]);
    expect(await getRun(db, await runBusinessLimit(db, entered({ ownIncome: "100,000" })))).toMatchObject({ unverified: true, versions: [{ unverified: false }, { unverified: true }], ontario: { unverified: false } });
    await removeMark(db, reduction.id, "FLAGGED", "advisor@example.test");
    expect((await listVersions(db))[3].unverified).toBe(false);
  });
});

describe("for any day exactly one version of a rule is in effect", () => {
  const LIMITS = [
    held("federal-business-limit", "first", "2005-01-01", "2015-01-01", { limit: "300000" }),
    held("federal-business-limit", "second", "2015-01-01", null, { limit: "400000" }),
  ];

  it("a taxation year falls under the version whose years take in its first day; the day a version ends belongs to the next", () => {
    const at = (begins: string) => versionFor(LIMITS, "federal-business-limit", begins).version;
    expect(at("2005-01-01")).toBe("first");
    expect(at("2014-12-31")).toBe("first");
    expect(at("2015-01-01")).toBe("second");
    expect(at("2099-06-30")).toBe("second");
  });

  it("a proposed, a repealed or an abandoned version is never the one in effect, whatever its days", () => {
    for (const status of ["PROPOSED", "REPEALED", "ABANDONED"] as const) {
      const other = held("federal-business-limit", "other", "2000-01-01", null, { limit: "900000" }, status);
      expect(inEffect([other], "federal-business-limit", "2020-01-01")).toEqual([]);
      expect(versionFor([other, ...LIMITS], "federal-business-limit", "2020-01-01").version).toBe("second");
      expect(() => versionFor([other], "federal-business-limit", "2020-01-01")).toThrow("The base has no enacted version of the rule “Federal business limit” for a taxation year that begins on January 1, 2020");
    }
  });

  it("a year before the first version is refused, with the year the first one starts from; two versions for one year are refused and none is picked", () => {
    expect(() => versionFor(LIMITS, "federal-business-limit", "2004-12-31")).toThrow("The base has no enacted version of the rule “Federal business limit” for a taxation year that begins on December 31, 2004; the earliest one on record starts with years that begin on January 1, 2005");
    expect(() => versionFor(LIMITS, "federal-passive-income-reduction", "2020-01-01")).toThrow("The base has no enacted version of the rule “Federal reduction of the business limit for passive income”");
    const twice = [...LIMITS, held("federal-business-limit", "third", "2020-01-01", null, { limit: "1" })];
    expect(() => versionFor(twice, "federal-business-limit", "2021-01-01")).toThrow("Two versions of the rule “Federal business limit” are enacted for a taxation year that begins on January 1, 2021: second and third");
  });

  it("a rule read by the day of a death has the version whose days hold that day, and says so when it has none", () => {
    const DEATHS = [
      held("federal-cda-life-insurance-proceeds", "earlier", "2001-01-01", "2010-07-01", {}),
      held("federal-cda-life-insurance-proceeds", "later", "2010-07-01", null, {}),
    ];
    const at = (death: string) => versionFor(DEATHS, "federal-cda-life-insurance-proceeds", death).version;
    expect([at("2001-01-01"), at("2010-06-30"), at("2010-07-01"), at("2031-02-28")]).toEqual(["earlier", "earlier", "later", "later"]);
    expect(() => at("2000-12-31")).toThrow("The base has no enacted version of the rule “Capital dividend account: proceeds of life insurance” for a death on December 31, 2000; the earliest one on record starts with deaths on January 1, 2001");
    expect(() => versionFor([...DEATHS, held("federal-cda-life-insurance-proceeds", "third", "2020-01-01", null, {})], "federal-cda-life-insurance-proceeds", "2021-01-01"))
      .toThrow("Two versions of the rule “Capital dividend account: proceeds of life insurance” are enacted for a death on January 1, 2021: later and third");
  });

  // The property, over made-up histories of a rule: enacted versions one after another from a first day on, the
  // last without an end, and versions that are not enacted lying anywhere over them.
  it("property: over 300 made-up histories and 40 days each, a day from the first on has exactly one version, the enacted one whose years hold it, and a day before has none", () => {
    const random = numbers(30);
    for (let history = 0; history < 300; history++) {
      const starts = [random.below(8000)];
      for (let n = random.below(5); n > 0; n--) starts.push(starts[starts.length - 1] + 1 + random.below(3000));
      const versions: Held[] = starts.map((from, i) => held("federal-business-limit", `v${i}`, day(from), i + 1 < starts.length ? day(starts[i + 1]) : null, { limit: String(100 + i) }));
      for (const status of ["PROPOSED", "REPEALED", "ABANDONED"] as const) {
        const from = random.below(20000);
        if (random.below(2)) versions.push(held("federal-business-limit", status.toLowerCase(), day(from), random.below(2) ? day(from + 1 + random.below(9000)) : null, { limit: "999" }, status));
      }
      // A file that holds this history is accepted: the loader asks for the same thing the property states.
      versions.sort(() => random.below(3) - 1);
      for (let tried = 0; tried < 40; tried++) {
        // Half of the days are the edges themselves: the day a version starts, and the day before.
        const n = random.below(2) ? random.below(22000) : starts[random.below(starts.length)] - random.below(2);
        const found = inEffect(versions, "federal-business-limit", day(n));
        if (n < starts[0]) expect(found, `${day(n)} in history ${history}`).toEqual([]);
        else {
          const holds = starts.filter((from) => from <= n).length - 1;
          expect(found.map((v) => v.version), `${day(n)} in history ${history}`).toEqual([`v${holds}`]);
          expect(versionFor(versions, "federal-business-limit", day(n)).figures.limit).toBe(String(100 + holds));
        }
      }
    }
  });
});

describe("the federal business limit and passive income", () => {
  const limitFor = (over: Partial<BusinessLimitEntered>, versions = ACT) => businessLimit(entered(over), versions).result;

  // The Income Tax Act, s. 125(5.1)(b): D/$500,000 × 5(E − $50,000), and the limit is the amount, if any, by
  // which D exceeds it. Each line is worked out by hand from those words.
  it.each([
    // Nothing above $50,000: nothing is lost.
    ["0", "", "", { income: "0.00", excess: "0.00", formula: "0.00", reduction: "0.00", limit: "500000.00" }],
    ["50,000", "", "", { excess: "0.00", reduction: "0.00", limit: "500000.00" }],
    // 500,000/500,000 × 5 × (75,000 − 50,000) = 125,000.
    ["75,000", "", "", { limitBefore: "500000.00", income: "75000.00", excess: "25000.00", formula: "125000.00", reduction: "125000.00", limit: "375000.00" }],
    // 1 × 5 × 50,000 = 250,000.
    ["100,000", "", "", { excess: "50000.00", reduction: "250000.00", limit: "250000.00" }],
    // 1 × 5 × 100,000 = 500,000: the whole limit.
    ["150,000", "", "", { formula: "500000.00", reduction: "500000.00", limit: "0.00" }],
    // 1 × 5 × 150,000 = 750,000, more than there is: the limit is nil, and never below it.
    ["200,000", "", "", { formula: "750000.00", reduction: "500000.00", limit: "0.00" }],
    // The income of the associated corporations counts with the corporation's own: 60,000 + 40,000.
    ["60,000", "40,000", "", { income: "100000.00", reduction: "250000.00", limit: "250000.00" }],
    // Half of the limit: 250,000/500,000 × 5 × 50,000 = 125,000.
    ["100,000", "", "250,000", { limitBefore: "250000.00", formula: "125000.00", reduction: "125000.00", limit: "125000.00" }],
    // 250,000/500,000 × 5 × 100,000 = 250,000: a smaller limit runs out at the same income.
    ["150,000", "", "250,000", { formula: "250000.00", limit: "0.00" }],
    // No limit to begin with: nothing to lose.
    ["100,000", "", "0", { limitBefore: "0.00", formula: "0.00", reduction: "0.00", limit: "0.00" }],
    // 5 × 0.01 = 0.05.
    ["50,000.01", "", "", { excess: "0.01", reduction: "0.05", limit: "499999.95" }],
    // 333,333.33/500,000 × 5 × 10,000.01 = 33,333.3663…, to the cent 33,333.37.
    ["60,000.01", "", "333,333.33", { formula: "33333.37", limit: "299999.96" }],
    // 0.01/500,000 × 5 × 0.01 is a millionth of a cent: nothing.
    ["50,000.01", "", "0.01", { formula: "0.00", limit: "0.01" }],
    // 0.03/500,000 × 5 × 50,000 = 0.015: half a cent goes up.
    ["100,000", "", "0.03", { formula: "0.02", limit: "0.01" }],
  ])("income %s and %s of associated corporations, limit before %s", (ownIncome, associatedIncome, limitBefore, result) => {
    expect(limitFor({ ownIncome, associatedIncome, limitBefore })).toMatchObject(result);
  });

  // Canada Revenue Agency, "Small business deduction rules", question 4, as saved in the library
  // (cra-sbd-passive-income-rules-2018): the two examples it works through.
  it("CRA’s own examples come out as CRA has them: $75,000 leaves $375,000, and $55,000 more in an associated corporation leaves $100,000", () => {
    expect(limitFor({ yearEnd: "2020-12-31", ownIncome: "75,000" })).toMatchObject({ reduction: "125000.00", limit: "375000.00" });
    expect(limitFor({ yearEnd: "2020-12-31", ownIncome: "75,000", associatedIncome: "55,000" })).toMatchObject({ reduction: "400000.00", limit: "100000.00" });
  });

  it("the taxation year entered decides the versions: its first day, a year back from the day after its last", () => {
    const history = [
      held("federal-business-limit", "from-2009", "2009-01-01", "2024-07-01", { limit: "500000" }),
      held("federal-business-limit", "from-mid-2024", "2024-07-01", null, { limit: "600000" }),
      held("federal-passive-income-reduction", "from-2019", "2019-01-01", "2025-01-01", { divisor: "500000", multiplier: "5", threshold: "50000" }),
      held("federal-passive-income-reduction", "from-2025", "2025-01-01", null, { divisor: "600000", multiplier: "3", threshold: "100000" }),
      held("federal-business-limit", "proposed", "2009-01-01", null, { limit: "1000000" }, "PROPOSED"),
    ];
    const run = (yearEnd: string) => businessLimit(entered({ yearEnd, ownIncome: "150,000" }), history);
    // Begins 2023-07-01: both first versions. 1 × 5 × 100,000 takes all of 500,000.
    expect(run("2024-06-30")).toMatchObject({ yearBegins: "2023-07-01", countedYear: 2023, versions: [{ version: "from-2009" }, { version: "from-2019" }], result: { limitBefore: "500000.00", limit: "0.00" } });
    // Begins 2024-07-01: the new limit with the old reduction. 600,000/500,000 × 5 × 100,000 = 600,000.
    expect(run("2025-06-30")).toMatchObject({ yearBegins: "2024-07-01", countedYear: 2024, versions: [{ version: "from-mid-2024" }, { version: "from-2019" }], result: { limitBefore: "600000.00", formula: "600000.00", limit: "0.00" } });
    // Begins 2025-01-01: both new versions. 600,000/600,000 × 3 × 50,000 = 150,000.
    expect(run("2025-12-31")).toMatchObject({ yearBegins: "2025-01-01", countedYear: 2024, versions: [{ version: "from-mid-2024" }, { version: "from-2025" }], result: { excess: "50000.00", formula: "150000.00", limit: "450000.00" } });
    // The last day of February: the year begins on the first of March, in a leap year too.
    expect(run("2024-02-29").yearBegins).toBe("2023-03-01");
    expect(run("2025-02-28").yearBegins).toBe("2024-03-01");
    expect(run("2024-02-28").yearBegins).toBe("2023-03-01");
  });

  it("a year the base has no rule for is refused, and the rule is named", () => {
    // Begins 2018-07-01: there is a limit, and no version of the reduction yet.
    expect(() => limitFor({ yearEnd: "2019-06-30", ownIncome: "100,000" })).toThrow("The base has no enacted version of the rule “Federal reduction of the business limit for passive income” for a taxation year that begins on July 1, 2018; the earliest one on record starts with years that begin on January 1, 2019");
    expect(() => limitFor({ yearEnd: "2008-12-31" })).toThrow("The base has no enacted version of the rule “Federal business limit” for a taxation year that begins on January 1, 2008");
    expect(limitFor({ yearEnd: "2019-12-31", ownIncome: "100,000" }).limit).toBe("250000.00");
  });

  it("what is not a day or not an amount is refused, every field at once; a share above the whole limit is refused with the limit", () => {
    expect(() => limitFor({ yearEnd: "2025-02-30", ownIncome: "-5", associatedIncome: "a lot", limitBefore: "1.005" })).toThrow(
      "The last day of the taxation year must be a day such as 2025-12-31. The investment income of the corporation must be an amount in dollars that is not below zero, such as 80,000. " +
      "The investment income of the associated corporations must be an amount in dollars that is not below zero, such as 80,000. The business limit before the reduction must be an amount in dollars that is not below zero, such as 80,000");
    expect(() => limitFor({ ownIncome: "" })).toThrow("The investment income of the corporation must be an amount");
    expect(() => limitFor({ limitBefore: "500,000.01" })).toThrow("The business limit before the reduction cannot be above $500,000, the business limit of a taxation year that begins on January 1, 2025");
    expect(limitFor({ limitBefore: "500,000" }).limitBefore).toBe("500000.00");
  });

  it("a version with a figure that is no number, or a divisor of zero, stops the calculation", () => {
    const broken = (figures: Record<string, string>) => [ACT[0], held("federal-passive-income-reduction", "from-2019", "2019-01-01", null, figures)];
    expect(() => limitFor({}, broken({ divisor: "500000", multiplier: "five", threshold: "50000" }))).toThrow("Version from-2019 of the rule “Federal reduction of the business limit for passive income” has no figure “multiplier”");
    expect(() => limitFor({}, broken({ divisor: "500000", multiplier: "5" }))).toThrow("has no figure “threshold”");
    expect(() => limitFor({}, broken({ divisor: "0", multiplier: "5", threshold: "50000" }))).toThrow("divides by zero");
  });

  it("the run shows what was entered, what was assumed and the versions it used, and says it is an educational estimate", () => {
    const run = businessLimit(entered({ yearEnd: "2026-06-30", ownIncome: "$80,000.5", associatedIncome: " 20 000 ", limitBefore: "" }), ACT);
    expect(run).toMatchObject({ calculator: "federal-business-limit", label: "Educational estimate, not tax advice.", inputs: { yearEnd: "2026-06-30", ownIncome: "80000.50", associatedIncome: "20000.00", limitBefore: null }, yearBegins: "2025-07-01", countedYear: 2025, unverified: false });
    expect(run.label).toBe(ESTIMATE);
    expect(run.assumptions).toEqual([
      "The taxation year is a full year, from July 1, 2025 to June 30, 2026. A shorter year is not worked out here.",
      "The corporation is a Canadian-controlled private corporation throughout the year.",
      "Before this reduction the corporation has the whole business limit of $500,000: none of it is assigned to an associated corporation.",
      "The income entered is adjusted aggregate investment income for the taxation years that ended in 2025: the corporation’s own, and that of every corporation associated with it at any time in the year. How that income is made up is not worked out here.",
      "Only the reduction for passive income is worked out. The reduction for taxable capital is taken as nil.",
      "Amounts are rounded to the cent.",
    ]);
    expect(run.versions).toEqual([
      { rule: "federal-business-limit", version: "from-2009", status: "ENACTED", from: "2009-01-01", to: null, figures: { limit: "500000" }, claimId: 1, statement: "A statement.", unverified: false },
      { rule: "federal-passive-income-reduction", version: "from-2019", status: "ENACTED", from: "2019-01-01", to: null, figures: { divisor: "500000", multiplier: "5", threshold: "50000" }, claimId: 1, statement: "A statement.", unverified: false },
    ]);
    expect(businessLimit(entered({ limitBefore: "250,000" }), ACT).assumptions[2]).toBe("Before this reduction the business limit of the corporation is $250,000, as entered: its share of the $500,000 among the associated corporations.");
  });

  it("a run that used a version whose claim is not source-backed says so, and says which", () => {
    const unbacked = [ACT[0], held("federal-passive-income-reduction", "from-2019", "2019-01-01", null, { divisor: "500000", multiplier: "5", threshold: "50000" }, "ENACTED", true)];
    const run = businessLimit(entered({ ownIncome: "100,000" }), unbacked);
    expect(run.unverified).toBe(true);
    expect(run.versions.map((v) => v.unverified)).toEqual([false, true]);
    expect(run.result.limit).toBe("250000.00");
    const gone = businessLimit(entered(), [{ ...ACT[0], claim: null, unverified: true }, ACT[1]]);
    expect(gone).toMatchObject({ unverified: true, versions: [{ claimId: null, statement: null, unverified: true }, { unverified: false }] });
  });

  // The properties, over made-up versions of both rules as well as made-up inputs.
  it("property: over 2,000 made-up inputs and figures the limit never goes below zero or above what it was, no amount is anything but a number, and the same inputs give the same run", () => {
    const random = numbers(125);
    const AMOUNT = /^\d+\.\d\d$/;
    for (let tried = 0; tried < 2000; tried++) {
      const whole = random.cents(2_000_000);
      const versions = [
        held("federal-business-limit", "made-up", "2000-01-01", null, { limit: whole }),
        held("federal-passive-income-reduction", "made-up", "2000-01-01", null, { divisor: decimal(1n + BigInt(random.below(200_000_000))), multiplier: decimal(BigInt(random.below(2000))), threshold: random.cents(300_000) }),
      ];
      // One input in ten is an edge: nothing, or the whole limit.
      const share = random.below(10) === 0 ? "0" : random.below(10) === 0 ? whole : random.below(3) === 0 ? "" : decimal(BigInt(random.below(Number(hundredths(whole)) + 1)));
      const typed = entered({ yearEnd: day(4500 + random.below(30000)), ownIncome: random.below(10) === 0 ? "0" : random.cents(1_000_000), associatedIncome: random.below(2) ? "" : random.cents(1_000_000), limitBefore: share });
      const said = `${JSON.stringify(typed)} with ${JSON.stringify(versions.map((v) => v.figures))}`;
      const run = businessLimit(typed, versions);
      for (const amount of Object.values(run.result)) expect(amount, said).toMatch(AMOUNT);
      const [before, reduction, limit, formula] = [run.result.limitBefore, run.result.reduction, run.result.limit, run.result.formula].map((amount) => hundredths(amount)!);
      expect(limit >= 0n, said).toBe(true);
      expect(limit <= before, said).toBe(true);
      expect(before - reduction, said).toBe(limit);
      expect(reduction === formula || (reduction === before && formula > before), said).toBe(true);
      // The amount of the formula lies within half a cent of D ÷ divisor × multiplier × (E − threshold), taken
      // as a fraction of whole numbers: what is above the line, and what is below it.
      const [divisor, multiplier] = [hundredths(versions[1].figures.divisor)!, hundredths(versions[1].figures.multiplier)!];
      const [above, below] = [before * multiplier * hundredths(run.result.excess)!, divisor * 100n];
      const off = formula * below - above;
      expect((off < 0n ? -off : off) * 2n <= below, said).toBe(true);
      expect(businessLimit({ ...typed }, structuredClone(versions)), said).toEqual(run);
      // What the form holds to run it again gives the same run.
      expect(businessLimit(asEntered(run), versions), said).toEqual(run);
    }
  });

  it("a run is entered again as it was: a limit of nothing stays nothing, and an empty limit stays the whole limit", () => {
    const again = (over: Partial<BusinessLimitEntered>) => asEntered(businessLimit(entered(over), ACT));
    expect(again({ yearEnd: "2026-06-30", ownIncome: "$80,000.5", associatedIncome: "20000", limitBefore: "250,000" })).toEqual({ yearEnd: "2026-06-30", ownIncome: "80,000.50", associatedIncome: "20,000", limitBefore: "250,000" });
    expect(again({ ownIncome: "0", associatedIncome: "0", limitBefore: "0" })).toEqual({ yearEnd: "2025-12-31", ownIncome: "0", associatedIncome: "", limitBefore: "0" });
    expect(again({ ownIncome: "1" })).toEqual({ yearEnd: "2025-12-31", ownIncome: "1", associatedIncome: "", limitBefore: "" });
  });

  it("property: more investment income never leaves a larger limit, and income at or below the threshold leaves the limit whole", () => {
    const random = numbers(51);
    for (let tried = 0; tried < 1000; tried++) {
      const limitBefore = random.cents(500_000);
      const [less, more] = [random.cents(250_000), random.cents(250_000)].sort((a, b) => Number(hundredths(a)! - hundredths(b)!));
      const [low, high] = [limitFor({ ownIncome: less, limitBefore }), limitFor({ ownIncome: more, limitBefore })];
      expect(hundredths(high.limit)! <= hundredths(low.limit)!, `${less} then ${more} of ${limitBefore}`).toBe(true);
      const under = limitFor({ ownIncome: random.cents(50_000), associatedIncome: "0", limitBefore });
      expect(under.limit, `under the threshold of ${limitBefore}`).toBe(under.limitBefore);
    }
  });
});

describe("a rate is read by the days of the year", () => {
  const RATE = "ontario-small-business-deduction-rate";
  const over = (first: string, last: string, versions = ONTARIO) => versionsOver(versions, RATE, first, last).map((met) => [met.version.version, met.first, met.last, met.days]);

  it("a year inside one version has it for all of its days; a year that a change falls inside has each version for its own days", () => {
    expect(over("2025-01-01", "2025-12-31")).toEqual([["from-2020", "2025-01-01", "2025-12-31", 365]]);
    // 31 + 28 + 31 + 30 + 31 + 30 days before July 1, 2026, and 184 from it.
    expect(over("2026-01-01", "2026-12-31")).toEqual([["from-2020", "2026-01-01", "2026-06-30", 181], ["from-2026-07", "2026-07-01", "2026-12-31", 184]]);
    // The day a version ends belongs to the next: a year that ends the day before has none of the next, and a
    // year that begins on it has none of the one before.
    expect(over("2025-07-01", "2026-06-30")).toEqual([["from-2020", "2025-07-01", "2026-06-30", 365]]);
    expect(over("2026-07-01", "2027-06-30")).toEqual([["from-2026-07", "2026-07-01", "2027-06-30", 365]]);
    // A year with February 29 in it: 184 days of 2019 and 182 of 2020.
    expect(over("2019-07-01", "2020-06-30")).toEqual([["from-2018", "2019-07-01", "2019-12-31", 184], ["from-2020", "2020-01-01", "2020-06-30", 182]]);
    // Three versions over one stretch. The middle one has 2020 and 2024 of 366 days, four years of 365, and 181 days of 2026.
    expect(over("2019-12-31", "2026-07-01")).toEqual([["from-2018", "2019-12-31", "2019-12-31", 1], ["from-2020", "2020-01-01", "2026-06-30", 2373], ["from-2026-07", "2026-07-01", "2026-07-01", 1]]);
    expect(over("2026-06-30", "2026-06-30")).toEqual([["from-2020", "2026-06-30", "2026-06-30", 1]]);
  });

  it("a day no version covers is refused and named, and so is a day two cover; a version that is not enacted covers none", () => {
    expect(() => over("2017-07-01", "2018-06-30")).toThrow("The base has no enacted version of the rule “Ontario small business deduction rate” for July 1, 2017; the earliest one on record starts on January 1, 2018");
    const [first, , third] = ONTARIO.filter((v) => v.rule === RATE);
    expect(() => over("2019-07-01", "2020-06-30", [first, third])).toThrow("The base has no enacted version of the rule “Ontario small business deduction rate” for January 1, 2020");
    const twice = [...ONTARIO, held(RATE, "extra", "2021-01-01", "2022-01-01", { rate: "1" })];
    expect(() => over("2020-07-01", "2021-06-30", twice)).toThrow("Two versions of the rule “Ontario small business deduction rate” are enacted for January 1, 2021: from-2020 and extra");
    for (const status of ["PROPOSED", "REPEALED", "ABANDONED"] as const) {
      expect(over("2026-01-01", "2026-12-31", [...ONTARIO, held(RATE, "other", "2000-01-01", null, { rate: "1" }, status)]).map((met) => met[0])).toEqual(["from-2020", "from-2026-07"]);
    }
  });

  it("a rate is read by days, the rule of a death by the day of the death, and every other rule by taxation years", () => {
    const read = (how: string) => (Object.keys(RULES) as RuleId[]).filter((rule) => readBy(rule) === how);
    expect(read("day")).toEqual(["ontario-small-business-deduction-rate", "ontario-basic-rate"]);
    expect(read("death")).toEqual(["federal-cda-life-insurance-proceeds"]);
    expect(read("year")).toEqual(["federal-business-limit", "federal-passive-income-reduction", "ontario-business-limit", "ontario-small-business-deduction"]);
  });

  it("property: over 300 made-up histories of a rate, the stretches of a year start on its first day, end on its last, follow one another with no day between, and each lies inside its version", () => {
    const random = numbers(314);
    for (let history = 0; history < 300; history++) {
      const starts = [random.below(3000)];
      for (let n = random.below(6); n > 0; n--) starts.push(starts[starts.length - 1] + 1 + random.below(400));
      const versions = starts.map((from, i) => held("ontario-basic-rate", `v${i}`, day(from), i + 1 < starts.length ? day(starts[i + 1]) : null, { rate: String(i) }));
      if (random.below(2)) versions.push(held("ontario-basic-rate", "proposed", day(random.below(5000)), null, { rate: "99" }, "PROPOSED"));
      versions.sort(() => random.below(3) - 1);
      for (let tried = 0; tried < 20; tried++) {
        const first = starts[0] + random.below(4000);
        const last = first + random.below(400);
        const met = versionsOver(versions, "ontario-basic-rate", day(first), day(last));
        const said = `${day(first)} to ${day(last)} in history ${history}`;
        expect([met[0].first, met[met.length - 1].last], said).toEqual([day(first), day(last)]);
        expect(met.reduce((sum, m) => sum + m.days, 0), said).toBe(last - first + 1);
        met.forEach((m, i) => {
          expect(m.days >= 1 && m.first >= m.version.from && (m.version.to === null || m.last < m.version.to), said).toBe(true);
          if (i > 0) expect(m.first, said).toBe(day((Date.parse(met[i - 1].last) - Date.UTC(1990, 0, 1)) / 86_400_000 + 1));
          // The version of a stretch is the one in effect on each of its edges.
          expect([versionFor(versions, "ontario-basic-rate", m.first).version, versionFor(versions, "ontario-basic-rate", m.last).version], said).toEqual([m.version.version, m.version.version]);
        });
        expect(new Set(met.map((m) => m.version.version)).size, said).toBe(met.length);
      }
      expect(() => versionsOver(versions, "ontario-basic-rate", day(starts[0] - 1), day(starts[0] + 5)), `history ${history}`).toThrow(/has no enacted version/);
    }
  });
});

describe("the Ontario small business treatment, worked out by Ontario’s own rules", () => {
  const BOTH = [...ACT, ...ONTARIO];
  const ontario = (over: Partial<BusinessLimitEntered> = {}, versions = BOTH) => federalAndOntario(entered(over), versions).ontario!;

  // The Taxation Act, 2007, s. 31(4): the rate for a year is the sum of each rate multiplied by the ratio of
  // the days of the year it covers to the days of the year. S. 31(2): the deduction is that rate on Ontario
  // small business income, which is no more than the Ontario business limit of s. 31(5), $500,000. S. 29(2):
  // the basic rate is 11.5 per cent. Each line is worked out by hand from those words.
  it.each([
    // All of 2025 at 8.3 per cent. 11.5 − 8.3 = 3.2. 500,000 × 8.3% = 41,500.
    ["2025-12-31", { deductionRate: "8.3", basicRate: "11.5", lowerRate: "3.2", deduction: "41500.00" }, 365, [["from-2020", "8.3", 365]]],
    // 2026: 181 days at 8.3 and 184 at 9.3. (8.3 × 181 + 9.3 × 184) ÷ 365 = 3,213.5 ÷ 365 = 8.80410958…
    // 11.5 − 8.80410958… = 2.69589041… 500,000 × 8.80410958…% = 44,020.5479…
    ["2026-12-31", { deductionRate: "8.8041", basicRate: "11.5", lowerRate: "2.6959", deduction: "44020.55" }, 365, [["from-2020", "8.3", 181], ["from-2026-07", "9.3", 184]]],
    // October 1, 2025 to September 30, 2026: 273 days at 8.3 and 92 at 9.3. 3,121.5 ÷ 365 = 8.55205479…
    // 500,000 × 8.55205479…% = 42,760.2739…
    ["2026-09-30", { deductionRate: "8.5521", lowerRate: "2.9479", deduction: "42760.27" }, 365, [["from-2020", "8.3", 273], ["from-2026-07", "9.3", 92]]],
    // A year that ends on June 30, 2026 has no day at 9.3, and one that begins on July 1, 2026 has every day.
    ["2026-06-30", { deductionRate: "8.3", lowerRate: "3.2", deduction: "41500.00" }, 365, [["from-2020", "8.3", 365]]],
    ["2027-06-30", { deductionRate: "9.3", lowerRate: "2.2", deduction: "46500.00" }, 365, [["from-2026-07", "9.3", 365]]],
    // All of 2019 at 8 per cent. 500,000 × 8% = 40,000.
    ["2019-12-31", { deductionRate: "8", lowerRate: "3.5", deduction: "40000.00" }, 365, [["from-2018", "8", 365]]],
    // July 1, 2019 to June 30, 2020, a year of 366 days: 184 at 8 and 182 at 8.3. 2,982.6 ÷ 366 = 8.14918032…
    // 500,000 × 8.14918032…% = 40,745.9016…
    ["2020-06-30", { deductionRate: "8.1492", lowerRate: "3.3508", deduction: "40745.90" }, 366, [["from-2018", "8", 184], ["from-2020", "8.3", 182]]],
  ])("a taxation year that ends on %s", (yearEnd, result, days, stretches) => {
    const worked = ontario({ yearEnd });
    expect(worked.result).toMatchObject({ share: null, limit: "500000.00", ...result });
    expect(worked.days).toBe(days);
    expect(worked.deductionRates.map((s) => [s.version, s.rate, s.days])).toEqual(stretches);
    expect(worked.basicRates.map((s) => [s.version, s.rate, s.days])).toEqual([["from-2011-07", "11.5", days]]);
  });

  it("the stretches of a year name their days", () => {
    expect(ontario({ yearEnd: "2026-12-31" }).deductionRates).toEqual([
      { version: "from-2020", rate: "8.3", first: "2026-01-01", last: "2026-06-30", days: 181 },
      { version: "from-2026-07", rate: "9.3", first: "2026-07-01", last: "2026-12-31", days: 184 },
    ]);
  });

  it("passive income that takes the whole federal limit takes nothing from Ontario’s: one rule is never applied to both", () => {
    const none = federalAndOntario(entered({ ownIncome: "0" }), BOTH);
    const much = federalAndOntario(entered({ ownIncome: "150,000", associatedIncome: "50,000" }), BOTH);
    expect([none.result.limit, much.result.limit]).toEqual(["500000.00", "0.00"]);
    expect(much.ontario).toEqual(none.ontario);
    expect(much.ontario!.result).toMatchObject({ limit: "500000.00", deduction: "41500.00" });
  });

  // S. 31(5.1)(a): $500,000 multiplied by the percentage assigned to the corporation in the federal agreement.
  it.each([
    // Half of the federal limit is 50 per cent. 500,000 × 50% = 250,000, and 250,000 × 8.3% = 20,750.
    ["250,000", { share: "50", limit: "250000.00", deduction: "20750.00" }],
    ["500,000", { share: "100", limit: "500000.00", deduction: "41500.00" }],
    // 333,333.33 ÷ 500,000 = 66.666666 per cent. 333,333.33 × 8.3% = 27,666.66639.
    ["333,333.33", { share: "66.6667", limit: "333333.33", deduction: "27666.67" }],
    ["0", { share: "0", limit: "0.00", deduction: "0.00" }],
    // 0.01 × 8.3% is less than a tenth of a cent.
    ["0.01", { share: "0", limit: "0.01", deduction: "0.00" }],
    // 0.07 × 8.3% = 0.00581: half a cent and more goes up.
    ["0.07", { limit: "0.07", deduction: "0.01" }],
  ])("a business limit of %s entered as the corporation’s share", (limitBefore, result) => {
    expect(ontario({ limitBefore }).result).toMatchObject(result);
  });

  it("the percentage of the agreement is taken, and not the federal amount: with limits that differ, Ontario’s share is that percentage of its own", () => {
    const differ = [
      held("federal-business-limit", "made-up", "2000-01-01", null, { limit: "400000" }), ACT[1],
      held("ontario-business-limit", "made-up", "2000-01-01", null, { limit: "350000" }), ...ONTARIO.slice(1),
    ];
    // 100,000 of 400,000 is 25 per cent; 350,000 × 25% = 87,500; 87,500 × 8.3% = 7,262.50.
    expect(ontario({ limitBefore: "100,000" }, differ).result).toMatchObject({ share: "25", limit: "87500.00", deduction: "7262.50" });
    expect(ontario({}, differ).result).toMatchObject({ share: null, limit: "350000.00", deduction: "29050.00" });
    // 133,333.33 of 400,000 is 33.3333325 per cent; 350,000 × 133,333.33 ÷ 400,000 = 116,666.66375.
    expect(ontario({ limitBefore: "133,333.33" }, differ).result).toMatchObject({ share: "33.3333", limit: "116666.66" });
  });

  it("the first day of the year picks the Ontario limit, as it picks the federal one", () => {
    const history = [...BOTH.filter((v) => v.rule !== "ontario-business-limit"),
      held("ontario-business-limit", "from-2010-05", "2010-05-18", "2024-07-01", { limit: "500000" }),
      held("ontario-business-limit", "from-mid-2024", "2024-07-01", null, { limit: "600000" }),
      held("ontario-business-limit", "proposed", "2010-05-18", null, { limit: "1000000" }, "PROPOSED"),
    ];
    expect(ontario({ yearEnd: "2025-06-29" }, history)).toMatchObject({ versions: [{ rule: "ontario-business-limit", version: "from-2010-05" }, {}, {}, {}], result: { limit: "500000.00" } });
    expect(ontario({ yearEnd: "2025-06-30" }, history)).toMatchObject({ versions: [{ rule: "ontario-business-limit", version: "from-mid-2024" }, {}, {}, {}], result: { limit: "600000.00" } });
  });

  it("a year Ontario has no rule for is refused whole, and the rule is named; the federal side does not stand in for it", () => {
    const without = (rule: RuleId) => BOTH.filter((v) => v.rule !== rule);
    const late = (rule: RuleId, from: string, figures: Record<string, string>) => [...without(rule), held(rule, "late", from, null, figures)];
    const run = (versions: Held[]) => () => federalAndOntario(entered({ yearEnd: "2020-06-30", ownIncome: "100,000" }), versions);
    expect(run(late("ontario-business-limit", "2021-01-01", { limit: "500000" }))).toThrow("The base has no enacted version of the rule “Ontario business limit” for a taxation year that begins on July 1, 2019; the earliest one on record starts with years that begin on January 1, 2021");
    expect(run(late("ontario-small-business-deduction", "2019-07-02", {}))).toThrow("The base has no enacted version of the rule “Ontario small business deduction” for a taxation year that begins on July 1, 2019");
    // The rate is on record from January 1, 2020 only: the days of 2019 have none.
    expect(run(BOTH.filter((v) => v.version !== "from-2018"))).toThrow("The base has no enacted version of the rule “Ontario small business deduction rate” for July 1, 2019; the earliest one on record starts on January 1, 2020");
    expect(run(late("ontario-basic-rate", "2020-06-30", { rate: "11.5" }))).toThrow("The base has no enacted version of the rule “Ontario basic rate of corporate income tax” for July 1, 2019");
    expect(run(ACT)).toThrow("The base has no enacted version of the rule “Ontario business limit”");
    expect(run(BOTH)).not.toThrow();
  });

  it("a deduction rate above the basic rate, or a rate that is no number, stops the calculation", () => {
    const withBasic = (rate: string) => [...BOTH.filter((v) => v.rule !== "ontario-basic-rate"), held("ontario-basic-rate", "made-up", "2011-07-01", null, { rate })];
    expect(() => ontario({}, withBasic("8.29"))).toThrow("The rule “Ontario small business deduction rate” gives a rate for the year above the one of the rule “Ontario basic rate of corporate income tax”");
    expect(ontario({}, withBasic("8.3")).result.lowerRate).toBe("0");
    expect(() => ontario({}, withBasic("high"))).toThrow("Version made-up of the rule “Ontario basic rate of corporate income tax” has no figure “rate”");
  });

  it("the Ontario side shows what it assumed, the versions it used and what they take from the federal Act, and says when one was unverified", () => {
    const pin = (source: string, at: string, where: string) => ({ source, place: at, title: source, unit: at.split("-")[0], where, isPdf: false });
    const takes = { provision: "Subsection 125(3)", taken: true, how: "The percentage of the agreement.", by: pin("on-taxation-act-2007", "31-5.1", "31(5.1)"), at: pin("ca-ita-full", "125-3", "125(3)") };
    const leaves = { provision: "Subsection 125(5.1)", taken: false, how: "The reduction of the limit.", by: pin("on-taxation-act-2007", "31-1-b", "31(1)(b)"), at: pin("ca-ita-full", "125-5.1", "125(5.1)") };
    const versions = [...ACT, { ...ONTARIO[0], federal: [takes] }, { ...ONTARIO[1], federal: [leaves] }, ...ONTARIO.slice(2)];
    const worked = ontario({ yearEnd: "2026-12-31" }, versions);
    expect(worked.federal).toEqual([takes, leaves]);
    expect(worked.versions.map((v) => [v.rule, v.version, v.figures, v.unverified])).toEqual([
      ["ontario-business-limit", "from-2010-05", { limit: "500000" }, false],
      ["ontario-small-business-deduction", "from-2018-06", {}, false],
      ["ontario-small-business-deduction-rate", "from-2020", { rate: "8.3" }, false],
      ["ontario-small-business-deduction-rate", "from-2026-07", { rate: "9.3" }, false],
      ["ontario-basic-rate", "from-2011-07", { rate: "11.5" }, false],
    ]);
    expect(worked.assumptions).toEqual([
      "The taxation year and the corporation are as the federal side takes them: a full year, and a Canadian-controlled private corporation throughout it.",
      "The corporation has the whole Ontario business limit of $500,000: it is associated with no other Canadian-controlled private corporation.",
      "Ontario’s own reduction of the limit for taxable capital, which the claim behind the limit names, is taken as nil.",
      "The deduction shown is the most it can be. It is that much when the corporation’s income from an active business and its taxable income are each at least the Ontario business limit, and all of its taxable income is earned in Ontario.",
      "A rate that changes inside the taxation year is applied by the days of the year on each side of the change. A rate for the year is shown to four decimal places; amounts are rounded to the cent.",
    ]);
    expect(ontario({ limitBefore: "125,000" }).assumptions[1]).toBe("The business limit entered, $125,000, is the corporation’s share under the agreement the associated corporations file under the federal Act: 25% of the federal limit of $500,000. The Ontario side is worked out on the same percentage of Ontario’s own limit of $500,000.");
    expect(worked.unverified).toBe(false);

    // The rate of the second half of 2026 rests on a claim that is not source-backed: a year that has no day
    // of it is not touched, and a year that has one says so.
    const unbacked = BOTH.map((v) => (v.version === "from-2026-07" ? { ...v, unverified: true } : v));
    expect(ontario({ yearEnd: "2026-06-30" }, unbacked).unverified).toBe(false);
    const run = federalAndOntario(entered({ yearEnd: "2026-12-31" }), unbacked);
    expect(run.unverified).toBe(false);
    expect(run.ontario).toMatchObject({ unverified: true, versions: [{ unverified: false }, { unverified: false }, { unverified: false }, { version: "from-2026-07", unverified: true }, { unverified: false }] });
  });

  // The properties of the federal calculator, on Ontario's side: over made-up versions of all six rules.
  it("property: over 2,000 made-up inputs and figures the Ontario limit never goes below zero or above the whole, no amount or rate is anything but a number, the days of the year are all under a rate, and the same inputs give the same result", () => {
    const random = numbers(31);
    const [AMOUNT, RATE] = [/^\d+\.\d\d$/, /^\d+(\.\d{1,4})?$/];
    for (let tried = 0; tried < 2000; tried++) {
      const [federalWhole, whole] = [decimal(1n + BigInt(random.below(200_000_000))), random.cents(2_000_000)];
      const ends = 4500 + random.below(30000);
      // Up to three changes of the deduction rate, in or near the year; the basic rate is never below any of them.
      const changes = [...new Set([0, ...Array.from({ length: random.below(4) }, () => ends - 500 + random.below(600))])].sort((a, b) => a - b);
      const rates = changes.map(() => BigInt(random.below(2000)));
      const versions = [
        held("federal-business-limit", "made-up", "1990-01-01", null, { limit: federalWhole }),
        held("federal-passive-income-reduction", "made-up", "1990-01-01", null, { divisor: "500000", multiplier: "5", threshold: "50000" }),
        held("ontario-business-limit", "made-up", "1990-01-01", null, { limit: whole }),
        held("ontario-small-business-deduction", "made-up", "1990-01-01", null, {}),
        ...changes.map((from, i) => held("ontario-small-business-deduction-rate", `v${i}`, day(from), i + 1 < changes.length ? day(changes[i + 1]) : null, { rate: decimal(rates[i]) })),
        held("ontario-basic-rate", "made-up", "1990-01-01", null, { rate: decimal(2000n + BigInt(random.below(1000))) }),
      ];
      const share = random.below(10) === 0 ? "0" : random.below(10) === 0 ? federalWhole : random.below(3) === 0 ? "" : decimal(BigInt(random.below(Number(hundredths(federalWhole)) + 1)));
      const typed = entered({ yearEnd: day(ends), ownIncome: random.cents(1_000_000), associatedIncome: random.below(2) ? "" : random.cents(1_000_000), limitBefore: share });
      const said = `${JSON.stringify(typed)} with ${JSON.stringify(versions.map((v) => [v.from, v.figures]))}`;
      const run = federalAndOntario(typed, versions);
      const worked = run.ontario!;
      for (const amount of [worked.result.limit, worked.result.deduction]) expect(amount, said).toMatch(AMOUNT);
      for (const rate of [worked.result.deductionRate, worked.result.basicRate, worked.result.lowerRate, worked.result.share ?? "0"]) expect(rate, said).toMatch(RATE);
      const [limit, deduction, all] = [hundredths(worked.result.limit)!, hundredths(worked.result.deduction)!, hundredths(whole)!];
      expect(limit >= 0n && limit <= all, said).toBe(true);
      // The limit is the whole one, or lies within half a cent of the whole one by the share over the federal limit.
      if (share === "") expect(limit, said).toBe(all);
      else {
        const [above, below] = [all * hundredths(share)!, hundredths(federalWhole)!];
        const off = limit * below - above;
        expect((off < 0n ? -off : off) * 2n <= below, said).toBe(true);
      }
      // Every day of the year is under one rate, and the year is a year.
      expect([365, 366], said).toContain(worked.days);
      for (const stretches of [worked.deductionRates, worked.basicRates]) expect(stretches.reduce((sum, s) => sum + s.days, 0), said).toBe(worked.days);
      // The rate for the year lies between the lowest and the highest rate met, and the deduction between
      // the limit at the one and at the other, half a cent either way.
      const met = worked.deductionRates.map((s) => hundredths(s.rate)!).sort((a, b) => Number(a - b));
      const [lowest, highest] = [met[0], met[met.length - 1]];
      expect(Number(worked.result.deductionRate) >= Number(lowest) / 100 - 0.00005 && Number(worked.result.deductionRate) <= Number(highest) / 100 + 0.00005, said).toBe(true);
      expect(deduction * 20_000n >= limit * lowest * 2n - 10_000n && deduction * 20_000n <= limit * highest * 2n + 10_000n, said).toBe(true);
      expect(deduction <= limit, said).toBe(true);
      expect(federalAndOntario({ ...typed }, structuredClone(versions)), said).toEqual(run);
      // The investment income is no part of Ontario's side, and what the form holds to run it again gives the same run.
      expect(federalAndOntario({ ...typed, ownIncome: random.cents(1_000_000), associatedIncome: "" }, versions).ontario, said).toEqual(worked);
      expect(federalAndOntario(asEntered(run), versions), said).toEqual(run);
    }
  });

  it("the Ontario side is worked out from a federal run’s year and share alone", () => {
    const federal = businessLimit(entered({ yearEnd: "2026-12-31", ownIncome: "150,000", limitBefore: "250,000" }), BOTH);
    expect(ontarioSmallBusiness(federal, BOTH)).toEqual(ontario({ yearEnd: "2026-12-31", limitBefore: "250,000" }));
    expect(federal.ontario).toBeUndefined();
  });
});

describe("the capital dividend account credit from life insurance proceeds", () => {
  const creditFor = (over: Partial<CdaEntered>, versions = CDA) => cdaCredit(cdaEntered(over), versions).result;

  // The Income Tax Act, s. 89(1), “capital dividend account”, paragraph (d): the amount, if any, by which the
  // proceeds received in consequence of the death exceed the adjusted cost basis, immediately before the death,
  // of a policyholder’s interest in the policy. Each line is worked out by hand from those words.
  it.each([
    // 1,000,000 − 150,000 = 850,000.
    ["1,000,000", "150,000", { credit: "850000.00", notCredited: "150000.00" }],
    // No cost basis: all of the proceeds.
    ["1,000,000", "0", { credit: "1000000.00", notCredited: "0.00" }],
    // To the cent: 500,000.75 − 123,456.50 = 376,544.25.
    ["500,000.75", "123,456.5", { credit: "376544.25", notCredited: "123456.50" }],
    // A cent above the cost basis is a cent of credit.
    ["250,000.01", "250,000", { credit: "0.01", notCredited: "250000.00" }],
    // A cost basis equal to the proceeds leaves nothing,
    ["250,000", "250,000", { credit: "0.00", notCredited: "250000.00" }],
    // and one above them leaves nothing too, and not less than nothing: “the amount, if any”.
    ["250,000", "300,000", { credit: "0.00", notCredited: "250000.00" }],
    ["0", "0", { credit: "0.00", notCredited: "0.00" }],
    ["0", "40,000", { credit: "0.00", notCredited: "0.00" }],
  ])("proceeds of %s and a cost basis of %s", (proceeds, costBasis, result) => {
    expect(creditFor({ proceeds, costBasis })).toEqual(result);
  });

  it("without the cost basis, or without the date of the carrier’s statement, nothing is worked out, and the refusal says what to ask the carrier", () => {
    const ask = "Ask the carrier that issued the policy for a dated statement of the adjusted cost basis of the policyholder’s interest in the policy immediately before the death. The app never works a cost basis out";
    expect(() => creditFor({ costBasis: "" })).toThrow(`The adjusted cost basis of the policy is missing. ${ask}`);
    expect(() => creditFor({ statementDate: "  " })).toThrow(`The date of the carrier’s statement is missing. ${ask}`);
    expect(() => creditFor({ costBasis: " ", statementDate: "" })).toThrow(`The adjusted cost basis of the policy and the date of the carrier’s statement are missing. ${ask}`);
    // A cost basis of nothing is a figure a carrier can give. It is not the same as no figure.
    expect(creditFor({ costBasis: "0" }).credit).toBe("1000000.00");
  });

  it("what is not a day or not an amount is refused, every field at once", () => {
    expect(() => creditFor({ death: "2026-02-30", proceeds: "-1", costBasis: "about 150", statementDate: "March" })).toThrow(
      "The date of death must be a day such as 2026-01-15. The proceeds received by the corporation must be an amount in dollars that is not below zero, such as 1,000,000. " +
      "The adjusted cost basis must be an amount in dollars that is not below zero, such as 150,000. The date of the carrier’s statement must be a day such as 2026-02-10");
    expect(() => creditFor({ proceeds: "" })).toThrow("The proceeds received by the corporation must be an amount");
    // What is missing and what is wrong are named together.
    expect(() => creditFor({ death: "soon", costBasis: "" })).toThrow("The date of death must be a day such as 2026-01-15. The adjusted cost basis of the policy is missing. Ask the carrier");
  });

  it("the day of the death picks the version of the rule; a death the base has no rule for is refused, and the rule is named", () => {
    expect(cdaCredit(cdaEntered({ death: "2016-03-22" }), CDA).versions).toMatchObject([{ rule: "federal-cda-life-insurance-proceeds", version: "from-2016-03-22" }]);
    expect(() => creditFor({ death: "2016-03-21" })).toThrow("The base has no enacted version of the rule “Capital dividend account: proceeds of life insurance” for a death on March 21, 2016; the earliest one on record starts with deaths on March 22, 2016");
    expect(() => creditFor({}, ACT)).toThrow("The base has no enacted version of the rule “Capital dividend account: proceeds of life insurance” for a death on January 15, 2026");
    const history = [
      held("federal-cda-life-insurance-proceeds", "to-2030", "2016-03-22", "2030-01-01", {}),
      held("federal-cda-life-insurance-proceeds", "from-2030", "2030-01-01", null, {}),
      held("federal-cda-life-insurance-proceeds", "proposed", "2016-03-22", null, {}, "PROPOSED"),
    ];
    expect(["2029-12-31", "2030-01-01"].map((death) => cdaCredit(cdaEntered({ death }), history).versions[0].version)).toEqual(["to-2030", "from-2030"]);
  });

  it("the run shows what was entered, what was assumed and the version it used, and says it is an educational estimate", () => {
    const run = cdaCredit(cdaEntered({ proceeds: "$1,000,000", costBasis: " 150 000.5 " }), CDA);
    expect(run).toMatchObject({ calculator: "cda-life-insurance-proceeds", label: "Educational estimate, not tax advice.", inputs: { death: "2026-01-15", proceeds: "1000000.00", costBasis: "150000.50", statementDate: "2026-02-10" }, result: { credit: "849999.50", notCredited: "150000.50" }, unverified: false });
    expect(run.label).toBe(ESTIMATE);
    expect(run.assumptions).toEqual([
      "The corporation is a private corporation. It received the proceeds as a beneficiary of the policy, in consequence of the death, in the period its capital dividend account is counted over.",
      "The adjusted cost basis, $150,000.50, is the carrier’s figure from its statement of February 10, 2026. The Act takes the adjusted cost basis of the policyholder’s interest in the policy immediately before the death, whether or not the corporation is the policyholder. The figure is not worked out or checked here.",
      "Only the adjusted cost basis is taken off the proceeds. The other amounts the Act takes off them, named in the claim behind the rule, are taken as nil: the borrowing outstanding on a 10/8 policy, and the two amounts for an interest in the policy that was disposed of in a disposition to which subsection 148(7) applied. The policy is not an LIA policy.",
      "One policy is worked out alone. The Act counts all the policies of the period together: the total of their proceeds less the total of the amounts taken off them.",
      "The result is what this policy adds to the capital dividend account. It is not the balance of the account: the other amounts that go into the account and the capital dividends that have already become payable are not worked out here.",
    ]);
    expect(run.versions).toEqual([{ rule: "federal-cda-life-insurance-proceeds", version: "from-2016-03-22", status: "ENACTED", from: "2016-03-22", to: null, figures: {}, claimId: 1, statement: "A statement.", unverified: false }]);
    expect(run.cautions).toEqual([]);
  });

  it("a statement dated before the death is said to be so next to the result, and its figure is used as it was entered", () => {
    const early = cdaCredit(cdaEntered({ statementDate: "2025-06-30" }), CDA);
    expect(early.result).toEqual({ credit: "850000.00", notCredited: "150000.00" });
    expect(early.cautions).toEqual(["The carrier’s statement is dated June 30, 2025, before the death of January 15, 2026, so the figure is not known to be the one immediately before the death. Ask the carrier for that figure before the result is relied on."]);
    // It stands apart from what the run assumed, which names the statement and nothing more.
    expect(early.assumptions).toHaveLength(5);
    expect(early.assumptions[1]).toContain("is the carrier’s figure from its statement of June 30, 2025.");
    expect(early.assumptions.join(" ")).not.toContain("before the death of");
    // A statement of the day of the death, or of a later day, is not one dated before it.
    for (const statementDate of ["2026-01-15", "2026-01-16"]) expect(cdaCredit(cdaEntered({ statementDate }), CDA).cautions).toEqual([]);
  });

  it("a cost basis above the proceeds adds nothing, and the run says by how much it is above them", () => {
    const run = cdaCredit(cdaEntered({ proceeds: "250,000", costBasis: "300,000.25" }), CDA);
    expect(run.result).toEqual({ credit: "0.00", notCredited: "250000.00" });
    expect(run.cautions).toEqual(["The cost basis is above the proceeds by $50,000.25. In the Act’s total over all the policies of the period that difference comes off what other policies add, which is not worked out here."]);
    expect(cdaCredit(cdaEntered({ proceeds: "250,000", costBasis: "250,000" }), CDA).cautions).toEqual([]);
    // Both at once, the statement first.
    expect(cdaCredit(cdaEntered({ proceeds: "1", costBasis: "2", statementDate: "2020-01-01" }), CDA).cautions.map((caution) => caution.slice(0, 26))).toEqual(["The carrier’s statement is", "The cost basis is above th"]);
  });

  it("a run that used a version whose claim is not source-backed says so", () => {
    const run = cdaCredit(cdaEntered(), [held("federal-cda-life-insurance-proceeds", "from-2016-03-22", "2016-03-22", null, {}, "ENACTED", true)]);
    expect(run).toMatchObject({ unverified: true, versions: [{ unverified: true }], result: { credit: "850000.00" } });
    expect(cdaCredit(cdaEntered(), [{ ...CDA[0], claim: null, unverified: true }])).toMatchObject({ unverified: true, versions: [{ claimId: null, statement: null }] });
  });

  // The bounds the paragraph itself gives: “the amount, if any, by which” the proceeds exceed the cost basis.
  it("property: over 2,000 made-up inputs the credit is never below zero or above the proceeds, what is not credited is the cost basis or all of the proceeds, the cost basis counted is the one entered whatever the days, and the same inputs give the same run", () => {
    const random = numbers(89);
    const AMOUNT = /^\d+\.\d\d$/;
    for (let tried = 0; tried < 2000; tried++) {
      // One input in ten is an edge: nothing, or a cost basis equal to the proceeds.
      const proceeds = random.below(10) === 0 ? "0" : random.cents(5_000_000);
      const costBasis = random.below(10) === 0 ? "0" : random.below(10) === 0 ? proceeds : random.cents(5_000_000);
      // 9577 days after January 1, 1990 is March 22, 2016.
      const typed = cdaEntered({ death: day(9577 + random.below(30000)), proceeds, costBasis, statementDate: day(random.below(45000)) });
      const said = JSON.stringify(typed);
      const run = cdaCredit(typed, CDA);
      for (const amount of [...Object.values(run.result), run.inputs.proceeds, run.inputs.costBasis]) expect(amount, said).toMatch(AMOUNT);
      const [credit, notCredited] = [hundredths(run.result.credit)!, hundredths(run.result.notCredited)!];
      const [received, basis] = [hundredths(proceeds)!, hundredths(costBasis)!];
      expect(credit >= 0n && credit <= received, said).toBe(true);
      expect(credit + notCredited, said).toBe(received);
      expect(notCredited, said).toBe(basis < received ? basis : received);
      // The cost basis is an input and nothing else: the run holds the figure entered, and other days of death
      // and of the statement leave the result as it was.
      expect(hundredths(run.inputs.costBasis), said).toBe(basis);
      expect(cdaCredit({ ...typed, death: day(9577 + random.below(30000)), statementDate: day(random.below(45000)) }, CDA).result, said).toEqual(run.result);
      expect(cdaCredit({ ...typed }, structuredClone(CDA)), said).toEqual(run);
      // What the form holds to run it again gives the same run.
      expect(cdaCredit(asEntered(run), CDA), said).toEqual(run);
    }
  });

  it("property: a larger cost basis never gives a larger credit, and larger proceeds never a smaller one", () => {
    const random = numbers(148);
    for (let tried = 0; tried < 1000; tried++) {
      const [less, more] = [random.cents(2_000_000), random.cents(2_000_000)].sort((a, b) => Number(hundredths(a)! - hundredths(b)!));
      const other = random.cents(2_000_000);
      const credit = (proceeds: string, costBasis: string) => hundredths(creditFor({ proceeds, costBasis }).credit)!;
      expect(credit(other, more) <= credit(other, less), `cost basis ${less} then ${more} on ${other}`).toBe(true);
      expect(credit(more, other) >= credit(less, other), `proceeds ${less} then ${more} on ${other}`).toBe(true);
    }
  });

  it("property: a death before the first day of the rule is always refused, and a death from that day on always has the rule", () => {
    const random = numbers(2016);
    for (let tried = 0; tried < 500; tried++) {
      // One day in five is next to the edge: March 22, 2016 is 9577 days after January 1, 1990.
      const death = random.below(5) === 0 ? day(9570 + random.below(15)) : day(random.below(25000));
      const run = () => cdaCredit(cdaEntered({ death }), CDA);
      if (death < "2016-03-22") expect(run, death).toThrow("the earliest one on record starts with deaths on March 22, 2016");
      else expect(run().versions.map((v) => v.version), death).toEqual(["from-2016-03-22"]);
    }
  });

  it("a run is entered again as it was", () => {
    expect(asEntered(cdaCredit(cdaEntered({ proceeds: "$1,000,000", costBasis: "150000.5", statementDate: "2025-06-30" }), CDA))).toEqual({ death: "2026-01-15", proceeds: "1,000,000", costBasis: "150,000.50", statementDate: "2025-06-30" });
    expect(asEntered(cdaCredit(cdaEntered({ costBasis: "0" }), CDA)).costBasis).toBe("0");
  });
});

describe("no calculator works out or projects a policy value", () => {
  // One run of every calculator there is. A calculator added without a run of it here does not compile.
  const runs: Record<Calculator, Run> = {
    "federal-business-limit": federalAndOntario(entered({ ownIncome: "100,000", limitBefore: "250,000" }), [...ACT, ...ONTARIO]),
    "cda-life-insurance-proceeds": cdaCredit(cdaEntered(), CDA),
  };
  // What each calculator takes and what it gives back, name by name. A figure added to a calculator fails here
  // whatever it is called, until it is listed; and it is listed only when it is no premium, no number of years
  // and no value of a policy.
  const FIGURES: Record<Calculator, { takes: string[]; gives: string[] }> = {
    "federal-business-limit": { takes: ["associatedIncome", "limitBefore", "ownIncome", "yearEnd"], gives: ["basicRate", "deduction", "deductionRate", "excess", "formula", "income", "limit", "limitBefore", "lowerRate", "reduction", "share"] },
    "cda-life-insurance-proceeds": { takes: ["costBasis", "death", "proceeds", "statementDate"], gives: ["credit", "notCredited"] },
  };
  // Every name a run gives a figure under, at any depth.
  const names = (held: unknown): string[] => (typeof held !== "object" || held === null ? [] : Object.entries(held).flatMap(([name, inner]) => [name, ...names(inner)]));

  it("every calculator takes and gives back the figures listed here and no other", () => {
    expect(Object.keys(runs).sort()).toEqual(Object.keys(CALCULATORS).sort());
    for (const [calculator, run] of Object.entries(runs) as [Calculator, Run][]) {
      expect(run.calculator, calculator).toBe(calculator);
      expect(Object.keys(run.inputs).sort(), `what ${calculator} takes`).toEqual(FIGURES[calculator].takes);
      const given = [...names(run.result), ...(run.calculator === "federal-business-limit" ? names(run.ontario?.result) : [])];
      expect([...new Set(given)].sort(), `what ${calculator} gives back`).toEqual(FIGURES[calculator].gives);
    }
  });

  it("no calculator takes a premium or a number of years, and none gives back a cash value, a cost basis or any other value of a policy", () => {
    for (const [calculator, { takes, gives }] of Object.entries(FIGURES)) {
      expect(takes.filter((name) => /premium|deposit|payment|years|duration|term|age/i.test(name)), `what ${calculator} takes`).toEqual([]);
      expect(gives.filter((name) => /cash|surrender|basis|acb|premium|policy|benefit|fund|value|projected/i.test(name)), `what ${calculator} gives back`).toEqual([]);
    }
  });

  it("the one value of a policy any calculator takes is the cost basis, and it is taken with the date of the carrier’s statement", () => {
    const taking = Object.entries(FIGURES).filter(([, { takes }]) => takes.some((name) => /basis|cash|surrender|policy|value/i.test(name)));
    expect(taking.map(([calculator]) => calculator)).toEqual(["cda-life-insurance-proceeds"]);
    expect(FIGURES["cda-life-insurance-proceeds"].takes).toEqual(expect.arrayContaining(["costBasis", "statementDate"]));
  });
});

describe("a run is saved and opens again", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await madeUpLibrary();
    await loadRules(db, files(limitFile(), reductionFile(), accountFile(), ...provinceFiles()));
  });

  it("a run is made with the versions of the base as they stand, saved, and opened again as it was made", async () => {
    const typed = entered({ yearEnd: "2020-12-31", ownIncome: "90,000", associatedIncome: "10,000", limitBefore: "200,000" });
    const id = await runBusinessLimit(db, typed);
    const saved = await getRun(db, id);
    // The made-up Act: 200,000/400,000 × 4 × (100,000 − 40,000) = 120,000.
    expect(saved).toMatchObject({ id, calculator: "federal-business-limit", label: ESTIMATE, inputs: { yearEnd: "2020-12-31", ownIncome: "90000.00", associatedIncome: "10000.00", limitBefore: "200000.00" }, result: { limitBefore: "200000.00", income: "100000.00", excess: "60000.00", formula: "120000.00", reduction: "120000.00", limit: "80000.00" }, unverified: false });
    expect(saved!.at).toBeInstanceOf(Date);
    // A run made on a form belongs to no case.
    const { id: _, at: __, inCase, ...body } = saved!;
    expect(inCase).toBeNull();
    expect(body).toEqual(federalAndOntario(typed, await listVersions(db)));
    expect(saved!.versions.map((v) => [v.rule, v.version, v.figures, v.statement, v.unverified])).toEqual([
      ["federal-business-limit", "from-2015", { limit: "400000" }, "From taxation years that begin after 2014 the limit is $400,000.", false],
      ["federal-passive-income-reduction", "from-2012", { divisor: "400000", multiplier: "4", threshold: "40000" }, "The limit is reduced by D/$400,000 × 4(E − $40,000), for taxation years that begin after 2011.", false],
    ]);
  });

  it("the run holds the side of the province next to the federal one, worked out from the province’s own versions, with what they take from the federal Act", async () => {
    const saved = await limitRun(db, await runBusinessLimit(db, entered({ yearEnd: "2020-12-31", ownIncome: "90,000", associatedIncome: "10,000", limitBefore: "200,000" })));
    // The made-up Acts. 200,000 of the federal 400,000 is 50 per cent, and 50 per cent of 350,000 is 175,000.
    // 2020 has 182 days at 6 per cent and 184 at 6.6: 2,306.4 ÷ 366 = 6.30163934… 10 − 6.30163934… = 3.69836065…
    // 175,000 × 6.30163934…% = 11,027.8688…
    expect(saved.result.limit).toBe("80000.00");
    expect(saved.ontario).toMatchObject({
      days: 366, unverified: false,
      result: { share: "50", limit: "175000.00", deductionRate: "6.3016", basicRate: "10", lowerRate: "3.6984", deduction: "11027.87" },
      deductionRates: [{ version: "to-2020-06", rate: "6", first: "2020-01-01", last: "2020-06-30", days: 182 }, { version: "from-2020-07", rate: "6.6", first: "2020-07-01", last: "2020-12-31", days: 184 }],
      basicRates: [{ version: "from-2001", rate: "10", days: 366 }],
    });
    expect(saved.ontario!.versions.map((v) => [v.rule, v.version, v.figures, v.statement, v.unverified])).toEqual([
      ["ontario-business-limit", "from-2001", { limit: "350000" }, "The provincial limit is $350,000, shared by the percentages of the federal agreement.", false],
      ["ontario-small-business-deduction", "from-2001", {}, "The provincial deduction is allowed where the federal one would be without the reduction.", false],
      ["ontario-small-business-deduction-rate", "to-2020-06", { rate: "6" }, "The provincial deduction rate is 6 per cent before July 1, 2020.", false],
      ["ontario-small-business-deduction-rate", "from-2020-07", { rate: "6.6" }, "The provincial deduction rate is 6.6 per cent after June 30, 2020.", false],
      ["ontario-basic-rate", "from-2001", { rate: "10" }, "The provincial basic rate is 10 per cent.", false],
    ]);
    expect(saved.ontario!.federal.map((amount) => [amount.provision, amount.taken, amount.by.title, amount.by.unit, amount.by.place, amount.at.title, amount.at.unit, amount.at.place])).toEqual([
      ["The agreement", true, "Made-up Provincial Act", PROVINCE, place.pLimit, "Made-up Tax Act", "made-up-tax-act", place.limit400],
      ["The reduction", false, "Made-up Provincial Act", PROVINCE, place.pWho, "Made-up Tax Act", "reduction", place.reduced],
    ]);
    expect(saved.label).toBe(ESTIMATE);
  });

  it("a run made before the province was worked out here opens as it was made, with the federal side alone", async () => {
    const federal = businessLimit(entered({ ownIncome: "100,000" }), await listVersions(db));
    const { id } = (await db.query<{ id: number }>(`insert into calculation_runs (calculator, body) values ($1, $2::jsonb) returning id::int as id`, [federal.calculator, JSON.stringify(federal)])).rows[0];
    const opened = await limitRun(db, id);
    expect(opened.ontario).toBeUndefined();
    expect(opened).toMatchObject({ result: federal.result, versions: federal.versions, label: ESTIMATE });
    expect(asEntered(opened)).toEqual({ yearEnd: "2025-12-31", ownIncome: "100,000", associatedIncome: "", limitBefore: "" });
  });

  it("a year the province has no rule for saves nothing, though the federal side has its rules", async () => {
    const before = (await listRuns(db)).length;
    const late = provinceFiles();
    late[0].versions[0].effective_from = "2021-01-01";
    await loadRules(db, files(limitFile(), reductionFile(), accountFile(), ...late));
    await expect(runBusinessLimit(db, entered({ yearEnd: "2020-12-31" }))).rejects.toThrow("The base has no enacted version of the rule “Ontario business limit” for a taxation year that begins on January 1, 2020; the earliest one on record starts with years that begin on January 1, 2021");
    expect(await listRuns(db)).toHaveLength(before);
    await loadRules(db, files(limitFile(), reductionFile(), accountFile(), ...provinceFiles()));
  });

  it("the taxation year entered picks the version of the base: a year that began before 2015 has the earlier limit", async () => {
    const run = await getRun(db, await runBusinessLimit(db, entered({ yearEnd: "2014-12-31", ownIncome: "50,000" })));
    // 300,000/400,000 × 4 × 10,000 = 30,000.
    expect(run).toMatchObject({ yearBegins: "2014-01-01", versions: [{ version: "from-2005" }, { version: "from-2012" }], result: { limitBefore: "300000.00", reduction: "30000.00", limit: "270000.00" } });
  });

  it("what is refused saves nothing", async () => {
    const before = (await listRuns(db)).length;
    await expect(runBusinessLimit(db, entered({ ownIncome: "plenty" }))).rejects.toThrow("The investment income of the corporation must be an amount");
    await expect(runBusinessLimit(db, entered({ yearEnd: "2011-12-31" }))).rejects.toThrow("The base has no enacted version of the rule “Federal reduction of the business limit for passive income”");
    expect(await listRuns(db)).toHaveLength(before);
  });

  it("the runs are listed newest first, and a number that is no run opens nothing", async () => {
    const [first, second] = [await runBusinessLimit(db, entered({ ownIncome: "1" })), await runBusinessLimit(db, entered({ ownIncome: "2" }))];
    expect((await listRuns(db)).slice(0, 2).map((run) => [run.id, run.calculator === "federal-business-limit" && run.inputs.ownIncome])).toEqual([[second, "2.00"], [first, "1.00"]]);
    for (const id of [0, -1, 1.5, 999_999, Number.NaN]) expect(await getRun(db, id)).toBeNull();
  });

  it("a saved run stays as it was made: the app cannot change or remove one, and a later load of the rules does not reach it", async () => {
    const id = await runBusinessLimit(db, entered({ ownIncome: "100,000" }));
    await expect(db.query(`update calculation_runs set body = '{}' where id = $1`, [id])).rejects.toThrow(/permission denied/);
    await expect(db.query(`delete from calculation_runs where id = $1`, [id])).rejects.toThrow(/permission denied/);
    await loadRules(db, files(amendedLimitFile(), reductionFile(), accountFile(), ...provinceFiles()));
    expect(await getRun(db, id)).toMatchObject({ versions: [{ version: "from-2015", figures: { limit: "400000" } }, {}], result: { limitBefore: "400000.00" } });
    expect(await getRun(db, await runBusinessLimit(db, entered({ ownIncome: "100,000" })))).toMatchObject({ versions: [{ figures: { limit: "450000" } }, {}], result: { limitBefore: "450000.00" } });
  });

  it("a run of the capital dividend account credit is saved and opens again as it was made, with the version of the base the day of the death picks", async () => {
    const typed = cdaEntered({ death: "2020-05-05", proceeds: "400,000", costBasis: "90,000.10", statementDate: "2020-06-01" });
    const id = await runCdaCredit(db, typed);
    const saved = (await getRun(db, id))!;
    // 400,000 − 90,000.10 = 309,999.90.
    expect(saved).toMatchObject({ id, calculator: "cda-life-insurance-proceeds", label: ESTIMATE, inputs: { death: "2020-05-05", proceeds: "400000.00", costBasis: "90000.10", statementDate: "2020-06-01" }, result: { credit: "309999.90", notCredited: "90000.10" }, unverified: false });
    expect(saved.at).toBeInstanceOf(Date);
    const { id: _, at: __, inCase, ...body } = saved;
    expect(inCase).toBeNull();
    expect(body).toEqual(cdaCredit(typed, await listVersions(db)));
    expect(saved.versions.map((v) => [v.rule, v.version, v.from, v.figures, v.statement, v.unverified])).toEqual([
      ["federal-cda-life-insurance-proceeds", "from-2010-07", "2010-07-01", {}, "For a death after June 30, 2010 the account takes the proceeds less the cost basis.", false],
    ]);
    expect((await listRuns(db))[0]).toMatchObject({ id, calculator: "cda-life-insurance-proceeds" });
    // The table names the calculator of a run next to the run itself, and the two agree.
    const kept = await db.query<{ calculator: string; inBody: string }>(`select calculator, body->>'calculator' as "inBody" from calculation_runs where id in ($1, $2) order by id`, [id, await runBusinessLimit(db, entered())]);
    expect(kept.rows).toEqual([{ calculator: "cda-life-insurance-proceeds", inBody: "cda-life-insurance-proceeds" }, { calculator: "federal-business-limit", inBody: "federal-business-limit" }]);
  });

  it("a credit that is refused saves nothing: no cost basis from the carrier, or a death the base has no rule for", async () => {
    const before = (await listRuns(db)).length;
    await expect(runCdaCredit(db, cdaEntered({ costBasis: "" }))).rejects.toThrow("The adjusted cost basis of the policy is missing. Ask the carrier");
    await expect(runCdaCredit(db, cdaEntered({ statementDate: "" }))).rejects.toThrow("The date of the carrier’s statement is missing");
    await expect(runCdaCredit(db, cdaEntered({ death: "2010-06-30" }))).rejects.toThrow("The base has no enacted version of the rule “Capital dividend account: proceeds of life insurance” for a death on June 30, 2010; the earliest one on record starts with deaths on July 1, 2010");
    expect(await listRuns(db)).toHaveLength(before);
  });

  it("a run made while the claim of a version is not source-backed says so, and keeps saying so when the claim is backed again", async () => {
    const reduction = (await listVersions(db)).find((v) => v.rule === "federal-passive-income-reduction")!;
    const claim = (await getClaim(db, reduction.claim!.id))!;
    for (const e of claim.evidence) await removeEvidence(db, claim.id, e.id);
    const id = await runBusinessLimit(db, entered({ ownIncome: "100,000" }));
    expect(await getRun(db, id)).toMatchObject({ unverified: true, versions: [{ unverified: false }, { unverified: true, claimId: claim.id }] });
    await loadRules(db, files(limitFile(), reductionFile(), accountFile(), ...provinceFiles()));
    expect((await listVersions(db)).find((v) => v.rule === "federal-passive-income-reduction")!.unverified).toBe(false);
    expect(await getRun(db, id)).toMatchObject({ unverified: true });
  });
});

describe("the rules of this repo", () => {
  const repo = ruleFiles(REPO);
  let db: PGlite;
  beforeAll(async () => {
    db = await freshDb();
    await collect(db, "ca-ita-full", "ca-sc-2009-c2", "ca-sc-2018-c12", "on-taxation-act-2007", "cra-ontario-sbd", "cra-ontario-corp-tax", "on-page-corporate-income-tax-rates", "cra-folio-s3-f2-c1");
    await loadRules(db, repo);
  }, 400_000);

  it("every file is a whole rule, and every rule a calculator works from has its file", () => {
    expect(repo.map((file) => parseRule(file.raw)[0].rule).sort()).toEqual(Object.keys(RULES).sort());
  });

  it("every version rests on a claim whose every quote is found, place and words, in the sources collected in this repo, and is source-backed", async () => {
    const versions = await listVersions(db);
    expect(versions.map((v) => [v.rule, v.version, v.status, v.from, v.to, v.figures, v.unverified])).toEqual([
      ["federal-business-limit", "from-2009", "ENACTED", "2009-01-01", null, { limit: "500000" }, false],
      ["federal-cda-life-insurance-proceeds", "from-2016-03-22", "ENACTED", "2016-03-22", null, {}, false],
      ["federal-passive-income-reduction", "from-2019", "ENACTED", "2019-01-01", null, { divisor: "500000", multiplier: "5", threshold: "50000" }, false],
      ["ontario-basic-rate", "from-2011-07", "ENACTED", "2011-07-01", null, { rate: "11.5" }, false],
      ["ontario-business-limit", "from-2010-05", "ENACTED", "2010-05-18", null, { limit: "500000" }, false],
      ["ontario-small-business-deduction", "from-2018-06", "ENACTED", "2018-06-21", null, {}, false],
      ["ontario-small-business-deduction-rate", "from-2018", "ENACTED", "2018-01-01", "2020-01-01", { rate: "8" }, false],
      ["ontario-small-business-deduction-rate", "from-2020", "ENACTED", "2020-01-01", "2026-07-01", { rate: "8.3" }, false],
      ["ontario-small-business-deduction-rate", "from-2026-07", "ENACTED", "2026-07-01", null, { rate: "9.3" }, false],
    ]);
    for (const v of versions) {
      const claim = (await getClaim(db, v.claim!.id))!;
      expect(claim.evidence.every((e) => e.found && e.backs), `${v.rule} ${v.version}`).toBe(true);
      const sources = [...new Set(claim.evidence.map((e) => `${e.sourceId} ${e.status}`))].sort();
      // The rule of the capital dividend account has its deaths in the Income Tax Act in force itself, and CRA's folio reads it the same way.
      if (v.rule === "federal-cda-life-insurance-proceeds") expect(sources, v.rule).toEqual(["ca-ita-full CURRENT", "cra-folio-s3-f2-c1 UNKNOWN"]);
      // The other federal figures come from the Income Tax Act in force, the years from the Act that enacted them.
      else if (v.rule.startsWith("federal-")) expect(sources, v.rule).toEqual(["ca-ita-full CURRENT", `${v.rule === "federal-business-limit" ? "ca-sc-2009-c2" : "ca-sc-2018-c12"} ARCHIVED`]);
      // Every Ontario version quotes the Taxation Act, 2007 in force, and the guidance of Ontario or of CRA with it.
      else {
        expect(sources, `${v.rule} ${v.version}`).toContain("on-taxation-act-2007 CURRENT");
        expect(sources.some((source) => /^(cra-ontario-sbd|cra-ontario-corp-tax|on-page-corporate-income-tax-rates) /.test(source)), `${v.rule} ${v.version}`).toBe(true);
      }
    }
  });

  it("the figures are those the Income Tax Act in force prints, in the words the claims quote from it", async () => {
    const versions = await listVersions(db);
    const [limit, reduction] = ["federal-business-limit", "federal-passive-income-reduction"].map((rule) => versions.find((v) => v.rule === rule)!);
    const fromTheAct = async (v: Held) => (await getClaim(db, v.claim!.id))!.evidence.filter((e) => e.sourceId === "ca-ita-full").map((e) => e.quote);
    expect((await fromTheAct(limit))[0]).toContain("a corporation’s business limit for a taxation year is $500,000 unless");
    expect(await fromTheAct(reduction)).toContain("D/$500,000 × 5(E − $50,000)");
    // And every rule names figures a screen can label.
    for (const v of versions) expect(Object.keys(figuresOf(v.rule)).sort(), v.rule).toEqual(Object.keys(v.figures).sort());
  });

  it("the rule of the capital dividend account is for the deaths the Income Tax Act names, in the words its claim quotes from the definition of the account and from CRA’s folio", async () => {
    const rule = (await listVersions(db)).find((v) => v.rule === "federal-cda-life-insurance-proceeds")!;
    const quotes = (await getClaim(db, rule.claim!.id))!.evidence;
    const from = (source: string) => quotes.filter((e) => e.sourceId === source).map((e) => e.quote);
    // “If the death occurs after March 21, 2016”: the first day of the version is March 22, 2016.
    expect([rule.from, rule.to]).toEqual(["2016-03-22", null]);
    expect(from("ca-ita-full")).toEqual(expect.arrayContaining([
      "the amount, if any, by which the total of",
      "exceeds the total of all amounts each of which is",
      "the adjusted cost basis (in this paragraph as defined in subsection 148(9)), immediately before the death, of",
      "if the death occurs after March 21, 2016, a policyholder’s interest in a policy referred to in subparagraph (i) or (ii)",
    ]));
    expect(from("cra-folio-s3-f2-c1")).toContainEqual(expect.stringContaining("whether or not the corporation was the policyholder"));
    // Every quote of the Act stands in the definition of the account, but for the one that says what an adjusted cost basis is.
    expect([...new Set(quotes.filter((e) => e.sourceId === "ca-ita-full").map((e) => e.unit))].sort()).toEqual(["148", "89"]);
  });

  it("with the rule of the repo, proceeds of $1,000,000 and a cost basis of $150,000 from the carrier add $850,000, and a death before March 22, 2016 is refused", async () => {
    const run = await getRun(db, await runCdaCredit(db, cdaEntered()));
    expect(run).toMatchObject({ calculator: "cda-life-insurance-proceeds", unverified: false, versions: [{ rule: "federal-cda-life-insurance-proceeds", version: "from-2016-03-22", unverified: false }], result: { credit: "850000.00", notCredited: "150000.00" } });
    await expect(runCdaCredit(db, cdaEntered({ death: "2016-03-22" }))).resolves.toBeGreaterThan(0);
    await expect(runCdaCredit(db, cdaEntered({ death: "2016-03-21" }))).rejects.toThrow("for a death on March 21, 2016; the earliest one on record starts with deaths on March 22, 2016");
  });

  it("Ontario’s figures and days are those the Taxation Act, 2007 prints, in the words the claims quote from it", async () => {
    const versions = await listVersions(db);
    const fromTheAct = async (rule: RuleId, version: string) =>
      (await getClaim(db, versions.find((v) => v.rule === rule && v.version === version)!.claim!.id))!.evidence.filter((e) => e.sourceId === "on-taxation-act-2007").map((e) => e.quote);
    expect(await fromTheAct("ontario-business-limit", "from-2010-05")).toEqual(expect.arrayContaining([expect.stringContaining("a corporation’s Ontario business limit for a taxation year is $500,000 unless"), "2010, c. 1, Sched. 29, s. 4 - 18/05/2010"]));
    expect(await fromTheAct("ontario-small-business-deduction", "from-2018-06")).toEqual(expect.arrayContaining([expect.stringContaining("had been determined without reference to subsection 125 (5.1) of that Act"), "2018, c. 17, Sched. 42, s. 7 - 21/06/2018"]));
    expect(await fromTheAct("ontario-small-business-deduction-rate", "from-2018")).toContainEqual(expect.stringContaining("8 per cent multiplied by the ratio of the number of days in the taxation year that are after December 31, 2017 and before January 1, 2020"));
    expect(await fromTheAct("ontario-small-business-deduction-rate", "from-2020")).toContainEqual(expect.stringContaining("8.3 per cent multiplied by the ratio of the number of days in the taxation year that are after December 31, 2019 and before July 1, 2026"));
    expect(await fromTheAct("ontario-small-business-deduction-rate", "from-2026-07")).toContainEqual(expect.stringContaining("9.3 per cent multiplied by the ratio of the number of days in the taxation year that are after June 30, 2026"));
    expect(await fromTheAct("ontario-basic-rate", "from-2011-07")).toContainEqual(expect.stringContaining("11.5 per cent multiplied by the ratio of the number of days in the taxation year that are after June 30, 2011"));
  });

  it("what Ontario takes from the federal Act and what it leaves out is at the places both Acts have it", async () => {
    const versions = await listVersions(db);
    const federal = versions.flatMap((v) => v.federal.map((amount) => [v.rule, amount.provision, amount.taken, amount.by.source, amount.by.where, amount.at.source, amount.at.where]));
    expect(federal).toEqual([
      ["ontario-business-limit", "Subsection 125(3)", true, "on-taxation-act-2007", "31(5.1)", "ca-ita-full", "125(3)"],
      ["ontario-small-business-deduction", "Paragraph 125(1)(a)", true, "on-taxation-act-2007", "31(3) “A” “C” (a)", "ca-ita-full", "125(1)(a)"],
      ["ontario-small-business-deduction", "Paragraph 125(1)(b)", true, "on-taxation-act-2007", "31(3) “A” “C” (b)", "ca-ita-full", "125(1)(b)"],
      ["ontario-small-business-deduction", "Paragraph 125(1)(c)", false, "on-taxation-act-2007", "31(3) “A” “C” (c)", "ca-ita-full", "125(1)(c)"],
      ["ontario-small-business-deduction", "Subsection 125(5.1)", false, "on-taxation-act-2007", "31(1)(b)", "ca-ita-full", "125(5.1)"],
    ]);
    // Each place has a page of the reader to open, and the federal place is the provision the item names.
    for (const amount of versions.flatMap((v) => v.federal)) {
      expect([amount.by.unit, amount.at.unit], amount.provision).toEqual(["31", "125"]);
      expect(amount.provision.replace(/^\w+ /, ""), amount.provision).toBe(amount.at.where);
    }
  });

  it("property: with the rules of this repo as the base holds them, any day from the day a rule starts has exactly one version of it, and a day before has none", async () => {
    const versions = await listVersions(db);
    const random = numbers(2019);
    const all = [["federal-business-limit", "2009-01-01"], ["federal-passive-income-reduction", "2019-01-01"], ["federal-cda-life-insurance-proceeds", "2016-03-22"], ["ontario-business-limit", "2010-05-18"], ["ontario-small-business-deduction", "2018-06-21"],
      ["ontario-small-business-deduction-rate", "2018-01-01"], ["ontario-basic-rate", "2011-07-01"]] as const;
    expect(all.map(([rule]) => rule).sort()).toEqual(Object.keys(RULES).sort());
    for (const [rule, starts] of all) {
      for (let tried = 0; tried < 500; tried++) {
        const on = day(random.below(45000));
        expect(inEffect(versions, rule, on), `${rule} on ${on}`).toHaveLength(on < starts ? 0 : 1);
      }
      const edges = versions.filter((v) => v.rule === rule).flatMap((v) => [v.from, v.to ?? []]).flat();
      for (const edge of edges) expect(inEffect(versions, rule, edge), `${rule} on ${edge}`).toHaveLength(1);
      expect(inEffect(versions, rule, day((Date.parse(starts) - Date.UTC(1990, 0, 1)) / 86_400_000 - 1)), `${rule} on the day before ${starts}`).toHaveLength(0);
    }
  });

  it("with the rules of the repo, CRA’s examples for a year ending December 31, 2020 come out as CRA has them, and Ontario’s limit stands whole next to them", async () => {
    const run = await limitRun(db, await runBusinessLimit(db, entered({ yearEnd: "2020-12-31", ownIncome: "75,000", associatedIncome: "55,000" })));
    expect(run).toMatchObject({ unverified: false, versions: [{ version: "from-2009" }, { version: "from-2019" }], result: { income: "130000.00", reduction: "400000.00", limit: "100000.00" } });
    // All of 2020 at 8.3 per cent: 500,000 × 8.3% = 41,500.
    expect(run!.ontario).toMatchObject({ unverified: false, days: 366, result: { share: null, limit: "500000.00", deductionRate: "8.3", basicRate: "11.5", lowerRate: "3.2", deduction: "41500.00" } });
    expect(run!.ontario!.versions.map((v) => `${v.rule} ${v.version}`)).toEqual(["ontario-business-limit from-2010-05", "ontario-small-business-deduction from-2018-06", "ontario-small-business-deduction-rate from-2020", "ontario-basic-rate from-2011-07"]);
    expect(run!.ontario!.federal.map((amount) => [amount.taken, amount.provision])).toEqual([[true, "Subsection 125(3)"], [true, "Paragraph 125(1)(a)"], [true, "Paragraph 125(1)(b)"], [false, "Paragraph 125(1)(c)"], [false, "Subsection 125(5.1)"]]);
  });

  // Ontario, "Corporate Income Tax", the table of lower rates, and CRA, "Ontario small business deduction",
  // as saved in the library: 3.5% for 2018 and 2019, 3.2% from 2020 to June 30, 2026, 2.2% from July 1, 2026.
  it("with the rules of the repo, the lower rate comes out as Ontario and CRA publish it for each period, and a year across July 1, 2026 has each rate for its days", async () => {
    const versions = await listVersions(db);
    const worked = (yearEnd: string) => federalAndOntario(entered({ yearEnd }), versions).ontario!;
    expect([worked("2019-12-31"), worked("2025-12-31"), worked("2027-06-30")].map((o) => [o.result.deductionRate, o.result.lowerRate])).toEqual([["8", "3.5"], ["8.3", "3.2"], ["9.3", "2.2"]]);
    const published = async (version: string) => (await getClaim(db, versions.find((v) => v.rule === "ontario-small-business-deduction-rate" && v.version === version)!.claim!.id))!.evidence.map((e) => e.quote).join(" | ");
    expect(await published("from-2018")).toContain("January 1, 2018 to December 31, 2019 3.5%");
    expect(await published("from-2020")).toContain("These rates were previously 8.3% and 3.2%.");
    expect(await published("from-2026-07")).toContain("(9.3% effective July 1, 2026) for the year, resulting in a lower tax rate of 2.2%");
    // 181 days at 8.3 and 184 at 9.3: 3,213.5 ÷ 365 = 8.80410958…, and 500,000 × that = 44,020.5479…
    expect(worked("2026-12-31")).toMatchObject({ unverified: false, result: { deductionRate: "8.8041", lowerRate: "2.6959", deduction: "44020.55" }, deductionRates: [{ version: "from-2020", days: 181 }, { version: "from-2026-07", days: 184 }] });
  });
});
