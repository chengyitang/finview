import { describe, expect, it } from "vitest";
import { axisMoney, localISO, monthTick, num2, shortDate, twdAbs, usd, usdAbs, usdAbsCents, usdCents } from "@/lib/format";

describe("money formatting", () => {
  it("usd uses a true minus sign and grouping", () => {
    expect(usd(1234.4)).toBe("$1,234");
    expect(usd(-1234.6)).toBe("−$1,235");
    expect(usd(0)).toBe("$0");
    expect(usdCents(-5)).toBe("−$5.00");
    expect(usd(1234.567, 2)).toBe("$1,234.57");
  });

  it("abs variants drop the sign so callers can render it", () => {
    expect(usdAbs(-1500)).toBe("$1,500");
    expect(usdAbsCents(-0.5)).toBe("$0.50");
    expect(twdAbs(-300000)).toBe("NT$300,000");
  });

  it("num2 has no currency", () => {
    expect(num2(1234.5)).toBe("1,234.50");
  });
});

describe("axisMoney", () => {
  it.each([
    [0, "0"],
    [950, "950"],
    [1000, "1k"],
    [2500, "2.5k"],
    [48000, "48k"],
    [1_200_000, "1.2M"],
    [2_000_000, "2M"],
    [-2500, "-2.5k"],
  ])("%d → %s", (v, out) => expect(axisMoney(v)).toBe(out));
});

describe("dates", () => {
  it("formats ISO dates without timezone shifts", () => {
    expect(shortDate("2026-01-01")).toBe("Jan 1, 2026");
    expect(shortDate("2026-12-28")).toBe("Dec 28, 2026");
    expect(monthTick("2025-07-31")).toBe("Jul '25");
  });

  it("gives the local calendar day, not the UTC one", () => {
    expect(localISO(new Date(2026, 0, 1, 0, 5))).toBe("2026-01-01");   // just after local midnight
    expect(localISO(new Date(2026, 11, 31, 23, 55))).toBe("2026-12-31"); // just before
  });
});
