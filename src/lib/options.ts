// What can be done about a case, as a client reads it: the alternatives of a comparison of the case
// (src/lib/alternatives.ts) in the plain words of the scenario templates (src/lib/scenarios.ts), each with the
// path of its money drawn from the case, and where the recommendation stands. Nothing here asks a model or
// reads the database, and nothing here picks: the order is the comparison's, No insurance first, and the
// option marked as the plan of today is the one the templates name for whoever holds the policies of the case.
// No premium and no policy value is shown. An amount is a figure the case holds, or none.
import type { Comparison } from "./alternatives.ts";
import type { Issue } from "./analysis.ts";
import type { Drawing } from "./drawing.ts";
import type { SpecialistRole } from "./marks.ts";
import { insuredFor, type Layered } from "./problems.ts";
import { NO_INSURANCE, type Holder, type Move, type Row, type Station } from "./scenarios.ts";
import type { Topic } from "./sources.ts";
import type { Language } from "./words.ts";

// A figure of a case: every amount it may be, the lowest first (the insurance on one owner, or on another);
// empty when the case holds none, which a screen draws as a question mark.
type Amounts = string[];
// A step of the path of the money. `amounts`: the figure of the case for what the step moves; null for the
// shares, which have no amount.
export type Step = { from: Station; to: Station; moves: Move; amounts: Amounts | null };
// An option as the step shows it. `text`, `rows`: null for an alternative nobody has written plain words for
// yet; its name is then the English title of its template, it has no path, and nothing says what it would
// have ready. `today`: it is the plan the case has now. `ready`: what would be there on the day: the insurance
// money its path moves; nothing ("0") with no insurance, and for any way whose money would have to be found
// on the day (its path starts at savings or a loan); and no figure for any other way that moves no insurance
// money, since a case holds no figure for a reserve or for a debt. Null also for every way to deal with money
// a business does not need: that money is there already, and no day is waited for. `illustration`: its
// premium is to come from a carrier's illustration, so the step shows none.
// `reviews`: the specialists who look at it first, and whether the review of each is recorded on the case as
// it stands.
export type Option = {
  id: string; name: string; text: string | null;
  rows: Record<Row, string> | null;
  path: Step[];
  today: boolean;
  ready: Amounts | null;
  illustration: boolean;
  reviews: { role: SpecialistRole; recorded: boolean }[];
};
// Where the recommendation of a comparison stands. `missing`: what it waits for, in numbers: the critical
// answers nobody has and the reviews not recorded; null when the comparison counts nothing as missing. `open`:
// it can be written now. `made`: the advisor's own, when it stands on the case as it is.
export type Recommendation = { missing: { answers: number; reviews: number } | null; open: boolean; made: { option: string; reasons: string; madeAt: Date } | null };
// The options of one comparison of a case.
export type Options = { topic: Topic; options: Option[]; recommendation: Recommendation };

// Who holds the policies on the owners of a case, as its drawing has them. Null when they are held in more
// ways than one, or by somebody the drawing does not place, or nobody was asked: no template names a plan for
// that. A case about money left in the company that is entered by questions is asked about no insurance, so
// with no policy on record it has no plan of today to be told of.
export function holderOf(d: Drawing): Holder | null {
  if (d.policies.length === 0) return d.insurance === "MISSING" ? "nobody" : null;
  if (d.policies.every((p) => p.heldBy === "COMPANY")) return "company";
  return d.policies.every((p) => p.heldBy === "OWNER" || p.heldBy === "OWNERS") ? "owners" : null;
}

// The insurance money of a case: what is on each owner, when every policy on record has its amount; an owner
// with no policy has nothing on them. A case with no policy has no figure for it: how much to insure for is
// not settled. `everyOwner`: the money is for the shares of whichever owner dies, so an owner nobody insures
// counts, with nothing; where it is for the loss of a key person, only who is insured counts.
function insuranceOf(d: Drawing, everyOwner: boolean): Amounts {
  const each = insuredFor(d).filter((_, i) => everyOwner || d.policies.some((p) => p.on === i)).map((one) => one.amount);
  const known = d.policies.length > 0 && each.every((amount) => amount !== null);
  return known ? [...new Set(each as string[])].sort((a, b) => Number(a) - Number(b)) : [];
}

// The options of a comparison in one language. `issues`: the issues of the analysis the comparison is drawn
// from. `holds`: who holds the policies of the case; null when that names no plan.
export function optionsOf(c: Comparison, issues: Issue[], library: ReadonlyMap<string, Layered>, lang: Language, given: { drawing: Drawing; holds: Holder | null }): Options {
  const insurance = insuranceOf(given.drawing, c.topic !== "key-person");
  // The amount of a step is the figure the case holds for what it moves. No case holds a price of the shares
  // yet, or a part of one, and none holds a premium.
  const spare = given.drawing.money?.amount;
  const amountsOf = (moves: Move): Step["amounts"] => (moves === "shares" ? null : moves === "insurance" ? insurance : moves === "surplus" && spare ? [spare] : []);
  // Money a business does not need is there already: no way to deal with it waits for a day.
  const waitsForADay = c.topic !== "corporate-surplus";
  // The plain words of an alternative are those of the first issue of the topic whose template says it. A
  // layer loaded before layers said the alternatives has none.
  const layers = issues.filter((issue) => issue.topic === c.topic).flatMap((issue) => library.get(issue.template)?.plain?.alternatives ?? []);
  const missing = { answers: c.missing.facts.length, reviews: c.missing.reviews.length };
  const made = c.open && c.recommendation?.current ? c.recommendation : null;
  return {
    topic: c.topic,
    options: c.alternatives.map((alt): Option => {
      const plain = layers.find((said) => said.id === alt.id);
      const { name, text, ...rows } = plain?.[lang] ?? { name: alt.title, text: null };
      const path = (plain?.path ?? []).map((step): Step => ({ ...step, amounts: amountsOf(step.moves) }));
      return {
        id: alt.id, name, text,
        rows: plain ? (rows as Record<Row, string>) : null,
        path,
        today: plain !== undefined && plain.today === given.holds,
        ready: plain && waitsForADay ? path.find((step) => step.moves === "insurance")?.amounts ?? (alt.id === NO_INSURANCE || path[0]?.from === "lender" ? ["0"] : []) : null,
        illustration: alt.illustration,
        reviews: alt.reviews.map(({ role, review }) => ({ role, recorded: review?.current === true })),
      };
    }),
    recommendation: { missing: missing.answers + missing.reviews > 0 ? missing : null, open: c.open, made: made && { option: made.alternative, reasons: made.reasons, madeAt: made.madeAt } },
  };
}
