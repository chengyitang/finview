import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BENCHMARKS, FX_TICKER, Prices, Sleeve, benchmarkSeries, brokerageSleeve, buildGrid, evaluate,
  firstActiveIndex, priceAt, retirementSleeve, xirr,
} from "@/lib/performance";
import type { PriceSeries } from "@/lib/yahooFinance";
import { RetirementAccount, Transaction } from "@/types";

/** A daily-ish price series from [date, price] steps (adj = close = splitAdj). */
const series = (points: [string, number][]): PriceSeries => ({
  dates: points.map((p) => p[0]),
  close: points.map((p) => p[1]),
  adj: points.map((p) => p[1]),
  splitAdj: points.map((p) => p[1]),
});

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2025, 11, 31, 12)); }); // Dec 31 2025, local noon
afterEach(() => { vi.useRealTimers(); });

describe("buildGrid", () => {
  it("is month-ends from the month before the first flow, ending today", () => {
    const grid = buildGrid("2025-03-10");
    expect(grid[0]).toBe("2025-02-28");
    expect(grid[1]).toBe("2025-03-31");
    expect(grid.at(-1)).toBe("2025-12-31");
    expect(grid).toHaveLength(11);
  });

  it("ends on the local date, even when UTC has already rolled over", () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 30)); // 11:30 PM local; already Jan 1 in UTC west of Greenwich
    expect(buildGrid("2026-11-10").at(-1)).toBe("2026-12-31");
  });

  it("wraps a January start to the previous December", () => {
    expect(buildGrid("2025-01-15")[0]).toBe("2024-12-31");
  });
});

describe("priceAt", () => {
  const s = series([["2025-01-02", 10], ["2025-01-03", 11], ["2025-01-06", 12]]);
  it("returns the last price on or before the date", () => {
    expect(priceAt(s, "2025-01-03", "close")).toBe(11);
    expect(priceAt(s, "2025-01-05", "close")).toBe(11); // weekend → Friday
    expect(priceAt(s, "2026-01-01", "close")).toBe(12);
  });
  it("uses the first price before the series starts, and null without data", () => {
    expect(priceAt(s, "2024-12-01", "close")).toBe(10);
    expect(priceAt(undefined, "2025-01-03", "close")).toBeNull();
  });
});

describe("xirr", () => {
  it("matches a simple one-year 10% return", () => {
    // 2024 is a leap year: 366 days, so the annualized rate is slightly under 10%.
    const r = xirr([{ date: "2024-01-01", amount: -1000 }, { date: "2025-01-01", amount: 1100 }]);
    expect(r).toBeCloseTo(Math.pow(1.1, 365 / 366) - 1, 6);
  });

  it("handles multiple deposits", () => {
    // 1000 in for a year at 10%, plus 1000 in for half a year at 10% annualized.
    const r = xirr([
      { date: "2025-01-01", amount: -1000 },
      { date: "2025-07-02", amount: -1000 },
      { date: "2026-01-01", amount: 1100 + 1000 * Math.pow(1.1, 183 / 365) },
    ]);
    expect(r).toBeCloseTo(0.1, 4);
  });

  it("returns null when every flow has the same sign", () => {
    expect(xirr([{ date: "2025-01-01", amount: -1000 }, { date: "2025-06-01", amount: -500 }])).toBeNull();
  });
});

describe("evaluate", () => {
  // One deposit of 1000 mid-January that ends the year worth 1100.
  // Built per test so it uses the faked "today" (2025-12-31).
  const setup = () => {
    const grid = buildGrid("2025-01-15"); // 2024-12-31 … 2025-12-31
    const sleeve: Sleeve = {
      key: "brokerage",
      values: grid.map((_, i) => (i === 0 ? 0 : i === grid.length - 1 ? 1100 : 1000)),
      flows: [{ date: "2025-01-15", amount: 1000 }],
    };
    return { grid, sleeve };
  };

  it("measures gain, time-weighted return and the shadow benchmark (flat benchmark)", () => {
    const { grid, sleeve } = setup();
    const r = evaluate([sleeve], grid, 0, series([["2024-12-01", 100]]));
    expect(r.netFlows).toBe(1000);
    expect(r.endValue).toBe(1100);
    expect(r.gain).toBeCloseTo(100);
    expect(r.twr).toBeCloseTo(0.1);
    expect(r.shadowEnd).toBeCloseTo(1000);
    expect(r.benchTwr).toBeCloseTo(0);
    expect(r.xirr!).toBeGreaterThan(0.1); // 10% earned in under a year
    expect(r.shadowXirr!).toBeCloseTo(0, 4);
  });

  it("buys benchmark units at the price on each flow date", () => {
    const { grid, sleeve } = setup();
    // Benchmark is 100 when the deposit lands and 110 at year end: shadow = 10 units × 110.
    const bench = series([["2024-12-01", 100], ["2025-06-30", 110]]);
    const r = evaluate([sleeve], grid, 0, bench);
    expect(r.shadowEnd).toBeCloseTo(1100);
    expect(r.benchTwr).toBeCloseTo(0.1);
    expect(r.series.at(-1)!.benchPct).toBeCloseTo(10);
  });

  it("starts a window with the existing balance as the opening value", () => {
    const { grid, sleeve } = setup();
    const start = grid.indexOf("2025-06-30");
    const r = evaluate([sleeve], grid, start, series([["2024-12-01", 100]]));
    expect(r.startValue).toBe(1000);
    expect(r.netFlows).toBe(0);
    expect(r.gain).toBeCloseTo(100);
  });

  it("finds each account's first active month", () => {
    const { grid, sleeve } = setup();
    expect(firstActiveIndex([sleeve], grid)).toBe(0);
    const late: Sleeve = { key: "401k", values: grid.map((_, i) => (i >= 6 ? 500 : 0)), flows: [] };
    expect(firstActiveIndex([late], grid)).toBe(5);
  });
});

describe("benchmarkSeries", () => {
  it("returns VOO as is", () => {
    const voo = series([["2025-01-02", 500]]);
    expect(benchmarkSeries("VOO", { VOO: voo })).toBe(voo);
  });

  it("converts 0050 from TWD to USD at each day's rate", () => {
    const prices: Prices = {
      [BENCHMARKS["0050"].ticker]: series([["2025-01-02", 150], ["2025-06-02", 150]]),
      [FX_TICKER]: series([["2025-01-02", 30], ["2025-06-02", 32]]),
    };
    const s = benchmarkSeries("0050", prices)!;
    expect(s.adj[0]).toBeCloseTo(5);
    expect(s.adj[1]).toBeCloseTo(4.6875); // TWD weakened: same TWD price, fewer dollars
  });

  it("is undefined when the price history failed to load", () => {
    expect(benchmarkSeries("0050", {})).toBeUndefined();
  });
});

describe("brokerageSleeve", () => {
  it("converts Taiwan trades to USD at the trade-date rate", () => {
    const txs: Transaction[] = [{ id: "1", date: "2025-03-03", ticker: "2330", stockName: "", type: "Buy", shares: 100, price: 600, fee: 0 }];
    const grid = buildGrid("2025-03-03");
    const prices: Prices = {
      "2330.TW": series([["2025-03-03", 600], ["2025-12-01", 900]]),
      [FX_TICKER]: series([["2025-03-01", 30]]),
    };
    const s = brokerageSleeve(txs, grid, prices, []);
    expect(s.flows).toEqual([{ date: "2025-03-03", amount: 2000 }]);
    expect(s.values.at(-1)).toBeCloseTo(3000);
  });
});

describe("retirementSleeve", () => {
  const entry = (month: number, contributions: number, balance: number): RetirementAccount =>
    ({ id: `401k-2025-${month}`, type: "401k", year: 2025, month, contributions, employerMatch: 0, balance, notes: "" });

  it("treats the first balance as an opening deposit and solves the return between balances", () => {
    const grid = buildGrid("2025-01-01");
    const warnings: string[] = [];
    const s = retirementSleeve("401k", [entry(1, 0, 1000), entry(2, 500, 1600)], grid, warnings);
    const jan = grid.indexOf("2025-01-31"), feb = grid.indexOf("2025-02-28");
    expect(s.values[jan]).toBe(1000);
    expect(s.values[feb]).toBe(1600);
    expect(s.values.at(-1)).toBe(1600); // held flat after the last entry
    expect(s.flows).toEqual([{ date: "2025-01-31", amount: 1000 }, { date: "2025-02-15", amount: 500 }]);
    expect(warnings.some((w) => w.includes("held flat"))).toBe(true);
  });

  it("warns about and skips $0 balances but keeps their contributions", () => {
    const grid = buildGrid("2025-01-01");
    const warnings: string[] = [];
    const s = retirementSleeve("401k", [entry(1, 0, 1000), entry(2, 500, 0), entry(3, 500, 2100)], grid, warnings);
    expect(s.flows.filter((f) => f.amount === 500)).toHaveLength(2);
    expect(warnings.some((w) => w.includes("$0"))).toBe(true);
  });
});
