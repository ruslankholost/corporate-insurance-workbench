// The interview of a case, stored. A case is started from a topic and entered by answering questions
// (src/lib/interview.ts holds them, and what a set of answers turns into). Every answer is kept as it was given,
// and writes its own slice of the case through the operations the forms of Details use: the parties, the parts
// of the structure, the facts. So a case entered here is a case like any other: it is analysed, calculated and
// copied the same way.
// A slice is rewritten only when its own question gets a new answer; what the advisor wrote in Details outside
// that slice stays. The owners are the exception that cannot be helped: the shares, the agreement and the
// policies hang on them, so a change in their number is followed through all three.
// Nothing here asks a model. The interview has no free text: its title and its facts are the app's own words.
import { OWN_WORDS, PartOfTheStructure, TOPICS, addFact, addParty, change, createCase, getCase, noCase, removeFact, removeParty, type Party, type Topic } from "./cases.ts";
import { outside } from "./checks.ts";
import type { Db } from "./db.ts";
import { QUESTIONS, asked, caseParts, isAnswer, isSentence, next, type Answers, type Asked, type Parts, type QuestionId } from "./interview.ts";
import { getStructure, removePart, savePart, type Kind, type Typed } from "./structure.ts";
import { written } from "./words.ts";

// The topic of a case as the interview knows it: one whose questions are written. Null for a topic that has
// none yet, which cannot be started, and for a case that is not entered by questions.
export const askedAbout = (topic: Topic | null): Asked | null => (topic !== null && Object.hasOwn(QUESTIONS, topic) ? (topic as Asked) : null);

// Starts a case from a topic and gives its number. The title is made here from the topic and the day in
// Toronto, so nobody types it and no name can end up in it; the advisor renames the case in Details.
export async function startInterview(db: Db, topic: Topic, now = new Date()): Promise<number> {
  if (!Object.hasOwn(TOPICS, topic)) throw new Error(outside("topic", topic, TOPICS));
  if (!askedAbout(topic)) throw new Error(`The questions for “${TOPICS[topic]}” are not built yet`);
  return createCase(db, OWN_WORDS, `${TOPICS[topic]}, ${written("en").day(now)}`, { topic });
}

// The answers a case has, each as it was given. A case that is not entered by questions has none.
export async function answersOf(db: Db, caseId: number): Promise<Answers> {
  const { rows } = await db.query<{ question: QuestionId; answer: string }>(`select question, answer from case_answers where case_id = $1`, [caseId]);
  return Object.fromEntries(rows.map((r) => [r.question, r.answer]));
}

// The slices of the structure an answer can rewrite. `holdingCompany`: whether the case lists one.
type Slice = "owners" | "shares" | "agreement" | "policies" | "holdingCompany";
// What the answer to each question writes. `slice`: its own slice of the structure; the last valuation has
// none, it is one fact. `says`: the questions whose sentences the answer can change. A fact of the interview
// is found by its words, and only the sentences of these questions are set right, so a fact the advisor
// removed or reworded in Details does not come back with the next answer to something else.
const WRITES: Record<Asked, Partial<Record<QuestionId, { slice: Slice | null; says: QuestionId[] }>>> = {
  PARTNERS: {
    // Equal shares are a figure only for a number of owners that is sure.
    owners: { slice: "owners", says: ["owners", "split"] },
    split: { slice: "shares", says: ["split"] },
    agreement: { slice: "agreement", says: ["agreement"] },
    // With no insurance there is no amount to be unsure of.
    insurance: { slice: "policies", says: ["insurance", "amount"] },
    amount: { slice: "policies", says: ["amount"] },
    value: { slice: null, says: ["value"] },
  },
  KEY_PERSON: {
    // An owner alone has no split, no partner to be the key person and nobody to agree with; among several
    // nobody asks what happens to the business of one, and one policy may have two jobs.
    owners: { slice: "owners", says: ["owners", "split", "who", "agreement", "purpose", "after"] },
    split: { slice: "shares", says: ["split"] },
    // The policy is on the life of the key person: it goes with whoever is named.
    who: { slice: "policies", says: ["who"] },
    // What the business depends on that person for, and what it owes, are a fact each.
    // ponytail: the debt is not written as a lender and a loan of the structure; write them when a
    // calculator or the drawing of a case entered the old way reads a loan.
    dependence: { slice: null, says: ["dependence"] },
    debt: { slice: null, says: ["debt"] },
    // With no insurance there is no amount to be unsure of, and no money to be meant for anything.
    insurance: { slice: "policies", says: ["insurance", "amount", "purpose"] },
    amount: { slice: "policies", says: ["amount"] },
    purpose: { slice: null, says: ["purpose"] },
    after: { slice: null, says: ["after"] },
    agreement: { slice: "agreement", says: ["agreement"] },
  },
  SURPLUS: {
    owners: { slice: "owners", says: ["owners", "split"] },
    split: { slice: "shares", says: ["split"] },
    // A holding company runs no business: what a business needs and owes is not asked of one.
    where: { slice: "holdingCompany", says: ["where", "needs", "debt"] },
    // How much there is, and everything else the client says of the money, is a fact each.
    surplus: { slice: null, says: ["surplus"] },
    needs: { slice: null, says: ["needs"] },
    debt: { slice: null, says: ["debt"] },
    // Money in a bank account earns nothing to set against the business limit, so the rate is not asked.
    invested: { slice: null, says: ["invested", "rate"] },
    rate: { slice: null, says: ["rate"] },
    horizon: { slice: null, says: ["horizon"] },
    purpose: { slice: null, says: ["purpose"] },
  },
};
// How a sentence of the interview stands among the facts of a case: what the client said, a question still
// open, or what the case takes to be so until it is told, which is nobody's word and so an assumption.
const STANDING = {
  KNOWN: { state: "KNOWN", origin: "CLIENT_SAID" },
  OPEN: { state: "UNKNOWN", origin: null },
  TAKEN: { state: "ASSUMED", origin: "ADVISOR_ASSUMPTION" },
} as const;
// The class the owners hold: the interview asks for one split, of the common shares.
const COMMON = "Common";

// Gives an answer to a question of a case, for the first time or a different one than before, and writes what
// follows from it into the case. Gives back the question that is open next; null when every question that is
// asked has its answer. What is no question of the case, and what is no answer to the question, is refused
// and nothing is stored. The same answer again changes nothing: the case may have been worked on in Details
// since, and stays as it is.
export async function answer(db: Db, caseId: number, question: string, value: string): Promise<QuestionId | null> {
  const c = await getCase(db, caseId);
  if (!c) throw noCase(caseId);
  const topic = askedAbout(c.topic);
  if (!topic) throw new Error(`Case ${caseId} is not entered by questions`);
  const given = await answersOf(db, caseId);
  const q = asked(topic, given).find((one) => one.id === question);
  if (!q) throw new Error("That question is not asked in this case");
  if (!isAnswer(q, value)) throw new Error(`That is no answer to the question “${q.id}”`);
  const before = given[q.id];
  if (before === value) return next(topic, given);
  given[q.id] = value;
  // The case first, the answer after it. The database gives the app no transaction, so a failure on the way
  // can leave the slice written in part; the answer is then not kept, and giving it again finishes the work:
  // every step is skipped where the case already says what it should.
  await write(db, caseId, topic, q.id, caseParts(topic, given), before);
  await change(db, caseId, before === undefined ? `Interview: “${q.id}” answered ${value}` : `Interview: the answer to “${q.id}” changed from ${before} to ${value}`,
    `insert into case_answers (case_id, question, answer) select c.id, $3, $4 from cases c where c.id = $1 on conflict (case_id, question) do update set answer = excluded.answer`, [q.id, value]);
  // An answer to a question that is no longer asked says nothing any more: it goes.
  const still = asked(topic, given).map((one) => one.id);
  for (const id of QUESTIONS[topic].map((one) => one.id).filter((id) => given[id] !== undefined && !still.includes(id))) {
    await change(db, caseId, `Interview: “${id}” is no longer asked; its answer ${given[id]} is dropped`, `delete from case_answers where case_id = $1 and question = $3`, [id]);
    delete given[id];
  }
  return next(topic, given);
}

// Writes into a case what the answer to one question changes: its slice of the structure as the answers now
// have it, and its sentences among the facts. A thing that already says what it should is not touched, and
// writes no line in the history.
// A new number of owners is followed through what hangs on an owner, and no further: the shares are split
// anew, an owner who came signs the agreement and gets a policy, an owner who went leaves with what was his.
// What the case holds on the owners who stay (the agreement itself, their policies) is left as it is.
// `before`: the answer the question had until now.
async function write(db: Db, caseId: number, topic: Asked, answered: QuestionId, parts: Parts, before?: string): Promise<void> {
  const { slice, says } = WRITES[topic][answered]!;
  const save = (kind: Kind, typed: Typed, id?: number) => savePart(db, OWN_WORDS, caseId, kind, typed, id);
  const drop = (kind: Kind, id: number) => removePart(db, caseId, kind, id);
  const c = (await getCase(db, caseId))!;
  const everyOwner = c.people.filter((p) => p.role === "SHAREHOLDER");
  let company = c.corporations.find((p) => p.role === "OPCO");
  const counted = slice === "owners" && parts.owners !== null;
  if (counted) {
    company ??= await addParty(db, caseId, "OPCO");
    while (everyOwner.length < parts.owners!) everyOwner.push(await addParty(db, caseId, "SHAREHOLDER"));
  }
  // The owners the case keeps, and those who are one too many: the last ones added.
  const owners = counted ? everyOwner.slice(0, parts.owners!) : everyOwner;
  const gone = everyOwner.slice(owners.length);
  const among = (some: Party[]) => (party: string) => some.some((o) => String(o.id) === party);
  const [anOwner, hasGone] = [among(everyOwner), among(gone)];
  const s = await getStructure(db, caseId);

  // The shares: what each owner holds of the common shares of the company.
  const common = company && s.ownership.find((o) => o.corporation.id === company.id)?.classes.find((shares) => shares.name.toLowerCase() === COMMON.toLowerCase());
  const held = (common?.holdings ?? []).filter((h) => anOwner(h.typed.holder_id));
  for (const h of held.filter((h) => hasGone(h.typed.holder_id))) await drop("holding", h.id);
  if ((slice === "shares" || slice === "owners") && parts.shares !== null && company) {
    const wanted = new Map(owners.flatMap((o, i) => (parts.shares![i] === undefined ? [] : [[String(o.id), parts.shares![i]] as const])));
    const theirs = held.filter((h) => !hasGone(h.typed.holder_id));
    for (const h of theirs.filter((h) => !wanted.has(h.typed.holder_id))) await drop("holding", h.id);
    // The holdings that shrink are changed first, so that the class never passes 100 percent on the way.
    const changed = theirs.filter((h) => wanted.has(h.typed.holder_id) && wanted.get(h.typed.holder_id) !== h.percent).sort((a, b) => (wanted.get(a.typed.holder_id)! - a.percent) - (wanted.get(b.typed.holder_id)! - b.percent));
    for (const h of changed) await save("holding", { ...h.typed, percent: wanted.get(h.typed.holder_id) }, h.id);
    const without = [...wanted].filter(([holder]) => !theirs.some((h) => h.typed.holder_id === holder));
    if (without.length > 0) {
      const shares = common?.id ?? await save("class", { corporation_id: company.id, name: COMMON });
      for (const [holder, percent] of without) await save("holding", { class_id: shares, holder_id: holder, percent });
    }
  }

  // The agreement between the owners: the first shareholders' agreement of the case, or a new one. Whoever
  // else signed it stays a party.
  const between = s.agreements.find((a) => a.typed.kind === "SHAREHOLDERS");
  const signed = (between?.typed.parties ?? "").split(",").filter(Boolean);
  const everyoneNow = [...signed.filter((party) => !anOwner(party)), ...owners.map((o) => String(o.id))];
  if (slice === "agreement" && parts.agreement !== null) {
    const { inPlace } = parts.agreement;
    // Only an agreement that is in place has a year and says how a buy-out is funded.
    await save("agreement", between ? { ...between.typed, in_place: inPlace, parties: everyoneNow, ...(inPlace !== "YES" && { updated_year: "", funding: "" }) } : { kind: "SHAREHOLDERS", in_place: inPlace, parties: everyoneNow }, between?.id);
  } else if (slice === "owners" && between && counted && owners.length < 2) {
    // An owner alone has nobody to agree with: the agreement between the owners goes with the last partner.
    await drop("agreement", between.id);
  } else if (slice === "owners" && between) {
    // An agreement the interview asked about is among all the owners; one it did not ask about only loses
    // an owner who went.
    await save("agreement", { ...between.typed, parties: parts.agreement !== null ? everyoneNow : signed.filter((party) => !hasGone(party)) }, between.id);
  }

  // The policies: one on the life of each owner the answers insure, the first the case has on that life, or a
  // new one. Its owner is the company or the owner whose life it is on, as the answers say.
  const policiesOn = (owner: Party) => s.policies.filter((p) => p.typed.insured_id === String(owner.id));
  for (const p of gone.flatMap(policiesOn)) await drop("policy", p.id);
  if ((slice === "policies" || slice === "owners") && parts.policies !== null && company) {
    for (const [i, owner] of owners.entries()) {
      const [want, have] = [parts.policies[i], policiesOn(owner)];
      const amount = want?.amount == null ? "" : String(want.amount);
      const holder = want?.owner === "COMPANY" ? company.id : want?.owner === "INSURED" ? owner.id : null;
      if (want && have.length === 0) await save("policy", { type: "OTHER", insured_id: owner.id, owner_id: holder ?? "", face_amount: amount });
      // The policies an owner already has are rewritten by the answers about the insurance only.
      else if (slice !== "policies") continue;
      // No insurance on this owner: every policy on that life goes, whoever entered it. The line in the
      // history says what each one was.
      else if (!want) for (const p of have) await drop("policy", p.id);
      // The owners hold it themselves: the company is no longer written down as its owner. Whoever else is on
      // record as the owner stays: that was written in Details, and the interview does not ask who holds which.
      else await save("policy", { ...have[0].typed, face_amount: amount, owner_id: holder ?? (have[0].typed.owner_id === String(company.id) ? "" : have[0].typed.owner_id) }, have[0].id);
    }
  }
  for (const owner of [...gone].reverse()) await removeParty(db, caseId, owner.id);

  // The holding company: the first the case lists, or a new one, while the money sits in one. When the
  // client takes that answer back, the holding company goes with it, unless a part of the structure refers
  // to it: that was written in Details. One the case lists for another reason is not the interview's to remove.
  if (slice === "holdingCompany" && parts.holdingCompany !== null) {
    const holdCo = c.corporations.find((p) => p.role === "HOLDCO");
    if (parts.holdingCompany && !holdCo) await addParty(db, caseId, "HOLDCO");
    if (!parts.holdingCompany && holdCo && before === "HOLDING") await removeParty(db, caseId, holdCo.id).catch((e) => { if (!(e instanceof PartOfTheStructure)) throw e; });
  }

  // The facts: a sentence the answers write no more goes, one that is not there yet is added, and one that
  // stands is left as it is.
  for (const id of says) {
    const [want, ours] = [parts.facts.filter((f) => f.question === id), c.facts.filter((f) => isSentence(topic, id, f.text))];
    for (const f of ours.filter((f) => !want.some((w) => w.text === f.text))) await removeFact(db, caseId, f.id);
    for (const w of want.filter((w) => !ours.some((f) => f.text === w.text))) await addFact(db, OWN_WORDS, caseId, { text: w.text, ...STANDING[w.taken ? "TAKEN" : w.known ? "KNOWN" : "OPEN"] });
  }
}
