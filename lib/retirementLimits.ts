// IRS annual contribution limits (employee contributions, under age 50, no catch-up).
// 2026: IRS IR-2025-111 (401k $24,500, IRA $7,500); HSA from IRS 2026 HSA limits ($4,400 / $8,750).
export type HsaCoverage = "self" | "family";

const LIMITS: Record<number, { k401: number; ira: number; hsaSelf: number; hsaFamily: number }> = {
  2024: { k401: 23000, ira: 7000, hsaSelf: 4150, hsaFamily: 8300 },
  2025: { k401: 23500, ira: 7000, hsaSelf: 4300, hsaFamily: 8550 },
  2026: { k401: 24500, ira: 7500, hsaSelf: 4400, hsaFamily: 8750 },
};

const KNOWN = Object.keys(LIMITS).map(Number).sort((a, b) => a - b);

/** Limit for a year; years after the latest known one use the latest known limit. */
export function contributionLimit(account: "401k" | "hsa" | "ira", year: number, hsaCoverage: HsaCoverage = "self") {
  const y = LIMITS[year] ? year : year > KNOWN[KNOWN.length - 1] ? KNOWN[KNOWN.length - 1] : KNOWN[0];
  const l = LIMITS[y];
  const value = account === "401k" ? l.k401 : account === "ira" ? l.ira : hsaCoverage === "family" ? l.hsaFamily : l.hsaSelf;
  return { value, year: y, estimated: y !== year };
}
