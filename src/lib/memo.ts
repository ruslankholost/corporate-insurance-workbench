// Memo module: what stands on the one-page memo of a case, the page a specialist reviews. It is put together
// from what is saved: the case and its structure, the newest analysis of the case, the comparison drawn from
// that analysis, the calculation runs made in the case and the reviews recorded for it. Nothing here asks a
// model, and nothing is written.
// Law and tax stand on a memo as on every screen of a case: only as claims of the base, read as they stand on
// the day the memo is made, so a claim flagged since the analysis is not on it. A recommendation stands on it
// only while the comparison allows one. A calculation is the newest run made in the case for each thing a
// calculator of the issues is offered for.
import { getAnalysis, notEstablished, sentTo, toAsk, type Analysis, type Open, type Sent, type Unestablished } from "./analysis.ts";
import { compare, type Comparison } from "./alternatives.ts";
import { usedBy, type Calculator } from "./calculations.ts";
import { calculationsOf, madeFor, type CaseRun, type Offer } from "./case-calculations.ts";
import { getCase, type Case, type Fact, type FactOrigin, type FactState } from "./cases.ts";
import type { Db } from "./db.ts";
import { listReviews, reviewBy, type Review } from "./escalations.ts";
import { claimsShown, type Shown, type Source } from "./law.ts";
import { getStructure, type Structure } from "./structure.ts";

// A calculator as a memo has it for one policy of the case, or for the case as a whole: the newest run made
// for it, if any, and the facts the case lacks for a run made now.
export type Worked = { calculator: Calculator; subject: Offer["subject"]; run: CaseRun | null; lacking: string[] };
// A source the claims of a memo rest on: what it is in law on the day of the memo, the day its copy was saved,
// and how many of the claims rest on it.
export type RestedOn = Pick<Source, "sourceId" | "title" | "authorityLevel" | "standing" | "saved"> & { claims: number };
export type Memo = {
  theCase: Case;
  structure: Structure;
  // When the memo is made: its own date, and the day its law is read as of.
  madeAt: Date;
  // The newest analysis of the case: its issues, and whether it still speaks of the case as it is. Null for a
  // case that has not been analysed.
  analysis: Analysis | null;
  // The facts of the case by how sure it is of them and where they come from: what is known first, what is
  // unknown last.
  facts: { state: FactState; origin: FactOrigin | null; facts: Fact[] }[];
  // The alternatives as compared. `recommendation`: null unless the comparison allows one and the one on
  // record was written of the case as it stands. `setAside`: one is on record and does not stand, so the memo
  // has neither its alternative nor its reasons.
  comparisons: (Comparison & { setAside: boolean })[];
  calculations: Worked[];
  // Who the analysis sends the case to and why, each with the review that stands for the role.
  sent: (Sent & { review: Review | null })[];
  // Every review recorded for the case, newest first, and those among them that stand for no role the
  // analysis sends the case to: an earlier review of a role, or one of a role it does not list.
  reviews: Review[];
  otherReviews: Review[];
  // What is open: the critical facts the case does not have as known, the facts a calculator waits for, and
  // the points of law and tax the base has no claim to show for.
  unknowns: { facts: Open[]; toGet: string[]; law: Unestablished[] };
  // Every claim of the base behind the issues and behind the rules of the runs, each once, as it stands now.
  claims: Shown[];
  // How many of them carry each of the three marks, how many the system could not back with a source, and how
  // many rest only on material that is not the law in force.
  counts: { sourceBacked: number; readByAdvisor: number; specialistConfirmed: number; unverified: number; notInForce: number };
  sources: RestedOn[];
};

// Known, assumed, unknown; within each, what a document showed before what the client said, and that before
// the advisor's own assumption. What is unknown comes from nowhere.
const ORIGINS: (FactOrigin | null)[] = ["DOCUMENT_SEEN", "CLIENT_SAID", "ADVISOR_ASSUMPTION", null];
const GROUPS = (["KNOWN", "ASSUMED", "UNKNOWN"] satisfies FactState[]).flatMap((state) => ORIGINS.map((origin) => ({ state, origin })));

// The memo of a case; null when there is no such case.
export async function memoOf(db: Db, caseId: number): Promise<Memo | null> {
  const theCase = await getCase(db, caseId);
  if (!theCase) return null;
  const [structure, analysis, compared, calculations, reviews] = await Promise.all([getStructure(db, caseId), getAnalysis(db, caseId), compare(db, caseId), calculationsOf(db, caseId), listReviews(db, caseId)]);
  const issues = analysis?.issues ?? [];
  // A calculator several issues name is worked out once.
  const calculators = [...new Set(issues.flatMap((issue) => issue.calculators.map((c) => c.id)))];
  const worked = calculators.flatMap((calculator) => calculations.offers.filter((offer) => offer.calculator === calculator).map((offer): Worked => (
    { calculator, subject: offer.subject, run: calculations.runs.find((run) => madeFor(run, offer)) ?? null, lacking: offer.lacking }
  )));
  const shown = await claimsShown(db, [
    ...issues.flatMap((issue) => issue.law.flatMap((point) => point.claims)),
    ...worked.flatMap((w) => (w.run ? usedBy(w.run).flatMap((version) => version.claimId ?? []) : [])),
  ]);
  const claims = [...shown.values()];
  const sources = new Map<string, RestedOn>();
  for (const claim of claims) {
    // A claim that rests on several passages of a source rests on that source once.
    const once = new Map(claim.sources.map((s) => [`${s.sourceId} ${s.standing} ${s.saved}`, s]));
    for (const [key, s] of once) sources.set(key, { sourceId: s.sourceId, title: s.title, authorityLevel: s.authorityLevel, standing: s.standing, saved: s.saved, claims: (sources.get(key)?.claims ?? 0) + 1 });
  }
  const sent = sentTo(issues).map((to) => ({ ...to, review: reviewBy(reviews, to.role) }));
  const count = (carries: (claim: Shown) => unknown) => claims.filter(carries).length;
  return {
    theCase, structure, analysis, reviews, sent, claims,
    madeAt: new Date(),
    facts: GROUPS.map((group) => ({ ...group, facts: theCase.facts.filter((f) => f.state === group.state && f.origin === group.origin) })).filter((group) => group.facts.length > 0),
    comparisons: compared.comparisons.map((c) => {
      const stands = c.open && c.recommendation?.current ? c.recommendation : null;
      return { ...c, recommendation: stands, setAside: c.recommendation !== null && !stands };
    }),
    calculations: worked,
    otherReviews: reviews.filter((r) => !sent.some((to) => to.review?.id === r.id)),
    unknowns: { facts: toAsk(issues), toGet: [...new Set(worked.flatMap((w) => w.lacking))], law: notEstablished(issues, shown) },
    counts: {
      sourceBacked: count((c) => c.sourceBacked), readByAdvisor: count((c) => c.readByAdvisor), specialistConfirmed: count((c) => c.confirmedBy.length > 0),
      unverified: count((c) => !c.sourceBacked), notInForce: count((c) => c.notInForce),
    },
    // The highest authority first: the codes of the levels (A1, A2, B1 …) sort that way.
    sources: [...sources.values()].sort((a, b) => a.authorityLevel.localeCompare(b.authorityLevel) || a.title.localeCompare(b.title)),
  };
}
