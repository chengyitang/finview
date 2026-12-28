"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { NetWorthItem, NetWorthSnapshot, AssetCategory, LiabilityCategory, VehicleEntry, VehicleOffer } from "@/types";
import {
  loadNetWorthItems, saveNetWorthItems,
  loadNetWorthHistory, saveNetWorthHistory,
  loadVehicles, saveVehicles,
} from "@/lib/storage";
import { useLayout } from "@/components/layout/LayoutContext";
import Icon, { IconName } from "@/components/ui/Icon";
import { computeNetWorth, isAsset, vehicleCurrentValue } from "@/lib/netWorth";
import {
  AreaChart, Area, LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";

const ASSET_CATEGORIES: AssetCategory[] = ["cash", "real_estate", "vehicle", "rsu_equity", "other_asset"];
const LIABILITY_CATEGORIES: LiabilityCategory[] = ["mortgage", "student_loan", "auto_loan", "credit_card", "other_liability"];

const CATEGORY_LABELS: Record<string, string> = {
  cash: "Cash / Bank",
  real_estate: "Real Estate",
  vehicle: "Vehicle",
  rsu_equity: "RSU / Equity",
  other_asset: "Other Asset",
  mortgage: "Mortgage",
  student_loan: "Student Loan",
  auto_loan: "Auto Loan",
  credit_card: "Credit Card",
  other_liability: "Other Liability",
};

const CATEGORY_ICON: Record<string, IconName> = {
  cash: "wallet", real_estate: "home", vehicle: "grid", rsu_equity: "gift", other_asset: "sparkles",
  mortgage: "home", student_loan: "income", auto_loan: "grid", credit_card: "wallet", other_liability: "info",
};

const fmt = (n: number) =>
  `$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const fmt2 = (n: number) =>
  `$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtTWD = (n: number) =>
  `NT$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
const signed = (n: number) => `${n >= 0 ? "+" : "−"}${fmt(n)}`;
const compact = (v: number) =>
  Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${(v / 1_000).toFixed(0)}k`;
const shortDate = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

function vehicleChartData(v: VehicleEntry) {
  const byDate: Record<string, number[]> = {};
  for (const o of v.offers) {
    if (!byDate[o.date]) byDate[o.date] = [];
    byDate[o.date].push(o.amountUSD);
  }
  return [
    { date: v.purchaseDate, value: v.purchasePrice },
    ...Object.entries(byDate)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, amounts]) => ({
        date,
        value: Math.round(amounts.reduce((s, a) => s + a, 0) / amounts.length),
      })),
  ];
}


const TODAY = new Date().toISOString().slice(0, 10);
const EMPTY_VEHICLE_FORM = { label: "", purchasePrice: "", purchaseDate: TODAY };
const EMPTY_OFFER_FORM = { date: TODAY, source: "", amount: "" };
const EMPTY_FORM = { label: "", category: "cash" as AssetCategory | LiabilityCategory, amount: "", currency: "USD" as "USD" | "TWD", notes: "" };
type Range = "6m" | "1y" | "all";

export default function NetWorthPage() {
  const { hideValues } = useLayout();
  const m = (s: string) => (hideValues ? "••••" : s);
  const [items, setItems] = useState<NetWorthItem[]>([]);
  const [history, setHistory] = useState<NetWorthSnapshot[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState(EMPTY_FORM);
  const [fxRate, setFxRate] = useState(30);
  const [range, setRange] = useState<Range>("1y");
  const [form, setForm] = useState(EMPTY_FORM);

  // Vehicle state
  const [vehicles, setVehicles] = useState<VehicleEntry[]>([]);
  const [showAddVehicle, setShowAddVehicle] = useState(false);
  const [vehicleForm, setVehicleForm] = useState(EMPTY_VEHICLE_FORM);
  const [expandedVehicleId, setExpandedVehicleId] = useState<string | null>(null);
  const [addOfferVehicleId, setAddOfferVehicleId] = useState<string | null>(null);
  const [offerForm, setOfferForm] = useState(EMPTY_OFFER_FORM);

  useEffect(() => {
    queueMicrotask(() => {
      setItems(loadNetWorthItems());
      setHistory(loadNetWorthHistory());
      setVehicles(loadVehicles());
      setLoaded(true);
    });
    fetch("/api/fx").then((r) => r.json()).then((d) => { if (d.rate) setFxRate(d.rate); }).catch(() => {});
  }, []);

  const {
    portfolioUSD, portfolioYear, k401, hsa, ira, retirementTotal, cryptoSnap, cryptoUSD,
    vehicleTotal, totalLiabilities, totalAssets, netWorth, debtToAsset, allocation, itemToUSD,
  } = computeNetWorth(items, vehicles, fxRate);

  useEffect(() => {
    if (!loaded) return;
    if (totalAssets === 0 && totalLiabilities === 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const snapshot: NetWorthSnapshot = { date: today, netWorth, totalAssets, totalLiabilities };
    setHistory((prev) => {
      const filtered = prev.filter((s) => s.date !== today);
      const updated = [...filtered, snapshot].sort((a, b) => a.date.localeCompare(b.date));
      saveNetWorthHistory(updated);
      return updated;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, items, vehicles, portfolioUSD, retirementTotal, cryptoUSD, fxRate]);

  function openNewItem(category: AssetCategory | LiabilityCategory = "cash") {
    setForm({ ...EMPTY_FORM, category });
    setShowForm(true);
    setShowAddVehicle(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Inline row editing — independent of the "Add asset or debt" form.
  function startEditItem(item: NetWorthItem) {
    setEditingItemId(item.id);
    setEditForm({ label: item.label, category: item.category, amount: String(item.amountUSD), currency: item.currency ?? "USD", notes: item.notes ?? "" });
  }

  function saveEditItem() {
    const f = editForm;
    if (!f.label || !f.amount || isNaN(Number(f.amount))) return;
    const today = new Date().toISOString().slice(0, 10);
    const updated = items.map((i) =>
      i.id === editingItemId
        ? { ...i, label: f.label, category: f.category, amountUSD: parseFloat(f.amount), currency: f.currency, notes: f.notes || undefined, updatedAt: today }
        : i
    );
    setItems(updated);
    saveNetWorthItems(updated);
    setEditingItemId(null);
  }

  function editKeys(ev: React.KeyboardEvent) {
    if (ev.key === "Enter") { ev.preventDefault(); saveEditItem(); }
    else if (ev.key === "Escape") setEditingItemId(null);
  }

  function closeForm() {
    setForm(EMPTY_FORM);
    setShowForm(false);
  }

  function saveItem() {
    if (!form.label || !form.amount || isNaN(Number(form.amount))) return;
    const today = new Date().toISOString().slice(0, 10);
    {
      const item: NetWorthItem = {
        id: crypto.randomUUID(),
        label: form.label,
        category: form.category,
        amountUSD: parseFloat(form.amount),
        currency: form.currency,
        notes: form.notes || undefined,
        updatedAt: today,
      };
      const updated = [...items, item];
      setItems(updated);
      saveNetWorthItems(updated);
      setForm({ ...EMPTY_FORM, category: form.category, currency: form.currency });
    }
  }

  function removeItem(id: string) {
    const updated = items.filter((i) => i.id !== id);
    setItems(updated);
    saveNetWorthItems(updated);
  }

  // Vehicle functions
  function addVehicle() {
    if (!vehicleForm.label || !vehicleForm.purchasePrice || !vehicleForm.purchaseDate) return;
    const v: VehicleEntry = {
      id: crypto.randomUUID(),
      label: vehicleForm.label,
      purchasePrice: parseFloat(vehicleForm.purchasePrice),
      purchaseDate: vehicleForm.purchaseDate,
      offers: [],
    };
    const updated = [...vehicles, v];
    setVehicles(updated);
    saveVehicles(updated);
    setVehicleForm(EMPTY_VEHICLE_FORM);
    setShowAddVehicle(false);
  }

  function removeVehicle(id: string) {
    const updated = vehicles.filter((v) => v.id !== id);
    setVehicles(updated);
    saveVehicles(updated);
    if (expandedVehicleId === id) setExpandedVehicleId(null);
    if (addOfferVehicleId === id) setAddOfferVehicleId(null);
  }

  function addOffer(vehicleId: string) {
    if (!offerForm.amount || isNaN(parseFloat(offerForm.amount))) return;
    const offer: VehicleOffer = {
      id: crypto.randomUUID(),
      date: offerForm.date,
      source: offerForm.source.trim(),
      amountUSD: parseFloat(offerForm.amount),
    };
    const updated = vehicles.map((v) =>
      v.id === vehicleId ? { ...v, offers: [...v.offers, offer] } : v
    );
    setVehicles(updated);
    saveVehicles(updated);
    setOfferForm(EMPTY_OFFER_FORM);
    setAddOfferVehicleId(null);
  }

  function removeOffer(vehicleId: string, offerId: string) {
    const updated = vehicles.map((v) =>
      v.id === vehicleId ? { ...v, offers: v.offers.filter((o) => o.id !== offerId) } : v
    );
    setVehicles(updated);
    saveVehicles(updated);
  }

  // ── History chart ──
  const cutoff = (() => {
    if (range === "all") return "";
    const d = new Date();
    d.setMonth(d.getMonth() - (range === "6m" ? 6 : 12));
    return d.toISOString().slice(0, 10);
  })();
  const inRange = history.filter((s) => s.date >= cutoff);
  const spanDays = inRange.length > 1
    ? (new Date(inRange[inRange.length - 1].date).getTime() - new Date(inRange[0].date).getTime()) / 86_400_000
    : 0;
  // Daily points for a short history, month-end points once it spans a few months.
  const points = (() => {
    if (spanDays <= 92) return inRange;
    const byMonth: Record<string, NetWorthSnapshot> = {};
    for (const s of inRange) {
      const mo = s.date.slice(0, 7);
      if (!byMonth[mo] || s.date > byMonth[mo].date) byMonth[mo] = s;
    }
    return Object.values(byMonth).sort((a, b) => a.date.localeCompare(b.date));
  })();
  const chartData = points.map((s) => ({ date: s.date, value: s.netWorth }));
  const first = inRange[0];
  const change = first && inRange.length > 1 ? netWorth - first.netWorth : null;
  const changePct = change != null && first.netWorth !== 0 ? (change / Math.abs(first.netWorth)) * 100 : null;
  const tickFmt = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString("en-US", spanDays <= 92 ? { month: "short", day: "numeric" } : { month: "short", year: "2-digit" });

  // ── Balance sheet ──
  const manualAssets = items.filter((i) => isAsset(i.category));
  const liabilities = items.filter((i) => !isAsset(i.category));
  const autoRows = [
    { label: "Stock portfolio", sub: portfolioYear ? `Year-end value, ${portfolioYear}` : "No data yet", value: portfolioUSD, href: "/investment/portfolio", icon: "chart" as IconName },
    { label: "Crypto", sub: cryptoSnap ? `OKX · ${cryptoSnap.updatedAt}` : "No data yet", value: cryptoUSD, href: "/investment/crypto", icon: "bitcoin" as IconName },
    { label: "401(k)", sub: "Latest balance", value: k401, href: "/retirement/401k", icon: "piggy" as IconName },
    { label: "HSA", sub: "Latest balance", value: hsa, href: "/retirement/hsa", icon: "heart" as IconName },
    { label: "IRA / Roth IRA", sub: "Latest balance", value: ira, href: "/retirement/ira", icon: "shield" as IconName },
  ];
  const autoTotal = autoRows.reduce((s, r) => s + r.value, 0);
  const manualAssetTotal = manualAssets.reduce((s, i) => s + itemToUSD(i), 0);
  const allocRows = allocation.filter((a) => a.value > 0);
  const allocMax = Math.max(0, ...allocRows.map((a) => a.value));
  const isEmpty = loaded && totalAssets === 0 && totalLiabilities === 0;

  function itemRow(item: NetWorthItem) {
    const asset = isAsset(item.category);
    if (editingItemId === item.id) {
      return (
        <li key={item.id} className="px-5 sm:px-6 py-3 bg-accent-soft/60" onKeyDown={editKeys}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input type="text" aria-label="Name" placeholder="Name" autoFocus value={editForm.label}
              onChange={(e) => setEditForm((f) => ({ ...f, label: e.target.value }))} className="input py-1.5!" />
            <select aria-label="Category" value={editForm.category}
              onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value as AssetCategory | LiabilityCategory }))} className="input py-1.5!">
              <optgroup label="Assets">
                {ASSET_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </optgroup>
              <optgroup label="Liabilities">
                {LIABILITY_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
              </optgroup>
            </select>
            <div className="flex gap-2">
              <input type="number" inputMode="decimal" aria-label="Amount" placeholder="0" value={editForm.amount}
                onChange={(e) => setEditForm((f) => ({ ...f, amount: e.target.value }))} className="input py-1.5! min-w-0 tabular-nums" />
              <div className="segmented shrink-0">
                {(["USD", "TWD"] as const).map((c) => (
                  <button key={c} data-active={editForm.currency === c} onClick={() => setEditForm((f) => ({ ...f, currency: c }))}>{c}</button>
                ))}
              </div>
            </div>
            <input type="text" aria-label="Notes" placeholder="Notes (optional)" value={editForm.notes}
              onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))} className="input py-1.5!" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button onClick={saveEditItem} className="btn-primary btn-sm"><Icon name="check" className="w-3.5 h-3.5" />Save</button>
            <button onClick={() => setEditingItemId(null)} className="btn-ghost btn-sm">Cancel</button>
            <span className="hidden sm:inline text-xs text-subtle ml-1">Enter to save · Esc to cancel</span>
          </div>
        </li>
      );
    }
    return (
      <li key={item.id} className="group flex items-center gap-3 px-5 sm:px-6 py-3 hover:bg-surface-2/60">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${asset ? "bg-surface-2 text-muted" : "bg-neg-soft text-neg"}`}>
          <Icon name={CATEGORY_ICON[item.category] ?? "wallet"} className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium truncate">{item.label}</p>
          <p className="text-xs text-subtle truncate">
            {CATEGORY_LABELS[item.category]}{item.notes ? ` · ${item.notes}` : ""} · updated {shortDate(item.updatedAt)}
          </p>
        </div>
        <div className="text-right">
          <p className={`text-sm font-semibold tabular-nums ${asset ? "" : "text-neg"}`}>
            {asset ? "" : "−"}{m(item.currency === "TWD" ? fmtTWD(item.amountUSD) : fmt(item.amountUSD))}
          </p>
          {item.currency === "TWD" && <p className="text-xs text-subtle tabular-nums">≈ {m(fmt(item.amountUSD / fxRate))}</p>}
        </div>
        <div className="flex w-16 shrink-0 justify-end sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
          <button onClick={() => startEditItem(item)} aria-label="Edit" className="icon-btn h-8 w-8 hover:text-accent">
            <Icon name="pencil" className="w-4 h-4" />
          </button>
          <button onClick={() => removeItem(item.id)} aria-label="Delete" className="icon-btn h-8 w-8 hover:text-neg">
            <Icon name="x" className="w-4 h-4" />
          </button>
        </div>
      </li>
    );
  }

  return (
    <div className="page max-w-6xl">
      <div className="mb-6 sm:mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Net Worth</h1>
          <p className="page-sub">Everything you own minus everything you owe, in USD.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setShowAddVehicle(!showAddVehicle); setShowForm(false); setVehicleForm(EMPTY_VEHICLE_FORM); }} className="btn-secondary">
            Add vehicle
          </button>
          <button onClick={() => (showForm ? closeForm() : openNewItem())} className="btn-primary">
            <Icon name="plus" className="w-4 h-4" />Add asset or debt
          </button>
        </div>
      </div>

      {/* Add / edit item */}
      {showForm && (
        <section className="card p-5 sm:p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <p className="card-title">Add asset or debt</p>
            <button onClick={closeForm} className="icon-btn h-8 w-8" aria-label="Close"><Icon name="x" className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="label">Name</label>
              <input type="text" placeholder="e.g. Checking account" value={form.label}
                onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))} className="input" />
            </div>
            <div>
              <label className="label">Category</label>
              <select value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as AssetCategory | LiabilityCategory }))} className="input">
                <optgroup label="Assets">
                  {ASSET_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
                </optgroup>
                <optgroup label="Liabilities">
                  {LIABILITY_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
                </optgroup>
              </select>
            </div>
            <div>
              <label className="label">Amount</label>
              <div className="flex gap-2">
                <input type="number" inputMode="decimal" placeholder="0" value={form.amount}
                  onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                  onKeyDown={(e) => e.key === "Enter" && saveItem()} className="input" />
                <div className="segmented shrink-0">
                  {(["USD", "TWD"] as const).map((c) => (
                    <button key={c} data-active={form.currency === c} onClick={() => setForm((f) => ({ ...f, currency: c }))}>{c}</button>
                  ))}
                </div>
              </div>
            </div>
            <div>
              <label className="label">Notes (optional)</label>
              <input type="text" placeholder="e.g. Chase Savings" value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                onKeyDown={(e) => e.key === "Enter" && saveItem()} className="input" />
            </div>
          </div>
          <p className="mt-3 text-xs text-subtle">
            {isAsset(form.category) ? "Counts toward your assets." : "Counts as debt and is subtracted from net worth."}
            {form.currency === "TWD" ? ` Converted at ${fxRate.toFixed(2)} TWD per USD.` : ""}
          </p>
          <div className="flex gap-2 mt-4">
            <button onClick={saveItem} className="btn-primary">Add</button>
          </div>
        </section>
      )}

      {/* Add vehicle */}
      {showAddVehicle && (
        <section className="card p-5 sm:p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <p className="card-title">Add vehicle</p>
            <button onClick={() => setShowAddVehicle(false)} className="icon-btn h-8 w-8" aria-label="Close"><Icon name="x" className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="label">Vehicle</label>
              <input type="text" placeholder="2021 Tesla Model 3" value={vehicleForm.label}
                onChange={(e) => setVehicleForm((f) => ({ ...f, label: e.target.value }))} className="input" />
            </div>
            <div>
              <label className="label">Purchase price (USD)</label>
              <input type="number" inputMode="decimal" placeholder="45000" value={vehicleForm.purchasePrice}
                onChange={(e) => setVehicleForm((f) => ({ ...f, purchasePrice: e.target.value }))} className="input" />
            </div>
            <div>
              <label className="label">Purchase date</label>
              <input type="date" value={vehicleForm.purchaseDate}
                onChange={(e) => setVehicleForm((f) => ({ ...f, purchaseDate: e.target.value }))} className="input" />
            </div>
          </div>
          <p className="mt-3 text-xs text-subtle">Its value is the purchase price until you log a dealer offer; then it&apos;s the average of your offers.</p>
          <button onClick={addVehicle} className="mt-4 btn-primary">Add vehicle</button>
        </section>
      )}

      {isEmpty ? (
        <section className="card p-8 sm:p-12 text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent">
            <Icon name="wallet" className="w-6 h-6" />
          </div>
          <p className="font-semibold">Nothing to add up yet</p>
          <p className="mt-1 text-sm text-muted max-w-md mx-auto">
            Investments, crypto and retirement balances show up here on their own once you add them on their pages. Add bank accounts, property and debts here.
          </p>
          <button onClick={() => openNewItem()} className="mt-5 btn-primary"><Icon name="plus" className="w-4 h-4" />Add a bank account</button>
        </section>
      ) : (
        <>
          {/* Hero */}
          <section className="card relative overflow-hidden p-5 sm:p-7 mb-6">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_90%_at_100%_0%,var(--accent-soft),transparent)]" />
            <div className="relative grid gap-6 lg:grid-cols-[1fr_1.5fr] lg:items-center">
              <div>
                <p className="kicker">Net worth</p>
                <p className={`mt-2 text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums ${netWorth < 0 ? "text-neg" : ""}`}>
                  {loaded ? m(`${netWorth < 0 ? "−" : ""}${fmt(netWorth)}`) : <span className="inline-block h-11 w-56 rounded-xl bg-surface-2 animate-pulse" />}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2 min-h-6">
                  {change != null && (
                    <>
                      <span className={change > 0 ? "chip-pos" : change < 0 ? "chip-neg" : "chip"}>
                        <Icon name={change >= 0 ? "trendUp" : "trendDown"} className="w-3.5 h-3.5" />
                        {m(signed(change))}{changePct != null ? ` · ${changePct >= 0 ? "+" : "−"}${Math.abs(changePct).toFixed(1)}%` : ""}
                      </span>
                      <span className="text-xs text-subtle">since {shortDate(first.date)}</span>
                    </>
                  )}
                </div>
                <div className="mt-6">
                  <div className="flex h-2.5 rounded-full overflow-hidden bg-surface-3 gap-0.5">
                    <div style={{ width: `${totalAssets > 0 ? Math.max(0, 100 - debtToAsset) : 0}%`, background: "var(--series-1)" }} />
                    <div style={{ width: `${Math.min(100, debtToAsset)}%`, background: "var(--series-2)" }} />
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-4 text-sm">
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-subtle">
                        <span className="h-2 w-2 rounded-full" style={{ background: "var(--series-1)" }} />Assets
                      </dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">{m(fmt(totalAssets))}</dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-subtle">
                        <span className="h-2 w-2 rounded-full" style={{ background: "var(--series-2)" }} />Debt
                      </dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">{m(fmt(totalLiabilities))}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-subtle">Debt ratio</dt>
                      <dd className={`mt-0.5 font-semibold tabular-nums ${debtToAsset > 50 ? "text-neg" : ""}`}>
                        {totalAssets > 0 ? `${debtToAsset.toFixed(1)}%` : "—"}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-3 mb-2">
                  <p className="text-xs text-subtle">Net worth over time</p>
                  <div className="segmented">
                    {([["6m", "6M"], ["1y", "1Y"], ["all", "All"]] as const).map(([k, l]) => (
                      <button key={k} data-active={range === k} onClick={() => setRange(k)}>{l}</button>
                    ))}
                  </div>
                </div>
                <div className="h-48 sm:h-56 -ml-2">
                  {chartData.length > 1 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                        <defs>
                          <linearGradient id="nwGrow" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} />
                            <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} strokeDasharray="3 3" />
                        <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={28} tickFormatter={tickFmt} />
                        <YAxis tickLine={false} axisLine={false} width={44} domain={["auto", "auto"]}
                          tickFormatter={(v) => (hideValues ? "" : compact(v))} />
                        <Tooltip labelFormatter={(l) => shortDate(String(l))} formatter={(v) => [m(fmt2(Number(v))), "Net worth"]} />
                        <Area type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2.25} fill="url(#nwGrow)"
                          dot={chartData.length <= 24 ? { r: 3, fill: "var(--accent)", strokeWidth: 0 } : false} activeDot={{ r: 5 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="grid h-full place-items-center rounded-2xl border border-dashed border-line px-6 text-center text-xs text-subtle">
                      FinView saves a snapshot each day you open this page. Come back tomorrow to start seeing a trend.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>

          <div className="grid gap-4 sm:gap-6 lg:grid-cols-3 lg:items-start">
            <div className="space-y-4 sm:space-y-6 lg:col-span-2">
              {/* Assets */}
              <section className="card overflow-hidden">
                <div className="flex items-baseline justify-between px-5 sm:px-6 pt-5 pb-3">
                  <p className="card-title">Assets</p>
                  <p className="text-sm font-semibold tabular-nums">{m(fmt(totalAssets))}</p>
                </div>

                <div className="flex items-center justify-between px-5 sm:px-6 py-2 bg-surface-2/60 border-y border-line">
                  <p className="kicker">Tracked automatically</p>
                  <p className="text-xs text-subtle tabular-nums">{m(fmt(autoTotal))}</p>
                </div>
                <ul className="divide-y divide-line">
                  {autoRows.map((r) => (
                    <li key={r.label}>
                      <Link href={r.href} className="group flex items-center gap-3 px-5 sm:px-6 py-3 hover:bg-surface-2/60">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent">
                          <Icon name={r.icon} className="w-4 h-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">{r.label}</p>
                          <p className="text-xs text-subtle truncate">{r.sub}</p>
                        </div>
                        <p className={`text-sm font-semibold tabular-nums ${r.value > 0 ? "" : "text-subtle"}`}>{r.value > 0 ? m(fmt(r.value)) : "—"}</p>
                        <span className="flex w-16 shrink-0 justify-end pr-2"><Icon name="chevronRight" className="w-4 h-4 text-subtle group-hover:text-fg transition-colors" /></span>
                      </Link>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center justify-between px-5 sm:px-6 py-2 bg-surface-2/60 border-y border-line">
                  <p className="kicker">Cash, property & other</p>
                  <p className="text-xs text-subtle tabular-nums">{m(fmt(manualAssetTotal + vehicleTotal))}</p>
                </div>
                {manualAssets.length === 0 && vehicles.length === 0 ? (
                  <div className="px-5 sm:px-6 py-5 text-sm text-subtle">
                    Bank accounts, property and vehicles go here.{" "}
                    <button onClick={() => openNewItem("cash")} className="text-accent hover:underline">Add one</button>
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {manualAssets.map(itemRow)}
                    {vehicles.map((v) => {
                      const currentVal = vehicleCurrentValue(v);
                      const deprPct = v.purchasePrice > 0 ? ((currentVal - v.purchasePrice) / v.purchasePrice) * 100 : 0;
                      const open = expandedVehicleId === v.id;
                      const addingOffer = addOfferVehicleId === v.id;
                      const chartPoints = vehicleChartData(v);
                      return (
                        <li key={v.id}>
                          <div className="group flex items-center gap-3 px-5 sm:px-6 py-3 hover:bg-surface-2/60 cursor-pointer"
                            onClick={() => setExpandedVehicleId(open ? null : v.id)}>
                            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted">
                              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
                                <path d="M5 17h14M6 17v2M18 17v2M4 13l2-5a2 2 0 0 1 1.9-1.4h8.2A2 2 0 0 1 18 8l2 5v4H4Z" /><circle cx="8" cy="13.5" r=".6" /><circle cx="16" cy="13.5" r=".6" />
                              </svg>
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium truncate">{v.label}</p>
                              <p className="text-xs text-subtle truncate">
                                Vehicle · {v.offers.length === 0 ? "purchase price" : v.offers.length === 1 ? "1 offer" : `avg of ${v.offers.length} offers`}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-sm font-semibold tabular-nums">{m(fmt(currentVal))}</p>
                              {v.offers.length > 0 && (
                                <p className={`text-xs tabular-nums ${deprPct < 0 ? "text-neg" : "text-pos"}`}>
                                  {deprPct >= 0 ? "+" : "−"}{Math.abs(deprPct).toFixed(1)}% vs purchase
                                </p>
                              )}
                            </div>
                            <span className="flex w-16 shrink-0 justify-end pr-2"><Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${open ? "" : "-rotate-90"}`} /></span>
                          </div>
                          {open && (
                            <div className="px-5 sm:px-6 pb-5 pt-1 bg-surface-2/30">
                              <p className="text-xs text-subtle mb-3">Bought {shortDate(v.purchaseDate)} for {m(fmt(v.purchasePrice))}</p>
                              {chartPoints.length >= 2 && (
                                <div className="h-44 -ml-2 mb-4">
                                  <ResponsiveContainer width="100%" height="100%">
                                    <LineChart data={chartPoints} margin={{ top: 12, right: 12, left: 0, bottom: 0 }}>
                                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                                      <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={24} tickFormatter={(d: string) => d.slice(0, 7)} />
                                      <YAxis tickLine={false} axisLine={false} width={40} domain={["auto", "auto"]}
                                        tickFormatter={(val) => (hideValues ? "" : `${(val / 1000).toFixed(0)}k`)} />
                                      <Tooltip labelFormatter={(l) => shortDate(String(l))} formatter={(val) => [m(fmt(Number(val))), "Value"]} />
                                      <ReferenceLine y={v.purchasePrice} stroke="var(--muted)" strokeDasharray="4 3"
                                        label={{ value: "Purchase price", position: "insideTopRight", fontSize: 10, fill: "var(--muted)" }} />
                                      <Line type="monotone" dataKey="value" stroke="var(--series-2)" strokeWidth={2}
                                        dot={{ fill: "var(--series-2)", r: 3.5, strokeWidth: 0 }} activeDot={{ r: 5 }} />
                                    </LineChart>
                                  </ResponsiveContainer>
                                </div>
                              )}
                              {v.offers.length > 0 ? (
                                <ul className="divide-y divide-line rounded-xl border border-line bg-surface">
                                  {[...v.offers].sort((a, b) => b.date.localeCompare(a.date)).map((o) => (
                                    <li key={o.id} className="group/o flex items-center gap-3 px-3 py-2 text-sm">
                                      <span className="w-28 shrink-0 text-xs text-subtle">{shortDate(o.date)}</span>
                                      <span className="flex-1 truncate text-muted">{o.source || "—"}</span>
                                      <span className="tabular-nums">{m(fmt(o.amountUSD))}</span>
                                      <button onClick={() => removeOffer(v.id, o.id)} aria-label="Delete offer"
                                        className="icon-btn h-7 w-7 hover:text-neg sm:opacity-0 sm:group-hover/o:opacity-100 focus:opacity-100">
                                        <Icon name="x" className="w-3.5 h-3.5" />
                                      </button>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-sm text-subtle">No offers yet. Log a dealer or KBB quote to track what it&apos;s worth.</p>
                              )}
                              {addingOffer ? (
                                <div className="mt-4 grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
                                  <div>
                                    <label className="label">Date</label>
                                    <input type="date" value={offerForm.date} onChange={(e) => setOfferForm((f) => ({ ...f, date: e.target.value }))} className="input" />
                                  </div>
                                  <div>
                                    <label className="label">Source</label>
                                    <input type="text" placeholder="CarMax, KBB…" value={offerForm.source} onChange={(e) => setOfferForm((f) => ({ ...f, source: e.target.value }))} className="input" />
                                  </div>
                                  <div>
                                    <label className="label">Offer (USD)</label>
                                    <input type="number" inputMode="decimal" placeholder="28000" value={offerForm.amount}
                                      onChange={(e) => setOfferForm((f) => ({ ...f, amount: e.target.value }))}
                                      onKeyDown={(e) => e.key === "Enter" && addOffer(v.id)} className="input" />
                                  </div>
                                  <div className="flex gap-2">
                                    <button onClick={() => addOffer(v.id)} className="btn-primary">Add</button>
                                    <button onClick={() => setAddOfferVehicleId(null)} className="btn-ghost">Cancel</button>
                                  </div>
                                </div>
                              ) : (
                                <div className="mt-4 flex gap-2">
                                  <button onClick={() => { setAddOfferVehicleId(v.id); setOfferForm(EMPTY_OFFER_FORM); }} className="btn-secondary btn-sm">
                                    <Icon name="plus" className="w-3.5 h-3.5" />Log an offer
                                  </button>
                                  <button onClick={() => removeVehicle(v.id)} className="btn-ghost btn-sm hover:text-neg">Remove vehicle</button>
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              {/* Liabilities */}
              <section className="card overflow-hidden">
                <div className="flex items-baseline justify-between px-5 sm:px-6 pt-5 pb-3 border-b border-line">
                  <p className="card-title">Debts</p>
                  <p className={`text-sm font-semibold tabular-nums ${totalLiabilities > 0 ? "text-neg" : ""}`}>
                    {totalLiabilities > 0 ? "−" : ""}{m(fmt(totalLiabilities))}
                  </p>
                </div>
                {liabilities.length === 0 ? (
                  <div className="px-5 sm:px-6 py-5 text-sm text-subtle">
                    No debts logged.{" "}
                    <button onClick={() => openNewItem("credit_card")} className="text-accent hover:underline">Add a mortgage, loan or card balance</button>
                  </div>
                ) : (
                  <ul className="divide-y divide-line">
                    {liabilities.map(itemRow)}
                  </ul>
                )}
              </section>
            </div>

            {/* Allocation */}
            <section className="card p-5 sm:p-6">
              <p className="card-title">What your assets are in</p>
              <p className="text-xs text-subtle mt-0.5 mb-5">Share of {m(fmt(totalAssets))} in assets.</p>
              {allocRows.length === 0 ? (
                <p className="text-xs text-subtle">No assets yet.</p>
              ) : (
                <ul className="space-y-4">
                  {[...allocRows].sort((a, b) => b.value - a.value).map((row) => {
                    const pct = (row.value / totalAssets) * 100;
                    return (
                      <li key={row.label}>
                        <div className="flex items-baseline gap-2 text-sm">
                          <span className="flex-1">{row.label}</span>
                          <span className="tabular-nums font-medium">{m(fmt(row.value))}</span>
                          <span className="w-11 text-right text-xs text-subtle tabular-nums">{pct.toFixed(1)}%</span>
                        </div>
                        <div className="mt-1.5 h-1.5 rounded-full bg-surface-3 overflow-hidden">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${(row.value / allocMax) * 100}%` }} />
                        </div>
                        <p className="mt-1 text-xs text-subtle">{row.note}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
              <p className="mt-5 pt-4 border-t border-line text-xs text-subtle">
                RSUs aren&apos;t pulled in automatically. Add vested shares as an RSU / Equity entry.
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
