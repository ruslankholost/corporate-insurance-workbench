// What is not right in a case, as a client reads it: the problems the review of the case raised, in the words
// of the plain layer of the scenario templates (src/lib/scenarios.ts), and the three counters above them.
// Nothing here asks a model or reads the database: it is worked out from the issues an analysis keeps, from
// the templates as the library holds them, and from the drawing of the case.
// The words are those of the library as it stands, not of the day of the analysis: a problem reworded by hand
// reads the new way without a new review. What the review found (the red flags matched, the facts not known)
// is as the analysis kept it.
import { sentTo, toAsk, type Issue } from "./analysis.ts";
import type { Calculator, CdaEntered } from "./calculations.ts";
import { madeFor, type Calculations, type Lack, type Offer } from "./case-calculations.ts";
import type { Drawing } from "./drawing.ts";
import type { RuleBehind } from "./law.ts";
import type { PictureKind, Template } from "./scenarios.ts";
import type { Language } from "./words.ts";

// An owner as the drawing of the case names them.
export type Owner = Drawing["owners"][number]["name"];
// The picture of a problem, with what the case gives it.
export type Picture =
  | { kind: "none" }
  // The questions the problem asks for that nobody has answered yet, in plain words.
  | { kind: "questions"; open: string[] }
  // What is ready on the day against the price of the shares, for which a case holds no figure. `ready`: the
  // insurance on each owner, or on all of them ("EACH") when it is the same; "0" for an owner with no policy,
  // null for one whose policy has no amount on record.
  | { kind: "bar"; ready: { on: Owner | "EACH"; amount: string | null }[] }
  // What a policy pays the company, and what goes on from there, which nobody has worked out. `whole`: the
  // proceeds the calculator of the problem would take from the case; null when the case has no policy on
  // record that pays a corporation of it, or no amount for it.
  | { kind: "split"; whole: string | null };

// The figure a calculation of the case gives a problem, by its calculator. Every figure is the run's own.
// The credit to the capital dividend account: what the proceeds of a policy add to the account of the
// corporation they are paid to, and the part that adds nothing, which is the cost basis on the carrier's
// statement of that day. `on`: the owner the policy is on; null when it is on nobody the drawing shows.
// The business limit: what the corporation has of it before investment income is counted, what that income
// takes off and what is left, for the taxation year that ends on `yearEnd`. `income`: the investment income
// counted, the corporation's own and that of the corporations associated with it.
export type Worked =
  | { calculator: "cda-life-insurance-proceeds"; on: Owner | null; proceeds: string; added: string; notAdded: string; statement: string }
  | { calculator: "federal-business-limit"; before: string; left: string; lost: string; income: string; yearEnd: string };
// The calculation that belongs to a problem, as the case has it now: worked out, or what the case still has
// to give before it can be. Neither: the case gives everything and the figure is not worked out yet.
export type Calculation = { worked: Worked | null; lacking: Lack[] };

// A problem as its card shows it. `text`: null for an issue whose template has no plain layer yet: the card is
// then the issue itself, under the English title of its template, and its id is the id of the template.
// `who`: who can answer, as a client would call them. `rules`: the claims of the base behind the problem, as
// the panel one tap deeper shows them: the law itself is never in the words of the card. `calculation`: null
// for a problem no calculator belongs to.
export type Problem = { id: string; title: string; text: string | null; picture: Picture; who: string[]; rules: RuleBehind[]; calculation: Calculation | null };
// The counters of the step: the problems, the critical facts nobody knows yet, and the kinds of specialist the
// issues send the case to.
export type Counters = { problems: number; questions: number; specialists: number };
// What the library says of a template in plain words, with the red flags a problem names its law by.
export type Layered = Pick<Template, "red_flags" | "plain">;

// A problem as the issues raise it, before the case gives it anything: the questions it leaves open, the claims
// behind it by their numbers, and the calculator that belongs to it.
// `own`: an issue of the topic the case itself is about raised it.
type Raised = Omit<Problem, "picture" | "rules" | "calculation"> & { order: number; own: boolean; picture: PictureKind; open: string[]; claims: number[]; calculator: Calculator | null };
const add = <T>(to: T[], more: T[]) => { for (const one of more) if (!to.includes(one)) to.push(one); };

// The problems of these issues. A problem of the plain layer is there when the analysis raised it: one of the
// red flags it shows on was matched, or one of the required facts it shows on is not known. Two issues that
// share a problem give one card. The order is the one the templates give, with what the topic of the case
// itself raises (`about`) before what another topic adds; an issue with no plain layer comes after them, one
// card each.
function raised(issues: Issue[], library: ReadonlyMap<string, Layered>, lang: Language, about?: string | null): Raised[] {
  const written = new Map<string, Raised>();
  const bare: Raised[] = [];
  for (const issue of issues) {
    const t = library.get(issue.template);
    if (!t?.plain) {
      bare.push({ id: issue.template, order: Infinity, own: false, title: issue.title, text: null, picture: "none", open: [], who: [], claims: [], calculator: null });
      continue;
    }
    const { problems, questions, escalations } = t.plain;
    const matched = new Set(issue.redFlags.map((f) => f.id));
    const notKnown = new Set(issue.required.filter((r) => r.state !== "KNOWN").map((r) => r.id));
    for (const p of problems) {
      if (!p.shows.red_flags.some((id) => matched.has(id)) && !p.shows.facts.some((id) => notKnown.has(id))) continue;
      const one = written.get(p.id) ?? { id: p.id, order: p.order, own: false, title: p[lang].title, text: p[lang].text, picture: p.picture, open: [], who: [], claims: [], calculator: p.calculator ?? null };
      written.set(p.id, one);
      one.own ||= issue.topic === about;
      add(one.open, p.asks.filter((id) => notKnown.has(id)).flatMap((id) => questions.find((q) => q.id === id)?.[lang] ?? []));
      add(one.who, p.who.flatMap((id) => escalations.find((e) => e.id === id)?.[lang].who ?? []));
      // The law behind the red flags it shows on, matched or not: a fact that is not known matters for the
      // same reason. The claims are those the analysis picked for these points.
      const points = new Set(t.red_flags.filter((f) => p.shows.red_flags.includes(f.id)).flatMap((f) => f.law));
      add(one.claims, issue.law.filter((point) => point.id !== null && points.has(point.id)).flatMap((point) => point.claims));
    }
  }
  return [...[...written.values()].sort((a, b) => Number(b.own) - Number(a.own) || a.order - b.order), ...bare];
}

// Several amounts as one: null when one of them is not on record.
const together = (amounts: (string | null)[]) => (amounts.some((a) => a === null) ? null : String(Math.round(amounts.reduce((sum, a) => sum + Number(a), 0) * 100) / 100));

// The insurance on each owner of a drawing: "0" for an owner with no policy, null for one with a policy whose
// amount is not on record.
export const insuredFor = (d: Drawing) => d.owners.map((o, i) => ({ on: o.name, amount: together(d.policies.filter((p) => p.on === i).map((p) => p.amount)) }));

function pictured(kind: PictureKind, open: string[], d: Drawing, offer: Offer | null): Picture {
  if (kind === "questions") return { kind, open };
  if (kind === "bar") {
    const each = insuredFor(d);
    return { kind, ready: each.length > 1 && each.every((e) => e.amount === each[0].amount) ? [{ on: "EACH", amount: each[0].amount }] : each };
  }
  // The amount is the one the calculation would start from, so the card and the figure never say two things.
  if (kind === "split") return { kind, whole: offer?.taken.find((taken) => taken.input === ("proceeds" satisfies keyof CdaEntered))?.value ?? null };
  return { kind };
}

// The offer of a calculator that a card speaks of: the first the case can run, else the first there is.
// ponytail: one policy to a card. A case with two policies of the company shows the figure of the first; the
// rest are in Details.
export function offered(calculations: Calculations, calculator: Calculator): Offer | null {
  const offers = calculations.offers.filter((offer) => offer.calculator === calculator);
  return offers.find((offer) => offer.lacking.length === 0) ?? offers[0] ?? null;
}
// The run that stands for an offer: the newest made for it on what the case still gives.
export const runFor = (calculations: Calculations, offer: Offer) => calculations.runs.find((run) => run.current && madeFor(run, offer)) ?? null;
// The calculators that belong to the problems of these issues, each once.
export const calculatorsOf = (issues: Issue[], library: ReadonlyMap<string, Layered>): Calculator[] => [...new Set(raised(issues, library, "en").flatMap((p) => p.calculator ?? []))];

function calculated(offer: Offer | null, calculations: Calculations, insured: ReadonlyMap<number, Owner>): Calculation {
  if (!offer) return { worked: null, lacking: [] };
  const run = runFor(calculations, offer);
  if (!run) return { worked: null, lacking: offer.lackKinds };
  const worked: Worked = run.calculator === "cda-life-insurance-proceeds"
    ? { calculator: run.calculator, on: insured.get(offer.subject?.id ?? NaN) ?? null, proceeds: run.inputs.proceeds, added: run.result.credit, notAdded: run.result.notCredited, statement: run.inputs.statementDate }
    : { calculator: run.calculator, before: run.result.limitBefore, left: run.result.limit, lost: run.result.reduction, income: run.result.income, yearEnd: run.inputs.yearEnd };
  return { worked, lacking: [] };
}

// What a card of the home screen says of a reviewed case: how many problems, and how many questions are open.
export const counted = (issues: Issue[], library: ReadonlyMap<string, Layered>) => ({ problems: raised(issues, library, "en").length, questions: toAsk(issues).length });

// What a case gives the problems of its issues. `rules`: the claims a screen may show now, each as its panel
// shows it; no other stands behind a problem. `calculations`: the calculators as the case offers them and the
// runs made in it. `insured`: the owner each policy of the case is on, by the number of the policy. `about`:
// the topic of the templates the case itself is about; its problems come first. Left out, no topic does.
export type Given = { drawing: Drawing; rules: ReadonlyMap<number, RuleBehind>; calculations: Calculations; insured: ReadonlyMap<number, Owner>; about?: string | null };

// The second step of a case: its problems in one language, each with its picture drawn from the case, the
// rules behind it and the figure worked out for it, and the counters.
export function problemsOf(issues: Issue[], library: ReadonlyMap<string, Layered>, lang: Language, given: Given): { problems: Problem[]; counters: Counters } {
  const problems = raised(issues, library, lang, given.about).map(({ order: _, own: __, open, picture, claims, calculator, ...p }): Problem => {
    const offer = calculator && offered(given.calculations, calculator);
    return {
      ...p,
      picture: pictured(picture, open, given.drawing, offer),
      rules: claims.flatMap((claim) => given.rules.get(claim) ?? []),
      calculation: calculator && calculated(offer, given.calculations, given.insured),
    };
  });
  return { problems, counters: { problems: problems.length, questions: toAsk(issues).length, specialists: sentTo(issues).length } };
}
