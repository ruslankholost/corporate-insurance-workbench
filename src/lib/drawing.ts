// The drawing of who owns what: a pure function from the structure of a case to a model a screen can draw. The
// model says what there is to draw and in which state; where a thing stands on the sheet and what it is called
// in which language is the screen's business. This file imports nothing: no database, no login, no model. The
// same function can later draw a case on a page that has none of them (test: src/lib/drawing.test.ts).
//
// The grammar: the owners of a company (people, at most three: you, and your partner or partners), the
// company, the share each owner holds of it, the agreement between the owners, the policies on the owners,
// and the price of the shares. A case about a key person adds the person the business depends on, who is one
// of the owners or each of them, and what rests on that person; it leaves the price of the shares out. A case
// about money left in the company adds the money the business does not need and the company it sits in, the
// one that runs the business or a holding company; it leaves out the agreement, the price and, while no
// policy is on an owner, the insurance: the topic asks about none of them.
// Everybody else in the case is listed beside the drawing, so that nothing of a case is lost.
// ponytail: one company and one class of shares are drawn. A case with a holding company or several classes
// shows the operating company and its first class; draw the chain when such cases are worked on with clients.

// A thing of the drawing is in place, missing (not there, or nobody knows), or there but out of date. While a
// case is still being asked about, a thing no question was answered about yet is none of the three: not asked.
export type State = "IN_PLACE" | "MISSING" | "OUT_OF_DATE" | "NOT_ASKED";

// What a case holds, as far as the drawing reads it. A party is known by its number; its role is the one the
// case stores ("SHAREHOLDER", "OPCO", "TRUST").
export type Situation = {
  // Everybody in the case, in the order of the case.
  parties: { id: number; role: string }[];
  // Who holds what percent of which class of shares of which corporation.
  holdings: { holder: number; corporation: number; shares: number; percent: number }[];
  // `inPlace`: "YES", "NO" or "UNKNOWN". `updatedYear`: when it was signed or last updated, if known.
  agreements: { kind: string; inPlace: string; updatedYear: number | null }[];
  // `owner`: null when nobody is on record as the owner. `amount`: the face amount as a decimal, if known.
  policies: { insured: number; owner: number | null; amount: string | null }[];
  // When the shares were last valued: in the last two years, earlier, or never. Left out when nobody said.
  valuation?: "RECENT" | "OLD" | "NEVER";
  // What was said of the age of an agreement that is in place with no year on record: from the last two years,
  // or older.
  agreementAge?: "RECENT" | "OLD";
  // The client said the owners hold the policies themselves: a policy with no owner on record is one of those.
  ownersHoldPolicies?: true;
  // In a case about a key person, what the client said of that person. `who`: the shareholders it is, as
  // places among the shareholders of the case in their order, or each of them; null while nobody said. `for`:
  // what the business depends on that person for; null while nobody said. `guarantee`: that person has
  // guaranteed the debt of the company personally.
  key?: { who: number[] | "EACH" | null; for: Depends | null; guarantee?: true };
  // In a case about money left in the company, what the client said of it. `in`: the company it sits in, the
  // one that runs the business or the first holding company of the case; null while nobody said, and when
  // nobody is sure. `amount`: how much there is, in whole dollars; null while nobody said.
  money?: { in: Holds | null; amount: string | null };
  // The things no question was answered about yet, in a case that is entered by questions. Such a thing is
  // drawn as not asked only where the case holds nothing of it: what a case holds is drawn, asked or not.
  unasked?: Part[];
};
// A thing of the drawing a question can be asked about. `key`: who the business depends on. `rests`: what
// rests on that person. `where`: which company holds the money. `money`: how much of it there is.
export type Part = "owners" | "shares" | "agreement" | "policies" | "price" | "key" | "rests" | "where" | "money";
// What a business depends on its key person for: its sales and clients, a licence or a skill, the daily
// running, or credit.
type Depends = "SALES" | "SKILL" | "RUNNING" | "CREDIT";
// The company that holds the money a business does not need.
type Holds = "OPERATING" | "HOLDING";

export type Drawing = {
  // The owners, the client first. `share`: what the owner holds of the company. In place with no percent: the
  // owner holds it another way (through a holding company or a trust), so no figure stands on the line.
  // No owner and a company not asked about: the sheet is blank, before the first answer.
  owners: { name: "YOU" | "PARTNER" | "PARTNER_1" | "PARTNER_2"; share: { state: State; percent: number | null } }[];
  // Missing: the case has no corporation.
  company: State;
  // The agreement between the owners; null when there is one owner. In place: signed or updated in the last two
  // years ("RECENT"), or in place with no year on record ("UNDATED"). Missing: there is none ("NONE"), or
  // nobody is sure, or the case says nothing of one ("UNSURE"). `year` is null for an agreement whose age is
  // known only from what the client said.
  agreement: { state: State; is: "RECENT" | "UNDATED" | "OLD" | "NONE" | "UNSURE" | "NOT_ASKED"; year: number | null } | null;
  // The policies on the owners. `on`, `holder`: places in `owners`. `holder` is set when it is known which owner
  // holds the policy ("OWNER"); "OWNERS": the owners hold it, and nobody said which of them.
  policies: { on: number; heldBy: "COMPANY" | "OWNER" | "OWNERS" | "OTHER"; holder: number | null; amount: string | null }[];
  // Missing: no policy is on an owner. Null in a case about money left in the company with no policy on an
  // owner: nobody asked, and its sheet does not say that insurance is missing.
  insurance: State | null;
  // The price of the shares; null when there is one owner, and in a case about a key person, where who buys
  // the shares is another question. `valued`: null when nobody said.
  price: { state: State; valued: "RECENT" | "OLD" | "NEVER" | null } | null;
  // The person the business depends on; null in a case that is not about one. `on`: the owners it is, as
  // places in `owners`; empty while nobody said, and for an owner the sheet has no place for. `who`: missing
  // when nobody is sure who it is. `rests`: what rests on that person, which is what the business depends on
  // them for and a guarantee of its debt; missing when nobody is sure what the business depends on them for.
  key: { on: number[]; who: State; rests: { state: State; things: (Depends | "GUARANTEE")[] } } | null;
  // The money the business does not need; null in a case that is not about it. `in`: the company it sits in;
  // a holding company is then drawn beside the company that runs the business. `where`: missing when nobody
  // is sure which company holds it. `amount`: null while nobody gave one. `sum`: missing when nobody is sure
  // how much there is.
  money: { in: Holds | null; where: State; amount: string | null; sum: State } | null;
  // Everybody the grammar does not draw, in the order of the case. `n`: the number that tells two of one role
  // apart (the first child is 1, the second 2); null for the only one of its role.
  others: { role: string; n: number | null }[];
};

// How much of a drawing is in place, and how much is missing or out of date: the company, the shares, the
// agreement, the insurance, the price of the shares, the key person and the money a business does not need,
// each counted once. The shares are in place when every owner's are, the key person when it is known who it
// is and what rests on them, and the money when it is known where it sits and how much there is. A thing not
// asked about yet, and a thing the sheet does not have, counts for neither.
export function tally(d: Drawing): { inPlace: number; gaps: number } {
  // Several states counted as one thing: in place when each is, else the first that is not.
  const asOne = (states: State[]) => (states.length > 0 ? [states.find((state) => state !== "IN_PLACE") ?? "IN_PLACE"] : []);
  const things = [d.company, ...asOne(d.owners.map((o) => o.share.state)), ...(d.agreement ? [d.agreement.state] : []), ...(d.insurance ? [d.insurance] : []), ...(d.price ? [d.price.state] : []), ...asOne(d.key ? [d.key.who, d.key.rests.state] : []), ...asOne(d.money ? [d.money.where, d.money.sum] : [])];
  const inPlace = things.filter((state) => state === "IN_PLACE").length;
  return { inPlace, gaps: things.filter((state) => state === "MISSING" || state === "OUT_OF_DATE").length };
}

// As many owners as the sheet has room for.
const DRAWN = 3;
// How old an agreement may be and still count as up to date, in years.
const FRESH = 2;
const BETWEEN_OWNERS = ["SHAREHOLDERS", "BUY_SELL"];
const NAMES: Drawing["owners"][number]["name"][][] = [[], ["YOU"], ["YOU", "PARTNER"], ["YOU", "PARTNER_1", "PARTNER_2"]];
const PRICE: Record<NonNullable<Situation["valuation"]>, State> = { RECENT: "IN_PLACE", OLD: "OUT_OF_DATE", NEVER: "MISSING" };

// `year`: the year it is, by which an agreement is up to date or not.
export function drawing(s: Situation, year: number): Drawing {
  const shareholders = s.parties.filter((p) => p.role === "SHAREHOLDER");
  const owners = shareholders.slice(0, DRAWN);
  const company = s.parties.find((p) => p.role === "OPCO") ?? s.parties.find((p) => p.role === "HOLDCO" || p.role === "OTHER_CORPORATION");
  const place = (party: number | null) => owners.findIndex((o) => o.id === party);
  const unasked = (thing: Part) => s.unasked?.includes(thing) === true;
  // Before the first answer there is nobody and nothing: the whole sheet is still to be asked about.
  const blank = unasked("owners") && owners.length === 0 && !company;

  const ofCompany = s.holdings.filter((h) => h.corporation === company?.id);
  const firstClass = ofCompany.filter((h) => h.shares === Math.min(...ofCompany.map((c) => c.shares)));
  // A holding company or a trust holds the company: an owner with no shares of his own holds it through that.
  // An owner who has no place on the sheet is no such way.
  const heldAnotherWay = firstClass.some((h) => !shareholders.some((o) => o.id === h.holder));
  const share = (owner: number): Drawing["owners"][number]["share"] => {
    const own = firstClass.filter((h) => h.holder === owner);
    // Lots of one class are added in hundredths of a percent, so that 10.1 and 20.2 make 30.3.
    if (own.length > 0) return { state: "IN_PLACE", percent: own.reduce((sum, h) => sum + Math.round(h.percent * 100), 0) / 100 };
    return { state: heldAnotherWay ? "IN_PLACE" : unasked("shares") ? "NOT_ASKED" : "MISSING", percent: null };
  };

  const between = s.agreements.filter((a) => BETWEEN_OWNERS.includes(a.kind));
  const inPlace = between.filter((a) => a.inPlace === "YES");
  const years = inPlace.flatMap((a) => (a.updatedYear === null ? [] : [a.updatedYear]));
  const newest = Math.max(...years);
  const recent = years.length > 0 ? newest >= year - FRESH : s.agreementAge === "RECENT";
  const agreement: NonNullable<Drawing["agreement"]> =
    inPlace.length > 0 && (years.length > 0 || s.agreementAge) ? { state: recent ? "IN_PLACE" : "OUT_OF_DATE", is: recent ? "RECENT" : "OLD", year: years.length > 0 ? newest : null }
    : inPlace.length > 0 ? { state: "IN_PLACE", is: "UNDATED", year: null }
    : between.length === 0 && unasked("agreement") ? { state: "NOT_ASKED", is: "NOT_ASKED", year: null }
    : { state: "MISSING", is: between.some((a) => a.inPlace === "NO") ? "NONE" : "UNSURE", year: null };

  const policies = s.policies.filter((p) => place(p.insured) >= 0).map((p): Drawing["policies"][number] => {
    const holder = place(p.owner);
    const heldBy = company && p.owner === company.id ? "COMPANY" : holder >= 0 ? "OWNER" : p.owner === null && s.ownersHoldPolicies ? "OWNERS" : "OTHER";
    return { on: place(p.insured), heldBy, holder: holder >= 0 ? holder : null, amount: p.amount };
  });
  const price: NonNullable<Drawing["price"]> = s.valuation ? { state: PRICE[s.valuation], valued: s.valuation } : { state: unasked("price") ? "NOT_ASKED" : "MISSING", valued: null };
  // The key person is a shareholder; only one the sheet has a place for is marked.
  const keyOn = s.key ? (s.key.who === "EACH" ? owners : (s.key.who ?? []).flatMap((n) => owners.find((o) => o === shareholders[n]) ?? [])).map((o) => place(o.id)) : [];
  const key: Drawing["key"] = s.key ? {
    on: keyOn,
    // Among several owners nobody is the key person until the client says; before the owners are known, nobody is at all.
    who: keyOn.length > 0 ? "IN_PLACE" : unasked("key") || unasked("owners") ? "NOT_ASKED" : "MISSING",
    rests: { state: s.key.for ? "IN_PLACE" : unasked("rests") ? "NOT_ASKED" : "MISSING", things: [...(s.key.for ? [s.key.for] : []), ...(s.key.guarantee ? ["GUARANTEE" as const] : [])] },
  } : null;

  const money: Drawing["money"] = s.money ? {
    in: s.money.in, where: s.money.in ? "IN_PLACE" : unasked("where") ? "NOT_ASKED" : "MISSING",
    amount: s.money.amount, sum: s.money.amount ? "IN_PLACE" : unasked("money") ? "NOT_ASKED" : "MISSING",
  } : null;
  // The holding company the money sits in is drawn: the first of the case.
  const drawnBeside = money?.in === "HOLDING" ? s.parties.find((p) => p.role === "HOLDCO" && p.id !== company?.id) : undefined;

  const others = s.parties.filter((p) => place(p.id) < 0 && p.id !== company?.id && p !== drawnBeside);
  const ofRole = (role: string) => others.filter((o) => o.role === role);

  return {
    owners: owners.map((o, i) => ({ name: NAMES[owners.length][i], share: share(o.id) })),
    company: company ? "IN_PLACE" : blank ? "NOT_ASKED" : "MISSING",
    // A blank sheet has room only for what will be asked about, and a sheet about money for neither.
    agreement: !s.money && (owners.length > 1 || (blank && unasked("agreement"))) ? agreement : null,
    policies,
    insurance: policies.length > 0 ? "IN_PLACE" : s.money ? null : unasked("policies") ? "NOT_ASKED" : "MISSING",
    price: !s.key && !s.money && (owners.length > 1 || (blank && unasked("price"))) ? price : null,
    key,
    money,
    others: others.map((o) => ({ role: o.role, n: ofRole(o.role).length > 1 ? ofRole(o.role).indexOf(o) + 1 : null })),
  };
}
