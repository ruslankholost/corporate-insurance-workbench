// Calculations inside a case. A calculator run in a case takes every input from the case and none from a form:
// from the structure of the case (a policy with its face amount and the carrier's figure for its cost basis) and
// from the facts that say which figure they give (src/lib/cases.ts). What the case does not give is listed as a
// fact to get, and nothing is worked out until it is there. So the day that picks the versions of the rules is
// the day of the case, the last day of its taxation year or its day of death, and never today.
// A run is saved with the case, with each input and where it was taken from as that stood then. Whether a run
// still speaks of the case is worked out each time against the case as it stands: once a fact or a figure of
// the structure it took changes, it is a run made on an earlier state of the case. Nothing here touches the
// case, its structure or its facts; a run adds a line to the history and nothing else.
import { ASK_THE_CARRIER, CALCULATORS, ESTIMATE, cdaCredit, federalAndOntario, outcome, runsIn, type BusinessLimitEntered, type Calculator, type CdaEntered, type InCase, type Run, type Saved, type Taken } from "./calculations.ts";
import { FIGURES, change, figureNamed, figureOf, getCase, noCase, policyLabel, standingOf, type Case, type Figure } from "./cases.ts";
import { outside } from "./checks.ts";
import type { Db } from "./db.ts";
import { decimal, hundredths } from "./money.ts";
import { listVersions, type Held } from "./rules.ts";
import { getStructure, type Structure } from "./structure.ts";

// What a case can lack for a calculator: a figure no fact gives, a policy that pays a corporation of the case,
// the face amount of the policy, or the carrier's figure for its cost basis with the date of the statement.
export type Lack = Needed | "PAID_POLICY" | "FACE_AMOUNT" | "COST_BASIS";
// The figures no calculator goes without.
type Needed = Exclude<Figure, "ASSOCIATED_INVESTMENT_INCOME" | "BUSINESS_LIMIT">;
// A calculator as a case offers it: what it would be worked out for, the inputs the case gives with where each
// comes from, what it takes for an input it can go without (`without`), and the facts to get before it can be
// run: `lacking` in the words of the back office, `lackKinds` the same by kind, for a screen that says it in plain
// words. A calculator that works on one policy is offered once for each policy it applies to.
export type Offer = Pick<InCase, "subject" | "taken"> & { calculator: Calculator; without: string[]; lacking: string[]; lackKinds: Lack[] };
// A run made in a case. `current`: everything it took from the case is still what the case gives.
export type CaseRun = Saved & { inCase: InCase; current: boolean };
export type Calculations = { offers: Offer[]; runs: CaseRun[] };

// An offer with the way to work it out, on the versions of the rules handed to it: null while something is lacking.
type Runnable = Offer & { run: ((versions: Held[]) => Run) | null };

// The input a fact of the case gives, or null when no fact gives that figure.
function fromFact(c: Case, figure: Figure, input: string, label: string): Taken | null {
  const fact = c.facts.find((f) => f.gives === figure);
  const value = fact ? figureOf(fact) : null;
  return fact && value !== null ? { input, label, is: FIGURES[figure].is, value, from: { kind: "fact", id: fact.id, words: fact.text, standing: standingOf(fact) } } : null;
}
// A thing a case lacks: its kind, and the fact to get in words.
type Gap = [Lack, string];
// A figure no fact gives, as a fact to get.
const toGet = (figure: Needed): Gap => [figure, `${FIGURES[figure].label}. No fact of the case gives it: add the fact, as your assumption if it is one, and say that it gives this figure.`];
const lackOf = (gaps: Gap[]) => ({ lackKinds: gaps.map(([kind]) => kind), lacking: gaps.map(([, words]) => words) });
// The inputs among these that the case gives.
const present = (...taken: (Taken | null)[]) => taken.filter((t) => t !== null);
// What was taken, as the fields of a calculator's form, each under its name. Where an input is taken, its name
// is held to the fields of the form it goes into.
const asFields = (taken: Taken[]) => Object.fromEntries(taken.map((t) => [t.input, t.value]));

// The credit to the capital dividend account, for each policy of the case that pays a corporation of it: the
// proceeds are the face amount the structure holds, and the cost basis is the carrier's figure with the date of
// its statement, as the structure holds them. A lender is paid as a creditor and has no such account here.
function creditOffers(c: Case, s: Structure): Runnable[] {
  const calculator = "cda-life-insurance-proceeds" as const;
  const receives = new Map(c.corporations.filter((p) => p.role !== "LENDER").map((p) => [String(p.id), p.label]));
  const death = fromFact(c, "DEATH", "death" satisfies keyof CdaEntered, "Date of death");
  const noDeath = death ? [] : [toGet("DEATH")];
  const policies = s.policies.filter((p) => receives.has(p.typed.beneficiary_id));
  if (policies.length === 0) {
    return [{ calculator, subject: null, taken: present(death), without: [], ...lackOf([["PAID_POLICY", "A policy of which a corporation of the case is the beneficiary. The structure of the case has none: the calculator works on what a corporation receives."], ...noDeath]), run: null }];
  }
  return policies.map((p): Runnable => {
    const label = policyLabel(Number(p.typed.ordinal));
    const from = (words: string): Taken["from"] => ({ kind: "policy", id: p.id, words, standing: null });
    const amount = (dollars: string) => decimal(hundredths(dollars)!);
    const proceeds: Taken | null = p.typed.face_amount === "" ? null
      : { input: "proceeds" satisfies keyof CdaEntered, label: "Proceeds received by the corporation", is: "AMOUNT", value: amount(p.typed.face_amount), from: from(`Face amount of ${label}, of which ${receives.get(p.typed.beneficiary_id)} is the beneficiary`) };
    // The carrier's figure and the date of its statement stand together or not at all.
    const carriers: Taken[] = p.typed.acb === "" ? [] : [
      { input: "costBasis" satisfies keyof CdaEntered, label: "Adjusted cost basis of the policy, as the carrier gives it", is: "AMOUNT", value: amount(p.typed.acb), from: from(`Adjusted cost basis of ${label}, the carrier’s figure`) },
      { input: "statementDate" satisfies keyof CdaEntered, label: "Date of the carrier’s statement", is: "DAY", value: p.typed.statement_date, from: from(`Carrier’s statement for ${label}`) },
    ];
    const taken = [...present(death, proceeds), ...carriers];
    const gaps: Gap[] = [
      ...noDeath,
      ...(proceeds ? [] : [["FACE_AMOUNT", `The face amount of ${label}. The structure of the case has it as not known.`] satisfies Gap]),
      ...(carriers.length > 0 ? [] : [["COST_BASIS", `The adjusted cost basis of ${label} as the carrier states it, with the date of the carrier’s statement. ${ASK_THE_CARRIER}.`] satisfies Gap]),
    ];
    return { calculator, subject: { id: p.id, label }, taken, without: [], ...lackOf(gaps), run: gaps.length > 0 ? null : (versions) => cdaCredit(asFields(taken) as CdaEntered, versions) };
  });
}

// The business limit, federal and Ontario, for the case as a whole: the year and the income come from the
// facts that give them. The income of the associated corporations and an assigned limit are taken when a fact
// gives them, and the calculator goes without them when none does.
function limitOffers(c: Case): Runnable[] {
  const field = (name: keyof BusinessLimitEntered) => name;
  const yearEnd = fromFact(c, "TAXATION_YEAR_END", field("yearEnd"), "Taxation year ends on");
  const own = fromFact(c, "INVESTMENT_INCOME", field("ownIncome"), FIGURES.INVESTMENT_INCOME.label);
  const associated = fromFact(c, "ASSOCIATED_INVESTMENT_INCOME", field("associatedIncome"), FIGURES.ASSOCIATED_INVESTMENT_INCOME.label);
  const share = fromFact(c, "BUSINESS_LIMIT", field("limitBefore"), FIGURES.BUSINESS_LIMIT.label);
  const taken = present(yearEnd, own, associated, share);
  const gaps = [...(yearEnd ? [] : [toGet("TAXATION_YEAR_END")]), ...(own ? [] : [toGet("INVESTMENT_INCOME")])];
  const without = [
    ...(associated ? [] : [`No fact gives ${figureNamed("ASSOCIATED_INVESTMENT_INCOME")}: it is taken as zero.`]),
    ...(share ? [] : [`No fact gives ${figureNamed("BUSINESS_LIMIT")}: the whole limit of the year is taken.`]),
  ];
  // A field of the form left empty is how the calculator is told to go without it.
  const run = (versions: Held[]) => federalAndOntario({ yearEnd: "", ownIncome: "", associatedIncome: "", limitBefore: "", ...asFields(taken) }, versions);
  return [{ calculator: "federal-business-limit", subject: null, taken, without, ...lackOf(gaps), run: gaps.length > 0 ? null : run }];
}

// Every calculator as the case offers it now.
const offersIn = (c: Case, s: Structure): Runnable[] => [...limitOffers(c), ...creditOffers(c, s)];
// What a run took, as one text: each input with its value, where it came from, and the words and the sureness
// that stood there. The table keeps the names of an object in an order of its own, so they are left out.
const tookAs = (taken: Taken[]) => JSON.stringify(taken.map((t) => [t.input, t.value, t.from.kind, t.from.id, t.from.words, t.from.standing]));
// A run was made for what an offer is for: the same calculator, and the same policy or the case as a whole.
export const madeFor = (run: Pick<CaseRun, "calculator" | "inCase">, offer: Pick<Offer, "calculator" | "subject">) =>
  run.calculator === offer.calculator && (run.inCase.subject?.id ?? null) === (offer.subject?.id ?? null);

// The calculators as a case offers them now, and the runs made in it, newest first. Which of them a screen shows
// is for the issues of the case to say: a scenario template names the calculators that apply to it.
export async function calculationsOf(db: Db, caseId: number): Promise<Calculations> {
  const c = await getCase(db, caseId);
  if (!c) throw noCase(caseId);
  const [s, runs] = await Promise.all([getStructure(db, caseId), runsIn(db, caseId)]);
  const offers = offersIn(c, s).map(({ run: _, ...offer }): Offer => offer);
  return {
    offers,
    runs: runs.flatMap((run): CaseRun[] => {
      const { inCase } = run;
      if (!inCase) return [];
      const now = offers.find((offer) => madeFor({ ...run, inCase }, offer));
      return [{ ...run, inCase, current: now !== undefined && tookAs(now.taken) === tookAs(inCase.taken) }];
    }),
  };
}

// Runs a calculator in a case, on what the case gives now: for the policy of that number, or for the case as a
// whole when the calculator works on no policy. It is refused, with the facts to get, while the case lacks an
// input. The run is saved with the case and its line is written in the history of the case, both or neither.
// Gives the number of the run.
export async function runInCase(db: Db, caseId: number, calculator: Calculator, subject: number | null): Promise<number> {
  if (!Object.hasOwn(CALCULATORS, calculator)) throw new Error(outside("calculator", calculator, CALCULATORS));
  const c = await getCase(db, caseId);
  if (!c) throw noCase(caseId);
  const offer = offersIn(c, await getStructure(db, caseId)).find((o) => o.calculator === calculator && (o.subject?.id ?? null) === subject);
  if (!offer) throw new Error(`Case ${caseId} has nothing of that number to run this calculator for`);
  if (!offer.run) throw new Error(`Nothing was worked out. The case does not give: ${offer.lacking.join(" ")}`);
  const run = offer.run(await listVersions(db));
  const id = await change(db, caseId, `Calculation run: ${CALCULATORS[calculator].title}${offer.subject ? `, ${offer.subject.label}` : ""}: ${outcome(run)}. ${ESTIMATE}`,
    `insert into calculation_runs (calculator, body, case_id, from_case) select $3, $4::jsonb, c.id, $5::jsonb from cases c where c.id = $1`,
    [calculator, JSON.stringify(run), JSON.stringify({ subject: offer.subject, taken: offer.taken })]);
  if (id === null) throw noCase(caseId);
  return id;
}
