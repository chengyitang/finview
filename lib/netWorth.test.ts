import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeNetWorth, isAsset, vehicleCurrentValue } from "@/lib/netWorth";
import { NetWorthItem, VehicleEntry } from "@/types";

// computeNetWorth reads other sections from localStorage; give it an in-memory one.
function stubStorage(data: Record<string, unknown>) {
  const store = new Map(Object.entries(data).map(([k, v]) => [k, JSON.stringify(v)]));
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
}

const item = (label: string, category: NetWorthItem["category"], amountUSD: number, currency: "USD" | "TWD" = "USD"): NetWorthItem =>
  ({ id: label, label, category, amountUSD, currency, updatedAt: "2026-12-01" });

describe("helpers", () => {
  it("classifies assets vs debts", () => {
    expect(isAsset("cash")).toBe(true);
    expect(isAsset("real_estate")).toBe(true);
    expect(isAsset("mortgage")).toBe(false);
    expect(isAsset("credit_card")).toBe(false);
  });

  it("values a vehicle at its average offer, or purchase price with none", () => {
    const v: VehicleEntry = { id: "v", label: "Car", purchasePrice: 30000, purchaseDate: "2024-01-01", offers: [] };
    expect(vehicleCurrentValue(v)).toBe(30000);
    expect(vehicleCurrentValue({ ...v, offers: [{ id: "a", date: "2026-01-01", amountUSD: 18000, source: "" }, { id: "b", date: "2026-02-01", amountUSD: 16000, source: "" }] })).toBe(17000);
  });
});

describe("computeNetWorth", () => {
  beforeEach(() => {
    stubStorage({
      fv_assets_history: { all: { 2025: 40000, 2026: 50000 }, TW: { 2026: 20000 }, US: { 2026: 30000 } },
      fv_retirement: [
        { id: "a", type: "401k", year: 2026, month: 10, contributions: 0, balance: 9000, notes: "" },
        { id: "b", type: "401k", year: 2026, month: 11, contributions: 0, balance: 10000, notes: "" },
        { id: "c", type: "HSA", year: 2026, month: 11, contributions: 0, balance: 3000, notes: "" },
      ],
      fv_crypto_snapshot: { valueUSD: 5000, updatedAt: "2026-12-28", holdings: { BTC: 0.05 } },
    });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("adds auto-pulled, manual and vehicle assets, minus debts", () => {
    const items = [item("Checking", "cash", 10000), item("TW bank", "cash", 300000, "TWD"), item("Card", "credit_card", 2000)];
    const vehicles: VehicleEntry[] = [{ id: "v", label: "Car", purchasePrice: 20000, purchaseDate: "2024-01-01", offers: [] }];
    const r = computeNetWorth(items, vehicles, 30);

    expect(r.portfolioYear).toBe(2026);       // latest year of the portfolio history
    expect(r.portfolioUSD).toBe(50000);
    expect(r.k401).toBe(10000);               // latest 401(k) entry, not the sum
    expect(r.retirementTotal).toBe(13000);
    expect(r.cryptoUSD).toBe(5000);
    expect(r.manualAssets).toBeCloseTo(20000); // 10k USD + NT$300k at 30
    expect(r.vehicleTotal).toBe(20000);
    expect(r.totalAssets).toBeCloseTo(108000);
    expect(r.totalLiabilities).toBe(2000);
    expect(r.netWorth).toBeCloseTo(106000);
    expect(r.debtToAsset).toBeCloseTo((2000 / 108000) * 100);
  });

  it("splits the portfolio into US and Taiwan and buckets the allocation", () => {
    const r = computeNetWorth([item("Checking", "cash", 10000)], [], 30);
    const alloc = Object.fromEntries(r.allocation.map((a) => [a.label, a.value]));
    expect(alloc["TW Stock"]).toBe(20000);
    expect(alloc["US Stock"]).toBe(30000);
    expect(alloc["Crypto"]).toBe(5000);
    expect(alloc["Cash"]).toBe(23000); // bank + retirement balances
    expect(alloc["Other"]).toBeUndefined(); // hidden when empty
  });
});
