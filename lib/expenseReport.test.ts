import { describe, expect, it } from "vitest";
import { buildExpenseCSV, buildExpenseMarkdown, filterByRange, monthsInRange } from "@/lib/expenseReport";
import { ExpenseEntry, IncomeEntry } from "@/types";

const exp = (year: number, month: number, category: ExpenseEntry["category"], amountUSD: number, description = ""): ExpenseEntry =>
  ({ id: `${year}-${month}-${category}-${amountUSD}`, year, month, category, description, amountUSD });

describe("ranges", () => {
  it("lists months across a year boundary", () => {
    expect(monthsInRange({ year: 2025, month: 11 }, { year: 2026, month: 2 })).toEqual([
      { year: 2025, month: 11 }, { year: 2025, month: 12 }, { year: 2026, month: 1 }, { year: 2026, month: 2 },
    ]);
  });

  it("filters inclusively by month", () => {
    const es = [exp(2025, 10, "Food", 1), exp(2025, 11, "Food", 2), exp(2026, 2, "Food", 3), exp(2026, 3, "Food", 4)];
    expect(filterByRange(es, { year: 2025, month: 11 }, { year: 2026, month: 2 }).map((e) => e.amountUSD)).toEqual([2, 3]);
  });
});

describe("buildExpenseCSV", () => {
  it("escapes commas and quotes and sorts chronologically", () => {
    const csv = buildExpenseCSV({
      entries: [exp(2026, 2, "Food", 12.5, 'Dinner, "fancy"'), exp(2026, 1, "Housing", 2000, "Rent")],
      from: { year: 2026, month: 1 }, to: { year: 2026, month: 2 },
    });
    expect(csv).toBe(
      "Month,Category,Subcategory,Description,AmountUSD\n" +
      "2026-01,Housing,,Rent,2000.00\n" +
      '2026-02,Food,,"Dinner, ""fancy""",12.50\n'
    );
  });
});

describe("buildExpenseMarkdown", () => {
  const entries = [exp(2026, 1, "Housing", 2000), exp(2026, 1, "Food", 500), exp(2026, 2, "Food", 300)];
  const income: IncomeEntry[] = [{ id: "i", year: 2026, month: 1, category: "Salary", description: "", amountUSD: 5600 }];

  it("summarizes totals, months and spending vs income", () => {
    const md = buildExpenseMarkdown({ entries, income, from: { year: 2026, month: 1 }, to: { year: 2026, month: 2 } });
    expect(md).toContain("**Total spending:** $2,800.00 across 3 entries");
    expect(md).toContain("**Highest month:** Jan 2026 ($2,500.00)");
    expect(md).toContain("**Spending as % of income:** 50.0%");
    expect(md).toContain("| Housing | $2,000.00 | 71.4% |");
  });

  it("says so when the range has no expenses", () => {
    const md = buildExpenseMarkdown({ entries, income, from: { year: 2025, month: 1 }, to: { year: 2025, month: 3 } });
    expect(md).toContain("_No expenses recorded in this period._");
  });
});
