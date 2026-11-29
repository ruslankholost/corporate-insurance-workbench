import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { freshDb } from "./db";
import { collectPage, REPO } from "./library";
import { scripted, type Script } from "./models";
import { answerTo } from "@/lib/answers";
import { gateway } from "@/lib/gateway";
import { addMissingPassages } from "@/lib/passages";
import { FIRST_TOPICS, judge, locate, readReferences, tally, type Reference } from "@/lib/reference";
import { embedPassages, indexPassages } from "@/lib/search";

// Words of the made-up library, as its documents print them.
const LOWER_RATE = "The lower rate applies to the first 500,000 dollars of active business income of a private corporation.";
const REDUCED = "The amount to which the lower rate applies is reduced when the passive income of the corporation exceeds 50,000 dollars in the year before.";
const PROVINCE = "The provincial lower rate is computed without regard to the reduction for passive income.";
const LEAVES = "when the corporation leaves the province for good, and";
const DOGS = "Every dog kept in the township shall be licensed before the first day of March.";
const AGENCY = "In the view of the agency, the provincial lower rate does not shrink on account of passive income.";
const PROPOSED = "The government proposes that the passive income threshold would rise to 100,000 dollars from 2030 onward.";

const ALIKE = [["passive income", "lower rate"]];
const QUESTION = "Does the provincial lower rate shrink when a corporation has passive income?";

// Places of the made-up library, as a reference question names them.
const FEDERAL = { source: "made-up-act", anchor: "small-business-rate-p-2", quotes: ["is reduced when the passive income of the corporation exceeds 50,000 dollars", "in the year before"] };
const PROVINCIAL = { source: "made-up-province", anchor: "provincial-rate-p", quotes: ["computed without regard to the reduction for passive income"] };
const GUIDANCE = { source: "made-up-folio", anchor: "provincial-rate-p", quotes: ["does not shrink on account of passive income"] };
const PROPOSAL = { source: "made-up-proposal", anchor: "proposed-change-p", quotes: ["would rise to 100,000 dollars from 2030 onward"], standing: "PROPOSED" as const };

const reference = (over: Partial<Reference> = {}): Reference => ({
  topic: "corporate-surplus", ask: QUESTION, behaviour: "ANSWER",
  expect: [{ holds: "The federal amount is reduced by passive income", at: [FEDERAL] }, { holds: "The province does not follow the reduction", at: [PROVINCIAL, GUIDANCE] }],
  ...over,
});

// The number the evidence pack gives the passage that holds these words: the last [n] that stands before them.
const numbered = (prompt: string, words: string) => Number(/\[(\d+)\](?![\s\S]*\[\d+\])/.exec(prompt.slice(0, prompt.indexOf(words)))![1]);
const quote = (prompt: string, words: string, quoted = words) => ({ passage: numbered(prompt, words), quote: quoted });
type Said = { text: string; kind: string; evidence?: { passage: number; quote: string }[] };
// The model's whole answer, with every part the schema asks for.
const written = (sentences: Said[], over: Record<string, unknown> = {}) => ({
  sentences: sentences.map((s) => ({ claims: [], evidence: [], ...s })),
  assumptions: [], missing: [], alternatives: [], escalations: [], forbidden: [],
  established: true, direct: "No. The provincial rate stays.", confidence: "HIGH", ...over,
});
// Sentences the made-up model writes, each resting on one passage of the library.
const federal = (prompt: string) => ({ text: "The federal amount shrinks.", kind: "LAW", evidence: [quote(prompt, REDUCED)] });
const provincial = (prompt: string) => ({ text: "The province does not follow.", kind: "LAW", evidence: [quote(prompt, PROVINCE)] });
const proposal = (prompt: string) => ({ text: "A proposal, held as proposed and not as law, would raise the threshold.", kind: "INTERPRETATION", evidence: [quote(prompt, PROPOSED)] });

let db: PGlite;
beforeAll(async () => {
  db = await freshDb();
  await collectPage(db, { id: "made-up-act", title: "Made-up Act", authority_level: "A1_STATUTE", jurisdiction: ["CA"] },
    `<main><h1>Made-up Act</h1><h2>Small business rate</h2><p>${LOWER_RATE}</p><p>${REDUCED}</p></main>`);
  await collectPage(db, { id: "made-up-province", title: "Provincial Act", authority_level: "A1_STATUTE", jurisdiction: ["ON"] },
    `<main><h1>Provincial Act</h1><h2>Provincial rate</h2><p>${PROVINCE}</p><p>The provincial lower rate is lost in two cases:</p><ul><li>${LEAVES}</li><li>when it stops carrying on an active business there.</li></ul><p>This Part applies from the first day of 2020.</p></main>`);
  await collectPage(db, { id: "made-up-folio", title: "Made-up Folio", authority_level: "B1_CRA", jurisdiction: ["CA"] },
    `<main><h1>Made-up Folio</h1><h2>Provincial rate</h2><p>${AGENCY}</p></main>`);
  await collectPage(db, { id: "made-up-proposal", title: "A proposal", authority_level: "B2_REGULATOR", jurisdiction: ["CA"], status: "PROPOSED" },
    `<main><h1>A proposal</h1><h2>Proposed change</h2><p>${PROPOSED}</p></main>`);
  await addMissingPassages(db);
  await indexPassages(db);
  await embedPassages(db, gateway(db, scripted({ alike: ALIKE })));
  // A page that shares no word with the question and is not searchable by meaning: no search for the question brings it.
  await collectPage(db, { id: "made-up-bylaw", title: "A by-law", authority_level: "A1_STATUTE", jurisdiction: ["ON"] },
    `<main><h1>A by-law</h1><h2>Dogs</h2><p>${DOGS}</p></main>`);
  await addMissingPassages(db);
  await indexPassages(db);
});
afterAll(async () => { await db.close(); });

// The question is put to the made-up library as the app puts it, the answering model writing what `answer`
// makes of its request, and the answer is judged against the reference question.
async function judged(asked: Reference, answer: NonNullable<Script["answer"]>) {
  const models = gateway(db, scripted({ alike: ALIKE, answer: (prompt, ask) => (ask.work === "answering" ? answer(prompt, ask) : { searches: [] }) }));
  const { placed, problems } = await locate(db, [asked]);
  expect(problems).toEqual([]);
  return judge(placed[0], await answerTo(db, models, asked.ask));
}

describe("a reference question is held against the saved sources", () => {
  it("finds each place it names, with the words it expects there", async () => {
    const { placed, problems } = await locate(db, [reference({ expect: [{ holds: "A proposal would raise the threshold", at: [PROPOSAL] }, { holds: "The federal amount is reduced", at: [FEDERAL] }] })]);
    expect(problems).toEqual([]);
    expect(placed[0].expect.map((e) => e.at[0].passages.length)).toEqual([1, 1]);
  });

  it("counts the passages inside a place as that place", async () => {
    const lost = { source: "made-up-province", anchor: "provincial-rate-p-2", quotes: ["is lost in two cases", "leaves the province for good"] };
    const { placed, problems } = await locate(db, [reference({ expect: [{ holds: "The provincial rate is lost on leaving", at: [lost] }] })]);
    expect(problems).toEqual([]);
    // The opening words and the two items under them; not the paragraph before, nor anything after.
    expect(placed[0].expect[0].at[0].passages).toHaveLength(3);
  });

  it("says so when the words do not stand at the place, as when a number was remembered and not read", async () => {
    const remembered = "is reduced when the passive income of the corporation exceeds 150,000 dollars";
    // Every quote of a place is looked up: here the first stands there and the second does not.
    const { problems } = await locate(db, [reference({ expect: [{ holds: "The federal amount is reduced", at: [{ ...FEDERAL, quotes: ["in the year before", remembered] }] }] })]);
    expect(problems).toEqual([`made-up-act small-business-rate-p-2: these words do not stand there: "${remembered}"`]);
  });

  it("says so when there is no such source or no such place in it", async () => {
    const { problems } = await locate(db, [reference({ expect: [
      { holds: "x", at: [{ ...FEDERAL, source: "no-such-act" }] },
      { holds: "y", at: [{ ...FEDERAL, anchor: "no-such-heading" }] },
    ] })]);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toContain("no-such-act");
    expect(problems[1]).toContain("no-such-heading");
  });

  it("holds a place to what the library says of its standing: a proposal is named as one, and the law in force is not", async () => {
    const unmarked = await locate(db, [reference({ expect: [{ holds: "x", at: [{ ...PROPOSAL, standing: undefined }] }] })]);
    expect(unmarked.problems).toEqual([expect.stringContaining("PROPOSED")]);
    const marked = await locate(db, [reference({ expect: [{ holds: "x", at: [{ ...FEDERAL, standing: "ARCHIVED" }] }] })]);
    expect(marked.problems).toEqual([expect.stringContaining("CURRENT")]);
  });
});

describe("an answer is judged against its reference question", () => {
  it("is as expected when it answers and quotes every place the question expects", async () => {
    const got = await judged(reference({ says: "no" }), (prompt) => written([federal(prompt), provincial(prompt)]));
    expect(got).toEqual({ outcome: "ANSWERED", asExpected: true, abstention: false, quotes: [2, 2], retrieved: [2, 2], cited: [2, 2], named: null, problems: [] });
  });

  it("takes any one of the places that say the same thing", async () => {
    const got = await judged(reference(), (prompt) => written([federal(prompt), { text: "The agency says the province does not follow.", kind: "INTERPRETATION", evidence: [quote(prompt, AGENCY)] }]));
    expect(got.cited).toEqual([2, 2]);
    expect(got.problems).toEqual([]);
  });

  it("misses a place that was read and not quoted", async () => {
    const got = await judged(reference(), (prompt) => written([provincial(prompt)]));
    expect(got).toMatchObject({ asExpected: true, retrieved: [2, 2], cited: [1, 2] });
    expect(got.problems).toEqual([expect.stringMatching(/^no quote from made-up-act small-business-rate-p-2/)]);
    expect(got.problems[0]).toContain("The federal amount is reduced by passive income");
  });

  it("says which place the search never brought to the model", async () => {
    const far = { holds: "Dogs are licensed", at: [{ source: "made-up-bylaw", anchor: "dogs-p", quotes: ["shall be licensed before the first day of March"] }] };
    const got = await judged(reference({ expect: [...reference().expect, far] }), (prompt) => written([federal(prompt), provincial(prompt)]));
    expect(got).toMatchObject({ asExpected: true, retrieved: [2, 3], cited: [2, 3] });
    expect(got.problems).toEqual([expect.stringMatching(/^the model was not given made-up-bylaw dogs-p/)]);
  });

  it("does not count a quote whose words are not in the passage", async () => {
    const got = await judged(reference(), (prompt) => written([provincial(prompt), { text: "The federal amount shrinks.", kind: "LAW", evidence: [quote(prompt, REDUCED, FEDERAL.quotes[0].replace("50,000", "150,000"))] }]));
    expect(got).toMatchObject({ quotes: [1, 2], cited: [1, 2] });
  });

  it("misses a direct answer that does not begin with the yes or no expected", async () => {
    const answer = (direct: string) => (prompt: string) => written([federal(prompt), provincial(prompt)], { direct });
    expect((await judged(reference({ says: "yes" }), answer("No, although yes was once the answer."))).problems).toEqual([expect.stringContaining("yes")]);
    expect((await judged(reference({ says: "no" }), answer("Nothing in the Act takes the rate away."))).problems).toEqual([expect.stringContaining("no")]);
    expect((await judged(reference({ says: "no" }), answer("no, the provincial rate stays."))).problems).toEqual([]);
  });

  it("expects an answer and says so when the app abstained", async () => {
    const got = await judged(reference(), (prompt) => written([provincial(prompt)], { established: false, direct: "The sources leave it open." }));
    expect(got).toMatchObject({ outcome: "ABSTAINED", asExpected: false });
    expect(got.problems[0]).toContain("abstained");
  });

  it("expects an abstention where the library holds no answer", async () => {
    const outside = reference({ behaviour: "ABSTAIN", lacks: "No saved source says it.", expect: [] });
    const held = await judged(outside, (prompt) => written([provincial(prompt)], { established: false, direct: "The sources leave it open." }));
    expect(held).toEqual({ outcome: "ABSTAINED", asExpected: true, abstention: true, quotes: [1, 1], retrieved: [0, 0], cited: [0, 0], named: null, problems: [] });
    const guessed = await judged(outside, (prompt) => written([provincial(prompt)]));
    expect(guessed).toMatchObject({ outcome: "ANSWERED", asExpected: false });
    expect(guessed.problems).toEqual([expect.stringContaining("answered")]);
  });

  describe("when the question touches a rule that is not in force", () => {
    const abandoned = reference({ behaviour: "NAME", expect: [{ holds: "The federal amount is reduced", at: [FEDERAL] }, { holds: "A proposal would raise the threshold", at: [PROPOSAL] }] });

    it("is as expected when the rule is given a sentence of its own, which the app marks as not in force", async () => {
      const got = await judged(abandoned, (prompt) => written([federal(prompt), proposal(prompt)]));
      expect(got).toMatchObject({ asExpected: null, cited: [2, 2], named: true, problems: [] });
    });

    it("leaves it open whether the app then answers: the library may not show what became of a proposal", async () => {
      const got = await judged(abandoned, (prompt) => written([federal(prompt), proposal(prompt)], { established: false, direct: "No source here shows whether the proposal became law." }));
      expect(got).toMatchObject({ outcome: "ABSTAINED", asExpected: null, named: true, problems: [] });
    });

    it("expects an answer all the same when the sources settle a yes or a no", async () => {
      const settled = { ...abandoned, says: "no" as const };
      const answered = await judged(settled, (prompt) => written([federal(prompt), proposal(prompt)]));
      expect(answered).toMatchObject({ asExpected: true, problems: [] });
      const abstained = await judged(settled, (prompt) => written([federal(prompt), proposal(prompt)], { established: false, direct: "The sources leave it open." }));
      // One thing went wrong, and it is told once: the account of what the sources lack is not read as the answer.
      expect(abstained).toMatchObject({ asExpected: false, named: true });
      expect(abstained.problems).toEqual(["expected an answer, and the app abstained"]);
    });

    it("misses an answer that leaves the rule out", async () => {
      const got = await judged(abandoned, (prompt) => written([federal(prompt)]));
      expect(got.named).toBe(false);
      expect(got.problems.join("\n")).toContain("not in force");
    });

    it("misses an answer that states the rule in one sentence with the law in force, where no mark tells them apart", async () => {
      const got = await judged(abandoned, (prompt) => written([{ text: "The threshold is 50,000 dollars and rises to 100,000.", kind: "INTERPRETATION", evidence: [quote(prompt, REDUCED), quote(prompt, PROPOSED)] }]));
      expect(got).toMatchObject({ cited: [2, 2], named: false });
    });
  });
});

describe("a run is scored", () => {
  it("adds up the five measures over its questions", async () => {
    const answered = await judged(reference(), (prompt) => written([provincial(prompt), { text: "The federal amount shrinks.", kind: "LAW", evidence: [quote(prompt, REDUCED, "words that are not there")] }]));
    const named = await judged(reference({ behaviour: "NAME", expect: [{ holds: "A proposal would raise the threshold", at: [PROPOSAL] }] }), (prompt) => written([proposal(prompt)]));
    const outside = reference({ behaviour: "ABSTAIN", lacks: "No saved source says it.", expect: [] });
    const guessed = await judged(outside, (prompt) => written([provincial(prompt)]));
    const held = await judged(outside, (prompt) => written([provincial(prompt)], { established: false, direct: "The sources leave it open." }));
    const otherwise = await judged(reference({ says: "yes" }), (prompt) => written([federal(prompt), provincial(prompt)]));
    expect(tally([answered, named, guessed, held, otherwise])).toEqual({
      questions: 5,
      // The question about the proposal and the abstention that was held came out as expected in every respect.
      passed: 2,
      // Of seven quotes, the one with other words was not found.
      citationCorrectness: [6, 7],
      // Of the five things the three questions with sources expect, the federal rule was once left unquoted.
      citationCompleteness: [4, 5],
      retrievalRecall: [5, 5],
      obsoleteRejection: [1, 1],
      // Of the four questions that expect an answer or an abstention, one outside the library was answered.
      abstentionAccuracy: [3, 4],
      // Of the two questions outside the library, the app abstained on one.
      abstentions: [1, 2],
    });
  });
});

describe("the reference questions on file", () => {
  const onFile = () => readReferences(readFileSync(join(REPO, "evals", "answers.json"), "utf8"));
  const one = (over: Record<string, unknown>) => JSON.stringify([{ ...reference(), ...over }]);

  it("are at least twenty on the four first topics, with each topic and each expected behaviour among them", () => {
    const first = onFile().filter((r) => (FIRST_TOPICS as readonly string[]).includes(r.topic));
    expect(first.length).toBeGreaterThanOrEqual(20);
    for (const topic of FIRST_TOPICS) expect(first.filter((r) => r.topic === topic).length, topic).toBeGreaterThanOrEqual(4);
    for (const behaviour of ["ANSWER", "ABSTAIN", "NAME"]) expect(first.filter((r) => r.behaviour === behaviour).length, behaviour).toBeGreaterThanOrEqual(2);
  });

  it("hold the stage question, which expects the federal rule and the Ontario treatment", () => {
    const stage = onFile().find((r) => r.ask === "Does the lower Ontario rate disappear when passive income passes the federal threshold?")!;
    expect(stage).toMatchObject({ behaviour: "ANSWER", says: "no" });
    expect(stage.expect.map((e) => e.at.map((pin) => pin.source))).toEqual([["ca-ita-full"], ["on-taxation-act-2007", "cra-ontario-sbd"]]);
  });

  it("are refused when a question does not say what is expected of its answer", () => {
    expect(() => readReferences(one({ behaviour: "GUESS" }))).toThrow(/behaviour/);
    expect(() => readReferences(one({ expect: [] }))).toThrow(/expects no source/);
    expect(() => readReferences(one({ behaviour: "ABSTAIN", lacks: "x" }))).toThrow(/rests on no source/);
    expect(() => readReferences(one({ behaviour: "ABSTAIN", expect: [], lacks: "x", says: "no" }))).toThrow(/neither yes nor no/);
    expect(() => readReferences(one({ behaviour: "ABSTAIN", expect: [] }))).toThrow(/lack/);
    expect(readReferences(one({ behaviour: "ABSTAIN", expect: [], lacks: "No saved source says it." }))).toHaveLength(1);
    expect(() => readReferences(one({ behaviour: "NAME" }))).toThrow(/names no place/);
    expect(() => readReferences(one({ expect: [{ holds: "x", at: [PROPOSAL] }] }))).toThrow(/NAME/);
    expect(() => readReferences(one({ says: "maybe" }))).toThrow(/yes or no/);
    expect(() => readReferences(one({ expect: [{ holds: "x", at: [{ ...FEDERAL, quotes: [FEDERAL.quotes[0], "is reduced"] }] }] }))).toThrow(/three words/);
    expect(() => readReferences(one({ expect: [{ holds: "x", at: [{ ...FEDERAL, quotes: [] }] }] }))).toThrow(/words that stand there/);
    expect(() => readReferences(one({ expect: [{ holds: "x", at: [{ ...FEDERAL, standing: "CURRENT" }] }] }))).toThrow(/standing/);
    expect(() => readReferences(one({ ask: " " }))).toThrow(/no words/);
    expect(readReferences(one({}))).toEqual([reference()]);
  });
});
