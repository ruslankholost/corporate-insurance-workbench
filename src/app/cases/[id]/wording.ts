import type { Asked, QuestionId } from "@/lib/interview";
import type { SpecialistRole } from "@/lib/marks";
import type { Task } from "@/lib/next";
import type { Topic } from "@/lib/sources";
import type { Words, written } from "@/lib/words";

// The words of a screen of a case and how its language writes a figure: what every part of a step is drawn in.
export type Wording = { t: Words; say: ReturnType<typeof written> };

// A kind of specialist as the plain layer names it where no template says it in its own words.
export const SPECIALIST: Record<SpecialistRole, keyof Words> = { CPA: "specCpa", TAX_LAWYER: "specTaxLawyer", CORPORATE_LAWYER: "specLawyer", MGA_SPECIALIST: "specInsurance", CARRIER: "specCarrier" };

// A figure of the case as a screen writes it: every amount it may be, or a question mark when the case has
// none.
export const figure = (amounts: string[], { t, say }: Wording) => (amounts.length === 0 ? "?" : amounts.map(say.money).join(` ${t.orAmount} `));

// A thing the advisor does next, in the words of the plain layer.
export const TASK: Record<Task, keyof Words> = { PAGE: "taskPage", ILLUSTRATION: "taskIllustration", REVIEWS: "taskReviews", RECOMMEND: "taskRecommend" };

// The topic of a comparison as a tile of a new case calls it.
export const TOPIC: Partial<Record<Topic, keyof Words>> = { "buy-sell": "topicPartners", "key-person": "topicKeyPerson", "corporate-surplus": "topicSurplus", "estate-liquidity": "topicEstate" };

// A question as the plain layer asks it: its words, why it is asked, and the words of its answers. "Not sure"
// has one wording for every question, and an amount is written as money. A question two topics share is
// asked in the same words; why it is asked is each topic's own.
type Asks = { question: keyof Words; why: keyof Words; answers: Record<string, keyof Words> };
const OWNERS = { "1": "aOwners1", "2": "aOwners2", "3": "aOwners3", MORE: "aOwnersMore" } as const;
const SPLIT: Asks = { question: "qSplit", why: "wSplit", answers: { EQUAL: "aSplitEqual", UNEQUAL: "aSplitUnequal" } };
const AGREED = { RECENT: "aAgreementRecent", OLDER: "aAgreementOlder", NONE: "no" } as const;
const YES_NO = { YES: "yes", NO: "no" } as const;
export const ASKS: Record<Asked, Partial<Record<QuestionId, Asks>>> = {
  PARTNERS: {
    owners: { question: "qOwners", why: "wOwners", answers: OWNERS },
    split: SPLIT,
    agreement: { question: "qAgreement", why: "wAgreement", answers: AGREED },
    insurance: { question: "qInsurance", why: "wInsurance", answers: { COMPANY: "aInsuranceCompany", OWNERS: "aInsuranceOwners", NONE: "no" } },
    amount: { question: "qAmount", why: "wAmount", answers: {} },
    value: { question: "qValue", why: "wValue", answers: { RECENT: "aValueRecent", EARLIER: "aValueEarlier", NEVER: "aValueNever" } },
  },
  KEY_PERSON: {
    owners: { question: "qOwners", why: "wOwnersKey", answers: OWNERS },
    split: SPLIT,
    who: { question: "qWho", why: "wWho", answers: { ME: "aWhoMe", PARTNER: "aWhoPartner", EACH: "aWhoEach" } },
    dependence: { question: "qDependence", why: "wDependence", answers: { SALES: "aDependSales", SKILL: "aDependSkill", RUNNING: "aDependRunning", CREDIT: "aDependCredit" } },
    debt: { question: "qDebt", why: "wDebt", answers: { GUARANTEED: "aDebtGuaranteed", OWED: "aDebtOwed", NONE: "no" } },
    insurance: { question: "qInsuranceKey", why: "wInsuranceKey", answers: { COMPANY: "aInsuranceCompanyOne", PERSON: "aInsurancePerson", NONE: "no" } },
    amount: { question: "qAmountKey", why: "wAmountKey", answers: {} },
    purpose: { question: "qPurpose", why: "wPurpose", answers: { LOSS: "aPurposeLoss", SHARES: "aPurposeShares", BOTH: "aPurposeBoth" } },
    after: { question: "qAfter", why: "wAfter", answers: { CARRIED_ON: "aAfterCarried", SOLD: "aAfterSold", CLOSED: "aAfterClosed" } },
    agreement: { question: "qAgreement", why: "wAgreementKey", answers: AGREED },
  },
  SURPLUS: {
    owners: { question: "qOwners", why: "wOwnersSurplus", answers: OWNERS },
    split: { ...SPLIT, why: "wSplitSurplus" },
    where: { question: "qWhere", why: "wWhere", answers: { OPERATING: "aWhereOperating", HOLDING: "aWhereHolding" } },
    surplus: { question: "qSurplus", why: "wSurplus", answers: {} },
    needs: { question: "qNeeds", why: "wNeeds", answers: { SPARE: "aNeedsSpare", ONE_YEAR: "aNeedsOneYear", NEEDED: "aNeedsNeeded" } },
    debt: { question: "qDebtSurplus", why: "wDebtSurplus", answers: { OWED: "yes", NONE: "no" } },
    invested: { question: "qInvested", why: "wInvested", answers: { INVESTED: "aInvested", CASH: "aInvestedCash" } },
    rate: { question: "qRate", why: "wRate", answers: YES_NO },
    horizon: { question: "qHorizon", why: "wHorizon", answers: { SOON: "aHorizonSoon", LATER: "aHorizonLater", NEVER: "aHorizonNever" } },
    purpose: { question: "qPurposeSurplus", why: "wPurposeSurplus", answers: { RETIREMENT: "aPurposeRetirement", FAMILY: "aPurposeFamily", SALE: "aPurposeSale", CUSHION: "aPurposeCushion" } },
  },
};
