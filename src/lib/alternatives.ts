// Alternatives module: the comparison of the ways to deal with what a case raises. The alternatives are those of
// the scenario templates behind the issues of the newest analysis of the case, as that analysis kept them
// (src/lib/analysis.ts). The issues of one topic share a comparison, and an alternative that several of them
// list stands in it once. "No insurance" is an alternative of every template, so it is in every comparison, and
// it cannot be taken out. Every row of a comparison is the words of a template or a count of what the case
// holds: no model is asked, and no premium or policy value is shown or worked out.
// The app marks no alternative as better. A recommendation is the advisor's own, and can be written only when
// nothing is missing: the analysis speaks of the case as it stands, every critical fact of the issues is known,
// and every review the comparison lists is recorded on the case as it stands. It is tied to that state of the
// case; once the case changes, it is a recommendation made on an earlier state.
// What the advisor takes out of a comparison, and what he recommends, are not facts of the case: nothing here
// touches the case, its structure or its facts.
import { askFirst, getAnalysis, sentTo, stateOf, toAsk, type Analysis, type Issue, type Open, type RequiredFact } from "./analysis.ts";
import type { Calculator } from "./calculations.ts";
import { change, isId, noCase, refuseIdentifying } from "./cases.ts";
import type { Db } from "./db.ts";
import { listReviews, reviewBy, type Review } from "./escalations.ts";
import type { Gateway } from "./gateway.ts";
import type { Point } from "./law.ts";
import { SPECIALIST_ROLES, type SpecialistRole } from "./marks.ts";
import { NO_INSURANCE } from "./scenarios.ts";
import { TOPICS, type Topic } from "./sources.ts";

export const LONGEST_REASONS = 2000;

// A review a comparison lists, with the one recorded for the case: null when none is.
export type Listed = { role: SpecialistRole; review: Review | null };
// An alternative as a comparison shows it. `issues`: the issues whose templates list it. `toKnow`: of the
// required facts it turns on, those the case does not have as known, in the order to ask; `turnsOn`: how many
// it turns on in all. `reviews`: the roles whose review it needs. `law`: the points of law and tax the
// templates name for it, each wording once, with the claims of the base picked for each (src/lib/law.ts).
// `calculators`: the calculators those templates name for it, each once; the runs made in the case stand in
// its row of the comparison (src/lib/case-calculations.ts).
export type Alternative = {
  id: string; title: string; how: string; addresses: string; cash: string; illustration: boolean;
  issues: string[];
  toKnow: Pick<RequiredFact, "fact" | "critical" | "state">[];
  turnsOn: number;
  reviews: Listed[];
  law: Point[];
  calculators: Calculator[];
};
// `current`: the case is still what it was when the recommendation was written.
export type Recommendation = { alternative: string; title: string; reasons: string; madeAt: Date; current: boolean };
// The comparison for the issues of one topic. `out`: the alternatives the advisor took out of it. `missing`:
// what a recommendation waits for, the critical facts not known and the listed reviews not recorded on the case
// as it stands. `open`: nothing is missing, and the analysis speaks of the case as it stands.
export type Comparison = {
  topic: Topic;
  issues: string[];
  alternatives: Alternative[];
  out: Pick<Alternative, "id" | "title">[];
  missing: { facts: Open[]; reviews: Listed[] };
  open: boolean;
  recommendation: Recommendation | null;
};
// The comparisons of a case, with the analysis they are drawn from: null when the case has not been analysed.
export type Compared = { analysis: Pick<Analysis, "id" | "madeAt" | "outOfDate"> | null; comparisons: Comparison[] };

const inOrder = (roles: SpecialistRole[]) => (Object.keys(SPECIALIST_ROLES) as SpecialistRole[]).filter((role) => roles.includes(role));

// The alternatives the issues of a topic list, each id once in the order the issues list them, No insurance
// first: what happens when nothing is bought is what the others are set against. The words are those of the
// first issue that lists it; the templates of a topic word an alternative alike (test/scenarios.test.ts).
function columns(issues: Issue[], reviewed: (role: SpecialistRole) => Listed): Alternative[] {
  const listed = new Map<string, { said: Issue["alternatives"][number]; from: Issue[] }>();
  for (const issue of issues) {
    for (const said of issue.alternatives) listed.set(said.id, { said: listed.get(said.id)?.said ?? said, from: [...(listed.get(said.id)?.from ?? []), issue] });
  }
  return [...listed.values()]
    .map(({ said, from }): Alternative => {
      // The facts it turns on, as each issue has them. A fact two templates ask for in the same words is one
      // fact, and critical when it is critical to one of them.
      const facts = new Map<string, Alternative["toKnow"][number]>();
      const law = new Map<string, Point>();
      for (const issue of from) {
        const mine = issue.alternatives.find((a) => a.id === said.id)!;
        for (const r of issue.required.filter((r) => mine.facts.includes(r.id))) facts.set(r.fact, { fact: r.fact, state: r.state, critical: r.critical || Boolean(facts.get(r.fact)?.critical) });
        // A point two templates word alike was read once, so the first holds what was picked for it.
        for (const p of issue.law.filter((p) => p.id !== null && mine.law.includes(p.id))) if (!law.has(p.point)) law.set(p.point, p);
      }
      return {
        id: said.id, title: said.title, how: said.how, addresses: said.addresses, cash: said.cash, illustration: said.illustration,
        issues: from.map((i) => i.title),
        toKnow: [...facts.values()].filter((f) => f.state !== "KNOWN").sort(askFirst),
        turnsOn: facts.size,
        reviews: inOrder(said.reviews).map(reviewed),
        law: [...law.values()],
        calculators: [...new Set(from.flatMap((issue) => issue.calculators.filter((c) => c.alternatives.includes(said.id)).map((c) => c.id)))],
      };
    })
    .sort((a, b) => Number(b.id === NO_INSURANCE) - Number(a.id === NO_INSURANCE));
}

// The comparisons of a case as it stands, drawn from its newest analysis, and the state of the case they were
// drawn against.
async function read(db: Db, caseId: number): Promise<Compared & { state: string | null }> {
  const a = await getAnalysis(db, caseId);
  if (!a) return { analysis: null, comparisons: [], state: null };
  const [state, reviews, out, made] = await Promise.all([
    stateOf(db, caseId),
    listReviews(db, caseId),
    db.query<{ topic: string; alternative: string }>(`select topic, alternative from case_alternatives_out where case_id = $1`, [caseId]),
    db.query<Omit<Recommendation, "current"> & { topic: string; caseState: string }>(
      `select topic, alternative, title, reasons, made_at as "madeAt", case_state as "caseState" from case_recommendations where case_id = $1`, [caseId]),
  ]);
  const stale = a.outOfDate.theCase || a.outOfDate.library || a.outOfDate.reading;
  const reviewed = (role: SpecialistRole): Listed => ({ role, review: reviewBy(reviews, role) });
  const comparisons = [...new Set(a.issues.map((i) => i.topic))].flatMap((topic): Comparison[] => {
    const issues = a.issues.filter((i) => i.topic === topic);
    const every = columns(issues, reviewed);
    if (every.length === 0) return [];
    // No insurance is never among these: the table takes no such row.
    const taken = (alt: Alternative) => out.rows.some((o) => o.topic === topic && o.alternative === alt.id);
    const alternatives = every.filter((alt) => !taken(alt));
    // The reviews listed: those the analysis sends the case to, and those the alternatives compared need. One
    // that was made on an earlier state of the case is not a review of the case as it stands.
    const listed = inOrder([...sentTo(issues).map((s) => s.role), ...alternatives.flatMap((alt) => alt.reviews.map((r) => r.role))]).map(reviewed);
    const missing = { facts: toAsk(issues), reviews: listed.filter((r) => !r.review?.current) };
    const kept = made.rows.find((r) => r.topic === topic);
    return [{
      topic, issues: issues.map((i) => i.title),
      alternatives, out: every.filter(taken).map(({ id, title }) => ({ id, title })),
      missing, open: !stale && missing.facts.length === 0 && missing.reviews.length === 0,
      recommendation: kept ? { alternative: kept.alternative, title: kept.title, reasons: kept.reasons, madeAt: kept.madeAt, current: kept.caseState === state } : null,
    }];
  });
  return { analysis: { id: a.id, madeAt: a.madeAt, outOfDate: a.outOfDate }, comparisons, state };
}

export async function compare(db: Db, caseId: number): Promise<Compared> {
  const { state: _, ...compared } = await read(db, caseId);
  return compared;
}

const named = (topic: string) => TOPICS[topic as Topic] ?? topic;
// The comparison a case has for a topic, with the state of the case it was drawn against.
async function comparisonOf(db: Db, caseId: number, topic: string): Promise<Comparison & { state: string }> {
  const { comparisons, state } = await read(db, caseId);
  const found = comparisons.find((c) => c.topic === topic);
  if (!found || state === null) throw new Error(`Case ${caseId} has no comparison for ${named(topic)}`);
  return { ...found, state };
}

// Takes an alternative out of a comparison. No insurance stays, and so does what the recommendation names.
export async function takeOut(db: Db, caseId: number, topic: string, alternative: string): Promise<void> {
  if (alternative === NO_INSURANCE) throw new Error("No insurance stays in every comparison: it cannot be taken out");
  const c = await comparisonOf(db, caseId, topic);
  const one = c.alternatives.find((a) => a.id === alternative);
  if (!one) throw new Error(`The comparison has no alternative "${alternative}" to take out`);
  if (c.recommendation?.alternative === alternative) throw new Error(`“${one.title}” is what the recommendation names: take the recommendation back first`);
  const id = await change(db, caseId, `Taken out of the comparison (${named(topic)}): ${one.title}`,
    `insert into case_alternatives_out (case_id, topic, alternative) select c.id, $3, $4 from cases c where c.id = $1`, [topic, alternative]);
  if (id === null) throw noCase(caseId);
}

export async function bringBack(db: Db, caseId: number, topic: string, alternative: string): Promise<void> {
  const one = (await comparisonOf(db, caseId, topic)).out.find((a) => a.id === alternative);
  if (!one) throw new Error(`"${alternative}" is not out of the comparison`);
  await change(db, caseId, `Brought back into the comparison (${named(topic)}): ${one.title}`,
    `delete from case_alternatives_out where case_id = $1 and topic = $3 and alternative = $4`, [topic, alternative]);
}

// Records the advisor's recommendation for a comparison: the alternative he chooses among those compared, and
// his reasons. It is refused while something is missing. The reasons are free text, so they are checked first.
// A new recommendation takes the place of the last.
export async function recommend(db: Db, models: Gateway, caseId: number, topic: string, said: { alternative: string; reasons: string }): Promise<void> {
  const reasons = typeof said.reasons === "string" ? said.reasons.trim() : "";
  const c = await comparisonOf(db, caseId, topic);
  if (!c.open) throw new Error("A recommendation waits until every critical fact is known and every listed review is recorded on the case as it stands");
  const one = c.alternatives.find((a) => a.id === said.alternative);
  if (!one) throw new Error("Choose the alternative you recommend among those in the comparison");
  if (!reasons) throw new Error("A recommendation needs your reasons");
  if (reasons.length > LONGEST_REASONS) throw new Error(`The reasons run to ${LONGEST_REASONS} characters at most`);
  await refuseIdentifying(models, reasons);
  // It carries the state of the case the comparison was drawn against: a case that changed while the reasons
  // were being checked has a recommendation of an earlier state.
  const id = await change(db, caseId, `Recommendation recorded (${named(topic)}): ${one.title}`,
    `insert into case_recommendations (case_id, topic, alternative, title, reasons, case_state) select c.id, $3, $4, $5, $6, $7 from cases c where c.id = $1
     on conflict (case_id, topic) do update set alternative = excluded.alternative, title = excluded.title, reasons = excluded.reasons, case_state = excluded.case_state, made_at = now()`,
    [topic, one.id, one.title, reasons, c.state]);
  if (id === null) throw noCase(caseId);
}

// Takes a recommendation back. The history of the case keeps both lines.
export async function removeRecommendation(db: Db, caseId: number, topic: string): Promise<void> {
  const made = isId(caseId) ? (await db.query<{ title: string }>(`select title from case_recommendations where case_id = $1 and topic = $2`, [caseId, topic])).rows[0] : undefined;
  if (!made) throw new Error(`Case ${caseId} has no recommendation for ${named(topic)}`);
  await change(db, caseId, `Recommendation taken back (${named(topic)}): ${made.title}`, `delete from case_recommendations where case_id = $1 and topic = $3`, [topic]);
}
