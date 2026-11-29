import { standingOf, type NewFact } from "@/lib/cases";

// What a fact can be, as the one choice a form offers: how sure it is and, unless it is unknown, where it comes
// from. A fact that rests on the advisor's own assumption is never offered as known.
const STANDINGS: Pick<NewFact, "state" | "origin">[] = [
  { state: "KNOWN", origin: "CLIENT_SAID" },
  { state: "KNOWN", origin: "DOCUMENT_SEEN" },
  { state: "ASSUMED", origin: "CLIENT_SAID" },
  { state: "ASSUMED", origin: "DOCUMENT_SEEN" },
  { state: "ASSUMED", origin: "ADVISOR_ASSUMPTION" },
  { state: "UNKNOWN", origin: null },
];

// The value a form sends for a standing: KNOWN:CLIENT_SAID, UNKNOWN.
export const standingCode = (fact: Pick<NewFact, "state" | "origin">) => [fact.state, fact.origin].filter(Boolean).join(":");
// The choices, as pairs of that value and the wording.
export const STANDING_CHOICES: [string, string][] = STANDINGS.map((standing) => [standingCode(standing), standingOf(standing)]);
// What a form sent, as the state and the origin it stands for. The cases module checks both.
export function standingFrom(code: string): Pick<NewFact, "state" | "origin"> {
  const [state, origin] = code.split(":");
  return { state, origin: origin ?? null } as Pick<NewFact, "state" | "origin">;
}
