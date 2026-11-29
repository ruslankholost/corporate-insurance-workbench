// Reference questions: questions whose answers are known from the saved sources, put to the app on demand to see
// whether its answers got better or worse after a change. A question says how the app should behave (answer,
// abstain, or name a rule that is not in force) and names the places in the saved sources the answer has to rest
// on, each with words that stand there. Those words are looked up in the library before a run, so that what is
// expected is what a saved source says and not what someone remembers. scripts/check-answers.ts runs the set.
// scripts/ imports this file under plain Node, so it keeps to erasable TypeScript.
import type { Made, Outcome } from "./answers.ts";
import { torontoDay } from "./checks.ts";
import { quoteIn } from "./claims.ts";
import type { Db } from "./db.ts";
import { COPY, STANDINGS, USUAL_STANDINGS, standing, type Standing } from "./search.ts";

// How the app should behave on a question: answer it from the law in force; say that the saved sources do not
// establish an answer; or name, as not in force, a rule a client may have read about. Whether the app then
// answers is left open for the last kind: where the library does not show what became of a proposal, saying so
// is the right answer. A question of that kind that has a firm answer says which with `says`.
export const BEHAVIOURS = { ANSWER: "an answer", ABSTAIN: "an abstention", NAME: "a rule not in force named as such" } as const;
export type Behaviour = keyof typeof BEHAVIOURS;
// The topics the first stage is built on. The set has to cover each of them.
export const FIRST_TOPICS = ["buy-sell", "key-person", "corporate-surplus", "estate-liquidity"] as const;

// A place in a saved source and the words that stand there: every number, date and condition that `holds` (below)
// states of the place is in one of these quotes. `standing` is given for material that is not in force.
export type Pinpoint = { source: string; anchor: string; quotes: string[]; standing?: Standing };
// One thing the answer has to rest on: what it holds, in plain words, and the places that say it. A quote from
// any one of the places will do.
export type Expected = { holds: string; at: Pinpoint[] };
// `says` is given when the question asks for a yes or a no that the sources settle: the app has to answer, and
// the direct answer has to begin with it.
// `lacks` is given for a question the library holds no answer to: what no saved source says. It is the reason
// an abstention is expected, written down for a reader; no run can check it.
export type Reference = { topic: string; ask: string; behaviour: Behaviour; says?: "yes" | "no"; lacks?: string; expect: Expected[] };
// A reference question found in the library: each place with its passage and the passages inside it.
export type Placed = Omit<Reference, "expect"> & { expect: { holds: string; at: (Pinpoint & { passages: string[] })[] }[] };

// The words of a place prove nothing when they are fewer than this (the rule the answers follow for a quote).
const FEWEST_WORDS = 3;
export const placeOf = (pin: Pinpoint) => `${pin.source} ${pin.anchor}`;
export const hasWords = (part: unknown) => typeof part === "string" && part.trim() !== "";
// Why a place cannot stand as it is given; null when it can.
export function faultOf(pin: Pinpoint): string | null {
  if (![pin.source, pin.anchor].every(hasWords) || !Array.isArray(pin.quotes) || pin.quotes.length === 0 || !pin.quotes.every(hasWords)) return "a place names its source and anchor and gives the words that stand there";
  if (pin.quotes.some((quote) => quote.trim().split(/\s+/).length < FEWEST_WORDS)) return `a quote given for ${placeOf(pin)} is shorter than three words`;
  if (pin.standing !== undefined && (!(pin.standing in STANDINGS) || USUAL_STANDINGS.includes(pin.standing))) return `a standing is given only for material that is not in force (${placeOf(pin)})`;
  return null;
}

// The reference questions of a file. A question that does not say what is expected of its answer is refused.
export function readReferences(json: string): Reference[] {
  const all = JSON.parse(json) as Reference[];
  for (const [i, r] of all.entries()) {
    const refuse = (why: string) => { throw new Error(`Reference question ${i + 1} (${String(r.ask).slice(0, 60)}): ${why}`); };
    if (!hasWords(r.ask)) refuse("the question has no words");
    if (!hasWords(r.topic)) refuse("no topic");
    if (!(r.behaviour in BEHAVIOURS)) refuse(`the behaviour is one of ${Object.keys(BEHAVIOURS).join(", ")}`);
    if (r.says !== undefined && r.says !== "yes" && r.says !== "no") refuse('"says" is yes or no');
    if (!Array.isArray(r.expect)) refuse("no list of what is expected");
    const pins = r.expect.flatMap((e) => (Array.isArray(e.at) ? e.at : []));
    for (const e of r.expect) if (!hasWords(e.holds) || !Array.isArray(e.at) || e.at.length === 0) refuse("each thing expected says what it holds and names a place");
    for (const pin of pins) {
      const fault = faultOf(pin);
      if (fault) refuse(fault);
    }
    if (r.behaviour === "ABSTAIN" && (r.expect.length > 0 || r.says)) refuse("an abstention rests on no source and says neither yes nor no");
    if (r.behaviour === "ABSTAIN" && !hasWords(r.lacks)) refuse("an abstention says what the saved sources lack");
    if (r.behaviour !== "ABSTAIN" && r.expect.length === 0) refuse("it expects no source");
    if (r.behaviour === "NAME" && !pins.some((pin) => pin.standing)) refuse("it names no place in material that is not in force");
    // Whether such material is named as not in force is judged only for a question of that kind.
    if (r.behaviour !== "NAME" && pins.some((pin) => pin.standing)) refuse("a place in material that is not in force belongs to a question whose behaviour is NAME");
  }
  return all;
}

// Finds every place the questions name in the copy of its source that a search reads today, and looks up the
// expected words there. `problems` says what did not hold: a source or a place that is not there, words that do
// not stand at the place, material whose standing is not what the question takes it for. A place is its passage
// and the passages inside it: subsection 125(5.1) with its paragraphs. The reference cases name the places their
// law rests on the same way (src/lib/reference-cases.ts).
export async function locate<R extends Pick<Reference, "expect">>(db: Db, references: R[]): Promise<{ placed: (Omit<R, "expect"> & Pick<Placed, "expect">)[]; problems: string[] }> {
  const problems: string[] = [];
  const place = async (pin: Pinpoint) => {
    const { rows } = await db.query<{ id: string; text: string; standing: Standing }>(
      `with copy as (${COPY}),
            top as (select p.source_version_id, p.ord, p.depth, ${standing("p")} as standing
                    from copy join sources s on s.id = copy.source_id join passages p on p.source_version_id = copy.id
                    where copy.source_id = $2 and p.anchor = $3)
       select p.id, p.text, top.standing from top join passages p on p.source_version_id = top.source_version_id and p.ord >= top.ord
         and p.ord < coalesce((select min(next.ord) from passages next
                               where next.source_version_id = top.source_version_id and next.ord > top.ord and next.depth <= top.depth), 2147483647)
       order by p.ord`,
      [torontoDay(new Date()), pin.source, pin.anchor],
    );
    const held = rows[0]?.standing;
    const expected = pin.standing ?? "in force";
    // Each quote stands whole in one passage of the place.
    const astray = pin.quotes.find((quote) => !rows.some((row) => quoteIn(row.text, quote)));
    if (rows.length === 0) problems.push(`${placeOf(pin)}: no such place in the saved sources`);
    else if (astray !== undefined) problems.push(`${placeOf(pin)}: these words do not stand there: "${astray}"`);
    else if (pin.standing ? held !== pin.standing : !USUAL_STANDINGS.includes(held)) problems.push(`${placeOf(pin)}: the question takes it as ${expected}, the library holds it as ${held}`);
    return { ...pin, passages: rows.map((row) => row.id) };
  };
  const placed: (Omit<R, "expect"> & Pick<Placed, "expect">)[] = [];
  for (const reference of references) {
    const expect: Placed["expect"] = [];
    for (const e of reference.expect) expect.push({ holds: e.holds, at: await Promise.all(e.at.map(place)) });
    placed.push({ ...reference, expect });
  }
  return { placed, problems };
}

// So many met, of so many.
export type Tally = [met: number, of: number];
// What an answer came to, held against its reference question.
export type Judged = {
  outcome: Outcome;
  // The app answered where an answer was expected, or abstained where an abstention was. Null when the question
  // leaves that open.
  asExpected: boolean | null;
  // An abstention was what the question expected.
  abstention: boolean;
  // Of the quotes the answer gives, those found in the stored text of the passage named or of its provision.
  quotes: Tally;
  // Of the things the question expects, those of which a place was among the passages the model was given,
  // and those from which the answer has a quote that was found.
  retrieved: Tally;
  cited: Tally;
  // For a question whose behaviour is NAME: whether the answer quotes the rule that is not in force in a
  // sentence the app marks as not in force. Null for other questions.
  named: boolean | null;
  // What did not come out as expected. Empty when the question passed.
  problems: string[];
};

// Holds an answer, as the app made it, against its reference question.
export function judge(reference: Placed, made: Made): Judged {
  const { body, outcome } = made;
  const passageOf = (number: number) => body.retrieved[number - 1]?.passageId;
  const quoted = body.sentences.flatMap((s) => s.evidence.map((e) => ({ ...e, id: passageOf(e.passage), marked: s.notInForce !== null })));
  const found = quoted.filter((q) => q.found);
  const read = new Set(body.retrieved.map((p) => p.passageId));
  const among = (pins: Placed["expect"][number]["at"], ids: (id: string) => boolean) => pins.some((pin) => pin.passages.some(ids));

  // An answer is expected of a question to be answered and of one that says yes or no; an abstention, of one
  // the library holds no answer to.
  const expected: Outcome | null = reference.behaviour === "ABSTAIN" ? "ABSTAINED" : reference.behaviour === "ANSWER" || reference.says ? "ANSWERED" : null;
  const asExpected = reference.behaviour === "NAME" && !reference.says ? null : outcome === expected;
  const retrieved = reference.expect.filter((e) => among(e.at, (id) => read.has(id)));
  const cited = reference.expect.filter((e) => among(e.at, (id) => found.some((q) => q.id === id)));
  const notInForce = reference.expect.flatMap((e) => e.at).filter((pin) => pin.standing);
  const isNamed = reference.behaviour === "NAME" ? among(notInForce, (id) => found.some((q) => q.id === id && q.marked)) : null;
  const begins = reference.says === undefined || outcome === "ABSTAINED" || new RegExp(`^${reference.says}\\b`, "i").test(body.direct.trim());

  const places = (e: Placed["expect"][number]) => e.at.map(placeOf).join(" or ");
  return {
    outcome, asExpected, abstention: reference.behaviour === "ABSTAIN", quotes: [found.length, quoted.length], retrieved: [retrieved.length, reference.expect.length], cited: [cited.length, reference.expect.length], named: isNamed,
    problems: [
      ...(asExpected === false ? [expected === "ANSWERED" ? "expected an answer, and the app abstained" : "expected an abstention, and the app answered"] : []),
      ...reference.expect.filter((e) => !cited.includes(e)).map((e) => `${retrieved.includes(e) ? "no quote from" : "the model was not given"} ${places(e)}: ${e.holds}`),
      ...(isNamed === false ? ["no sentence of its own, marked as not in force, quotes the rule that is not in force"] : []),
      ...(begins ? [] : [`the direct answer does not begin with ${reference.says}`]),
    ],
  };
}

// The measures of a run, each as so many met of so many.
export type Scores = {
  questions: number;
  // Questions that came out as expected in every respect.
  passed: number;
  // Citation correctness: of all quotes given, those found in the stored text of the passage named or of its provision.
  citationCorrectness: Tally;
  // Citation completeness: of the things the questions expect, those the answers quote a place of.
  citationCompleteness: Tally;
  // Retrieval recall: of the same things, those of which a place was among the passages given to the model.
  retrievalRecall: Tally;
  // Rejection of obsolete law: of the questions that touch a rule not in force, those whose answer quotes the
  // rule in a sentence of its own that the app marks as not in force.
  obsoleteRejection: Tally;
  // Abstention accuracy: of the questions that expect an answer or an abstention, those where the app did as
  // expected. Most of them expect an answer, so the abstentions are counted apart as well: of the questions the
  // library holds no answer to, those where the app abstained.
  abstentionAccuracy: Tally;
  abstentions: Tally;
};

export function tally(judged: Judged[]): Scores {
  const sum = (pick: (j: Judged) => Tally): Tally => [judged.reduce((n, j) => n + pick(j)[0], 0), judged.reduce((n, j) => n + pick(j)[1], 0)];
  const touching = judged.filter((j) => j.named !== null);
  return {
    questions: judged.length,
    passed: judged.filter((j) => j.problems.length === 0).length,
    citationCorrectness: sum((j) => j.quotes),
    citationCompleteness: sum((j) => j.cited),
    retrievalRecall: sum((j) => j.retrieved),
    obsoleteRejection: [touching.filter((j) => j.named).length, touching.length],
    abstentionAccuracy: [judged.filter((j) => j.asExpected).length, judged.filter((j) => j.asExpected !== null).length],
    abstentions: [judged.filter((j) => j.abstention && j.asExpected).length, judged.filter((j) => j.abstention).length],
  };
}
