// What arrives from a form or a file is text. These are the checks more than one module makes on it.

// The words for a value that is not in a fixed list.
export const outside = (field: string, value: unknown, list: object) => `${field} ${JSON.stringify(value)} is not allowed; use one of ${Object.keys(list).join(", ")}`;

// The day of a moment as Toronto counts days: 2026-11-12.
export const torontoDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(at);

// A calendar day such as 2026-11-12, in words: November 12, 2026.
export const dayOf = (date: string) => new Intl.DateTimeFormat("en-CA", { dateStyle: "long", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

// A real calendar day: 2026-02-31 is read by JavaScript as March 3, and so is not one.
export function isDay(v: unknown): boolean {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const read = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(read.getTime()) && read.toISOString().startsWith(v);
}

// The day some days after a day, or before it: a day after 2026-06-30 is 2026-07-01.
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

// How many days there are from one day to another, both counted.
export const daysIn = (first: string, last: string) => (Date.parse(last) - Date.parse(first)) / 86_400_000 + 1;
