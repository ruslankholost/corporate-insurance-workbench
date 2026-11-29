// What the path of a case shows, step by step. The first step, Situation: the case by its name, the drawing of
// who owns what, made from the structure the case stores, and, for a case that is entered by questions, where
// its interview stands. A case entered through the old forms and a case entered through the interview are
// drawn by the same function. The second step, What is not right: what the review of the case found, as
// problems in plain words with the counters above them. The third step, Options: the alternatives of the
// comparison of the case side by side, each with the path of its money, and where the recommendation stands.
// The last step, What next: what the client brings, whom we ask and what the advisor does. The two pages a
// client takes away are made from the same. A screen of the path asks one function for everything it shows, in
// one language and for one mode.
// The review of a case is its analysis (src/lib/analysis.ts), made here once for each state of the case.
import { compare } from "./alternatives.ts";
import { analyseCase, getAnalysis } from "./analysis.ts";
import { calculationsOf, runInCase } from "./case-calculations.ts";
import { answersOf, askedAbout } from "./case-interview.ts";
import { getCase, noCase, type Topic } from "./cases.ts";
import { torontoDay } from "./checks.ts";
import type { Db } from "./db.ts";
import { drawing, tally, type Drawing, type Situation } from "./drawing.ts";
import { listReviews } from "./escalations.ts";
import { costOfCase, type Gateway } from "./gateway.ts";
import { NOT_SURE, next as nextQuestion, place, told, type Answers, type Place } from "./interview.ts";
import { rulesBehind } from "./law.ts";
import { nextOf, type Next } from "./next.ts";
import { holderOf, optionsOf, type Options } from "./options.ts";
import { calculatorsOf, offered, problemsOf, runFor, type Counters, type Given, type Problem } from "./problems.ts";
import type { Holder } from "./scenarios.ts";
import { plainLayers } from "./scenarios.ts";
import type { View } from "./shell.ts";
import { getStructure } from "./structure.ts";

export type CasePath = {
  id: number; title: string; topic: Topic | null;
  drawing: Drawing;
  // How much of the drawing is in place, and how much is missing or out of date.
  tally: ReturnType<typeof tally>;
  // The interview of a case that is entered by questions: the answers so far, each as given, and the place of
  // the screen in it. Null for a case entered the old way: its first step is the drawing alone.
  interview: (Place & { answers: Answers }) | null;
  // How far the path can be opened: the second step waits for the last answer of a case entered by questions,
  // and the two after it for the review the second step makes.
  reach: 1 | 2 | 4;
  // What the review of the case found. Null when the case has no review of what it holds now (it was never
  // reviewed, or has changed since), and on a screen that stands on a question, which shows none of it.
  review: { problems: Problem[]; counters: Counters } | null;
  // What can be done about it: the options of each comparison of the case, one for each topic its issues are
  // of. Null where `review` is.
  options: Options[] | null;
  // Who does what next. Null where `review` is.
  next: Next | null;
  // What the calls to models made for the case have cost, in US dollars. Null while a client is looking, and
  // on a screen that stands on a question.
  cost: number | null;
};

// The structure keeps a part as a form shows it: every value as text, an empty text for none.
const numbered = (typed: string) => (typed === "" ? null : Number(typed));

// The newest analysis of a case, when it is of the case as it stands: its review. Null when the case was never
// analysed or has changed since. A change to the scenario library, or to how the app reads a case, leaves a
// review standing: it is made anew from Details, not behind the advisor's back at the price of a review.
async function standing(db: Db, caseId: number) {
  const a = await getAnalysis(db, caseId);
  return a && !a.outOfDate.theCase ? a : null;
}

const NOT_REVIEWED = { review: null, options: null, next: null };
// The topic of the scenario templates a case of each topic is about. What the review of a case raises about
// its own topic stands before what it raises about another.
const TEMPLATES_ABOUT: Record<Topic, Options["topic"]> = { PARTNERS: "buy-sell", KEY_PERSON: "key-person", SURPLUS: "corporate-surplus", ESTATE: "estate-liquidity" };

// What the review of a case found, what can be done about it, and who does what next. The words are the library's of today; a
// claim the base has flagged or lost since stands behind no problem; a figure is the run that stands in the
// case; the options are those of the comparisons the case has now. `holds`: who holds its policies.
async function reviewOf(db: Db, caseId: number, view: View, given: Pick<Given, "drawing" | "insured" | "about"> & { holds: Holder | null }): Promise<Pick<CasePath, "review" | "options" | "next">> {
  const a = await standing(db, caseId);
  if (!a) return NOT_REVIEWED;
  const [library, rules, calculations, { comparisons }, reviews] = await Promise.all([
    plainLayers(db), rulesBehind(db, a.issues.flatMap((i) => i.law.flatMap((p) => p.claims)), view.presenting), calculationsOf(db, caseId), compare(db, caseId), listReviews(db, caseId),
  ]);
  const options = comparisons.map((c) => optionsOf(c, a.issues, library, view.lang, given)).sort((x, y) => Number(y.topic === given.about) - Number(x.topic === given.about));
  return { review: problemsOf(a.issues, library, view.lang, { ...given, rules, calculations }), options, next: nextOf(a.issues, library, view.lang, { options, reviews }) };
}

// Works out the figures the problems of a reviewed case are owed, and says how many it made: a calculator
// that belongs to a problem is run, in the case and on what the case gives, when the case gives every input
// and no run stands for it. No model is asked. A case that lacks an input is left alone: its card lists what
// is lacking. A review ends with this, and the second step asks for it by itself when it finds a figure owed:
// a case reviewed before figures were worked out, or one whose run failed, gets it the next time it is opened.
// ponytail: a calculator may still refuse what a case gives (a day of death the base has no rule for). The
// card then says the figure is not worked out and not why; running it from Details does.
export async function workOut(db: Db, caseId: number): Promise<number> {
  const a = await standing(db, caseId);
  if (!a) return 0;
  const [library, calculations] = await Promise.all([plainLayers(db), calculationsOf(db, caseId)]);
  let made = 0;
  for (const calculator of calculatorsOf(a.issues, library)) {
    const offer = offered(calculations, calculator);
    if (offer && offer.lacking.length === 0 && !runFor(calculations, offer)) made += await runInCase(db, caseId, calculator, offer.subject?.id ?? null).then(() => 1, () => 0);
  }
  return made;
}

// The reviews being made in this process, by case.
const underway = new Map<number, Promise<void>>();

// Reviews a case as it stands. The second step asks for this by itself: nobody presses "analyse". A case
// whose newest analysis is of what it holds now is left alone, so opening the step again costs nothing, and a
// case that is entered by questions is reviewed once the last of them has its answer. When the model fails,
// nothing is kept and the failure reaches the caller. So does a case that changed while the model was reading
// it: the analysis is kept, as any analysis is, but it is no review of the case as it stands, and the screen
// that asked must not be left waiting for one.
// A review takes half a minute, and a screen left and opened again in that time asks a second time: the second
// request waits for the first and pays nothing.
// ponytail: that holds within one process. Two processes asked at the same moment both pay for a review: the
// database gives the app no transaction to hold a lock in. A row that says "being reviewed" when the log shows
// it happening.
export function review(db: Db, models: Gateway, caseId: number): Promise<void> {
  const made = underway.get(caseId) ?? reviewed(db, models, caseId).finally(() => underway.delete(caseId));
  underway.set(caseId, made);
  return made;
}
async function reviewed(db: Db, models: Gateway, caseId: number): Promise<void> {
  const c = await getCase(db, caseId);
  if (!c) throw noCase(caseId);
  const asked = askedAbout(c.topic);
  if (asked && nextQuestion(asked, await answersOf(db, caseId)) !== null) throw new Error("The questions of this case are not all answered yet");
  if (await standing(db, caseId)) return;
  await analyseCase(db, models, caseId);
  if (!(await standing(db, caseId))) throw new Error("The case changed while it was being reviewed");
  await workOut(db, caseId);
}

// Null when there is no such case. `view`: the language the plain words come in, and whether a client is
// looking. `now`: the moment whose year, as Toronto counts it, says how old an agreement is. `at`: the
// question the screen asks for by its id; without it, or when the case has no such question, the screen stands
// on the first question with no answer.
export async function casePath(db: Db, caseId: number, view: View, { now = new Date(), at }: { now?: Date; at?: string } = {}): Promise<CasePath | null> {
  const c = await getCase(db, caseId);
  if (!c) return null;
  // A case that is entered by questions has the questions of its topic and its answers; one entered the old
  // way has neither.
  const asked = askedAbout(c.topic);
  const [s, answers] = await Promise.all([getStructure(db, caseId), asked ? answersOf(db, caseId) : null]);
  const situation: Situation = {
    parties: [...c.people, ...c.corporations, ...c.trusts].map(({ id, role }) => ({ id, role })),
    holdings: s.ownership.flatMap((o) => o.classes.flatMap((shares) => shares.holdings.map((h) => ({ holder: Number(h.typed.holder_id), corporation: o.corporation.id, shares: shares.id, percent: h.percent })))),
    agreements: s.agreements.map((a) => ({ kind: a.typed.kind, inPlace: a.typed.in_place, updatedYear: numbered(a.typed.updated_year) })),
    policies: s.policies.map((p) => ({ insured: Number(p.typed.insured_id), owner: numbered(p.typed.owner_id), amount: p.typed.face_amount || null })),
    // What the client said where the structure has no place for it, and what was not asked about yet.
    ...(asked && answers && told(asked, answers)),
  };
  const d = drawing(situation, Number(torontoDay(now).slice(0, 4)));
  const interview = asked && answers && { ...place(asked, answers, at), answers };
  // The owner each policy is on, as the drawing places the owners: the shareholders, in the order of the case.
  const owners = situation.parties.filter((p) => p.role === "SHAREHOLDER");
  const insured = new Map(s.policies.flatMap((p) => {
    const owner = d.owners[owners.findIndex((o) => o.id === Number(p.typed.insured_id))];
    return owner ? [[p.id, owner.name] as const] : [];
  }));
  // A client who is not sure there is insurance has no plan of today to be told of.
  const holds = answers?.insurance === NOT_SURE ? null : holderOf(d);
  const [found, cost] = interview?.question ? [NOT_REVIEWED, null] : await Promise.all([reviewOf(db, caseId, view, { drawing: d, insured, holds, about: c.topic && TEMPLATES_ABOUT[c.topic] }), view.presenting ? null : costOfCase(db, caseId)]);
  return { id: c.id, title: c.title, topic: c.topic, drawing: d, tally: tally(d), interview, reach: asked && answers && nextQuestion(asked, answers) !== null ? 1 : found.review ? 4 : 2, ...found, cost };
}
