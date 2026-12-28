import { AssetCategory, NetWorthItem, VehicleEntry } from "@/types";
import { loadAssetsHistory, loadCryptoSnapshot, loadRetirement } from "@/lib/storage";

export const ASSET_CATEGORIES: AssetCategory[] = ["cash", "real_estate", "vehicle", "rsu_equity", "other_asset"];

export function isAsset(cat: string): boolean {
  return ASSET_CATEGORIES.includes(cat as AssetCategory);
}

export function vehicleCurrentValue(v: VehicleEntry): number {
  if (v.offers.length === 0) return v.purchasePrice;
  return v.offers.reduce((s, o) => s + o.amountUSD, 0) / v.offers.length;
}

/** Net worth from manual items + vehicles + values auto-pulled from other sections (browser only). */
export function computeNetWorth(items: NetWorthItem[], vehicles: VehicleEntry[], fxRate: number) {
  const assetsHistory = loadAssetsHistory();
  const allYears = Object.keys(assetsHistory.all ?? {}).map(Number).sort((a, b) => b - a);
  const portfolioYear = allYears[0] ?? null;
  const portfolioUSD = portfolioYear ? (assetsHistory.all[portfolioYear] ?? 0) : 0;

  const retEntries = loadRetirement();
  const latestBalance = (type: string) =>
    [...retEntries.filter((e) => e.type === type)]
      .sort((a, b) => b.year - a.year || (b.month ?? 12) - (a.month ?? 12))[0]?.balance ?? 0;
  const k401 = latestBalance("401k");
  const hsa = latestBalance("HSA");
  const ira = latestBalance("IRA");
  const retirementTotal = k401 + hsa + ira;

  const cryptoSnap = loadCryptoSnapshot();
  const cryptoUSD = cryptoSnap && cryptoSnap.valueUSD > 0 ? cryptoSnap.valueUSD : 0;

  const itemToUSD = (item: NetWorthItem) => (item.currency === "TWD" ? item.amountUSD / fxRate : item.amountUSD);
  const manualByCategory = (cats: AssetCategory[]) =>
    items.filter((i) => cats.includes(i.category as AssetCategory)).reduce((s, i) => s + itemToUSD(i), 0);

  const vehicleTotal = vehicles.reduce((s, v) => s + vehicleCurrentValue(v), 0);
  const manualAssets = items.filter((i) => isAsset(i.category)).reduce((s, i) => s + itemToUSD(i), 0);
  const totalLiabilities = items.filter((i) => !isAsset(i.category)).reduce((s, i) => s + itemToUSD(i), 0);
  const autoAssets = portfolioUSD + retirementTotal + cryptoUSD;
  const totalAssets = autoAssets + vehicleTotal + manualAssets;
  const netWorth = totalAssets - totalLiabilities;
  const debtToAsset = totalAssets > 0 ? (totalLiabilities / totalAssets) * 100 : 0;

  // TW is stored in USD; US is derived so the split always sums to the portfolio total
  const twStockUSD = portfolioYear ? (assetsHistory.TW?.[portfolioYear] ?? 0) : 0;
  const usStockUSD = portfolioUSD - twStockUSD;
  const allocation = [
    { label: "US Stock", value: usStockUSD + manualByCategory(["rsu_equity"]), color: "#6366f1", note: "Portfolio + RSU / Equity entries" },
    { label: "TW Stock", value: twStockUSD, color: "#22d3ee", note: "Portfolio (.TW tickers)" },
    { label: "Crypto", value: cryptoUSD, color: "#f59e0b", note: "OKX snapshot" },
    { label: "Cash", value: manualByCategory(["cash"]) + retirementTotal, color: "#10b981", note: "Bank accounts + 401(k), HSA, IRA" },
    { label: "Physical Assets", value: vehicleTotal + manualByCategory(["vehicle", "real_estate"]), color: "#a78bfa", note: "Vehicles + Real Estate" },
    { label: "Other", value: manualByCategory(["other_asset"]), color: "#94a3b8", note: "Other Asset entries" },
  ].filter((row) => row.label !== "Other" || row.value > 0);

  return {
    portfolioUSD, portfolioYear, k401, hsa, ira, retirementTotal, cryptoSnap, cryptoUSD,
    vehicleTotal, manualAssets, totalLiabilities, autoAssets, totalAssets, netWorth, debtToAsset,
    twStockUSD, usStockUSD, allocation, itemToUSD, manualByCategory,
    cashUSD: manualByCategory(["cash"]),
  };
}
