import { describe, expect, it } from "vitest";
import { aggregatePortfolio, computeCashFlow, detectCurrency, normalizeTicker } from "@/lib/portfolio";
import { Transaction } from "@/types";

let n = 0;
const tx = (date: string, ticker: string, type: Transaction["type"], shares: number, price: number, fee = 0): Transaction =>
  ({ id: `t${n++}`, date, ticker, stockName: "", type, shares, price, fee });

describe("tickers", () => {
  it("adds .TW to numeric (Taiwan) tickers and uppercases", () => {
    expect(normalizeTicker("2330")).toBe("2330.TW");
    expect(normalizeTicker(" aapl ")).toBe("AAPL");
    expect(normalizeTicker("0050")).toBe("0050.TW");
  });

  it("detects currency from the suffix", () => {
    expect(detectCurrency("2330.TW")).toBe("TWD");
    expect(detectCurrency("6488.TWO")).toBe("TWD");
    expect(detectCurrency("AAPL")).toBe("USD");
  });
});

describe("computeCashFlow", () => {
  it("is negative for buys (incl. fee), positive for sells (net of fee) and dividends", () => {
    expect(computeCashFlow(tx("2025-01-01", "AAPL", "Buy", 10, 100, 1))).toBe(-1001);
    expect(computeCashFlow(tx("2025-01-01", "AAPL", "Sell", 10, 100, 1))).toBe(999);
    expect(computeCashFlow(tx("2025-01-01", "AAPL", "Dividend", 0, 12.5))).toBe(12.5);
    expect(computeCashFlow(tx("2025-01-01", "AAPL", "Split", 10, 0))).toBe(0);
  });

  it("prefers an explicit non-zero cashFlow", () => {
    expect(computeCashFlow({ ...tx("2025-01-01", "AAPL", "Buy", 10, 100), cashFlow: -950 })).toBe(-950);
  });
});

describe("aggregatePortfolio", () => {
  it("tracks weighted average cost through buys and a partial sell", () => {
    const { active, closed } = aggregatePortfolio([
      tx("2025-01-01", "AAPL", "Buy", 10, 100),
      tx("2025-02-01", "AAPL", "Buy", 10, 200),
      tx("2025-03-01", "AAPL", "Sell", 5, 250),
    ], { AAPL: 300 }, 30, "USD");
    expect(closed).toHaveLength(0);
    const p = active[0];
    expect(p.shares).toBe(15);
    expect(p.avgCost).toBeCloseTo(150);
    expect(p.marketValue).toBeCloseTo(4500);
    expect(p.capitalGain).toBeCloseTo(2250);
    expect(p.realizedPL).toBeCloseTo(500); // sold 5 at 250 vs 150 average
  });

  it("resets cost basis after a full close and rebuy", () => {
    const { active } = aggregatePortfolio([
      tx("2025-01-01", "MSFT", "Buy", 10, 100),
      tx("2025-02-01", "MSFT", "Sell", 10, 150),
      tx("2025-03-01", "MSFT", "Buy", 5, 200),
    ], { MSFT: 220 }, 30, "USD");
    expect(active[0].shares).toBe(5);
    expect(active[0].avgCost).toBeCloseTo(200);
  });

  it("applies splits as extra shares at zero cost", () => {
    const { active } = aggregatePortfolio([
      tx("2024-01-01", "NVDA", "Buy", 10, 400),
      tx("2024-06-10", "NVDA", "Split", 90, 0),
    ], { NVDA: 50 }, 30, "USD");
    expect(active[0].shares).toBe(100);
    expect(active[0].avgCost).toBeCloseTo(40);
  });

  it("converts Taiwan holdings to USD for display", () => {
    const { active } = aggregatePortfolio([tx("2025-01-01", "2330", "Buy", 100, 500)], { "2330.TW": 600 }, 30, "USD");
    const p = active[0];
    expect(p.symbol).toBe("2330.TW");
    expect(p.currency).toBe("TWD");
    expect(p.marketValue).toBeCloseTo(2000);
    expect(p.avgCost).toBeCloseTo(500 / 30);
  });

  it("converts US holdings to TWD for display", () => {
    const { active } = aggregatePortfolio([tx("2025-01-01", "AAPL", "Buy", 1, 100)], { AAPL: 100 }, 32, "TWD");
    expect(active[0].marketValue).toBeCloseTo(3200);
  });

  it("moves fully sold positions to closed, with dividends counted separately", () => {
    const { active, closed } = aggregatePortfolio([
      tx("2025-01-01", "KO", "Buy", 10, 100),
      tx("2025-02-01", "KO", "Dividend", 0, 5),
      tx("2025-03-01", "KO", "Sell", 10, 120),
    ], {}, 30, "USD");
    expect(active).toHaveLength(0);
    expect(closed[0].realizedPL).toBeCloseTo(200);
    expect(closed[0].totalDividends).toBeCloseTo(5);
    expect(closed[0].totalReturn).toBeCloseTo(205);
    expect(closed[0].totalPct).toBeCloseTo(20);
  });
});
