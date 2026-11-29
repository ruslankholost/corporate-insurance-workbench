// Money as the calculators count it: in cents, as whole numbers of any size, so no amount passes through a
// binary fraction on its way. An amount is typed and stored as text; these read it, write it out and show it.
// scripts/ imports this file under plain Node, so it keeps to erasable TypeScript.

const AMOUNT = /^\$?(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/;
// A number typed or stored as text ("80,000", "$80,000.50", "4.5"), in hundredths: cents, for money. Null when
// the text is no such number: a negative one, one with a third decimal place, one longer than twelve digits.
export function hundredths(typed: string): bigint | null {
  const text = typed.replace(/\s/g, "");
  if (!AMOUNT.test(text)) return null;
  const [whole, fraction = ""] = text.replace(/[$,]/g, "").split(".");
  return whole.length > 12 ? null : BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

// Hundredths written out as a decimal: 8000050n is "80000.50". This is how a run stores an amount.
export const decimal = (amount: bigint) => `${amount / 100n}.${String(amount % 100n).padStart(2, "0")}`;

// An amount written out as a decimal, as a screen shows it and as the law prints it: "$80,000.50", and
// "$80,000" for whole dollars.
export function money(amount: string): string {
  const [whole, fraction = ""] = amount.split(".");
  const cents = fraction.padEnd(2, "0");
  return `$${whole.replace(/\B(?=(\d{3})+$)/g, ",")}${cents === "00" ? "" : `.${cents}`}`;
}
