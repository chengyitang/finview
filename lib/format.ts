// Shared display formatting. Pure functions, safe on server and client.

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const grouped = (n: number, digits: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** "$1,234" / "−$1,234" (true minus sign for negatives). */
export const usd = (n: number, digits = 0) => `${n < 0 ? "−" : ""}$${grouped(Math.abs(n), digits)}`;
/** "$1,234.56" / "−$1,234.56". */
export const usdCents = (n: number) => usd(n, 2);
/** "$1,234" with no sign — for places that render the sign themselves. */
export const usdAbs = (n: number, digits = 0) => `$${grouped(Math.abs(n), digits)}`;
/** "$1,234.56" with no sign. */
export const usdAbsCents = (n: number) => usdAbs(n, 2);
/** "NT$1,234" with no sign. */
export const twdAbs = (n: number) => `NT$${grouped(Math.abs(n), 0)}`;
/** "1,234.56" — a plain number with two decimals, no currency. */
export const num2 = (n: number) => grouped(n, 2);

/** Compact chart-axis label: 950 → "950", 2500 → "2.5k", 48000 → "48k", 1.2e6 → "1.2M". */
export function axisMoney(v: number): string {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (a >= 1_000) return `${(v / 1_000).toFixed(a < 10_000 ? 1 : 0).replace(/\.0$/, "")}k`;
  return String(v);
}

/** "2026-12-28" → "Dec 28, 2026" (parsed as a calendar date, no timezone shift). */
export const shortDate = (iso: string) => `${MONTHS[+iso.slice(5, 7) - 1]} ${+iso.slice(8, 10)}, ${iso.slice(0, 4)}`;
/** "2026-12-28" → "Dec '26". */
export const monthTick = (iso: string) => `${MONTHS[+iso.slice(5, 7) - 1]} '${iso.slice(2, 4)}`;

/** A Date's calendar day where the user is, as YYYY-MM-DD. Not toISOString(), which gives
 *  the UTC day: a US evening is already "tomorrow" in UTC, and a Taipei midnight is "yesterday". */
export function localISO(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Today's date where the user is, as YYYY-MM-DD. */
export const todayISO = () => localISO();
