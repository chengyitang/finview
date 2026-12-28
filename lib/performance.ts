// Aggregate investment performance: XIRR, time-weighted return (monthly Modified Dietz),
// and a "shadow VOO" portfolio that receives the exact same cash flows.
//
// Sign convention: a Flow's amount is money moved INTO investments (USD). Positive = contribution,
// negative = withdrawal (sell proceeds or cash dividends that left the portfolio).

import { Company, CryptoTransaction, Grant, RetirementAccount, Transaction } from "@/types";
import type { PriceSeries } from "@/lib/yahooFinance";
import { computeCashFlow, detectCurrency, normalizeTicker } from "@/lib/portfolio";
import { getVestingEvents } from "@/lib/vesting";
import { CryptoSnapshot, OkxBill, STABLE_CCYS, externalBills } from "@/lib/okxBills";

export type SleeveKey = "brokerage" | "401k" | "hsa" | "ira" | "crypto" | "rsu";

export const SLEEVE_LABELS: Record<SleeveKey, string> = {
  brokerage: "Brokerage",
  "401k": "401(k)",
  hsa: "HSA (invested)",
  ira: "IRA / Roth IRA",
  crypto: "Crypto",
  rsu: "RSU (vested)",
};

export interface Flow { date: string; amount: number }

export interface Sleeve {
  key: SleeveKey;
  values: number[]; // USD value at each grid date
  flows: Flow[];
}

export type Prices = Record<string, PriceSeries | undefined>;

// ── Dates ────────────────────────────────────────────────────────────────────

const DAY = 86_400_000;
const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const todayISO = () => iso(Date.now());

function monthEnd(y: number, m: number): string {
  return iso(Date.UTC(y, m, 0)); // m is 1-based; day 0 of next month
}

/** Month-end dates. grid[0] is the month-end BEFORE `from`'s month (value 0 baseline); the last is today. */
export function buildGrid(from: string): string[] {
  const today = todayISO();
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7) - 1;
  if (m === 0) { y -= 1; m = 12; }
  const grid: string[] = [];
  while (true) {
    const d = monthEnd(y, m);
    if (d >= today) { grid.push(today); break; }
    grid.push(d);
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return grid;
}

/** Grid index of the period containing a "YYYY-MM" month (its month-end), clamped. */
function gridIndexOfMonth(grid: string[], y: number, m: number): number {
  const d = monthEnd(y, m);
  for (let i = 0; i < grid.length; i++) if (grid[i] >= d || i === grid.length - 1) return i;
  return grid.length - 1;
}

// ── Prices ───────────────────────────────────────────────────────────────────

/** Last value on or before `date`; first value if `date` is before the series starts. */
export function priceAt(s: PriceSeries | undefined, date: string, field: "close" | "adj" | "splitAdj"): number | null {
  if (!s || s.dates.length === 0) return null;
  let lo = 0, hi = s.dates.length - 1, ans = 0;
  if (date < s.dates[0]) return s[field][0];
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (s.dates[mid] <= date) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return s[field][ans];
}

export const FX_TICKER = "USDTWD=X";
export const BENCH_TICKER = "VOO";
const STABLECOINS = new Set(["USDT", "USDC", "DAI", "USDG", "FDUSD", "PYUSD", "TUSD", "BUSD", "USD"]);
export const cryptoTicker = (sym: string) => `${sym.toUpperCase()}-USD`;

function fxAt(prices: Prices, date: string): number {
  return priceAt(prices[FX_TICKER], date, "close") ?? 30;
}

export const BENCHMARKS = {
  VOO: { ticker: "VOO", label: "VOO", name: "Vanguard S&P 500 ETF", currency: "USD" },
  "0050": { ticker: "0050.TW", label: "0050", name: "Yuanta Taiwan Top 50 ETF", currency: "TWD" },
} as const;
export type BenchKey = keyof typeof BENCHMARKS;

/** The benchmark's daily series in USD. TWD benchmarks are converted at each day's USD/TWD rate,
 *  so (like Taiwan holdings) currency moves are part of their return. */
export function benchmarkSeries(key: BenchKey, prices: Prices): PriceSeries | undefined {
  const b = BENCHMARKS[key];
  const s = prices[b.ticker];
  if (!s || b.currency === "USD") return s;
  const fx = s.dates.map((d) => fxAt(prices, d));
  const conv = (xs: number[]) => xs.map((v, i) => v / fx[i]);
  return { dates: s.dates, close: conv(s.close), adj: conv(s.adj), splitAdj: conv(s.splitAdj) };
}

// ── Sleeve builders ──────────────────────────────────────────────────────────

export function brokerageSleeve(txs: Transaction[], grid: string[], prices: Prices, warnings: string[]): Sleeve {
  const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date));
  const flows: Flow[] = [];
  const events: { date: string; sym: string; dShares: number }[] = [];
  const missing = new Set<string>();

  for (const tx of sorted) {
    const sym = normalizeTicker(tx.ticker);
    const toUSD = detectCurrency(sym) === "TWD" ? 1 / fxAt(prices, tx.date) : 1;
    const cf = computeCashFlow(tx); // negative for buys, positive for sells/dividends
    if (tx.type !== "Split" && cf !== 0) flows.push({ date: tx.date, amount: -cf * toUSD });
    if (tx.type === "Buy" || tx.type === "Split") events.push({ date: tx.date, sym, dShares: tx.shares });
    if (tx.type === "Sell") events.push({ date: tx.date, sym, dShares: -tx.shares });
    if (!prices[sym]) missing.add(sym);
  }

  const values = grid.map((d) => {
    const shares: Record<string, number> = {};
    for (const e of events) if (e.date <= d) shares[e.sym] = (shares[e.sym] ?? 0) + e.dShares;
    let v = 0;
    for (const [sym, sh] of Object.entries(shares)) {
      if (sh < 1e-6) continue;
      const px = priceAt(prices[sym], d, "close") ?? 0;
      const toUSD = detectCurrency(sym) === "TWD" ? 1 / fxAt(prices, d) : 1;
      v += sh * px * toUSD;
    }
    return v;
  });

  if (missing.size) warnings.push(`Brokerage: no price history for ${[...missing].join(", ")} — valued at $0.`);
  return { key: "brokerage", values, flows };
}

export function cryptoSleeve(txs: CryptoTransaction[], grid: string[], prices: Prices, warnings: string[]): Sleeve {
  const sorted = [...txs].sort((a, b) => a.date.localeCompare(b.date));
  const flows: Flow[] = [];
  const events: { date: string; sym: string; d: number }[] = [];
  const lastTxPrice: Record<string, number> = {};
  const missing = new Set<string>();

  const px = (sym: string, date: string): number | null => {
    if (STABLECOINS.has(sym)) return 1;
    return priceAt(prices[cryptoTicker(sym)], date, "close");
  };

  for (const tx of sorted) {
    const sym = tx.symbol.toUpperCase();
    const date = tx.date.slice(0, 10);
    const unit = tx.priceUSD > 0 ? tx.priceUSD : px(sym, date) ?? 0;
    if (tx.priceUSD > 0) lastTxPrice[sym] = tx.priceUSD;
    if (tx.type === "Buy" || tx.type === "Receive") {
      flows.push({ date, amount: tx.amount * unit + tx.fee });
      events.push({ date, sym, d: tx.amount });
    } else {
      flows.push({ date, amount: -(tx.amount * unit - tx.fee) });
      events.push({ date, sym, d: -tx.amount });
    }
    if (!STABLECOINS.has(sym) && !prices[cryptoTicker(sym)]) missing.add(sym);
  }

  const values = grid.map((d) => {
    const held: Record<string, number> = {};
    for (const e of events) if (e.date <= d) held[e.sym] = (held[e.sym] ?? 0) + e.d;
    let v = 0;
    for (const [sym, amt] of Object.entries(held)) {
      if (amt < 1e-12) continue;
      v += amt * (px(sym, d) ?? lastTxPrice[sym] ?? 0);
    }
    return v;
  });

  if (missing.size) warnings.push(`Crypto: no price history for ${[...missing].join(", ")} — valued at last trade price.`);
  return { key: "crypto", values, flows };
}

/**
 * Account-level OKX model. Money added/withdrawn = OKX deposits and withdrawals (exact, from
 * funding-account bills). Value today = the OKX balance. OKX only keeps 3 months of trade
 * history, so month-end values in between are estimated: each deposit buys today's coin mix,
 * and the gap between that and the real balance is spread evenly (geometrically) over time.
 */
export function okxAccountSleeve(
  bills: OkxBill[], snap: CryptoSnapshot | null, grid: string[], prices: Prices, warnings: string[],
): Sleeve | null {
  const holdings = snap?.holdings;
  if (!snap || !holdings || Object.keys(holdings).length === 0) {
    if (bills.length) warnings.push("Crypto: open the Crypto page once to refresh the OKX balance snapshot, then come back.");
    return null;
  }
  const px = (ccy: string, d: string) => (STABLE_CCYS.has(ccy) ? 1 : priceAt(prices[cryptoTicker(ccy)], d, "close"));

  const missing = new Set<string>();
  const flows: Flow[] = [];
  for (const b of externalBills(bills)) {
    const d = iso(b.ts);
    const p = px(b.ccy, d);
    if (p == null) { missing.add(b.ccy); continue; }
    flows.push({ date: d, amount: b.balChg * p });
  }
  if (flows.length === 0) return null;
  flows.sort((a, b) => a.date.localeCompare(b.date));

  const nav = (d: string) =>
    Object.entries(holdings).reduce((s, [ccy, amt]) => {
      const p = px(ccy, d);
      if (p == null) missing.add(ccy);
      return s + amt * (p ?? 0);
    }, 0);

  const basketFlows = flows.map((f) => {
    const n = nav(f.date);
    return { date: f.date, units: n > 0 ? f.amount / n : 0 };
  });
  const units = (d: string) => basketFlows.reduce((s, f) => (f.date <= d ? s + f.units : s), 0);

  const last = grid[grid.length - 1];
  const T = snap.updatedAt < last ? snap.updatedAt : last;
  const actualT = nav(T) > 0 ? nav(T) : snap.valueUSD;
  const modelT = units(T) * nav(T);
  const kFinal = modelT > 0 && actualT > 0 ? actualT / modelT : 1;
  const t0 = toMs(flows[0].date);
  const span = Math.max(toMs(T) - t0, DAY);

  const values = grid.map((d) => {
    const u = units(d);
    if (u <= 0) return 0;
    const frac = Math.min(1, Math.max(0, (toMs(d) - t0) / span));
    return u * nav(d) * Math.pow(kFinal, frac);
  });

  if (missing.size) warnings.push(`Crypto: no price history for ${[...missing].join(", ")}.`);
  warnings.push(
    "Crypto: money added comes from your OKX deposits and withdrawals, and the end value is your OKX balance, " +
    "so XIRR and gain are exact. Month-end values in between are estimated (OKX keeps only 3 months of trades), " +
    "so crypto TWR is approximate."
  );
  return { key: "crypto", values, flows };
}

/** Vested RSUs only. Each vest is a contribution at that day's price; shares are assumed still held. */
export function rsuSleeve(grants: Grant[], companies: Company[], grid: string[], prices: Prices, warnings: string[]): Sleeve {
  const flows: Flow[] = [];
  const events: { date: string; ticker: string; shares: number }[] = [];
  const skipped = new Set<string>();

  for (const g of grants) {
    const c = companies.find((x) => x.id === g.companyId);
    if (!c) continue;
    if (c.private || !c.ticker) { skipped.add(c.name); continue; }
    for (const ev of getVestingEvents(g, c)) {
      if (!ev.vested || ev.shares <= 0) continue;
      const p = priceAt(prices[c.ticker], ev.vestDate, "splitAdj");
      if (p == null) { skipped.add(c.name); continue; }
      flows.push({ date: ev.vestDate, amount: ev.shares * p });
      events.push({ date: ev.vestDate, ticker: c.ticker, shares: ev.shares });
    }
  }

  const values = grid.map((d) =>
    events.reduce((s, e) => (e.date <= d ? s + e.shares * (priceAt(prices[e.ticker], d, "splitAdj") ?? 0) : s), 0)
  );

  if (skipped.size) warnings.push(`RSU: skipped ${[...skipped].join(", ")} (private or no price history).`);
  return { key: "rsu", values, flows };
}

/**
 * Retirement accounts only report contributions + end-of-period balance. Between two balance
 * points we solve for the constant monthly return that connects them given the contributions,
 * which gives a value for every month-end. Contributions are dated mid-month.
 * The first entry's balance is treated as an opening transfer (no return attributed before it).
 */
export function retirementSleeve(
  key: "401k" | "hsa" | "ira",
  entries: RetirementAccount[],
  grid: string[],
  warnings: string[],
): Sleeve {
  const label = SLEEVE_LABELS[key];
  let usable = entries;
  let useInvested = false;
  if (key === "hsa") {
    const withInvested = entries.filter((e) => e.investedBalance !== undefined);
    if (withInvested.length) { usable = withInvested; useInvested = true; }
    else if (entries.length) warnings.push("HSA: no invested balance entered — using total HSA balance. Add it on the HSA page.");
  }

  const bal = (e: RetirementAccount) => (useInvested ? e.investedBalance ?? 0 : e.balance);
  const inflow = (e: RetirementAccount) =>
    useInvested ? e.investedInflow ?? 0 : e.contributions + (e.employerMatch ?? 0);

  // Monthly entries win over an annual entry for the same year.
  const monthlyYears = new Set(usable.filter((e) => e.month).map((e) => e.year));
  const perMonthFlow = new Map<number, number>(); // grid index → flow
  const valuations = new Map<number, number>();   // grid index → balance
  const blanks: string[] = [];
  for (const e of usable) {
    if (e.month) {
      const i = gridIndexOfMonth(grid, e.year, e.month);
      perMonthFlow.set(i, (perMonthFlow.get(i) ?? 0) + inflow(e));
      if (bal(e) > 0) valuations.set(i, bal(e));
      else blanks.push(`${e.year}-${String(e.month).padStart(2, "0")}`);
    } else if (!monthlyYears.has(e.year)) {
      for (let m = 1; m <= 12; m++) {
        const i = gridIndexOfMonth(grid, e.year, m);
        perMonthFlow.set(i, (perMonthFlow.get(i) ?? 0) + inflow(e) / 12);
      }
      if (bal(e) > 0) valuations.set(gridIndexOfMonth(grid, e.year, 12), bal(e));
      else blanks.push(String(e.year));
    }
  }

  if (blanks.length) {
    warnings.push(`${label}: balance is $0 for ${blanks.sort().join(", ")} — treated as missing (contributions still counted).`);
  }

  const values = grid.map(() => 0);
  const flows: Flow[] = [];
  const points = [...valuations.keys()].sort((a, b) => a - b);
  if (points.length === 0) return { key, values, flows };

  const midMonth = (i: number) => `${grid[i].slice(0, 8)}15` > grid[i] ? grid[i] : `${grid[i].slice(0, 8)}15`;

  const first = points[0];
  values[first] = valuations.get(first)!;
  flows.push({ date: grid[first], amount: values[first] }); // opening transfer

  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1], b = points[k];
    const start = values[a], end = valuations.get(b)!;
    const f: number[] = [];
    for (let i = a + 1; i <= b; i++) f.push(perMonthFlow.get(i) ?? 0);
    const g = solveMonthlyRate(start, f, end);
    let v = start;
    for (let j = 0; j < f.length; j++) {
      v = v * (1 + g) + f[j] * Math.sqrt(1 + g);
      values[a + 1 + j] = v;
      if (f[j] !== 0) flows.push({ date: midMonth(a + 1 + j), amount: f[j] });
    }
    values[b] = end;
  }

  const last = points[points.length - 1];
  for (let i = last + 1; i < grid.length; i++) values[i] = values[last];
  if (last < grid.length - 2) {
    warnings.push(`${label}: last balance is from ${grid[last].slice(0, 7)} — later months are held flat.`);
  }
  return { key, values, flows };
}

function solveMonthlyRate(start: number, f: number[], end: number): number {
  const n = f.length;
  const fv = (g: number) => {
    let v = start;
    for (let j = 0; j < n; j++) v = v * (1 + g) + f[j] * Math.sqrt(1 + g);
    return v - end;
  };
  let lo = -0.95, hi = 2;
  if (fv(lo) > 0 || fv(hi) < 0) return 0;
  for (let it = 0; it < 100; it++) {
    const mid = (lo + hi) / 2;
    if (fv(mid) > 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

// ── Metrics ──────────────────────────────────────────────────────────────────

/** Annualized money-weighted return. Cash flows from the investor's view: negative = paid in. */
export function xirr(cfs: { date: string; amount: number }[]): number | null {
  const pts = cfs.filter((c) => Math.abs(c.amount) > 1e-9);
  if (!pts.some((c) => c.amount > 0) || !pts.some((c) => c.amount < 0)) return null;
  const t0 = toMs(pts[0].date);
  const yrs = pts.map((c) => (toMs(c.date) - t0) / (365 * DAY));
  const npv = (r: number) => pts.reduce((s, c, i) => s + c.amount / Math.pow(1 + r, yrs[i]), 0);
  if (yrs[yrs.length - 1] - Math.min(...yrs) < 1 / 365) return null;

  let lo = -0.9999, hi = 10;
  let fLo = npv(lo);
  if (fLo * npv(hi) > 0) return null;
  for (let it = 0; it < 200; it++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-7) return mid;
    if (fm * fLo > 0) { lo = mid; fLo = fm; } else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface WindowResult {
  startDate: string;
  endDate: string;
  startValue: number;
  endValue: number;
  netFlows: number;
  gain: number;
  twr: number | null;
  twrAnnualized: number | null;
  xirr: number | null;
  shadowEnd: number;
  shadowXirr: number | null;
  benchTwr: number | null;
  benchAnnualized: number | null;
  series: { date: string; value: number; shadow: number; invested: number; twrPct: number; benchPct: number }[];
}

/** Combine sleeves and evaluate the window grid[startIdx] → grid[last]. */
export function evaluate(sleeves: Sleeve[], grid: string[], startIdx: number, bench: PriceSeries | undefined): WindowResult {
  const n = grid.length;
  const V = grid.map((_, i) => sleeves.reduce((s, sl) => s + sl.values[i], 0));
  const flows = sleeves.flatMap((s) => s.flows).sort((a, b) => a.date.localeCompare(b.date));

  const startDate = grid[startIdx];
  const endDate = grid[n - 1];
  const inWindow = flows.filter((f) => f.date > startDate && f.date <= endDate);

  // TWR — monthly Modified Dietz, chained.
  let growth = 1;
  let hadCapital = V[startIdx] > 0;
  const benchStart = priceAt(bench, startDate, "adj");
  const series: WindowResult["series"] = [];
  let invested = V[startIdx];
  let shadowUnits = benchStart ? V[startIdx] / benchStart : 0;
  let fi = 0;

  const push = (i: number) => {
    const b = priceAt(bench, grid[i], "adj");
    series.push({
      date: grid[i],
      value: V[i],
      shadow: b ? shadowUnits * b : 0,
      invested,
      twrPct: (growth - 1) * 100,
      benchPct: b && benchStart ? (b / benchStart - 1) * 100 : 0,
    });
  };
  push(startIdx);

  for (let i = startIdx + 1; i < n; i++) {
    const a = toMs(grid[i - 1]), b = toMs(grid[i]);
    let F = 0, W = 0;
    while (fi < inWindow.length && inWindow[fi].date <= grid[i]) {
      const f = inWindow[fi++];
      F += f.amount;
      W += f.amount * ((b - toMs(f.date)) / Math.max(b - a, DAY));
      invested += f.amount;
      const p = priceAt(bench, f.date, "adj");
      if (p) shadowUnits += f.amount / p;
    }
    const denom = V[i - 1] + W;
    if (denom > 1e-6) {
      growth *= Math.max(0, 1 + (V[i] - V[i - 1] - F) / denom);
      hadCapital = true;
    }
    push(i);
  }

  const days = (toMs(endDate) - toMs(startDate)) / DAY;
  const annualize = (r: number | null) =>
    r == null || days < 1 || r <= -1 ? null : Math.pow(1 + r, 365 / days) - 1;

  const netFlows = inWindow.reduce((s, f) => s + f.amount, 0);
  const startValue = V[startIdx], endValue = V[n - 1];
  const shadowEnd = series[series.length - 1].shadow;

  const investorFlows = [
    ...(startValue > 0 ? [{ date: startDate, amount: -startValue }] : []),
    ...inWindow.map((f) => ({ date: f.date, amount: -f.amount })),
  ];
  const benchEnd = priceAt(bench, endDate, "adj");
  const twr = hadCapital ? growth - 1 : null;
  const benchTwr = benchStart && benchEnd ? benchEnd / benchStart - 1 : null;

  return {
    startDate, endDate, startValue, endValue, netFlows,
    gain: endValue - startValue - netFlows,
    twr,
    twrAnnualized: annualize(twr),
    xirr: xirr([...investorFlows, { date: endDate, amount: endValue }]),
    shadowEnd,
    shadowXirr: xirr([...investorFlows, { date: endDate, amount: shadowEnd }]),
    benchTwr,
    benchAnnualized: annualize(benchTwr),
    series,
  };
}

/** First grid index whose sleeve values or flows are non-zero (skip the empty lead-in). */
export function firstActiveIndex(sleeves: Sleeve[], grid: string[]): number {
  const firstFlow = sleeves.flatMap((s) => s.flows).reduce<string | null>((m, f) => (m == null || f.date < m ? f.date : m), null);
  for (let i = 0; i < grid.length; i++) {
    if (sleeves.some((s) => s.values[i] > 0)) return Math.max(0, i - 1);
    if (firstFlow && grid[i] >= firstFlow) return Math.max(0, i - 1);
  }
  return 0;
}
