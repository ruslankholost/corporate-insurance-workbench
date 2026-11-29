// The day of a moment, as Toronto counts days: in words, and as 2026-11-12.
export const dayAt = (at: Date) => new Intl.DateTimeFormat("en-CA", { dateStyle: "long", timeZone: "America/Toronto" }).format(at);
// A moment, as Toronto's clocks show it: November 13, 2026 at 7:42 a.m.
export const momentAt = (at: Date) => new Intl.DateTimeFormat("en-CA", { dateStyle: "long", timeStyle: "short", timeZone: "America/Toronto" }).format(at);
// The month a moment falls in, as Toronto counts days: November 2026.
export const monthAt = (at: Date) => new Intl.DateTimeFormat("en-CA", { month: "long", year: "numeric", timeZone: "America/Toronto" }).format(at);
export { dayOf, torontoDay } from "@/lib/checks";
