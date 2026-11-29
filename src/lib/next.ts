// What happens next in a case, as a client reads it: what the client brings, whom we ask, and what the advisor
// does. It is worked out from the issues an analysis keeps, from the plain layer of the scenario templates
// (src/lib/scenarios.ts), from the options of the case (src/lib/options.ts) and from the reviews recorded for
// it. Nothing here asks a model or reads the database, and nothing here says what to choose.
import { toAsk, type Issue } from "./analysis.ts";
import { reviewBy, type Review } from "./escalations.ts";
import { SPECIALIST_ROLES, type SpecialistRole } from "./marks.ts";
import type { Options } from "./options.ts";
import type { Layered } from "./problems.ts";
import type { Language } from "./words.ts";

// A thing the advisor does next. The list is fixed; the state of the case says which of it stands:
// PAGE: prepare the page for the accountant, while the review has an issue to put on it;
// ILLUSTRATION: ask the insurer for an illustration, while an option that needs one is compared. The app keeps
// no illustration, so it cannot tell that one has come: the thing stands until such an option is taken out;
// REVIEWS: write down what a specialist said, while a review the case waits for is not recorded;
// RECOMMEND: come back with a recommendation, until every comparison of the case has the advisor's own.
export const TASKS = ["PAGE", "ILLUSTRATION", "REVIEWS", "RECOMMEND"] as const;
export type Task = (typeof TASKS)[number];

export type Next = {
  // What the client brings: the critical facts nobody knows yet, each as a question in plain words. `plain`:
  // false for a fact of a template nobody has written plain words for; it is then the template's English.
  brings: { question: string; plain: boolean }[];
  // Whom we ask: every kind of specialist the issues send the case to, as a client would call them, with what
  // to ask. `who`: null when no template that sends the case there says it in plain words. `recorded`: the day
  // of the review of that specialist that stands on the case as it is; null while there is none.
  asks: { role: SpecialistRole; who: string | null; ask: string[]; recorded: string | null }[];
  does: Task[];
  // The reviews not on record that the case waits for: those of the specialists it is sent to, and those a
  // recommendation waits for.
  waitsFor: SpecialistRole[];
  // The reviews that stand on the case as it is, each kind of specialist once, with its day.
  recorded: { role: SpecialistRole; on: string }[];
};

// `options`: the options of each comparison of the case. `reviews`: the reviews recorded for it, newest first.
export function nextOf(issues: Issue[], library: ReadonlyMap<string, Layered>, lang: Language, given: { options: Options[]; reviews: Review[] }): Next {
  const plainOf = (issue: Issue) => library.get(issue.template)?.plain;
  // One question for each fact the second step counts as open, in the words of the first template that asks it.
  const brings = toAsk(issues).map((open) => {
    const asked = issues.flatMap((issue) => {
      const required = issue.required.find((r) => r.fact === open.fact);
      return (required && plainOf(issue)?.questions.find((q) => q.id === required.id)?.[lang]) ?? [];
    })[0];
    return { question: asked ?? open.fact, plain: asked !== undefined };
  });

  const recordedOn = (role: SpecialistRole) => {
    const review = reviewBy(given.reviews, role);
    return review?.current ? review.reviewedOn : null;
  };
  const sentTo = new Map<SpecialistRole, { who: string | null; ask: string[] }>();
  for (const issue of issues) {
    for (const e of issue.escalations) {
      const one = sentTo.get(e.role) ?? { who: null, ask: [] };
      sentTo.set(e.role, one);
      const said = plainOf(issue)?.escalations.find((x) => x.id === e.id)?.[lang];
      if (!said) continue;
      one.who ??= said.who;
      if (!one.ask.includes(said.ask)) one.ask.push(said.ask);
    }
  }
  // In the order of the fixed list of roles, as the screens of a case name them everywhere.
  const roles = Object.keys(SPECIALIST_ROLES) as SpecialistRole[];
  const asks = roles.flatMap((role) => (sentTo.has(role) ? [{ role, ...sentTo.get(role)!, recorded: recordedOn(role) }] : []));

  const options = given.options.flatMap((x) => x.options);
  const waitsFor = roles.filter((role) => asks.some((a) => a.role === role && !a.recorded) || options.some((o) => o.reviews.some((r) => r.role === role && !r.recorded)));
  const stands: Record<Task, boolean> = {
    PAGE: issues.length > 0,
    ILLUSTRATION: options.some((o) => o.illustration),
    REVIEWS: waitsFor.length > 0,
    RECOMMEND: given.options.some((x) => !x.recommendation.made),
  };
  const recorded = roles.flatMap((role) => { const on = recordedOn(role); return on ? [{ role, on }] : []; });
  return { brings, asks, does: TASKS.filter((task) => stands[task]), waitsFor, recorded };
}
