// The interview of a case: the questions of each topic as data, which of them are asked for the answers given
// so far, and the parts of a case a set of answers turns into. A question is answered with a button, and "not
// sure" is one of the buttons of every question; the one thing typed is an amount, in digits. So the interview
// holds no free text, and what it writes into a case is made here from fixed English sentences.
// This file imports nothing: no database, no login, no model. The same questions can later be asked on a page
// that has none of them (test: src/lib/interview.test.ts). Storing an answer is src/lib/case-interview.ts.

// The answer every question has.
export const NOT_SURE = "NOT_SURE";

// The topics whose questions are written.
export type Asked = "PARTNERS" | "KEY_PERSON" | "SURPLUS";
// A question is known by its id within its topic: "owners" is asked in all, with the answers of each.
export type QuestionId = "owners" | "split" | "who" | "dependence" | "debt" | "agreement" | "insurance" | "amount" | "purpose" | "after" | "value" | "where" | "surplus" | "needs" | "invested" | "rate" | "horizon";
// The answers given so far, each as it was given: the value of a button, or the digits of an amount.
export type Answers = Partial<Record<QuestionId, string>>;
// The pictures the answers carry, by the names the screen has them under (src/app/icons.tsx).
type Icon = "person" | "users" | "users3" | "plus" | "question" | "equal" | "unequal" | "doc" | "docOld" | "close" | "building" | "shield" | "tag" | "clock" | "coins" | "pencil" | "bank" | "safe" | "house" | "check" | "arrow";
// What an answer adds to the drawing of the case (src/lib/drawing.ts). `key`: who the business depends on.
// `rests`: what rests on that person. `where`: which company holds the money the business does not need.
// `money`: how much of it there is.
type Drawn = "owners" | "shares" | "agreement" | "policies" | "price" | "key" | "rests" | "where" | "money";
export type Question = {
  id: QuestionId;
  // The buttons, in the order they stand. "Not sure" is the last.
  answers: { value: string; icon: Icon }[];
  // Any whole amount of dollars is an answer too, typed as digits.
  digits?: true;
  // The question is asked only when this holds of the answers given so far.
  when?: (given: Answers) => boolean;
  // Left out for a question whose answer is a fact the drawing has no place for.
  draws?: Drawn;
};

// Somebody holds a policy: the client said who.
const insured = (given: Answers) => given.insurance !== undefined && given.insurance !== "NONE" && given.insurance !== NOT_SURE;
// The client said the company has two owners or more.
const several = (given: Answers) => given.owners === "2" || given.owners === "3" || given.owners === "MORE";

// The money may sit in the company that runs the business: the client said so, or has not said it sits in
// a holding company.
const mayRunTheBusiness = (given: Answers) => given.where !== "HOLDING";

const UNSURE = { value: NOT_SURE, icon: "question" } as const;
const OWNERS_FROM_ONE: Question = { id: "owners", draws: "owners", answers: [{ value: "1", icon: "person" }, { value: "2", icon: "users" }, { value: "3", icon: "users3" }, { value: "MORE", icon: "plus" }, UNSURE] };
const SPLIT: Question = { id: "split", draws: "shares", answers: [{ value: "EQUAL", icon: "equal" }, { value: "UNEQUAL", icon: "unequal" }, UNSURE] };
const AGREEMENT: Question = { id: "agreement", draws: "agreement", answers: [{ value: "RECENT", icon: "doc" }, { value: "OLDER", icon: "docOld" }, { value: "NONE", icon: "close" }, UNSURE] };
const AMOUNT: Question = { id: "amount", draws: "policies", digits: true, when: insured, answers: [{ value: "500000", icon: "shield" }, { value: "1000000", icon: "shield" }, { value: "2000000", icon: "shield" }, UNSURE] };

export const QUESTIONS: Record<Asked, Question[]> = {
  // Business partners: two owners or more, and what happens to the shares when one of them dies.
  PARTNERS: [
    { id: "owners", draws: "owners", answers: [{ value: "2", icon: "users" }, { value: "3", icon: "users3" }, { value: "MORE", icon: "plus" }, UNSURE] },
    SPLIT,
    AGREEMENT,
    { id: "insurance", draws: "policies", answers: [{ value: "COMPANY", icon: "building" }, { value: "OWNERS", icon: "users" }, { value: "NONE", icon: "close" }, UNSURE] },
    AMOUNT,
    { id: "value", draws: "price", answers: [{ value: "RECENT", icon: "tag" }, { value: "EARLIER", icon: "clock" }, { value: "NEVER", icon: "close" }, UNSURE] },
  ],
  // A key person: an owner the business depends on, alone or among several, and what the business would be
  // left with if that owner died. The questions come from the critical facts of the two templates of the
  // topic: who owns the company, what it depends on that owner for, what it owes, the insurance on that
  // owner and what its money is for, what is to happen to the business of an owner alone and, among several
  // owners, the agreement between them.
  // ponytail: the loss to the business and its reserves are not asked: a button cannot give a figure. They
  // stay open questions of the review; ask for them when the interview takes more amounts than one.
  KEY_PERSON: [
    OWNERS_FROM_ONE,
    { ...SPLIT, when: several },
    { id: "who", draws: "key", when: several, answers: [{ value: "ME", icon: "person" }, { value: "PARTNER", icon: "users" }, { value: "EACH", icon: "users3" }, UNSURE] },
    { id: "dependence", draws: "rests", answers: [{ value: "SALES", icon: "tag" }, { value: "SKILL", icon: "doc" }, { value: "RUNNING", icon: "clock" }, { value: "CREDIT", icon: "coins" }, UNSURE] },
    { id: "debt", draws: "rests", answers: [{ value: "GUARANTEED", icon: "pencil" }, { value: "OWED", icon: "coins" }, { value: "NONE", icon: "close" }, UNSURE] },
    { id: "insurance", draws: "policies", answers: [{ value: "COMPANY", icon: "building" }, { value: "PERSON", icon: "person" }, { value: "NONE", icon: "close" }, UNSURE] },
    AMOUNT,
    { id: "purpose", when: (given) => several(given) && insured(given), answers: [{ value: "LOSS", icon: "building" }, { value: "SHARES", icon: "equal" }, { value: "BOTH", icon: "plus" }, UNSURE] },
    { id: "after", when: (given) => !several(given), answers: [{ value: "CARRIED_ON", icon: "users" }, { value: "SOLD", icon: "tag" }, { value: "CLOSED", icon: "close" }, UNSURE] },
    { ...AGREEMENT, when: several },
  ],
  // Money left in the company: cash or investments the business does not need. The questions come from the
  // critical facts of the four templates of the topic: who owns the company, which company holds the money
  // and how much, whether the business will need it and what it owes, whether the money earns investment
  // income and the business claims the small business deduction, how long the money can stay and what it is
  // for in the end. A holding company runs no business, so it is not asked what a business needs or owes.
  // The small business deduction is asked about either way: it is the business that claims it, wherever
  // the money sits. Money in a bank account earns nothing to set against the business limit, so then it is
  // not asked.
  // ponytail: nothing is asked that only the accountant can give: the investment income as a figure, the
  // last day of the taxation year, the corporations associated with this one, the balances of its tax
  // accounts and the dividends it plans. They stay open questions of the review, and the template about the
  // refundable tax accounts is raised only by a case that holds them. Ask for the income and the year end
  // when the interview takes a date: the calculator of the business limit then runs on what a client said.
  SURPLUS: [
    OWNERS_FROM_ONE,
    { ...SPLIT, when: several },
    { id: "where", draws: "where", answers: [{ value: "OPERATING", icon: "building" }, { value: "HOLDING", icon: "bank" }, UNSURE] },
    { id: "surplus", draws: "money", digits: true, answers: [{ value: "250000", icon: "coins" }, { value: "500000", icon: "coins" }, { value: "1000000", icon: "coins" }, UNSURE] },
    { id: "needs", when: mayRunTheBusiness, answers: [{ value: "SPARE", icon: "check" }, { value: "ONE_YEAR", icon: "clock" }, { value: "NEEDED", icon: "building" }, UNSURE] },
    { id: "debt", when: mayRunTheBusiness, answers: [{ value: "OWED", icon: "coins" }, { value: "NONE", icon: "close" }, UNSURE] },
    { id: "invested", answers: [{ value: "INVESTED", icon: "tag" }, { value: "CASH", icon: "safe" }, UNSURE] },
    { id: "rate", when: (given) => given.invested !== "CASH", answers: [{ value: "YES", icon: "check" }, { value: "NO", icon: "close" }, UNSURE] },
    { id: "horizon", answers: [{ value: "SOON", icon: "clock" }, { value: "LATER", icon: "arrow" }, { value: "NEVER", icon: "safe" }, UNSURE] },
    { id: "purpose", answers: [{ value: "RETIREMENT", icon: "person" }, { value: "FAMILY", icon: "house" }, { value: "SALE", icon: "tag" }, { value: "CUSHION", icon: "shield" }, UNSURE] },
  ],
};

// The questions of a topic that are asked, given the answers so far, in their order.
export const asked = (topic: Asked, given: Answers): Question[] => QUESTIONS[topic].filter((q) => !q.when || q.when(given));
// The first question that is asked and has no answer; null when the interview is over.
export const next = (topic: Asked, given: Answers): QuestionId | null => asked(topic, given).find((q) => given[q.id] === undefined)?.id ?? null;
// Where a screen of the interview stands. `question`: the one on the screen, which is the one asked for by its
// id when it is asked, and otherwise the first with no answer; null when every question has its answer and the
// interview is over. `n`: its number among those asked. `left`: how many come after it. `back`: the question
// before it. `forward`: where an answered question leads on without answering again, the end included.
export type Place = { question: Question | null; n: number; left: number; back: QuestionId | null; forward: QuestionId | "END" | null };
export function place(topic: Asked, given: Answers, at?: string): Place {
  const all = asked(topic, given);
  const i = all.findIndex((q) => q.id === (all.some((one) => one.id === at) ? at : next(topic, given)));
  if (i < 0) return { question: null, n: all.length, left: 0, back: all.at(-1)!.id, forward: null };
  return { question: all[i], n: i + 1, left: all.length - i - 1, back: all[i - 1]?.id ?? null, forward: given[all[i].id] === undefined ? null : all[i + 1]?.id ?? "END" };
}
// An amount typed: whole dollars in digits, as many as a face amount holds.
const DIGITS = /^[1-9]\d{0,11}$/;
export const isAnswer = (q: Question, value: string): boolean => q.answers.some((a) => a.value === value) || (q.digits === true && DIGITS.test(value));
// An answer that is an amount typed, as it was typed; null for a button and for no answer.
const digits = (answer?: string) => (answer !== undefined && DIGITS.test(answer) ? answer : null);

// The sentences the interview writes as facts of a case, by topic and by the question whose answer writes
// them. A fact that is known is what the client said; one that is not known is a question still open. The
// people of a case are named as the case labels them: the first owner is Shareholder A, the client; the
// company that runs the business is OpCo, and a holding company HoldCo. A sentence that states the amount
// typed has `{amount}` where it stands.
// An answer that leaves its question open writes the open question, and a review reads an open question as
// nothing: an Unknown fact tells the reading model only what is not known. So where such an answer would
// leave the case saying nothing a template's condition asks for, a second sentence stands beside it (`HELD`,
// `TAKEN`): what the case takes to be so until it is told, which follows from the topic the client picked.
// It is no word of the client's: `taken` marks it, and the case holds it as an assumption. Without it the
// review of a client who is sure of nothing raises no template and finds nothing.
type Sentence = { known: boolean; text: string; taken?: true };
const TYPED = "{amount}";
const SPLIT_SAID = {
  EQUAL: { known: true, text: "The owners hold equal shares of the company." },
  UNEQUAL: { known: false, text: "What percent of the shares each owner holds. The client said the shares are not split equally." },
  UNSURE: { known: false, text: "How the shares of the company are split between the owners." },
};
const AGREEMENT_SAID = {
  RECENT: { known: true, text: "The agreement between the owners on what happens to the shares when an owner dies was signed or last updated in the last two years." },
  OLDER: { known: true, text: "The agreement between the owners on what happens to the shares when an owner dies was signed or last updated more than two years ago." },
};
const MORE_OWNERS = { known: false, text: "How many owners the company has. The client said more than three; the case lists four." };
const SAID = {
  PARTNERS: {
    owners: {
      MORE: MORE_OWNERS,
      UNSURE: { known: false, text: "How many owners the company has. The case lists two until that is known." },
    },
    split: {
      ...SPLIT_SAID,
      // Written beside the others whenever no figure is: a case that shows no holding meets the condition of
      // no template about the shares. It follows the words of the templates' conditions, which speak of
      // shareholders who hold their shares personally.
      HELD: { known: false, taken: true, text: "Each owner holds shares of the company; no percentage is on record. The case takes the owners to hold their shares personally until that is known." },
    },
    agreement: AGREEMENT_SAID,
    insurance: {
      OWNERS: { known: true, text: "The owners hold the life insurance on the owners themselves, not the company. Who holds which policy has not been asked." },
      NONE: { known: true, text: "There is no life insurance on the owners to pay for the shares." },
      UNSURE: { known: false, text: "Whether there is life insurance on the owners to pay for the shares." },
    },
    amount: {
      UNSURE: { known: false, text: "The amount each owner is insured for." },
    },
    value: {
      RECENT: { known: true, text: "The shares of the company were last valued in the last two years." },
      EARLIER: { known: true, text: "The shares of the company were last valued more than two years ago." },
      NEVER: { known: true, text: "The shares of the company have never been valued." },
      UNSURE: { known: false, text: "When the shares of the company were last valued." },
    },
  },
  // The words follow the conditions of the two templates of the topic, which ask that the case say what the
  // business depends on that owner for.
  KEY_PERSON: {
    owners: {
      "1": { known: true, text: "Shareholder A owns the company alone and is the key person of the business." },
      MORE: MORE_OWNERS,
      UNSURE: { known: false, text: "How many owners the company has. The case lists one, Shareholder A, as the key person of the business until that is known." },
      // Written beside it: what the case is about, whatever the number of owners.
      TAKEN: { known: false, taken: true, text: "The case is about a key person, the topic the client picked. It takes Shareholder A to own the company alone, and to be the person the business depends on, until the number of owners is known." },
    },
    split: SPLIT_SAID,
    who: {
      ME: { known: true, text: "The business depends most on Shareholder A, who is its key person." },
      PARTNER: { known: true, text: "The business depends most on Shareholder B, who is its key person." },
      EACH: { known: true, text: "The business depends on each of its owners: each of them is a key person." },
      UNSURE: { known: false, text: "Which of the owners the business depends on most. The case takes Shareholder A as the key person until that is known." },
      // Written beside it: that the business depends on its owners is the topic the client picked.
      TAKEN: { known: false, taken: true, text: "The case is about a key person among the owners, the topic the client picked: the business depends on one of them, or on each. On which of them most, the client is not sure." },
    },
    dependence: {
      SALES: { known: true, text: "The key person brings in most of the sales and the clients of the business." },
      SKILL: { known: true, text: "The key person holds the licence or the skill the work of the business needs." },
      RUNNING: { known: true, text: "The key person runs the business from day to day." },
      CREDIT: { known: true, text: "The key person is the person the lenders of the business rely on." },
      UNSURE: { known: false, text: "What the business depends on its key person for most: sales and clients, a licence or a skill, the daily running of the business, or credit." },
    },
    debt: {
      GUARANTEED: { known: true, text: "The company owes money to a lender, and the key person has guaranteed the debt personally. How much it owes and what the lender requires has not been asked." },
      OWED: { known: true, text: "The company owes money to a lender. The client said nobody has guaranteed the debt personally. How much it owes and what the lender requires has not been asked." },
      NONE: { known: true, text: "The company owes nothing to a bank or another lender." },
      UNSURE: { known: false, text: "Whether the company owes money to a lender, and whether anyone has guaranteed the debt personally." },
    },
    agreement: AGREEMENT_SAID,
    insurance: {
      NONE: { known: true, text: "There is no life insurance on the key person." },
      UNSURE: { known: false, text: "Whether there is life insurance on the key person." },
    },
    amount: {
      UNSURE: { known: false, text: "The amount the key person is insured for." },
    },
    purpose: {
      LOSS: { known: true, text: "The insurance money on the key person is meant for the loss to the business." },
      SHARES: { known: true, text: "The insurance money on the key person is meant for the purchase of the key person’s shares." },
      // Both jobs leave the question open: how much of the money is for which.
      BOTH: { known: false, text: "How the insurance money on the key person is split between the loss to the business and the purchase of the key person’s shares. The client said it is meant for both." },
      UNSURE: { known: false, text: "What the insurance money on the key person is meant for: the loss to the business, the purchase of the key person’s shares, or both." },
    },
    after: {
      CARRIED_ON: { known: true, text: "If the owner dies, the business is to be carried on by family or staff." },
      SOLD: { known: true, text: "If the owner dies, the business is to be sold." },
      CLOSED: { known: true, text: "If the owner dies, the business is to be wound up." },
      UNSURE: { known: false, text: "What is to happen to the business if the owner dies: carried on by family or staff, sold, or wound up." },
    },
  },
  // The words follow the conditions of the four templates of the topic: a corporation that carries on a
  // business and holds more cash than the business needs, for more than one year; a holding company that
  // holds cash or investments no business needs; a corporation that claims the small business deduction
  // and earns investment income.
  SURPLUS: {
    owners: {
      "1": { known: true, text: "Shareholder A owns the company alone." },
      MORE: MORE_OWNERS,
      UNSURE: { known: false, text: "How many owners the company has. The case lists one, Shareholder A, until that is known." },
    },
    split: SPLIT_SAID,
    where: {
      OPERATING: { known: true, text: "The money is held by OpCo, the corporation that carries on the business. The question is what to do with the cash it holds beyond what the business needs." },
      HOLDING: { known: true, text: "The money is held by HoldCo, a holding company that carries on no business of its own. The question is what to do with the cash or investments it holds, which no business needs. What has moved between HoldCo and the operating company so far has not been asked." },
      UNSURE: { known: false, text: "Which corporation holds the money the business does not need: the one that carries on the business, or a holding company." },
      // Written beside it: that there is such money is the topic the client picked.
      TAKEN: { known: false, taken: true, text: "The case is about money left in the company, the topic the client picked: a corporation of the client holds money the business may not need, and the question is what to do with it. The case takes that corporation to be OpCo, the one that carries on the business, until it is known which corporation holds the money." },
    },
    surplus: {
      [TYPED]: { known: true, text: `The money that the business does not need comes to about ${TYPED}.` },
      UNSURE: { known: false, text: "How much money is held that the business does not need." },
    },
    needs: {
      SPARE: { known: true, text: "The corporation has held more cash than the business needs for more than one year, and the business has no use planned for it in the next few years." },
      ONE_YEAR: { known: true, text: "The extra cash comes from one unusual year. Whether the business will need it in the next few years is not settled." },
      NEEDED: { known: true, text: "The business has a use for the money within a few years: equipment, a purchase, a loan coming due or a slow season to get through." },
      UNSURE: { known: false, text: "What the business will need cash for in the next few years, and for how many years it has held more than it needs." },
    },
    debt: {
      OWED: { known: true, text: "The corporation owes money to a lender. How much, at what rate and what the loan agreement requires has not been asked." },
      NONE: { known: true, text: "The corporation has no debt: it owes nothing to anyone, pays no interest and has no loan agreement." },
      UNSURE: { known: false, text: "Whether the corporation owes money to a lender, and what its loan agreements require." },
    },
    invested: {
      INVESTED: { known: true, text: "The money is invested: the corporation earns investment income on it. How much that income was in its last taxation year, and what it does to the business limit, is to be worked out with its accountant." },
      CASH: { known: true, text: "The money is not invested: it sits in a bank account and earns little or nothing." },
      UNSURE: { known: false, text: "Whether the money is invested, and what investment income the corporation earns." },
    },
    rate: {
      YES: { known: true, text: "The corporation that carries on the business claims the small business deduction." },
      NO: { known: true, text: "The corporation that carries on the business does not claim the small business deduction." },
      UNSURE: { known: false, text: "Whether the corporation that carries on the business claims the small business deduction." },
    },
    horizon: {
      SOON: { known: true, text: "The owner may want the money back within a few years." },
      LATER: { known: true, text: "The money can stay put for more than five years: the owner does not expect to want it back sooner." },
      NEVER: { known: true, text: "The owner does not expect to want the money back: it can stay put for good." },
      UNSURE: { known: false, text: "How long the money can stay put: when it may be wanted back, and for what." },
    },
    purpose: {
      RETIREMENT: { known: true, text: "The owner wants the money to give income in retirement." },
      FAMILY: { known: true, text: "The owner wants the money to go to the family in the end, as an estate." },
      SALE: { known: true, text: "The owner expects to sell the business, and looks at the money with that sale in mind. When the sale is expected has not been asked." },
      CUSHION: { known: true, text: "The owner wants the money kept as a cushion for the business." },
      UNSURE: { known: false, text: "What the owner wants the money to do in the end: income in retirement, an estate for the family, a sale of the business, or a cushion for the business." },
    },
  },
} as const;
// Every sentence the answers to one question can write, an amount as `{amount}`.
export const sentences = (topic: Asked, question: QuestionId): string[] => Object.values<Sentence>((SAID[topic] as Partial<Record<QuestionId, Record<string, Sentence>>>)[question] ?? {}).map((s) => s.text);
// An amount as a fact states it: whole dollars, written out in full.
const dollars = (amount: number) => `$${amount.toLocaleString("en-CA")}`;
// A fact of the interview is found again by its words: these are a sentence of that question, whatever
// amount it states.
export const isSentence = (topic: Asked, question: QuestionId, text: string): boolean => sentences(topic, question).includes(text.replace(/\$\d{1,3}(,\d{3})*/, TYPED));

// What a case is to hold for a set of answers, slice by slice. A slice whose question has no answer is null:
// the case keeps what it has there.
export type Parts = {
  // How many owners the case lists, each a shareholder of the one operating company.
  owners: number | null;
  // The percent of the common shares each owner holds, in the order of the owners. Empty: no figure is given.
  shares: number[] | null;
  // The agreement between the owners: in place, none, or not known whether there is one.
  agreement: { inPlace: "YES" | "NO" | "UNKNOWN" } | null;
  // The policy on the life of each owner, in the order of the owners; null for an owner nobody insures.
  // `owner`: the company owns it, or the owner whose life it is on; null when nobody is written down as its
  // owner. `amount`: whole dollars. Empty: no policy.
  policies: ({ owner: "COMPANY" | "INSURED" | null; amount: number | null } | null)[] | null;
  // Whether the case lists a holding company: the money sits in one, or it does not.
  holdingCompany: boolean | null;
  // What the structure has no place for, as facts.
  facts: ({ question: QuestionId } & Sentence)[];
};

// How many owners a case lists for each answer. Business partners are two or more, so a client who is not
// sure has two; a client who is not sure in a case of another topic has one, the client. One who says "more"
// has four, the fewest that is more than three. Either way the number itself stays an open question.
const FROM_ONE = { "1": 1, "2": 2, "3": 3, MORE: 4, [NOT_SURE]: 1 };
const LISTED: Record<Asked, Record<string, number>> = { PARTNERS: { "2": 2, "3": 3, MORE: 4, [NOT_SURE]: 2 }, KEY_PERSON: FROM_ONE, SURPLUS: FROM_ONE };
// Equal shares of a number of owners that is sure. A third is written to two decimals, as a holding is stored:
// the first owner carries the odd hundredth, so that the three make exactly 100.
const EQUAL: Record<string, number[]> = { "2": [50, 50], "3": [33.34, 33.33, 33.33] };
const IN_PLACE: Record<string, "YES" | "NO" | "UNKNOWN"> = { RECENT: "YES", OLDER: "YES", NONE: "NO", [NOT_SURE]: "UNKNOWN" };
// Who the business depends on, as places among the owners: the client, the first partner, or each of them.
// Until somebody says, and while nobody is sure, the case takes the client.
const keyPerson = (a: Answers): number[] | "EACH" => (a.who === "PARTNER" ? [1] : a.who === "EACH" ? "EACH" : [0]);

export function caseParts(topic: Asked, given: Answers): Parts {
  // Only what is still asked counts: an amount given before the client said there is no insurance says nothing.
  const a: Answers = Object.fromEntries(asked(topic, given).map((q) => [q.id, given[q.id]]));
  const owners = a.owners === undefined ? null : LISTED[topic][a.owners];
  const facts: Parts["facts"] = [];
  const table: Partial<Record<QuestionId, Record<string, Sentence>>> = SAID[topic];
  // The sentence of an answer that has one; "not sure" writes the open question, where the question has one.
  const say = (question: QuestionId, ...answers: string[]) => {
    const which = answers.includes(a[question] ?? "") ? a[question]! : a[question] === NOT_SURE ? "UNSURE" : "";
    if (table[question]?.[which]) facts.push({ question, ...table[question][which] });
  };

  // The sentence that stands beside the open question of an answer.
  const also = (question: QuestionId, key: string, when: boolean) => {
    if (when && table[question]?.[key]) facts.push({ question, ...table[question][key] });
  };

  say("owners", "1", "MORE");
  also("owners", "TAKEN", a.owners === NOT_SURE);
  // One owner holds all of it. Among several, a figure is written only for a number that is sure.
  const equal = a.owners === "1" ? [100] : a.split === "EQUAL" ? EQUAL[a.owners ?? ""] : undefined;
  if (!(a.split === "EQUAL" && equal)) say("split", "EQUAL", "UNEQUAL");
  // Business partners whose shares get no figure are still said to hold the company.
  also("split", "HELD", a.split !== undefined && !equal);
  say("who", "ME", "PARTNER", "EACH");
  also("who", "TAKEN", a.who === NOT_SURE);
  say("dependence", "SALES", "SKILL", "RUNNING", "CREDIT");
  say("where", "OPERATING", "HOLDING");
  also("where", "TAKEN", a.where === NOT_SURE);
  // The one sentence that states what was typed.
  const spare = digits(a.surplus);
  if (spare !== null && table.surplus?.[TYPED]) facts.push({ question: "surplus", known: true, text: table.surplus[TYPED].text.replace(TYPED, () => dollars(Number(spare))) });
  else say("surplus");
  say("needs", "SPARE", "ONE_YEAR", "NEEDED");
  say("debt", "GUARANTEED", "OWED", "NONE");
  say("invested", "INVESTED", "CASH");
  say("rate", "YES", "NO");
  say("horizon", "SOON", "LATER", "NEVER");
  say("agreement", "RECENT", "OLDER");
  say("insurance", "OWNERS", "NONE");
  say("amount");
  say("purpose", "LOSS", "SHARES", "BOTH", "RETIREMENT", "FAMILY", "SALE", "CUSHION");
  say("after", "CARRIED_ON", "SOLD", "CLOSED");
  say("value", "RECENT", "EARLIER", "NEVER");

  // Business partners are each insured; in a case about a key person the policy is on that person.
  const key = topic === "KEY_PERSON" ? keyPerson(a) : "EACH";
  const insuredFor = digits(a.amount);
  const policy = { owner: a.insurance === "COMPANY" ? "COMPANY" as const : a.insurance === "PERSON" ? "INSURED" as const : null, amount: insuredFor === null ? null : Number(insuredFor) };
  return {
    owners,
    // Where a company may have one owner, the number of owners says what is known of the shares until the
    // split does: an owner alone holds all of them, and no figure stands for a number that has just changed.
    shares: a.split !== undefined ? equal ?? [] : topic !== "PARTNERS" && a.owners !== undefined ? equal ?? [] : null,
    agreement: a.agreement === undefined ? null : { inPlace: IN_PLACE[a.agreement] },
    policies: a.insurance === undefined ? null : insured(a) ? Array.from({ length: owners ?? 0 }, (_, i) => (key === "EACH" || key.includes(i) ? policy : null)) : [],
    holdingCompany: a.where === undefined ? null : a.where === "HOLDING",
    facts,
  };
}

// What the drawing of a case takes from the answers. `unasked`: the things no question was answered about yet,
// among the questions that are asked now. The rest is what the client said where the structure of a case has
// no place for it: how old the agreement is when no year is on record, that the owners hold the policies
// themselves, when the shares were last valued and, in a case about a key person, who the business depends
// on as the case takes it (places among the owners, or each of them; null until the owners are known, and
// among several until the client was asked), for what, and whether that person has guaranteed its debt; in
// a case about money left in the company, which company holds it and how much there is, each null until
// somebody says and while nobody is sure.
// ponytail: an answer does not age. "In the last two years" stays recent however old the case gets; date the
// answers when cases are kept for years.
export function told(topic: Asked, given: Answers): {
  unasked: Drawn[]; agreementAge?: "RECENT" | "OLD"; ownersHoldPolicies?: true; valuation?: "RECENT" | "OLD" | "NEVER";
  key?: { who: number[] | "EACH" | null; for: "SALES" | "SKILL" | "RUNNING" | "CREDIT" | null; guarantee?: true };
  money?: { in: "OPERATING" | "HOLDING" | null; amount: string | null };
} {
  const now = asked(topic, given);
  // Only what is still asked counts, as it does for the parts of the case.
  const a: Answers = Object.fromEntries(now.map((q) => [q.id, given[q.id]]));
  const age = ({ RECENT: "RECENT", OLDER: "OLD" } as const)[a.agreement ?? ""];
  const valued = ({ RECENT: "RECENT", EARLIER: "OLD", NEVER: "NEVER" } as const)[a.value ?? ""];
  // A question whose thing an earlier answer already drew adds nothing of its own: the amount of a policy.
  const drawn = new Set(now.flatMap((q) => (a[q.id] !== undefined && q.draws ? [q.draws] : [])));
  const dependsFor = ({ SALES: "SALES", SKILL: "SKILL", RUNNING: "RUNNING", CREDIT: "CREDIT" } as const)[a.dependence ?? ""];
  return {
    unasked: [...new Set(now.flatMap((q) => (a[q.id] === undefined && q.draws && !drawn.has(q.draws) ? [q.draws] : [])))],
    ...(age && { agreementAge: age }),
    ...(a.insurance === "OWNERS" && { ownersHoldPolicies: true as const }),
    ...(valued && { valuation: valued }),
    ...(topic === "KEY_PERSON" && { key: { who: a.owners === undefined || (several(a) && a.who === undefined) ? null : keyPerson(a), for: dependsFor ?? null, ...(a.debt === "GUARANTEED" && { guarantee: true as const }) } }),
    ...(topic === "SURPLUS" && { money: { in: a.where === "OPERATING" || a.where === "HOLDING" ? a.where : null, amount: digits(a.surplus) } }),
  };
}
