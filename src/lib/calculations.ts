// Calculations module: the calculators, which are arithmetic and nothing else, and the runs that were made.
// A calculator is a pure function. It takes what was entered and the versions of the rules as the base holds
// them, and gives back the run: it calls no model, reads no clock and touches no database. Money is counted in
// cents, as whole numbers of any size (src/lib/money.ts).
import { dayOf, daysIn, isDay } from "./checks.ts";
import type { Db } from "./db.ts";
import { decimal, hundredths, money } from "./money.ts";
import { RULES, listVersions, versionFor, versionsOver, type FederalAmount, type Held, type Pinned, type RuleId, type RuleStatus } from "./rules.ts";

// What every result says of itself, on every screen that shows one.
export const ESTIMATE = "Educational estimate, not tax advice.";

// The calculators there are.
export const CALCULATORS = {
  "federal-business-limit": {
    title: "Business limit and passive income, federal and Ontario",
    does: "How the adjusted aggregate investment income of a corporation and its associated corporations reduces the federal business limit for a taxation year, and what Ontario does with the same corporation by its own rules.",
  },
  "cda-life-insurance-proceeds": {
    title: "Capital dividend account credit from life insurance proceeds",
    does: "What the proceeds of a life insurance policy that a private corporation receives on a death add to its capital dividend account, once the adjusted cost basis is taken off. The cost basis is entered as the carrier gives it and is never worked out here.",
  },
} as const;
export type Calculator = keyof typeof CALCULATORS;

// The first day of a full taxation year that ends on a day: a year back from the day after it.
function firstDayOf(yearEnd: string): string {
  const day = new Date(`${yearEnd}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 1);
  day.setUTCFullYear(day.getUTCFullYear() - 1);
  return day.toISOString().slice(0, 10);
}

// A figure of a version, in hundredths. The loader lets none in that is no number; a row written past it is refused here.
function figure(version: Pick<Held, "rule" | "version" | "figures">, key: string): bigint {
  const read = hundredths(version.figures[key] ?? "");
  if (read === null) throw new Error(`Version ${version.version} of the rule “${RULES[version.rule].title}” has no figure “${key}”`);
  return read;
}

// An amount as it was typed, in hundredths. What is no amount is named among the problems, with an example of
// one, and read as nothing.
function amountOf(typed: string, name: string, example: string, problems: string[]): bigint {
  const read = hundredths(typed);
  if (read === null) problems.push(`${name} must be an amount in dollars that is not below zero, such as ${example}`);
  return read ?? 0n;
}

// One whole number divided by another, to the nearest whole number, a half up.
const rounded = (above: bigint, below: bigint) => (above * 2n + below) / (below * 2n);
// One whole number over another, written out to four decimal places at most: 3213.5 over 365 is "8.8041", and
// 830 over 100 is "8.3". This is how a run stores a rate and a percentage.
function fourPlaces(above: bigint, below: bigint): string {
  const tenThousandths = rounded(above * 10_000n, below);
  return `${tenThousandths / 10_000n}.${String(tenThousandths % 10_000n).padStart(4, "0")}`.replace(/\.?0+$/, "");
}

// A version of a rule as a run used it: its figures and its years as they were, the claim it rested on, and
// whether the version was unverified at that moment.
export type Used = { rule: RuleId; version: string; status: RuleStatus; from: string; to: string | null; figures: Record<string, string>; claimId: number | null; statement: string | null; unverified: boolean };
const asItStood = (v: Held): Used => ({ rule: v.rule, version: v.version, status: v.status, from: v.from, to: v.to, figures: v.figures, claimId: v.claim?.id ?? null, statement: v.claim?.statement ?? null, unverified: v.unverified });

// What the form of the federal business limit sends, as typed.
export type BusinessLimitEntered = {
  // The last day of the taxation year: 2025-12-31.
  yearEnd: string;
  // Adjusted aggregate investment income for the taxation years that ended in the calendar year before: the
  // corporation's own, and the total of the corporations associated with it. An empty second field is zero.
  ownIncome: string;
  associatedIncome: string;
  // The business limit the corporation has before this reduction. Empty: the whole limit of the year.
  limitBefore: string;
};

// A run of the federal business limit: everything a screen shows of it, so that it opens again as it was.
// Amounts are decimals written out ("375000.00").
export type BusinessLimitRun = {
  calculator: "federal-business-limit";
  label: typeof ESTIMATE;
  inputs: { yearEnd: string; ownIncome: string; associatedIncome: string; limitBefore: string | null };
  // The first day of the taxation year, which decides the versions of the rules, and the calendar year whose
  // taxation years the income entered belongs to.
  yearBegins: string;
  countedYear: number;
  assumptions: string[];
  versions: Used[];
  // In the order of the arithmetic: the limit before the reduction (D), the income counted (E), what of it lies
  // above the threshold, the amount of the formula, what the limit loses to it, and the limit that is left.
  result: { limitBefore: string; income: string; excess: string; formula: string; reduction: string; limit: string };
  // A federal version it used was unverified when the run was made.
  unverified: boolean;
  // What Ontario does with the same corporation, by its own rules. A run made before Ontario was worked out
  // here has none.
  ontario?: OntarioPart;
};

// A stretch of the taxation year under one version of a rate: its first day and its last, both counted, how
// many days that is, and the rate in per cent as the version has it.
export type Stretch = { version: string; rate: string; first: string; last: string; days: number };

// The Ontario side of a run, worked out from Ontario's own rule versions and from nothing the federal side
// worked out. Rates and percentages are in per cent, written out to four decimal places at most.
export type OntarioPart = {
  assumptions: string[];
  versions: Used[];
  // The amounts of the federal Act that Ontario's rules take and those they leave out, with the places as the
  // library held them when the run was made.
  federal: FederalAmount<Pinned>[];
  // The year under each of the two rates, stretch by stretch, and the days of the year.
  days: number;
  deductionRates: Stretch[];
  basicRates: Stretch[];
  result: {
    // The percentage of the limit that is the corporation's, when a share was entered; null for the whole limit.
    share: string | null;
    limit: string;
    // The small business deduction rate and the basic rate for the year, and what is left of the second
    // after the first: the rate on income up to the limit.
    deductionRate: string;
    basicRate: string;
    lowerRate: string;
    // The most the deduction can be: the rate on the whole of the limit.
    deduction: string;
  };
  // An Ontario version it used was unverified when the run was made.
  unverified: boolean;
};

// How passive income reduces the federal business limit for one taxation year. The first day of the year picks
// the versions of the two rules; the limit loses the amount of the formula, and never falls below zero.
// Refuses, with every problem named, what is not a day or not an amount, and a year the base has no rule for.
export function businessLimit(entered: BusinessLimitEntered, versions: Held[]): BusinessLimitRun {
  const problems: string[] = [];
  if (!isDay(entered.yearEnd)) problems.push("The last day of the taxation year must be a day such as 2025-12-31");
  const amount = (typed: string, name: string) => amountOf(typed, name, "80,000", problems);
  const own = amount(entered.ownIncome, "The investment income of the corporation");
  const associated = entered.associatedIncome.trim() === "" ? 0n : amount(entered.associatedIncome, "The investment income of the associated corporations");
  const share = entered.limitBefore.trim() === "" ? null : amount(entered.limitBefore, "The business limit before the reduction");
  if (problems.length) throw new Error(problems.join(". "));

  const yearBegins = firstDayOf(entered.yearEnd);
  const limitRule = versionFor(versions, "federal-business-limit", yearBegins);
  const reductionRule = versionFor(versions, "federal-passive-income-reduction", yearBegins);
  const whole = figure(limitRule, "limit");
  const [divisor, multiplier, threshold] = [figure(reductionRule, "divisor"), figure(reductionRule, "multiplier"), figure(reductionRule, "threshold")];
  if (divisor === 0n) throw new Error(`Version ${reductionRule.version} of the rule “${RULES[reductionRule.rule].title}” divides by zero`);
  if (share !== null && share > whole) throw new Error(`The business limit before the reduction cannot be above ${money(decimal(whole))}, the business limit of a taxation year that begins on ${dayOf(yearBegins)}`);

  const before = share ?? whole;
  const income = own + associated;
  const excess = income > threshold ? income - threshold : 0n;
  // D ÷ divisor × multiplier × (E − threshold), every factor in hundredths, rounded to the cent, a half up.
  const formula = rounded(before * multiplier * excess, divisor * 100n);
  const reduction = formula < before ? formula : before;
  const countedYear = Number(entered.yearEnd.slice(0, 4)) - 1;

  return {
    calculator: "federal-business-limit",
    label: ESTIMATE,
    inputs: { yearEnd: entered.yearEnd, ownIncome: decimal(own), associatedIncome: decimal(associated), limitBefore: share === null ? null : decimal(share) },
    yearBegins,
    countedYear,
    assumptions: [
      `The taxation year is a full year, from ${dayOf(yearBegins)} to ${dayOf(entered.yearEnd)}. A shorter year is not worked out here.`,
      "The corporation is a Canadian-controlled private corporation throughout the year.",
      share === null
        ? `Before this reduction the corporation has the whole business limit of ${money(decimal(whole))}: none of it is assigned to an associated corporation.`
        : `Before this reduction the business limit of the corporation is ${money(decimal(share))}, as entered: its share of the ${money(decimal(whole))} among the associated corporations.`,
      `The income entered is adjusted aggregate investment income for the taxation years that ended in ${countedYear}: the corporation’s own, and that of every corporation associated with it at any time in the year. How that income is made up is not worked out here.`,
      "Only the reduction for passive income is worked out. The reduction for taxable capital is taken as nil.",
      "Amounts are rounded to the cent.",
    ],
    versions: [asItStood(limitRule), asItStood(reductionRule)],
    result: { limitBefore: decimal(before), income: decimal(income), excess: decimal(excess), formula: decimal(formula), reduction: decimal(reduction), limit: decimal(before - reduction) },
    unverified: limitRule.unverified || reductionRule.unverified,
  };
}

// What Ontario does with the corporation of a federal run, for the same taxation year and the same share of the
// limit. The first day of the year picks the Ontario business limit and the rule of the deduction; the two
// rates are read by days, so a year that a change of rate falls inside takes each rate for its own days.
// The investment income entered is no part of it: no rule of Ontario's used here takes it.
export function ontarioSmallBusiness(federal: Pick<BusinessLimitRun, "inputs" | "yearBegins" | "versions">, versions: Held[]): OntarioPart {
  const { inputs, yearBegins } = federal;
  const limitRule = versionFor(versions, "ontario-business-limit", yearBegins);
  const deductionRule = versionFor(versions, "ontario-small-business-deduction", yearBegins);
  const whole = figure(limitRule, "limit");
  // A share entered is a share of the federal limit, by the percentages of the agreement the associated
  // corporations file. Ontario gives the corporation the same percentage of its own limit.
  const federalWhole = figure(federal.versions.find((v) => v.rule === "federal-business-limit")!, "limit");
  const share = inputs.limitBefore === null ? null : hundredths(inputs.limitBefore)!;
  const limit = share === null ? whole : federalWhole === 0n ? 0n : rounded(whole * share, federalWhole);
  // That percentage, for a screen. A share of a federal limit of nothing is nothing.
  const percentage = share === null ? null : fourPlaces(share * 100n, federalWhole || 1n);

  const days = daysIn(yearBegins, inputs.yearEnd);
  const [deductionRates, basicRates] = (["ontario-small-business-deduction-rate", "ontario-basic-rate"] as const).map((rule) => versionsOver(versions, rule, yearBegins, inputs.yearEnd));
  // A rate for the year is the sum of each rate by the days it is in effect, over the days of the year. Kept
  // here as that sum, in hundredths of a per cent, so nothing is rounded before the last step.
  const rateByDays = (met: typeof deductionRates) => met.reduce((sum, { version, days }) => sum + figure(version, "rate") * BigInt(days), 0n);
  const [deducted, basic] = [rateByDays(deductionRates), rateByDays(basicRates)];
  if (deducted > basic) throw new Error(`The rule “${RULES["ontario-small-business-deduction-rate"].title}” gives a rate for the year above the one of the rule “${RULES["ontario-basic-rate"].title}”, so the versions of the two do not belong together`);
  const perYear = 100n * BigInt(days);
  const stretches = (met: typeof deductionRates): Stretch[] => met.map(({ version, ...stretch }) => ({ version: version.version, rate: version.figures.rate, ...stretch }));
  const used = [limitRule, deductionRule, ...deductionRates.map((met) => met.version), ...basicRates.map((met) => met.version)];

  return {
    assumptions: [
      "The taxation year and the corporation are as the federal side takes them: a full year, and a Canadian-controlled private corporation throughout it.",
      share === null
        ? `The corporation has the whole Ontario business limit of ${money(decimal(whole))}: it is associated with no other Canadian-controlled private corporation.`
        : `The business limit entered, ${money(decimal(share))}, is the corporation’s share under the agreement the associated corporations file under the federal Act: ${percentage}% of the federal limit of ${money(decimal(federalWhole))}. The Ontario side is worked out on the same percentage of Ontario’s own limit of ${money(decimal(whole))}.`,
      "Ontario’s own reduction of the limit for taxable capital, which the claim behind the limit names, is taken as nil.",
      "The deduction shown is the most it can be. It is that much when the corporation’s income from an active business and its taxable income are each at least the Ontario business limit, and all of its taxable income is earned in Ontario.",
      "A rate that changes inside the taxation year is applied by the days of the year on each side of the change. A rate for the year is shown to four decimal places; amounts are rounded to the cent.",
    ],
    versions: used.map(asItStood),
    federal: [...limitRule.federal, ...deductionRule.federal],
    days,
    deductionRates: stretches(deductionRates),
    basicRates: stretches(basicRates),
    result: {
      share: percentage,
      limit: decimal(limit),
      deductionRate: fourPlaces(deducted, perYear),
      basicRate: fourPlaces(basic, perYear),
      lowerRate: fourPlaces(basic - deducted, perYear),
      deduction: decimal(rounded(limit * deducted, 100n * perYear)),
    },
    unverified: used.some((v) => v.unverified),
  };
}

// The whole run: the federal side, and Ontario's next to it for the same figures. A year that either side has
// no rule for is refused whole, so one side never stands in for the other.
export function federalAndOntario(entered: BusinessLimitEntered, versions: Held[]): BusinessLimitRun {
  const federal = businessLimit(entered, versions);
  return { ...federal, ontario: ontarioSmallBusiness(federal, versions) };
}

// The form of the business limit with nothing typed in it.
export const NO_BUSINESS_LIMIT: BusinessLimitEntered = { yearEnd: "", ownIncome: "", associatedIncome: "", limitBefore: "" };

// What the form of the capital dividend account credit sends, as typed.
export type CdaEntered = {
  // The day of the death: 2026-01-15. It decides the version of the rule.
  death: string;
  // The proceeds of the policy that the corporation received in consequence of the death.
  proceeds: string;
  // The adjusted cost basis of the policyholder's interest in the policy immediately before the death, as the
  // carrier gives it, and the date of the carrier's statement that gives it. No calculator works either out.
  costBasis: string;
  statementDate: string;
};

// The form of the capital dividend account credit with nothing typed in it.
export const NO_CDA_CREDIT: CdaEntered = { death: "", proceeds: "", costBasis: "", statementDate: "" };

// A run of the capital dividend account credit. Amounts are decimals written out ("850000.00").
export type CdaRun = {
  calculator: "cda-life-insurance-proceeds";
  label: typeof ESTIMATE;
  inputs: { death: string; proceeds: string; costBasis: string; statementDate: string };
  assumptions: string[];
  // What stands next to the result because this run in particular calls for it: a statement of the carrier dated
  // before the death, a cost basis above the proceeds.
  cautions: string[];
  versions: Used[];
  // What the proceeds add to the account, and the part of the proceeds that adds nothing to it.
  result: { credit: string; notCredited: string };
  // The version it used was unverified when the run was made.
  unverified: boolean;
};

// What the form of a calculator holds to run a run again: its figures as they would be typed. Sent as they
// are, they give the same run.
export function asEntered(run: Pick<BusinessLimitRun, "calculator" | "inputs">): BusinessLimitEntered;
export function asEntered(run: Pick<CdaRun, "calculator" | "inputs">): CdaEntered;
export function asEntered(run: Pick<BusinessLimitRun, "calculator" | "inputs"> | Pick<CdaRun, "calculator" | "inputs">): BusinessLimitEntered | CdaEntered {
  const typed = (amount: string) => money(amount).slice(1);
  if (run.calculator === "cda-life-insurance-proceeds") return { ...run.inputs, proceeds: typed(run.inputs.proceeds), costBasis: typed(run.inputs.costBasis) };
  const { inputs } = run;
  return {
    yearEnd: inputs.yearEnd,
    ownIncome: typed(inputs.ownIncome),
    // An empty field is zero; an empty limit is the whole limit, which a limit of zero is not.
    associatedIncome: inputs.associatedIncome === "0.00" ? "" : typed(inputs.associatedIncome),
    limitBefore: inputs.limitBefore === null ? "" : typed(inputs.limitBefore),
  };
}

// What a refusal for want of the cost basis tells the advisor to do.
export const ASK_THE_CARRIER = "Ask the carrier that issued the policy for a dated statement of the adjusted cost basis of the policyholder’s interest in the policy immediately before the death. The app never works a cost basis out";

// What the proceeds of one life insurance policy add to the capital dividend account of the corporation that
// received them on a death: the amount, if any, by which they exceed the adjusted cost basis entered. The day of
// the death picks the version of the rule. Refuses, with every problem named, what is not a day or not an
// amount, a death the base has no rule for, and a cost basis that comes without the carrier's figure or without
// the date of the carrier's statement: then it says what to ask the carrier.
export function cdaCredit(entered: CdaEntered, versions: Held[]): CdaRun {
  const problems: string[] = [];
  if (!isDay(entered.death)) problems.push("The date of death must be a day such as 2026-01-15");
  const proceeds = amountOf(entered.proceeds, "The proceeds received by the corporation", "1,000,000", problems);
  const given = { costBasis: entered.costBasis.trim() !== "", statementDate: entered.statementDate.trim() !== "" };
  const costBasis = given.costBasis ? amountOf(entered.costBasis, "The adjusted cost basis", "150,000", problems) : 0n;
  if (given.statementDate && !isDay(entered.statementDate)) problems.push("The date of the carrier’s statement must be a day such as 2026-02-10");
  const missing = [...(given.costBasis ? [] : ["adjusted cost basis of the policy"]), ...(given.statementDate ? [] : ["date of the carrier’s statement"])];
  if (missing.length) problems.push(`The ${missing.join(" and the ")} ${missing.length === 1 ? "is" : "are"} missing. ${ASK_THE_CARRIER}`);
  if (problems.length) throw new Error(problems.join(". "));

  const rule = versionFor(versions, "federal-cda-life-insurance-proceeds", entered.death);
  const credit = proceeds > costBasis ? proceeds - costBasis : 0n;
  return {
    calculator: "cda-life-insurance-proceeds",
    label: ESTIMATE,
    inputs: { death: entered.death, proceeds: decimal(proceeds), costBasis: decimal(costBasis), statementDate: entered.statementDate },
    assumptions: [
      "The corporation is a private corporation. It received the proceeds as a beneficiary of the policy, in consequence of the death, in the period its capital dividend account is counted over.",
      `The adjusted cost basis, ${money(decimal(costBasis))}, is the carrier’s figure from its statement of ${dayOf(entered.statementDate)}. The Act takes the adjusted cost basis of the policyholder’s interest in the policy immediately before the death, whether or not the corporation is the policyholder. The figure is not worked out or checked here.`,
      "Only the adjusted cost basis is taken off the proceeds. The other amounts the Act takes off them, named in the claim behind the rule, are taken as nil: the borrowing outstanding on a 10/8 policy, and the two amounts for an interest in the policy that was disposed of in a disposition to which subsection 148(7) applied. The policy is not an LIA policy.",
      "One policy is worked out alone. The Act counts all the policies of the period together: the total of their proceeds less the total of the amounts taken off them.",
      "The result is what this policy adds to the capital dividend account. It is not the balance of the account: the other amounts that go into the account and the capital dividends that have already become payable are not worked out here.",
    ],
    cautions: [
      // The figure is used as it was entered. It is never carried from the day of the statement to the death.
      ...(entered.statementDate < entered.death ? [`The carrier’s statement is dated ${dayOf(entered.statementDate)}, before the death of ${dayOf(entered.death)}, so the figure is not known to be the one immediately before the death. Ask the carrier for that figure before the result is relied on.`] : []),
      ...(costBasis > proceeds ? [`The cost basis is above the proceeds by ${money(decimal(costBasis - proceeds))}. In the Act’s total over all the policies of the period that difference comes off what other policies add, which is not worked out here.`] : []),
    ],
    versions: [asItStood(rule)],
    result: { credit: decimal(credit), notCredited: decimal(proceeds - credit) },
    unverified: rule.unverified,
  };
}

// One input of a run made in a case: the field of the calculator it went into, what a screen calls it, whether
// it is a day or an amount, its value as the calculator took it, and the fact or the part of the structure of
// the case it was taken from, in the words that stood there then. A fact carries how sure it was.
export type Taken = { input: string; label: string; is: "DAY" | "AMOUNT"; value: string; from: { kind: "fact" | "policy"; id: number; words: string; standing: string | null } };
// What a run made in a case keeps of the case: what it was worked out for (a policy of the case, or the case as
// a whole) and every input it took (src/lib/case-calculations.ts).
export type InCase = { caseId: number; subject: { id: number; label: string } | null; taken: Taken[] };

// A run of any calculator, and a run as the base keeps it. `inCase`: null for a run made outside a case.
export type Run = BusinessLimitRun | CdaRun;
export type Saved = Run & { id: number; at: Date; inCase: InCase | null };
// A saved run of one calculator.
export type SavedOf<C extends Calculator> = Extract<Saved, { calculator: C }>;
const RUN = `id::int as id, created_at as at, body, case_id::int as "caseId", from_case as "fromCase"`;
type Row = { id: number; at: Date; body: Run; caseId: number | null; fromCase: Omit<InCase, "caseId"> | null };
const asSaved = ({ body, caseId, fromCase, ...row }: Row): Saved => ({ ...body, ...row, inCase: caseId === null || fromCase === null ? null : { caseId, ...fromCase } });

// The versions of the rules a run used, and what it assumed: the federal side, then Ontario's when the run has one.
export const usedBy = (run: Run): Used[] => [...run.versions, ...((run.calculator === "federal-business-limit" && run.ontario?.versions) || [])];
export const assumedBy = (run: Run): string[] => [...run.assumptions, ...((run.calculator === "federal-business-limit" && run.ontario?.assumptions) || [])];

// What a run came to, in a few words.
export const outcome = (run: Run) =>
  run.calculator === "federal-business-limit"
    ? `federal business limit ${money(run.result.limit)} after the reduction${run.ontario ? `, Ontario business limit ${money(run.ontario.result.limit)}` : ""}`
    : `${money(run.result.credit)} to the capital dividend account`;

// A run in plain lines, each with what a screen calls it: what was entered, and what came out in the order of
// the arithmetic. A model that explains a run is given these, and a screen of a case shows them.
export function inLines(run: Run): { entered: [string, string][]; result: [string, string][] } {
  if (run.calculator === "cda-life-insurance-proceeds") {
    const { inputs, result } = run;
    return {
      entered: [
        ["Date of death", dayOf(inputs.death)],
        ["Proceeds received by the corporation", money(inputs.proceeds)],
        ["Adjusted cost basis of the policy, as the carrier gives it", money(inputs.costBasis)],
        ["Date of the carrier’s statement", dayOf(inputs.statementDate)],
      ],
      result: [["Credit to the capital dividend account", money(result.credit)], ["Proceeds that are not credited", money(result.notCredited)]],
    };
  }
  const { inputs, result, ontario } = run;
  return {
    entered: [
      ["Taxation year ends on", dayOf(inputs.yearEnd)],
      [`Adjusted aggregate investment income of the corporation, years ended in ${run.countedYear}`, money(inputs.ownIncome)],
      ["The same income of the associated corporations, in total", money(inputs.associatedIncome)],
      ["Business limit before this reduction", inputs.limitBefore === null ? "Not entered: the whole limit" : money(inputs.limitBefore)],
    ],
    result: [
      ["Federal business limit before the reduction", money(result.limitBefore)],
      ["Investment income counted", money(result.income)],
      ["Income above the amount the rule takes off", money(result.excess)],
      ["Amount the formula gives", money(result.formula)],
      ["Lost to the reduction", money(result.reduction)],
      ["Federal business limit after the reduction", money(result.limit)],
      ...(ontario ? [
        ["Ontario business limit", money(ontario.result.limit)],
        ["Ontario small business deduction rate for the year", `${ontario.result.deductionRate}%`],
        ["Ontario basic rate for the year", `${ontario.result.basicRate}%`],
        ["Ontario basic rate less the deduction rate", `${ontario.result.lowerRate}%`],
        ["The most the Ontario deduction can be", money(ontario.result.deduction)],
      ] satisfies [string, string][] : []),
    ],
  };
}

// Saves a run as it was made. Gives its number.
const save = async (db: Db, run: Run): Promise<number> =>
  (await db.query<{ id: number }>(`insert into calculation_runs (calculator, body) values ($1, $2::jsonb) returning id::int as id`, [run.calculator, JSON.stringify(run)])).rows[0].id;

// Runs the business limit, federal and Ontario, on what was entered, with the versions of the rules as they
// stand now, and saves the run. Gives its number.
export const runBusinessLimit = async (db: Db, entered: BusinessLimitEntered): Promise<number> => save(db, federalAndOntario(entered, await listVersions(db)));

// The same for the capital dividend account credit.
export const runCdaCredit = async (db: Db, entered: CdaEntered): Promise<number> => save(db, cdaCredit(entered, await listVersions(db)));

// One saved run, as it was made. Null when there is no such run.
export async function getRun(db: Db, id: number): Promise<Saved | null> {
  if (!Number.isSafeInteger(id) || id < 1) return null;
  const row = (await db.query<Row>(`select ${RUN} from calculation_runs where id = $1`, [id])).rows[0];
  return row ? asSaved(row) : null;
}

// How many runs the list shows.
export const RUNS_LISTED = 50;
// The saved runs, newest first.
export async function listRuns(db: Db): Promise<Saved[]> {
  return (await db.query<Row>(`select ${RUN} from calculation_runs order by id desc limit ${RUNS_LISTED}`)).rows.map(asSaved);
}

// The runs made in a case, newest first.
export async function runsIn(db: Db, caseId: number): Promise<Saved[]> {
  return (await db.query<Row>(`select ${RUN} from calculation_runs where case_id = $1 order by id desc`, [caseId])).rows.map(asSaved);
}
