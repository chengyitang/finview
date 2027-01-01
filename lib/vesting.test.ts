import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { calcTotalValue, getVestingEvents, splitVestedUnvested } from "@/lib/vesting";
import { formatDateISO, getAmazonReferenceDate } from "@/lib/referenceDate";
import { BUILTIN_COMPANIES } from "@/lib/companies";
import { Grant } from "@/types";

const company = (id: string) => BUILTIN_COMPANIES.find((c) => c.id === id)!;
const grant = (companyId: string, grantDate: string, totalShares: number): Grant => ({ id: "g", companyId, grantDate, totalShares });

describe("getVestingEvents", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 28, 12)); }); // Dec 28 2026, local noon
  afterEach(() => { vi.useRealTimers(); });

  it("follows Amazon's 5/15/20/20/20/20 schedule", () => {
    const evs = getVestingEvents(grant("amazon", "2025-01-15", 100), company("amazon"));
    expect(evs.map((e) => e.vestDate)).toEqual([
      "2026-01-15", "2027-01-15", "2027-07-15", "2028-01-15", "2028-07-15", "2029-01-15",
    ]);
    expect(evs.map((e) => e.shares)).toEqual([5, 15, 20, 20, 20, 20]);
    expect(evs.map((e) => e.vested)).toEqual([true, false, false, false, false, false]);
  });

  it("keeps the calendar day across daylight-saving changes (US timezones)", () => {
    // 18 months from a winter grant lands in summer; must not slip to the 14th.
    const evs = getVestingEvents(grant("google", "2025-01-15", 160), company("google"));
    expect(evs[1].vestDate).toBe("2026-07-15");
  });

  it("counts a vest as vested on its vest day", () => {
    vi.setSystemTime(new Date(2026, 0, 15, 0, 5)); // 00:05 local on the vest day
    const evs = getVestingEvents(grant("amazon", "2025-01-15", 100), company("amazon"));
    expect(evs[0].vested).toBe(true);
    vi.setSystemTime(new Date(2026, 0, 14, 23, 55));
    expect(getVestingEvents(grant("amazon", "2025-01-15", 100), company("amazon"))[0].vested).toBe(false);
  });

  it("splits and values vested vs unvested shares", () => {
    const evs = getVestingEvents(grant("amazon", "2025-01-15", 100), company("amazon"));
    const { vested, unvested } = splitVestedUnvested(evs);
    expect(vested).toHaveLength(1);
    expect(unvested).toHaveLength(5);
    const v = calcTotalValue(evs, 200);
    expect(v.vestedShares).toBe(5);
    expect(v.unvestedShares).toBe(95);
    expect(v.vestedValue).toBe(1000);
    expect(v.totalValue).toBe(20000);
  });
});

describe("getAmazonReferenceDate", () => {
  const local = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

  it("uses the prior month's 15th when it is a Friday", () => {
    expect(local(getAmazonReferenceDate(new Date(2025, 8, 2)))).toEqual([2025, 8, 15]); // Aug 15 2025 = Fri
  });

  it("otherwise steps back to the Friday before the prior month's 15th", () => {
    expect(local(getAmazonReferenceDate(new Date(2025, 3, 1)))).toEqual([2025, 3, 14]); // Mar 15 2025 = Sat
    expect(local(getAmazonReferenceDate(new Date(2025, 5, 9)))).toEqual([2025, 5, 9]);  // May 15 2025 = Thu
  });

  it("formats the reference date as its local calendar day", () => {
    expect(formatDateISO(getAmazonReferenceDate(new Date(2025, 8, 2)))).toBe("2025-08-15");
  });

  it("wraps January to the previous December", () => {
    expect(local(getAmazonReferenceDate(new Date(2026, 0, 5)))).toEqual([2025, 12, 12]); // Dec 15 2025 = Mon
  });
});
