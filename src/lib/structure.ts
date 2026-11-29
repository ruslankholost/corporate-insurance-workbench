// Structure module: the shape of the business in a case. Who holds which shares of which corporation, class by
// class; the trusts and who they are for; the life insurance policies, with owner, payor, life insured and
// beneficiary kept apart; the loans; the agreements. Every part refers to the parties of its case by their
// labels (src/lib/cases.ts), so nothing here holds a name. The free text of a part (the name of a share class,
// a note, what an agreement says about funding a buy-out) passes the same check for identifying data as the
// rest of a case, and every change writes its line in the history of the case in the same statement.
// Nothing here works out the values of a policy: a cash value or an adjusted cost basis is stored only as the
// carrier's own figure, with the date of the carrier's statement it was copied from.
import { CORPORATIONS, PEOPLE, TRUSTS, change, isId, noCase, partiesOf, policyLabel, refuseIdentifying, stillReferredTo, type Party, type Reader } from "./cases.ts";
import { isDay, outside, torontoDay } from "./checks.ts";
import type { Db } from "./db.ts";

// The fixed lists, with the wording the screens use. The checks in supabase/migrations repeat the codes.
export const POLICY_TYPES = { TERM: "Term", TERM_100: "Term to 100", WHOLE_LIFE: "Whole life", UNIVERSAL_LIFE: "Universal life", OTHER: "Other or not known" } as const;
export const AGREEMENT_KINDS = { SHAREHOLDERS: "Shareholders’ agreement", BUY_SELL: "Buy-sell agreement", EMPLOYMENT: "Employment agreement", TRUST_DEED: "Trust deed", OTHER: "Other agreement" } as const;
export const IN_PLACE = { YES: "In place", NO: "There is none", UNKNOWN: "Not known whether there is one" } as const;

export const LONGEST_CLASS = 60;
export const LONGEST_NOTE = 500;
export const LONGEST_FUNDING = 300;
// A case holds this many policies: each has a number.
const MOST_POLICIES = 99;

// What a form or a caller sends for a part: each value as it was typed, under the name of its column.
export type Typed = Record<string, unknown>;

// The parts as they are stored. An id that ends in _id is a party of the case, a class or a policy.
type ShareClass = { id: number; corporation_id: number; name: string };
type Holding = { id: number; class_id: number; holder_id: number; percent: number };
type Beneficiary = { id: number; trust_id: number; beneficiary_id: number };
type Policy = {
  id: number; ordinal: number; type: keyof typeof POLICY_TYPES; face_amount: number | null;
  insured_id: number; owner_id: number | null; payor_id: number | null; beneficiary_id: number | null;
  cash_value: number | null; acb: number | null; statement_date: string | null; note: string | null;
};
type Loan = { id: number; lender_id: number; borrower_id: number; amount: number | null; collateral_policy_id: number | null; note: string | null };
type Agreement = { id: number; kind: keyof typeof AGREEMENT_KINDS; in_place: keyof typeof IN_PLACE; updated_year: number | null; funding: string | null; note: string | null; parties: number[] };
type Rows = { class: ShareClass; holding: Holding; beneficiary: Beneficiary; policy: Policy; loan: Loan; agreement: Agreement };
export type Kind = keyof Rows;

// A case as a part sees it: everyone in it by id, and every part it already has.
type Loaded = { who: Map<number, Party> } & { [K in Kind]: Rows[K][] };

// What the module knows about one kind of part.
type Spec<R> = {
  // What the app calls one of these.
  name: string;
  table: string;
  // The columns as they are read from the table t, with numbers as numbers and a day as 2026-06-30.
  read: string;
  // The columns that hold free text: checked for identifying data when their words are new.
  texts: (keyof R & string)[];
  // What was typed, as the part to store, or the reason it cannot be stored. `was` is the part being changed.
  of(typed: Typed, s: Loaded, was?: R): Omit<R, "id">;
  // The part in words: what it is first, then each further thing known about it.
  words(part: Omit<R, "id">, s: Loaded): string[];
};

const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
const maybe = <T>(v: unknown, read: (v: unknown) => T): T | null => (blank(v) ? null : read(v));
const money = (dollars: number) => `$${dollars.toLocaleString("en-CA")}`;
const labelIn = (s: Loaded, id: number | null) => (id === null ? "not known" : s.who.get(id)!.label);
const noted = (note: string | null) => (note ? [`note: “${note}”`] : []);

// A party of the case, chosen by its id; `among` narrows the choice to the roles of one kind.
function party(s: Loaded, v: unknown, what: string, among?: object, a = "someone"): number {
  const found = s.who.get(Number(v));
  if (!found || (among && !Object.hasOwn(among, found.role))) throw new Error(`${what}: choose ${a} of the case`);
  return found.id;
}

// An amount in whole dollars, typed with or without a dollar sign and commas.
function dollars(v: unknown, what: string, least = 1): number {
  const digits = String(v).replace(/[$,\s]/g, "");
  if (!/^\d{1,12}$/.test(digits) || Number(digits) < least) throw new Error(`${what} is an amount in whole dollars, such as 2,000,000`);
  return Number(digits);
}

function text(v: unknown, longest: number, what: string): string {
  const said = String(v).trim();
  if (said.length > longest) throw new Error(`${what} runs to ${longest} characters at most`);
  return said;
}
// The note a policy, a loan or an agreement may carry.
const noteOf = (v: unknown) => maybe(v, (said) => text(said, LONGEST_NOTE, "A note"));

// The share class a holding is of, in words: "Common shares of OpCo".
const classWords = (c: Omit<ShareClass, "id">, s: Loaded) => `${c.name} shares of ${labelIn(s, c.corporation_id)}`;
// Percentages are added up in hundredths, so that three thirds of 33.33, 33.33 and 33.34 make exactly 100.
const hundredths = (percent: number) => Math.round(percent * 100);

const KINDS: { [K in Kind]: Spec<Rows[K]> } = {
  class: {
    name: "share class",
    table: "case_share_classes",
    read: "t.id::int as id, t.corporation_id::int as corporation_id, t.name",
    texts: ["name"],
    of(typed, s, was) {
      const corporation_id = party(s, typed.corporation_id, "The corporation", CORPORATIONS, "a corporation");
      if (blank(typed.name)) throw new Error("A share class needs a name, such as Common");
      // "Common shares" and "Common" are one class.
      const name = text(typed.name, LONGEST_CLASS, "The name of a share class").replace(/\s+shares$/i, "");
      if (s.class.some((c) => c.id !== was?.id && c.corporation_id === corporation_id && c.name.toLowerCase() === name.toLowerCase())) throw new Error(`${labelIn(s, corporation_id)} already has ${name} shares`);
      // A class that moves to another corporation does not land with one of its own holders.
      if (s.holding.some((h) => h.class_id === was?.id && h.holder_id === corporation_id)) throw new Error(`${labelIn(s, corporation_id)} holds these shares, so they are not its own`);
      return { corporation_id, name };
    },
    words: (c, s) => [classWords(c, s)],
  },

  holding: {
    name: "holding",
    table: "case_holdings",
    read: "t.id::int as id, t.class_id::int as class_id, t.holder_id::int as holder_id, t.percent::float8 as percent",
    texts: [],
    of(typed, s, was) {
      const shares = s.class.find((c) => c.id === Number(typed.class_id));
      if (!shares) throw new Error("The share class: choose a class of the case");
      const holder_id = party(s, typed.holder_id, "The holder");
      if (holder_id === shares.corporation_id) throw new Error(`${labelIn(s, holder_id)} does not hold its own shares`);
      const percent = Number(typed.percent);
      if (blank(typed.percent) || !(percent > 0 && percent <= 100) || Math.abs(hundredths(percent) - percent * 100) > 1e-6) throw new Error("A holding is a percentage of its class: above 0, up to 100, with two decimals at most");
      const others = s.holding.filter((h) => h.class_id === shares.id && h.id !== was?.id);
      if (others.some((h) => h.holder_id === holder_id)) throw new Error(`${labelIn(s, holder_id)} already holds ${classWords(shares, s)}; change that holding`);
      const held = others.reduce((sum, h) => sum + hundredths(h.percent), 0);
      if (held + hundredths(percent) > 10_000) throw new Error(`The holdings of one class cannot pass 100 percent: ${held / 100}% of the ${classWords(shares, s)} is already held, and ${percent}% more would make ${(held + hundredths(percent)) / 100}%`);
      return { class_id: shares.id, holder_id, percent };
    },
    words: (h, s) => [`${labelIn(s, h.holder_id)} holds ${h.percent}% of the ${classWords(s.class.find((c) => c.id === h.class_id)!, s)}`],
  },

  beneficiary: {
    name: "beneficiary of a trust",
    table: "case_trust_beneficiaries",
    read: "t.id::int as id, t.trust_id::int as trust_id, t.beneficiary_id::int as beneficiary_id",
    texts: [],
    of(typed, s, was) {
      const trust_id = party(s, typed.trust_id, "The trust", TRUSTS, "a trust");
      const beneficiary_id = party(s, typed.beneficiary_id, "The beneficiary");
      if (beneficiary_id === trust_id) throw new Error("A trust is not its own beneficiary");
      if (s.beneficiary.some((b) => b.id !== was?.id && b.trust_id === trust_id && b.beneficiary_id === beneficiary_id)) throw new Error(`${labelIn(s, beneficiary_id)} is already a beneficiary of ${labelIn(s, trust_id)}`);
      return { trust_id, beneficiary_id };
    },
    words: (b, s) => [`${labelIn(s, b.beneficiary_id)} is a beneficiary of ${labelIn(s, b.trust_id)}`],
  },

  policy: {
    name: "policy",
    table: "case_policies",
    read: `t.id::int as id, t.ordinal::int as ordinal, t.type, t.face_amount::float8 as face_amount, t.insured_id::int as insured_id, t.owner_id::int as owner_id,
           t.payor_id::int as payor_id, t.beneficiary_id::int as beneficiary_id, t.cash_value::float8 as cash_value, t.acb::float8 as acb, t.statement_date::text as statement_date, t.note`,
    texts: ["note"],
    of(typed, s, was) {
      if (!Object.hasOwn(POLICY_TYPES, String(typed.type))) throw new Error(outside("type", typed.type, POLICY_TYPES));
      let ordinal = was?.ordinal ?? 1;
      if (!was) while (s.policy.some((p) => p.ordinal === ordinal)) ordinal++;
      if (ordinal > MOST_POLICIES) throw new Error(`A case holds ${MOST_POLICIES} policies at most`);
      // The carrier's figures: copied from its statement, never worked out here, and never without its date.
      const cash_value = maybe(typed.cash_value, (v) => dollars(v, "The cash value", 0));
      const acb = maybe(typed.acb, (v) => dollars(v, "The adjusted cost basis", 0));
      const statement_date = maybe(typed.statement_date, String);
      const figures = cash_value !== null || acb !== null;
      if (figures && !statement_date) throw new Error("A cash value or an adjusted cost basis is the carrier’s figure: give the date of the carrier’s statement it is copied from");
      if (statement_date && !figures) throw new Error("The date of a carrier’s statement stands with a figure copied from it: the cash value, the adjusted cost basis or both");
      if (statement_date && (!isDay(statement_date) || statement_date > torontoDay(new Date()))) throw new Error("The date of the carrier’s statement is a day that has passed, written as 2026-06-30");
      return {
        ordinal,
        type: typed.type as Policy["type"],
        face_amount: maybe(typed.face_amount, (v) => dollars(v, "The face amount")),
        insured_id: party(s, typed.insured_id, "The life insured", PEOPLE, "a person"),
        owner_id: maybe(typed.owner_id, (v) => party(s, v, "The owner")),
        payor_id: maybe(typed.payor_id, (v) => party(s, v, "The payor")),
        beneficiary_id: maybe(typed.beneficiary_id, (v) => party(s, v, "The beneficiary")),
        cash_value, acb, statement_date,
        note: noteOf(typed.note),
      };
    },
    words: (p, s) => [
      `${policyLabel(p.ordinal)}: ${POLICY_TYPES[p.type]}${p.face_amount === null ? ", face amount not known" : `, ${money(p.face_amount)}`}, on the life of ${labelIn(s, p.insured_id)}`,
      `owner ${labelIn(s, p.owner_id)}`,
      `payor ${labelIn(s, p.payor_id)}`,
      `beneficiary ${labelIn(s, p.beneficiary_id)}`,
      ...(p.statement_date ? [`carrier’s statement of ${p.statement_date}: ${[p.cash_value !== null && `cash value ${money(p.cash_value)}`, p.acb !== null && `adjusted cost basis ${money(p.acb)}`].filter(Boolean).join(", ")}`] : []),
      ...noted(p.note),
    ],
  },

  loan: {
    name: "loan",
    table: "case_loans",
    read: "t.id::int as id, t.lender_id::int as lender_id, t.borrower_id::int as borrower_id, t.amount::float8 as amount, t.collateral_policy_id::int as collateral_policy_id, t.note",
    texts: ["note"],
    of(typed, s) {
      const lender_id = party(s, typed.lender_id, "The lender");
      const borrower_id = party(s, typed.borrower_id, "The borrower");
      if (borrower_id === lender_id) throw new Error(`${labelIn(s, lender_id)} does not lend to itself`);
      const collateral_policy_id = maybe(typed.collateral_policy_id, (v) => {
        const assigned = s.policy.find((p) => p.id === Number(v));
        if (!assigned) throw new Error("The policy assigned as collateral: choose a policy of the case");
        return assigned.id;
      });
      return { lender_id, borrower_id, amount: maybe(typed.amount, (v) => dollars(v, "The amount of a loan")), collateral_policy_id, note: noteOf(typed.note) };
    },
    words: (l, s) => [
      `${labelIn(s, l.lender_id)} lent ${l.amount === null ? "an amount not known" : money(l.amount)} to ${labelIn(s, l.borrower_id)}`,
      l.collateral_policy_id === null ? "no policy is assigned as collateral" : `${policyLabel(s.policy.find((p) => p.id === l.collateral_policy_id)!.ordinal)} is assigned as collateral`,
      ...noted(l.note),
    ],
  },

  agreement: {
    name: "agreement",
    table: "case_agreements",
    read: `t.id::int as id, t.kind, t.in_place, t.updated_year::int as updated_year, t.funding, t.note,
           array(select ap.party_id::int from case_agreement_parties ap where ap.agreement_id = t.id order by ap.party_id) as parties`,
    texts: ["funding", "note"],
    of(typed, s) {
      if (!Object.hasOwn(AGREEMENT_KINDS, String(typed.kind))) throw new Error(outside("kind", typed.kind, AGREEMENT_KINDS));
      if (!Object.hasOwn(IN_PLACE, String(typed.in_place))) throw new Error(outside("in_place", typed.in_place, IN_PLACE));
      const updated_year = maybe(typed.updated_year, Number);
      if (updated_year !== null && !(Number.isInteger(updated_year) && updated_year >= 1900 && updated_year <= Number(torontoDay(new Date()).slice(0, 4)))) throw new Error("The year an agreement was last updated is a year that has come, such as 2014");
      const funding = maybe(typed.funding, (v) => text(v, LONGEST_FUNDING, "What an agreement says about funding a buy-out"));
      if (typed.in_place !== "YES" && (updated_year !== null || funding !== null)) throw new Error("Only an agreement that is in place has a year and says how a buy-out is funded: mark it as in place, or clear those two fields");
      // Several ids arrive as a list, or from a form as one text with commas.
      const typedParties = Array.isArray(typed.parties) ? typed.parties : String(typed.parties ?? "").split(",");
      const parties = [...new Set(typedParties.filter((v) => !blank(v)).map((v) => party(s, v, "The parties")))].sort((a, b) => a - b);
      return { kind: typed.kind as Agreement["kind"], in_place: typed.in_place as Agreement["in_place"], updated_year, funding, note: noteOf(typed.note), parties };
    },
    words: (a, s) => [
      // In the order the case lists its parties.
      `${AGREEMENT_KINDS[a.kind]}${a.parties.length > 0 ? ` among ${[...s.who.values()].filter((p) => a.parties.includes(p.id)).map((p) => p.label).join(", ")}` : ""}`,
      a.in_place === "YES" ? `in place, ${a.updated_year === null ? "year of the last update not known" : `last updated in ${a.updated_year}`}` : IN_PLACE[a.in_place].toLowerCase(),
      ...(a.funding ? [`on funding a buy-out it says: “${a.funding}”`] : []),
      ...noted(a.note),
    ],
  },
};

// The parts are saved and removed through one path, whatever their kind. Inside it a part is its columns by name.
type Row = { id: number } & Record<string, unknown>;
const specOf = (kind: Kind) => {
  if (!Object.hasOwn(KINDS, kind)) throw new Error(outside("kind", kind, KINDS));
  return KINDS[kind] as unknown as Spec<Row>;
};
const sentence = (spec: Spec<Row>, part: Omit<Row, "id">, s: Loaded) => spec.words(part, s).join("; ");
export const EVERY_KIND = Object.keys(KINDS) as Kind[];

async function load(db: Db, caseId: number): Promise<Loaded> {
  if (!isId(caseId)) throw noCase(caseId);
  const [found, who, parts] = await Promise.all([
    db.query(`select 1 from cases where id = $1`, [caseId]),
    partiesOf(db, caseId),
    Promise.all(EVERY_KIND.map((kind) => db.query(`select ${KINDS[kind].read} from ${KINDS[kind].table} t where t.case_id = $1 order by t.id`, [caseId]))),
  ]);
  if (found.rows.length === 0) throw noCase(caseId);
  return { who: new Map(who.map((p) => [p.id, p])), ...Object.fromEntries(EVERY_KIND.map((kind, i) => [kind, parts[i].rows])) } as Loaded;
}

// The part of that id among the parts of one kind a case has.
function partOf(s: Loaded, caseId: number, kind: Kind, id: number): Row {
  const part = (s[kind] as Row[]).find((one) => one.id === id);
  if (!part) throw new Error(`Case ${caseId} has no such ${KINDS[kind].name}`);
  return part;
}

// Saves a part of the structure of a case: a new one, or the part of that id with what it now says. New words
// in its free text are checked for identifying data first; words that stay were checked when they were saved.
// Gives the id of the part.
export async function savePart(db: Db, models: Reader, caseId: number, kind: Kind, typed: Typed, id?: number): Promise<number> {
  const spec = specOf(kind);
  const s = await load(db, caseId);
  const was = id === undefined ? undefined : partOf(s, caseId, kind, id);
  const now = spec.of(typed, s, was);
  // The parties to an agreement are rows of their own; the rest of a part is its columns.
  const { parties, ...columns } = now;
  const names = Object.keys(columns);
  const differs = (column: string) => !was || was[column] !== columns[column];
  if (was && !names.some(differs) && String(parties) === String(was.parties)) return was.id;
  const fresh = spec.texts.filter((column) => columns[column] !== null && differs(column)).map((column) => columns[column]);
  if (fresh.length > 0) await refuseIdentifying(models, fresh.join("\n"));

  // The values of the statement, numbered from $3 as the cases module numbers them.
  const values: unknown[] = [];
  const $ = (value: unknown) => `$${values.push(value) + 2}`;
  // A part is changed as it was read: the line in the history says what it was. When only the parties to an
  // agreement change, the agreement is still the row the change is made to.
  const set = names.filter(differs);
  const statement = was
    ? `update ${spec.table} set ${(set.length > 0 ? set : names.slice(0, 1)).map((column) => `${column} = ${$(columns[column])}`).join(", ")}
       where id = ${$(was.id)} and case_id = $1 and ${names.map((column) => `${column} is not distinct from ${$(was[column])}`).join(" and ")}`
    : `insert into ${spec.table} (case_id, ${names.join(", ")}) select c.id, ${names.map((column) => $(columns[column])).join(", ")} from cases c where c.id = $1`;
  // Those who left the agreement go and those who joined are added; nobody is removed and added again.
  const ids = parties === undefined ? "" : $(parties);
  const also = parties === undefined ? "" : `,
          gone as (delete from case_agreement_parties ap using changed where ap.agreement_id = changed.id and ap.party_id <> all (${ids}::bigint[]) returning 1),
          joined as (insert into case_agreement_parties (case_id, agreement_id, party_id)
                     select $1::bigint, changed.id, p from changed, unnest(${ids}::bigint[]) p
                     where not exists (select 1 from case_agreement_parties ap where ap.agreement_id = changed.id and ap.party_id = p) returning 1)`;
  const line = sentence(spec, now, s);
  const saved = await change(db, caseId, was ? `Changed in the structure: ${line}. Before: ${sentence(spec, was, s)}` : `Added to the structure: ${line}`, statement, values, also);
  if (saved === null) throw new Error(`The ${spec.name} was changed elsewhere in the meantime; open the case again`);
  return saved;
}

// Removes a part of the structure. A share class that is held and a policy that is assigned as collateral stay
// until what refers to them is removed or changed.
export async function removePart(db: Db, caseId: number, kind: Kind, id: number): Promise<void> {
  const spec = specOf(kind);
  const s = await load(db, caseId);
  const was = partOf(s, caseId, kind, id);
  const line = sentence(spec, was, s);
  await change(db, caseId, `Removed from the structure: ${line}`, `delete from ${spec.table} where id = $3 and case_id = $1`, [id]).catch((e) => {
    throw stillReferredTo(e) ? new Error(`Something in the structure still refers to this ${spec.name} (${line}); remove or change that first`) : e;
  });
}

// A part as a screen shows it: in words, with its values as a form holds them. A part that is bound has
// something that refers to it and cannot be removed yet.
export type Part = { id: number; words: string[]; typed: Record<string, string>; bound: boolean };
export type Structure = {
  // Who holds what, corporation by corporation and class by class, with how much of each class is recorded.
  ownership: { corporation: Party; classes: (Part & { name: string; held: number; holdings: (Part & { holder: string; percent: number })[] })[] }[];
  // Every trust of the case: what it holds and who it is for.
  trusts: { trust: Party; holds: string[]; beneficiaries: (Part & { label: string })[] }[];
  policies: Part[];
  loans: Part[];
  agreements: Part[];
  // The parties the structure refers to: none of them can be removed from the case yet.
  bound: number[];
};

// Every part of a structure with its kind, in one order: each share class and then its holdings, the
// beneficiaries of each trust, the policies, the loans, the agreements. An analysis numbers the parts of a case
// in this order (src/lib/analysis.ts), and two cases set side by side list theirs in it (src/lib/copies.ts).
export const partsOf = (s: Structure): [Kind, Part][] => {
  const all = (kind: Kind, parts: Part[]) => parts.map((part): [Kind, Part] => [kind, part]);
  return [
    ...s.ownership.flatMap((o) => o.classes.flatMap((shares) => [...all("class", [shares]), ...all("holding", shares.holdings)])),
    ...s.trusts.flatMap((t) => all("beneficiary", t.beneficiaries)),
    ...all("policy", s.policies), ...all("loan", s.loans), ...all("agreement", s.agreements),
  ];
};

// The columns that name a party of the case.
const PARTY_COLUMNS = ["corporation_id", "holder_id", "trust_id", "beneficiary_id", "insured_id", "owner_id", "payor_id", "lender_id", "borrower_id"];

// The structure of a case in one view.
export async function getStructure(db: Db, caseId: number): Promise<Structure> {
  const s = await load(db, caseId);
  const shown = <K extends Kind>(kind: K, part: Rows[K], bound = false): Part => ({
    id: part.id,
    words: KINDS[kind].words(part, s),
    typed: Object.fromEntries(Object.entries(part).filter(([column]) => column !== "id").map(([column, value]) => [column, value === null ? "" : String(value)])),
    bound,
  });
  const everyone = [...s.who.values()];
  return {
    ownership: everyone.filter((p) => s.class.some((c) => c.corporation_id === p.id)).map((corporation) => ({
      corporation,
      classes: s.class.filter((c) => c.corporation_id === corporation.id).map((c) => {
        const holdings = s.holding.filter((h) => h.class_id === c.id);
        return {
          ...shown("class", c, holdings.length > 0),
          name: c.name,
          held: holdings.reduce((sum, h) => sum + hundredths(h.percent), 0) / 100,
          holdings: holdings.map((h) => ({ ...shown("holding", h), holder: labelIn(s, h.holder_id), percent: h.percent })),
        };
      }),
    })),
    trusts: everyone.filter((p) => Object.hasOwn(TRUSTS, p.role)).map((trust) => ({
      trust,
      holds: [
        ...s.holding.filter((h) => h.holder_id === trust.id).map((h) => `${h.percent}% of the ${classWords(s.class.find((c) => c.id === h.class_id)!, s)}`),
        ...s.policy.filter((p) => p.owner_id === trust.id).map((p) => `${policyLabel(p.ordinal)}, as its owner`),
      ],
      beneficiaries: s.beneficiary.filter((b) => b.trust_id === trust.id).map((b) => ({ ...shown("beneficiary", b), label: labelIn(s, b.beneficiary_id) })),
    })),
    policies: s.policy.map((p) => shown("policy", p, s.loan.some((l) => l.collateral_policy_id === p.id))),
    loans: s.loan.map((l) => shown("loan", l)),
    agreements: s.agreement.map((a) => shown("agreement", a)),
    bound: [...new Set([...s.agreement.flatMap((a) => a.parties), ...EVERY_KIND.flatMap((kind) => (s[kind] as Row[]).flatMap((part) => PARTY_COLUMNS.map((column) => part[column])))].filter(isId))],
  };
}
