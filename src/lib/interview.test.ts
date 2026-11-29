import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NOT_SURE, QUESTIONS, asked as askedIn, caseParts as partsIn, isAnswer, isSentence, next as nextIn, place as placeIn, sentences as sentencesIn, told as toldIn, type Answers, type Asked, type Parts, type QuestionId } from "./interview";

// The interview of business partners, which the tests below are about until they say otherwise.
const PARTNERS = QUESTIONS.PARTNERS;
const asked = (given: Answers) => askedIn("PARTNERS", given);
const next = (given: Answers) => nextIn("PARTNERS", given);
const place = (given: Answers, at?: string) => placeIn("PARTNERS", given, at);
const caseParts = (given: Answers) => partsIn("PARTNERS", given);
const sentences = (question: QuestionId) => sentencesIn("PARTNERS", question);
const told = (given: Answers) => toldIn("PARTNERS", given);

// The answers of the stage case: two owners with half each, an agreement older than two years, policies of
// $2,000,000 owned by the company, shares last valued more than two years ago.
const STAGE: Answers = { owners: "2", split: "EQUAL", agreement: "OLDER", insurance: "COMPANY", amount: "2000000", value: "EARLIER" };
const ids = (given: Answers) => asked(given).map((q) => q.id);
const facts = (given: Answers) => caseParts(given).facts.map((f) => [f.question, f.taken ? "taken" : f.known ? "known" : "not known", f.text]);
const question = (id: QuestionId) => PARTNERS.find((q) => q.id === id)!;

describe("the questions of the interview for business partners", () => {
  it("asks six things, in this order, and the amount only when there is insurance", () => {
    expect(PARTNERS.map((q) => q.id)).toEqual(["owners", "split", "agreement", "insurance", "amount", "value"]);
    expect(ids({})).toEqual(["owners", "split", "agreement", "insurance", "value"]);
    expect(ids({ insurance: "COMPANY" })).toEqual(["owners", "split", "agreement", "insurance", "amount", "value"]);
    expect(ids({ insurance: "OWNERS" })).toContain("amount");
    expect(ids({ insurance: "NONE" })).not.toContain("amount");
    expect(ids({ insurance: NOT_SURE })).not.toContain("amount");
  });

  it("has “not sure” as the last answer to every question, and a picture for every answer", () => {
    for (const q of PARTNERS) {
      expect(q.answers.at(-1)!.value, q.id).toBe(NOT_SURE);
      for (const a of q.answers) expect(a.icon, `${q.id} ${a.value}`).toMatch(/^\w+$/);
    }
  });

  it("offers the answers of the spec", () => {
    const values = (id: QuestionId) => question(id).answers.map((a) => a.value);
    expect(values("owners")).toEqual(["2", "3", "MORE", NOT_SURE]);
    expect(values("split")).toEqual(["EQUAL", "UNEQUAL", NOT_SURE]);
    expect(values("agreement")).toEqual(["RECENT", "OLDER", "NONE", NOT_SURE]);
    expect(values("insurance")).toEqual(["COMPANY", "OWNERS", "NONE", NOT_SURE]);
    expect(values("amount")).toEqual(["500000", "1000000", "2000000", NOT_SURE]);
    expect(values("value")).toEqual(["RECENT", "EARLIER", "NEVER", NOT_SURE]);
  });

  it("takes another amount as digits only, and nothing typed anywhere else", () => {
    for (const typed of ["750000", "1", "999999999999"]) expect(isAnswer(question("amount"), typed), typed).toBe(true);
    for (const typed of ["", "0", "0750000", "750,000", "$750000", "750000.50", "-5", "7e5", "1 000 000", "1000000000000", "ANOTHER", "a lot"]) expect(isAnswer(question("amount"), typed), typed).toBe(false);
    expect(isAnswer(question("owners"), "5")).toBe(false);
    expect(isAnswer(question("owners"), "3")).toBe(true);
    expect(isAnswer(question("value"), NOT_SURE)).toBe(true);
  });

  it("names the first question that has no answer yet, and none when all that are asked have one", () => {
    expect(next({})).toBe("owners");
    expect(next({ owners: "2", split: "EQUAL" })).toBe("agreement");
    expect(next({ ...STAGE, amount: undefined })).toBe("amount");
    expect(next({ ...STAGE, insurance: "NONE", amount: undefined })).toBeNull();
    expect(next(STAGE)).toBeNull();
    // A question that was skipped is the next one, whatever was answered after it.
    expect(next({ ...STAGE, split: undefined })).toBe("split");
  });
});

describe("where a screen of the interview stands", () => {
  const at = (given: Answers, id?: string) => { const { question, ...rest } = place(given, id); return { question: question?.id ?? null, ...rest }; };

  it("opens on the first question with no answer, and counts the questions left", () => {
    expect(at({})).toEqual({ question: "owners", n: 1, left: 4, back: null, forward: null });
    expect(at({ owners: "2", split: "EQUAL" })).toEqual({ question: "agreement", n: 3, left: 2, back: "split", forward: null });
    // Once there is insurance, the amount is one more question to come.
    expect(at({ owners: "2", split: "EQUAL", agreement: "NONE", insurance: "COMPANY" })).toEqual({ question: "amount", n: 5, left: 1, back: "insurance", forward: null });
  });

  it("is over when every question that is asked has its answer; Back then leads to the last one", () => {
    expect(at(STAGE)).toEqual({ question: null, n: 6, left: 0, back: "value", forward: null });
    expect(at({ ...STAGE, insurance: "NONE", amount: undefined })).toEqual({ question: null, n: 5, left: 0, back: "value", forward: null });
  });

  it("shows an answered question again when it is asked for, and leads on from it without a new answer", () => {
    expect(at(STAGE, "owners")).toEqual({ question: "owners", n: 1, left: 5, back: null, forward: "split" });
    expect(at(STAGE, "value")).toEqual({ question: "value", n: 6, left: 0, back: "amount", forward: "END" });
    // A question with no answer yet leads nowhere until it is answered.
    expect(at({ owners: "2" }, "agreement")).toEqual({ question: "agreement", n: 3, left: 2, back: "split", forward: null });
  });

  it("takes what is no question of the case for no choice at all", () => {
    expect(at({ owners: "2" }, "birthday").question).toBe("split");
    expect(at({ owners: "2", insurance: "NONE" }, "amount").question).toBe("split");
    expect(at(STAGE, "nonsense").question).toBeNull();
  });
});

describe("the parts of a case a set of answers turns into", () => {
  it("turns the answers of the stage case into its structure: two owners with half each, an agreement in place, a policy of the company on each owner", () => {
    expect(caseParts(STAGE)).toEqual({
      owners: 2,
      shares: [50, 50],
      agreement: { inPlace: "YES" },
      policies: [{ owner: "COMPANY", amount: 2_000_000 }, { owner: "COMPANY", amount: 2_000_000 }],
      holdingCompany: null,
      facts: [
        { question: "agreement", known: true, text: "The agreement between the owners on what happens to the shares when an owner dies was signed or last updated more than two years ago." },
        { question: "value", known: true, text: "The shares of the company were last valued more than two years ago." },
      ],
    } satisfies Parts);
  });

  it("leaves alone every slice whose question has no answer", () => {
    expect(caseParts({})).toEqual({ owners: null, shares: null, agreement: null, policies: null, holdingCompany: null, facts: [] });
    expect(caseParts({ agreement: "NONE" })).toEqual({ owners: null, shares: null, agreement: { inPlace: "NO" }, policies: null, holdingCompany: null, facts: [] });
  });

  // How many owners the case lists. The topic is two owners or more, so a client who is not sure has two; one
  // who says "more" has four, and the number itself stays an open question.
  it.each<[string, number, string[][]]>([
    ["2", 2, []],
    ["3", 3, []],
    ["MORE", 4, [["owners", "not known", "How many owners the company has. The client said more than three; the case lists four."]]],
    [NOT_SURE, 2, [["owners", "not known", "How many owners the company has. The case lists two until that is known."]]],
  ])("the owners: %s", (owners, listed, said) => {
    expect(caseParts({ owners }).owners).toBe(listed);
    expect(facts({ owners })).toEqual(said);
  });

  // What each owner holds. A figure is written only when the split is equal and the number of owners is sure.
  // With no figure the case still takes the owners to hold the company, and says so as its own assumption: a
  // review reads an open question as nothing, and a case that shows no holding raises nothing about the shares.
  const HELD = ["split", "taken", "Each owner holds shares of the company; no percentage is on record. The case takes the owners to hold their shares personally until that is known."];
  it.each<[Answers, number[], string[][]]>([
    [{ owners: "2", split: "EQUAL" }, [50, 50], []],
    [{ owners: "3", split: "EQUAL" }, [33.34, 33.33, 33.33], []],
    [{ owners: "2", split: "UNEQUAL" }, [], [["split", "not known", "What percent of the shares each owner holds. The client said the shares are not split equally."], HELD]],
    [{ owners: "3", split: NOT_SURE }, [], [["split", "not known", "How the shares of the company are split between the owners."], HELD]],
    [{ owners: "MORE", split: "EQUAL" }, [], [["split", "known", "The owners hold equal shares of the company."], HELD]],
    [{ owners: NOT_SURE, split: "EQUAL" }, [], [["split", "known", "The owners hold equal shares of the company."], HELD]],
  ])("the shares: %j", (given, shares, said) => {
    expect(caseParts(given).shares).toEqual(shares);
    expect(facts(given).filter(([q]) => q === "split")).toEqual(said);
  });

  it("adds the equal shares of three owners up to exactly 100", () => {
    expect(caseParts({ owners: "3", split: "EQUAL" }).shares!.reduce((sum, p) => sum + Math.round(p * 100), 0)).toBe(10_000);
  });

  it.each<[string, Parts["agreement"], string[][]]>([
    ["RECENT", { inPlace: "YES" }, [["agreement", "known", "The agreement between the owners on what happens to the shares when an owner dies was signed or last updated in the last two years."]]],
    ["OLDER", { inPlace: "YES" }, [["agreement", "known", "The agreement between the owners on what happens to the shares when an owner dies was signed or last updated more than two years ago."]]],
    ["NONE", { inPlace: "NO" }, []],
    [NOT_SURE, { inPlace: "UNKNOWN" }, []],
  ])("the agreement: %s", (agreement, part, said) => {
    expect(caseParts({ agreement }).agreement).toEqual(part);
    expect(facts({ agreement })).toEqual(said);
  });

  // One policy on the life of each owner. Who holds a policy the owners hold themselves was not asked, so
  // nobody is written down as its owner.
  it.each<[Answers, Parts["policies"], string[][]]>([
    [{ owners: "2", insurance: "COMPANY" }, [{ owner: "COMPANY", amount: null }, { owner: "COMPANY", amount: null }], []],
    [{ owners: "3", insurance: "COMPANY", amount: "500000" }, [{ owner: "COMPANY", amount: 500_000 }, { owner: "COMPANY", amount: 500_000 }, { owner: "COMPANY", amount: 500_000 }], []],
    [{ owners: "2", insurance: "OWNERS", amount: "750000" }, [{ owner: null, amount: 750_000 }, { owner: null, amount: 750_000 }],
      [["insurance", "known", "The owners hold the life insurance on the owners themselves, not the company. Who holds which policy has not been asked."]]],
    [{ owners: "2", insurance: "COMPANY", amount: NOT_SURE }, [{ owner: "COMPANY", amount: null }, { owner: "COMPANY", amount: null }], [["amount", "not known", "The amount each owner is insured for."]]],
    [{ owners: "2", insurance: "NONE" }, [], [["insurance", "known", "There is no life insurance on the owners to pay for the shares."]]],
    [{ owners: "2", insurance: NOT_SURE }, [], [["insurance", "not known", "Whether there is life insurance on the owners to pay for the shares."]]],
    // The owners were not asked about yet: there is nobody to write a policy on.
    [{ insurance: "COMPANY" }, [], []],
  ])("the policies: %j", (given, policies, said) => {
    expect(caseParts(given).policies).toEqual(policies);
    expect(facts(given).filter(([q]) => q !== "owners")).toEqual(said);
  });

  it("says that the owners hold the company in every case that ends with no figure for the shares, and only there", () => {
    const held = (given: Answers) => facts(given).some(([, , text]) => text.startsWith("Each owner holds shares of the company"));
    // Two partners with nothing settled, as a client answered on 2026-11-16: the review found nothing.
    expect(held({ owners: "2", split: "UNEQUAL", agreement: "NONE", insurance: "NONE", value: "NEVER" })).toBe(true);
    expect(held({ owners: NOT_SURE, split: NOT_SURE, agreement: NOT_SURE, insurance: NOT_SURE, value: NOT_SURE })).toBe(true);
    // The holdings themselves say it where they are written, and nothing says it before the split is asked.
    expect(held(STAGE)).toBe(false);
    expect(held({ owners: "3", split: "EQUAL" })).toBe(false);
    expect(held({ owners: "2" })).toBe(false);
  });

  it("takes no amount from an answer the interview no longer asks for", () => {
    expect(caseParts({ owners: "2", insurance: "NONE", amount: "2000000" })).toMatchObject({ policies: [], facts: [{ question: "insurance" }] });
  });

  it.each<[string, string[][]]>([
    ["RECENT", [["value", "known", "The shares of the company were last valued in the last two years."]]],
    ["EARLIER", [["value", "known", "The shares of the company were last valued more than two years ago."]]],
    ["NEVER", [["value", "known", "The shares of the company have never been valued."]]],
    [NOT_SURE, [["value", "not known", "When the shares of the company were last valued."]]],
  ])("the last valuation, one fact: %s", (value, said) => {
    expect(facts({ value })).toEqual(said);
  });

  it("knows every sentence it can write, question by question", () => {
    // Every set of answers there is, with one typed amount among them.
    const choices = PARTNERS.map((q) => [undefined, ...q.answers.map((a) => a.value), ...(q.digits ? ["750000"] : [])]);
    const every = choices.reduce<(string | undefined)[][]>((sets, values) => sets.flatMap((set) => values.map((v) => [...set, v])), [[]]);
    const written = new Map<string, Set<string>>();
    for (const set of every) {
      for (const f of caseParts(Object.fromEntries(PARTNERS.map((q, i) => [q.id, set[i]]))).facts) {
        written.set(f.question, (written.get(f.question) ?? new Set()).add(f.text));
      }
    }
    for (const q of PARTNERS) expect([...(written.get(q.id) ?? [])].sort(), q.id).toEqual([...sentences(q.id)].sort());
    // No sentence belongs to two questions: a fact of the interview is found again by its words.
    const all = PARTNERS.flatMap((q) => sentences(q.id));
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("what the drawing takes from the answers", () => {
  it("says which things were not asked about yet", () => {
    expect(told({}).unasked).toEqual(["owners", "shares", "agreement", "policies", "price"]);
    expect(told({ owners: "2", split: "EQUAL" }).unasked).toEqual(["agreement", "policies", "price"]);
    expect(told(STAGE).unasked).toEqual([]);
    // The amount adds nothing of its own to the drawing: with or without it the policies were asked about.
    expect(told({ ...STAGE, amount: undefined }).unasked).toEqual([]);
  });

  it("passes on what the structure of a case has no place for", () => {
    expect(told(STAGE)).toEqual({ unasked: [], agreementAge: "OLD", valuation: "OLD" });
    expect(told({ agreement: "RECENT", insurance: "OWNERS", value: "RECENT" })).toMatchObject({ agreementAge: "RECENT", ownersHoldPolicies: true, valuation: "RECENT" });
    expect(told({ agreement: "NONE", insurance: "COMPANY", value: "NEVER" })).toEqual({ unasked: ["owners", "shares"], valuation: "NEVER" });
    expect(told({ agreement: NOT_SURE, insurance: NOT_SURE, value: NOT_SURE })).toEqual({ unasked: ["owners", "shares"] });
  });
});

// A key person: an owner the business depends on, alone or among several.
describe("the questions of the interview about a key person", () => {
  const K = "KEY_PERSON";
  const ids = (given: Answers) => askedIn(K, given).map((q) => q.id);
  const parts = (given: Answers) => partsIn(K, given);
  const facts = (given: Answers) => parts(given).facts.map((f) => [f.question, f.taken ? "taken" : f.known ? "known" : "not known", f.text]);
  // A sole owner who brings in the sales, with a loan the owner guaranteed, no insurance and nothing settled
  // about the business afterwards.
  const SOLE: Answers = { owners: "1", dependence: "SALES", debt: "GUARANTEED", insurance: "NONE", after: NOT_SURE };
  // Three owners; the business depends on the client, whom the company insures for $1,500,000 against the
  // loss to the business.
  const THREE: Answers = { owners: "3", split: "UNEQUAL", who: "ME", dependence: "SKILL", debt: "OWED", insurance: "COMPANY", amount: "1500000", purpose: "LOSS", agreement: "OLDER" };

  it("asks an owner alone five things, and several owners seven; a policy adds its amount and, among several, what its money is for", () => {
    const ALONE = ["owners", "dependence", "debt", "insurance", "after"];
    expect(ids({})).toEqual(ALONE);
    expect(ids({ owners: "1" })).toEqual(ALONE);
    // A number nobody is sure of is one owner until it is known.
    expect(ids({ owners: NOT_SURE })).toEqual(ALONE);
    // Among several nobody asks what happens to the business of one: who buys the shares is another topic.
    for (const owners of ["2", "3", "MORE"]) expect(ids({ owners }), owners).toEqual(["owners", "split", "who", "dependence", "debt", "insurance", "agreement"]);
    expect(ids({ owners: "2", insurance: "PERSON" })).toEqual(["owners", "split", "who", "dependence", "debt", "insurance", "amount", "purpose", "agreement"]);
    // The policy of an owner alone has one job.
    expect(ids({ owners: "1", insurance: "COMPANY" })).toEqual(["owners", "dependence", "debt", "insurance", "amount", "after"]);
    for (const insurance of ["NONE", NOT_SURE]) expect(ids({ owners: "2", insurance }), insurance).toEqual(["owners", "split", "who", "dependence", "debt", "insurance", "agreement"]);
  });

  it("has “not sure” as the last answer to every question, a picture for every answer, and five buttons at the most", () => {
    for (const q of QUESTIONS[K]) {
      expect(q.answers.at(-1)!.value, q.id).toBe(NOT_SURE);
      // An amount has one button more: the one that opens the field. A letter key picks each of five.
      expect(q.answers.length + (q.digits ? 1 : 0), q.id).toBeLessThanOrEqual(5);
      for (const a of q.answers) expect(a.icon, `${q.id} ${a.value}`).toMatch(/^\w+$/);
    }
  });

  it("offers these answers", () => {
    const values = (id: QuestionId) => QUESTIONS[K].find((q) => q.id === id)!.answers.map((a) => a.value);
    expect(values("owners")).toEqual(["1", "2", "3", "MORE", NOT_SURE]);
    expect(values("who")).toEqual(["ME", "PARTNER", "EACH", NOT_SURE]);
    expect(values("dependence")).toEqual(["SALES", "SKILL", "RUNNING", "CREDIT", NOT_SURE]);
    expect(values("debt")).toEqual(["GUARANTEED", "OWED", "NONE", NOT_SURE]);
    expect(values("insurance")).toEqual(["COMPANY", "PERSON", "NONE", NOT_SURE]);
    expect(values("amount")).toEqual(["500000", "1000000", "2000000", NOT_SURE]);
    expect(values("purpose")).toEqual(["LOSS", "SHARES", "BOTH", NOT_SURE]);
    expect(values("after")).toEqual(["CARRIED_ON", "SOLD", "CLOSED", NOT_SURE]);
    // Only the amount is typed.
    expect(QUESTIONS[K].filter((q) => q.digits).map((q) => q.id)).toEqual(["amount"]);
  });

  it("names the first question with no answer, and where a screen stands", () => {
    expect(nextIn(K, {})).toBe("owners");
    expect(nextIn(K, { owners: "1" })).toBe("dependence");
    expect(nextIn(K, { owners: "2" })).toBe("split");
    expect(nextIn(K, SOLE)).toBeNull();
    expect(nextIn(K, THREE)).toBeNull();
    const { question, ...at } = placeIn(K, { owners: "1", dependence: "SALES" });
    expect({ question: question?.id, ...at }).toEqual({ question: "debt", n: 3, left: 2, back: "dependence", forward: null });
    expect(nextIn(K, { ...SOLE, after: undefined })).toBe("after");
    expect(placeIn(K, SOLE)).toMatchObject({ question: null, n: 5, back: "after" });
  });

  it("turns a sole owner into one owner with all the shares, no agreement, and what the client said as facts", () => {
    expect(parts(SOLE)).toEqual({
      owners: 1,
      shares: [100],
      agreement: null,
      policies: [],
      holdingCompany: null,
      facts: [
        { question: "owners", known: true, text: "Shareholder A owns the company alone and is the key person of the business." },
        { question: "dependence", known: true, text: "The key person brings in most of the sales and the clients of the business." },
        { question: "debt", known: true, text: "The company owes money to a lender, and the key person has guaranteed the debt personally. How much it owes and what the lender requires has not been asked." },
        { question: "insurance", known: true, text: "There is no life insurance on the key person." },
        { question: "after", known: false, text: "What is to happen to the business if the owner dies: carried on by family or staff, sold, or wound up." },
      ],
    } satisfies Parts);
  });

  it("turns three owners into their structure, with a policy of the company on the key person alone", () => {
    expect(parts(THREE)).toEqual({
      owners: 3,
      shares: [],
      agreement: { inPlace: "YES" },
      policies: [{ owner: "COMPANY", amount: 1_500_000 }, null, null],
      holdingCompany: null,
      facts: [
        { question: "split", known: false, text: "What percent of the shares each owner holds. The client said the shares are not split equally." },
        { question: "who", known: true, text: "The business depends most on Shareholder A, who is its key person." },
        { question: "dependence", known: true, text: "The key person holds the licence or the skill the work of the business needs." },
        { question: "debt", known: true, text: "The company owes money to a lender. The client said nobody has guaranteed the debt personally. How much it owes and what the lender requires has not been asked." },
        { question: "agreement", known: true, text: "The agreement between the owners on what happens to the shares when an owner dies was signed or last updated more than two years ago." },
        { question: "purpose", known: true, text: "The insurance money on the key person is meant for the loss to the business." },
      ],
    } satisfies Parts);
  });

  // What the money of a policy is for, among several owners, and what is to happen to the business of one.
  it.each<[Answers, string, string]>([
    [{ owners: "2", insurance: "COMPANY", purpose: "SHARES" }, "known", "The insurance money on the key person is meant for the purchase of the key person’s shares."],
    // Money meant for both leaves open how it is split.
    [{ owners: "2", insurance: "COMPANY", purpose: "BOTH" }, "not known", "How the insurance money on the key person is split between the loss to the business and the purchase of the key person’s shares. The client said it is meant for both."],
    [{ owners: "2", insurance: "PERSON", purpose: NOT_SURE }, "not known", "What the insurance money on the key person is meant for: the loss to the business, the purchase of the key person’s shares, or both."],
    [{ owners: "1", after: "CARRIED_ON" }, "known", "If the owner dies, the business is to be carried on by family or staff."],
    [{ owners: "1", after: "SOLD" }, "known", "If the owner dies, the business is to be sold."],
    [{ owners: "1", after: "CLOSED" }, "known", "If the owner dies, the business is to be wound up."],
  ])("one fact for %j", (given, state, text) => {
    expect(facts(given).at(-1)!.slice(1)).toEqual([state, text]);
  });

  it("says nothing of what the money is for once there is no policy, nor of the business of one owner among several", () => {
    expect(facts({ owners: "2", insurance: "NONE", purpose: "BOTH" }).map(([q]) => q)).toEqual(["insurance"]);
    expect(facts({ owners: "2", after: "SOLD" })).toEqual([]);
  });

  // How many owners the case lists, and what one owner holds.
  it.each<[string, number, number[], string[][]]>([
    ["1", 1, [100], [["owners", "known", "Shareholder A owns the company alone and is the key person of the business."]]],
    // Among several nobody knows the split until it is asked: the figure of an owner alone does not stay.
    ["2", 2, [], []],
    ["MORE", 4, [], [["owners", "not known", "How many owners the company has. The client said more than three; the case lists four."]]],
    // A client who is not sure how many owners there are still came about a key person: the case says what it
    // takes to be so, as its own assumption, beside the open question.
    [NOT_SURE, 1, [], [["owners", "not known", "How many owners the company has. The case lists one, Shareholder A, as the key person of the business until that is known."], ["owners", "taken", "The case is about a key person, the topic the client picked. It takes Shareholder A to own the company alone, and to be the person the business depends on, until the number of owners is known."]]],
  ])("the owners: %s", (owners, listed, shares, said) => {
    expect(parts({ owners })).toMatchObject({ owners: listed, shares });
    expect(facts({ owners })).toEqual(said);
    expect(parts({}).shares).toBeNull();
    expect(parts({ owners: "3", split: "EQUAL" }).shares).toEqual([33.34, 33.33, 33.33]);
  });

  // Who the policy is on: the person the business depends on, and nobody else.
  it.each<[Answers, Parts["policies"]]>([
    [{ owners: "1", insurance: "COMPANY" }, [{ owner: "COMPANY", amount: null }]],
    [{ owners: "1", insurance: "PERSON", amount: "750000" }, [{ owner: "INSURED", amount: 750_000 }]],
    [{ owners: "2", who: "ME", insurance: "COMPANY" }, [{ owner: "COMPANY", amount: null }, null]],
    [{ owners: "2", who: "PARTNER", insurance: "PERSON", amount: "500000" }, [null, { owner: "INSURED", amount: 500_000 }]],
    [{ owners: "3", who: "EACH", insurance: "COMPANY", amount: "1000000" }, [{ owner: "COMPANY", amount: 1_000_000 }, { owner: "COMPANY", amount: 1_000_000 }, { owner: "COMPANY", amount: 1_000_000 }]],
    // Nobody said who yet, or nobody is sure: the case takes the client.
    [{ owners: "2", insurance: "COMPANY" }, [{ owner: "COMPANY", amount: null }, null]],
    [{ owners: "3", who: NOT_SURE, insurance: "COMPANY" }, [{ owner: "COMPANY", amount: null }, null, null]],
    [{ owners: "1", insurance: "NONE" }, []],
    [{ owners: "1", insurance: NOT_SURE }, []],
    [{ owners: "1" }, null],
  ])("the policies: %j", (given, policies) => {
    expect(parts(given).policies).toEqual(policies);
  });

  it("says who the key person is among several owners, and takes the client while nobody is sure", () => {
    const who = (answer: string) => facts({ owners: "2", who: answer }).filter(([q]) => q === "who");
    expect(who("ME")).toEqual([["who", "known", "The business depends most on Shareholder A, who is its key person."]]);
    expect(who("PARTNER")).toEqual([["who", "known", "The business depends most on Shareholder B, who is its key person."]]);
    expect(who("EACH")).toEqual([["who", "known", "The business depends on each of its owners: each of them is a key person."]]);
    // That the business depends on its owners is the topic the client picked: the case takes it to be so.
    expect(who(NOT_SURE)).toEqual([["who", "not known", "Which of the owners the business depends on most. The case takes Shareholder A as the key person until that is known."], ["who", "taken", "The case is about a key person among the owners, the topic the client picked: the business depends on one of them, or on each. On which of them most, the client is not sure."]]);
  });

  it("writes “not sure” as the open question it leaves", () => {
    expect(facts({ owners: "1", dependence: NOT_SURE, debt: NOT_SURE, insurance: NOT_SURE }).slice(1)).toEqual([
      ["dependence", "not known", "What the business depends on its key person for most: sales and clients, a licence or a skill, the daily running of the business, or credit."],
      ["debt", "not known", "Whether the company owes money to a lender, and whether anyone has guaranteed the debt personally."],
      ["insurance", "not known", "Whether there is life insurance on the key person."],
    ]);
    expect(facts({ owners: "1", insurance: "COMPANY", amount: NOT_SURE }).at(-1)).toEqual(["amount", "not known", "The amount the key person is insured for."]);
  });

  it("takes nothing from an answer that is no longer asked: one owner has no split, no partner and no agreement", () => {
    expect(parts({ ...THREE, owners: "1" })).toMatchObject({ owners: 1, shares: [100], agreement: null, policies: [{ owner: "COMPANY", amount: 1_500_000 }] });
    expect(facts({ ...THREE, owners: "1" }).map(([q]) => q)).toEqual(["owners", "dependence", "debt"]);
  });

  it("knows every sentence it can write, question by question, and no sentence belongs to two questions", () => {
    // Every answer of every question, each beside answers that leave the question asked.
    const written = new Map<string, Set<string>>();
    for (const q of QUESTIONS[K]) {
      for (const a of q.answers) {
        for (const base of [{ owners: "1", insurance: "COMPANY" }, { owners: "2", insurance: "PERSON" }, { owners: "MORE", insurance: "NONE" }]) {
          for (const f of parts({ ...base, [q.id]: a.value }).facts) written.set(f.question, (written.get(f.question) ?? new Set()).add(f.text));
        }
      }
    }
    for (const q of QUESTIONS[K]) expect([...(written.get(q.id) ?? [])].sort(), q.id).toEqual([...sentencesIn(K, q.id)].sort());
    const all = QUESTIONS[K].flatMap((q) => sentencesIn(K, q.id));
    expect(new Set(all).size).toBe(all.length);
    // A question of another topic has no sentence here.
    expect(sentencesIn(K, "value")).toEqual([]);
  });

  it("tells the drawing who the business depends on, for what, and what was not asked about yet", () => {
    expect(toldIn(K, {})).toEqual({ unasked: ["owners", "rests", "policies"], key: { who: null, for: null } });
    // One owner is the key person without being asked.
    expect(toldIn(K, { owners: "1" })).toEqual({ unasked: ["rests", "policies"], key: { who: [0], for: null } });
    expect(toldIn(K, { owners: NOT_SURE }).key).toEqual({ who: [0], for: null });
    // Among several, the questions about them come in, and nobody is the key person until the client says.
    expect(toldIn(K, { owners: "2" })).toEqual({ unasked: ["shares", "key", "rests", "policies", "agreement"], key: { who: null, for: null } });
    expect(toldIn(K, { owners: "2", who: "PARTNER", dependence: "CREDIT" })).toEqual({ unasked: ["shares", "policies", "agreement"], key: { who: [1], for: "CREDIT" } });
    expect(toldIn(K, { owners: "3", who: "EACH" }).key).toEqual({ who: "EACH", for: null });
    // Nobody is sure who: the drawing marks whom the case takes, the client, as the policy and the facts do.
    expect(toldIn(K, { owners: "3", who: NOT_SURE, dependence: NOT_SURE }).key).toEqual({ who: [0], for: null });
    // An answer that is no longer asked says nothing: a partner of an owner alone is nobody.
    expect(toldIn(K, { owners: "1", who: "PARTNER", agreement: "OLDER" })).toEqual({ unasked: ["rests", "policies"], key: { who: [0], for: null } });
    expect(toldIn(K, SOLE)).toEqual({ unasked: [], key: { who: [0], for: "SALES", guarantee: true } });
    expect(toldIn(K, THREE)).toEqual({ unasked: [], agreementAge: "OLD", key: { who: [0], for: "SKILL" } });
    // The debt is asked about with what rests on the person: once one of the two is answered, the thing was asked.
    expect(toldIn(K, { owners: "1", debt: "NONE" }).unasked).toEqual(["policies"]);
  });
});

// Money left in the company: cash or investments the business does not need, and which company holds them.
describe("the questions of the interview about money left in the company", () => {
  const S = "SURPLUS";
  const ids = (given: Answers) => askedIn(S, given).map((q) => q.id);
  const parts = (given: Answers) => partsIn(S, given);
  const facts = (given: Answers) => parts(given).facts.map((f) => [f.question, f.taken ? "taken" : f.known ? "known" : "not known", f.text]);
  // An owner alone whose operating company has held $900,000 it does not need for years, invested, with no
  // debt; the business pays the small business rate, and the money is for retirement, not wanted back soon.
  const OPERATING: Answers = { owners: "1", where: "OPERATING", surplus: "900000", needs: "SPARE", debt: "NONE", invested: "INVESTED", rate: "YES", horizon: "LATER", purpose: "RETIREMENT" };
  // Two owners whose holding company holds the money in a bank account.
  const HOLDING: Answers = { owners: "2", split: "EQUAL", where: "HOLDING", surplus: "500000", invested: "CASH", horizon: NOT_SURE, purpose: "FAMILY" };

  it("asks an owner alone nine things when the money sits in the company that runs the business; a holding company is not asked what a business needs or owes, and money in the bank is not asked about the rate", () => {
    expect(ids({})).toEqual(["owners", "where", "surplus", "needs", "debt", "invested", "rate", "horizon", "purpose"]);
    expect(ids(OPERATING)).toEqual(["owners", "where", "surplus", "needs", "debt", "invested", "rate", "horizon", "purpose"]);
    expect(ids({ owners: "2" })).toEqual(["owners", "split", "where", "surplus", "needs", "debt", "invested", "rate", "horizon", "purpose"]);
    expect(ids({ owners: "1", where: "HOLDING" })).toEqual(["owners", "where", "surplus", "invested", "rate", "horizon", "purpose"]);
    expect(ids(HOLDING)).toEqual(["owners", "split", "where", "surplus", "invested", "horizon", "purpose"]);
    // A client who is not sure where the money sits, or whether it is invested, is asked as if it may be so.
    expect(ids({ owners: "1", where: NOT_SURE, invested: NOT_SURE })).toEqual(["owners", "where", "surplus", "needs", "debt", "invested", "rate", "horizon", "purpose"]);
  });

  it("has “not sure” as the last answer to every question, a picture for every answer, and five buttons at the most", () => {
    for (const q of QUESTIONS[S]) {
      expect(q.answers.at(-1)!.value, q.id).toBe(NOT_SURE);
      expect(q.answers.length + (q.digits ? 1 : 0), q.id).toBeLessThanOrEqual(5);
      for (const a of q.answers) expect(a.icon, `${q.id} ${a.value}`).toMatch(/^\w+$/);
    }
  });

  it("offers these answers, and only the amount is typed", () => {
    const values = (id: QuestionId) => QUESTIONS[S].find((q) => q.id === id)!.answers.map((a) => a.value);
    expect(values("owners")).toEqual(["1", "2", "3", "MORE", NOT_SURE]);
    expect(values("where")).toEqual(["OPERATING", "HOLDING", NOT_SURE]);
    expect(values("surplus")).toEqual(["250000", "500000", "1000000", NOT_SURE]);
    expect(values("needs")).toEqual(["SPARE", "ONE_YEAR", "NEEDED", NOT_SURE]);
    expect(values("debt")).toEqual(["OWED", "NONE", NOT_SURE]);
    expect(values("invested")).toEqual(["INVESTED", "CASH", NOT_SURE]);
    expect(values("rate")).toEqual(["YES", "NO", NOT_SURE]);
    expect(values("horizon")).toEqual(["SOON", "LATER", "NEVER", NOT_SURE]);
    expect(values("purpose")).toEqual(["RETIREMENT", "FAMILY", "SALE", "CUSHION", NOT_SURE]);
    expect(QUESTIONS[S].filter((q) => q.digits).map((q) => q.id)).toEqual(["surplus"]);
    expect(isAnswer(QUESTIONS[S].find((q) => q.id === "surplus")!, "900000")).toBe(true);
    expect(isAnswer(QUESTIONS[S].find((q) => q.id === "surplus")!, "900,000")).toBe(false);
  });

  it("turns an owner alone into one owner with all the shares and what the client said as facts, the amount among them", () => {
    expect(parts(OPERATING)).toEqual({
      owners: 1, shares: [100], agreement: null, policies: null, holdingCompany: false,
      facts: [
        { question: "owners", known: true, text: "Shareholder A owns the company alone." },
        { question: "where", known: true, text: "The money is held by OpCo, the corporation that carries on the business. The question is what to do with the cash it holds beyond what the business needs." },
        { question: "surplus", known: true, text: "The money that the business does not need comes to about $900,000." },
        { question: "needs", known: true, text: "The corporation has held more cash than the business needs for more than one year, and the business has no use planned for it in the next few years." },
        { question: "debt", known: true, text: "The corporation has no debt: it owes nothing to anyone, pays no interest and has no loan agreement." },
        { question: "invested", known: true, text: "The money is invested: the corporation earns investment income on it. How much that income was in its last taxation year, and what it does to the business limit, is to be worked out with its accountant." },
        { question: "rate", known: true, text: "The corporation that carries on the business claims the small business deduction." },
        { question: "horizon", known: true, text: "The money can stay put for more than five years: the owner does not expect to want it back sooner." },
        { question: "purpose", known: true, text: "The owner wants the money to give income in retirement." },
      ],
    } satisfies Parts);
  });

  it("lists a holding company when the money sits in one, and says nothing of what a business needs or owes", () => {
    expect(parts(HOLDING)).toMatchObject({ owners: 2, shares: [50, 50], holdingCompany: true });
    expect(facts(HOLDING)).toEqual([
      ["where", "known", "The money is held by HoldCo, a holding company that carries on no business of its own. The question is what to do with the cash or investments it holds, which no business needs. What has moved between HoldCo and the operating company so far has not been asked."],
      ["surplus", "known", "The money that the business does not need comes to about $500,000."],
      ["invested", "known", "The money is not invested: it sits in a bank account and earns little or nothing."],
      ["horizon", "not known", "How long the money can stay put: when it may be wanted back, and for what."],
      ["purpose", "known", "The owner wants the money to go to the family in the end, as an estate."],
    ]);
    // Answers given before the money turned out to sit in a holding company say nothing any more.
    expect(facts({ ...OPERATING, where: "HOLDING" }).map(([q]) => q)).toEqual(["owners", "where", "surplus", "invested", "rate", "horizon", "purpose"]);
    // Nobody said where yet: the case keeps what it has. Not a holding company: it lists none.
    expect(parts({ owners: "1" }).holdingCompany).toBeNull();
    expect(parts({ owners: "1", where: NOT_SURE }).holdingCompany).toBe(false);
  });

  it.each<[Answers, string, string]>([
    [{ surplus: NOT_SURE }, "not known", "How much money is held that the business does not need."],
    [{ needs: "ONE_YEAR" }, "known", "The extra cash comes from one unusual year. Whether the business will need it in the next few years is not settled."],
    [{ needs: "NEEDED" }, "known", "The business has a use for the money within a few years: equipment, a purchase, a loan coming due or a slow season to get through."],
    [{ needs: NOT_SURE }, "not known", "What the business will need cash for in the next few years, and for how many years it has held more than it needs."],
    [{ debt: "OWED" }, "known", "The corporation owes money to a lender. How much, at what rate and what the loan agreement requires has not been asked."],
    [{ debt: NOT_SURE }, "not known", "Whether the corporation owes money to a lender, and what its loan agreements require."],
    [{ invested: NOT_SURE }, "not known", "Whether the money is invested, and what investment income the corporation earns."],
    [{ rate: "NO" }, "known", "The corporation that carries on the business does not claim the small business deduction."],
    [{ rate: NOT_SURE }, "not known", "Whether the corporation that carries on the business claims the small business deduction."],
    [{ horizon: "SOON" }, "known", "The owner may want the money back within a few years."],
    [{ horizon: "NEVER" }, "known", "The owner does not expect to want the money back: it can stay put for good."],
    [{ purpose: "SALE" }, "known", "The owner expects to sell the business, and looks at the money with that sale in mind. When the sale is expected has not been asked."],
    [{ purpose: "CUSHION" }, "known", "The owner wants the money kept as a cushion for the business."],
    [{ purpose: NOT_SURE }, "not known", "What the owner wants the money to do in the end: income in retirement, an estate for the family, a sale of the business, or a cushion for the business."],
  ])("one fact for %j", (given, state, text) => {
    expect(facts(given)).toEqual([[Object.keys(given)[0], state, text]]);
  });

  it("says what it takes to be so, as its own assumption, when nobody is sure which company holds the money", () => {
    expect(facts({ where: NOT_SURE })).toEqual([
      ["where", "not known", "Which corporation holds the money the business does not need: the one that carries on the business, or a holding company."],
      ["where", "taken", "The case is about money left in the company, the topic the client picked: a corporation of the client holds money the business may not need, and the question is what to do with it. The case takes that corporation to be OpCo, the one that carries on the business, until it is known which corporation holds the money."],
    ]);
  });

  it.each<[string, number, number[], string[][]]>([
    ["1", 1, [100], [["owners", "known", "Shareholder A owns the company alone."]]],
    ["2", 2, [], []],
    ["MORE", 4, [], [["owners", "not known", "How many owners the company has. The client said more than three; the case lists four."]]],
    [NOT_SURE, 1, [], [["owners", "not known", "How many owners the company has. The case lists one, Shareholder A, until that is known."]]],
  ])("the owners: %s", (owners, listed, shares, said) => {
    expect(parts({ owners })).toMatchObject({ owners: listed, shares });
    expect(facts({ owners })).toEqual(said);
  });

  it("knows every sentence it can write, an amount being any amount, and finds its own sentences again", () => {
    const written = new Map<string, Set<string>>();
    for (const q of QUESTIONS[S]) {
      for (const value of [...q.answers.map((a) => a.value), ...(q.digits ? ["750000"] : [])]) {
        for (const base of [{ owners: "1" }, { owners: "2", where: "HOLDING" }, { owners: "MORE", invested: "CASH" }]) {
          for (const f of parts({ ...base, [q.id]: value }).facts) {
            expect(isSentence(S, f.question, f.text), f.text).toBe(true);
            written.set(f.question, (written.get(f.question) ?? new Set()).add(f.text.replace(/\$[\d,]+/, "{amount}")));
          }
        }
      }
    }
    for (const q of QUESTIONS[S]) expect([...(written.get(q.id) ?? [])].sort(), q.id).toEqual([...sentencesIn(S, q.id)].sort());
    const all = QUESTIONS[S].flatMap((q) => sentencesIn(S, q.id));
    expect(new Set(all).size).toBe(all.length);
    // A sentence is found by its words: with another amount it is still the interview's, and nothing else is.
    expect(isSentence(S, "surplus", "The money that the business does not need comes to about $1,250,000.")).toBe(true);
    expect(isSentence(S, "surplus", "The money that the business does not need comes to about a million.")).toBe(false);
    expect(isSentence(S, "debt", "The money that the business does not need comes to about $1,250,000.")).toBe(false);
    expect(isSentence("PARTNERS", "value", "The shares of the company have never been valued.")).toBe(true);
  });

  it("tells the drawing which company holds the money and how much, and what was not asked about yet", () => {
    expect(toldIn(S, {})).toEqual({ unasked: ["owners", "where", "money"], money: { in: null, amount: null } });
    expect(toldIn(S, { owners: "2" })).toEqual({ unasked: ["shares", "where", "money"], money: { in: null, amount: null } });
    expect(toldIn(S, { owners: "1", where: "HOLDING" })).toEqual({ unasked: ["money"], money: { in: "HOLDING", amount: null } });
    expect(toldIn(S, { owners: "1", where: NOT_SURE, surplus: NOT_SURE })).toEqual({ unasked: [], money: { in: null, amount: null } });
    expect(toldIn(S, OPERATING)).toEqual({ unasked: [], money: { in: "OPERATING", amount: "900000" } });
  });
});

it("has questions for three topics; business partners are told nothing of a key person or of money left in the company", () => {
  expect(Object.keys(QUESTIONS)).toEqual(["PARTNERS", "KEY_PERSON", "SURPLUS"] satisfies Asked[]);
  expect(told(STAGE)).not.toHaveProperty("key");
  expect(told(STAGE)).not.toHaveProperty("money");
  expect(caseParts(STAGE).holdingCompany).toBeNull();
});

it("imports no database, login or model code: the interview takes nothing from any other file", () => {
  const source = readFileSync(join(import.meta.dirname, "interview.ts"), "utf8");
  expect(source).not.toMatch(/\bimport\b|\brequire\s*\(|\bfrom\s*["'`]/);
});
