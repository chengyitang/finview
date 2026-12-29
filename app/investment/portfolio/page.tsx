"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Transaction, ActivePosition } from "@/types";
import { loadTransactions, saveTransactions, loadAssetsHistory, saveAssetsHistory } from "@/lib/storage";
import { normalizeTicker, detectCurrency, aggregatePortfolio } from "@/lib/portfolio";
import Icon from "@/components/ui/Icon";
import { useToast, ToastContainer } from "@/components/ui/Toast";
import {
  Tooltip, AreaChart, Area, CartesianGrid, XAxis, YAxis,
  ResponsiveContainer, ReferenceLine,
} from "recharts";
import { num2 } from "@/lib/format";

const CURRENT_YEAR = new Date().getFullYear();

const TX_TYPES = ["Buy", "Sell", "Dividend", "Split"] as const;

const EMPTY_FORM = {
  date: new Date().toISOString().slice(0, 10),
  ticker: "",
  stockName: "",
  type: "Buy" as Transaction["type"],
  shares: "",
  price: "",
  fee: "0",
};

const fmtPct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;


type MarketFilter = "all" | "US" | "TW";

export default function PortfolioPage() {
  const { toasts, addToast, dismiss } = useToast();
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [displayCurrency, setDisplayCurrency] = useState<"USD" | "TWD">("USD");
  const [fxRate, setFxRate] = useState<number>(30);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [changes, setChanges] = useState<Record<string, number>>({});
  const [changePcts, setChangePcts] = useState<Record<string, number>>({});
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [showForm, setShowForm] = useState(false);
  const [activeTab, setActiveTab] = useState<"active" | "closed" | "transactions">("active");
  const [marketFilter, setMarketFilter] = useState<MarketFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editTx, setEditTx] = useState(EMPTY_FORM);
  const [assetsHistory, setAssetsHistory] = useState<Record<string, Record<number, number>>>({});
  const [chartPos, setChartPos] = useState<ActivePosition | null>(null);
  const [chartPoints, setChartPoints] = useState<{ date: string; close: number }[]>([]);
  const [chartLoading, setChartLoading] = useState(false);

  useEffect(() => {
    queueMicrotask(() => {
      setTransactions(loadTransactions());
      setAssetsHistory(loadAssetsHistory());
    });
  }, []);

  const fetchPricesAndFx = useCallback(async (txns: Transaction[]) => {
    if (txns.length === 0) return;
    setLoading(true);

    const symbolMap: Record<string, { buy: number; sell: number }> = {};
    for (const tx of txns) {
      const sym = normalizeTicker(tx.ticker);
      if (!symbolMap[sym]) symbolMap[sym] = { buy: 0, sell: 0 };
      if (tx.type === "Buy" || tx.type === "Split") symbolMap[sym].buy += tx.shares;
      if (tx.type === "Sell") symbolMap[sym].sell += tx.shares;
    }
    const activeSyms = Object.entries(symbolMap)
      .filter(([, v]) => v.buy - v.sell > 0.0001)
      .map(([s]) => s);

    try {
      const fxRes = await fetch("/api/fx");
      const fxData = await fxRes.json();
      if (fxData.rate) setFxRate(fxData.rate);
      else addToast("Failed to load USD/TWD exchange rate — using fallback rate of 30.");
    } catch {
      addToast("Failed to load USD/TWD exchange rate — using fallback rate of 30.");
    }

    const priceMap: Record<string, number> = {};
    const changeMap: Record<string, number> = {};
    const changePctMap: Record<string, number> = {};
    const failedTickers: string[] = [];
    await Promise.allSettled(
      activeSyms.map(async (sym) => {
        try {
          const res = await fetch(`/api/stock?ticker=${encodeURIComponent(sym)}`);
          const data = await res.json();
          if (data.price) {
            priceMap[sym] = data.price;
          } else {
            failedTickers.push(sym);
          }
          if (data.change != null) changeMap[sym] = data.change;
          if (data.changePercent != null) changePctMap[sym] = data.changePercent;
        } catch {
          failedTickers.push(sym);
        }
      })
    );
    if (failedTickers.length > 0) {
      addToast(`Failed to fetch price for: ${failedTickers.join(", ")}`);
    }
    setPrices(priceMap);
    setChanges(changeMap);
    setChangePcts(changePctMap);
    setUpdatedAt(new Date());
    setLoading(false);
  }, [addToast]);

  useEffect(() => {
    queueMicrotask(() => fetchPricesAndFx(transactions));
  }, [transactions, fetchPricesAndFx]);

  // Latest FX rate for the history fetch below, without making it a dependency.
  const fxRateRef = useRef(fxRate);
  useEffect(() => { fxRateRef.current = fxRate; }, [fxRate]);

  const hasFetchedHistory = useRef(false);

  const fetchHistoricalAssets = useCallback(async (txns: Transaction[]) => {
    if (txns.length === 0) return;
    const allSymbols = [...new Set(txns.map((tx) => normalizeTicker(tx.ticker)))];
    const earliestYear = Math.min(...txns.map((tx) => Number(tx.date.slice(0, 4))));
    const years: number[] = [];
    for (let y = earliestYear; y < CURRENT_YEAR; y++) years.push(y);
    if (years.length === 0) return;

    const pricesByYear: Record<string, Record<number, number>> = {};
    let hadHistoryError = false;
    await Promise.allSettled(
      allSymbols.map(async (sym) => {
        try {
          const res = await fetch(`/api/stock/history?ticker=${encodeURIComponent(sym)}&range=5y&interval=1mo`);
          const data = await res.json();
          if (data.error) { hadHistoryError = true; return; }
          const points: { date: string; close: number }[] = data.points ?? [];
          const byYear: Record<number, number> = {};
          for (const p of points) {
            if (p.close == null) continue;
            const mo = p.date.slice(5, 7);
            const yr = Number(p.date.slice(0, 4));
            if (mo === "12") byYear[yr] = p.close;
          }
          pricesByYear[sym] = byYear;
        } catch {
          hadHistoryError = true;
        }
      })
    );
    if (hadHistoryError) {
      addToast("Some historical price data could not be loaded. Asset growth chart may be incomplete.");
    }

    const currentFxRate = fxRateRef.current;
    const fmt = (n: number) => parseFloat(n.toFixed(2));
    const newAll: Record<number, number> = {};
    const newUS: Record<number, number> = {};
    const newTW: Record<number, number> = {};

    for (const year of years) {
      const cutoff = `${year}-12-31`;
      const shares: Record<string, number> = {};
      for (const tx of txns) {
        if (tx.date > cutoff) continue;
        const sym = normalizeTicker(tx.ticker);
        if (!shares[sym]) shares[sym] = 0;
        if (tx.type === "Buy" || tx.type === "Split") shares[sym] += tx.shares;
        if (tx.type === "Sell") shares[sym] -= tx.shares;
      }
      let totAll = 0, totUS = 0, totTW = 0;
      for (const [sym, sh] of Object.entries(shares)) {
        if (sh <= 0.0001) continue;
        const price = pricesByYear[sym]?.[year];
        if (!price) continue;
        const isTW = detectCurrency(sym) === "TWD";
        const usd = isTW ? (sh * price) / currentFxRate : sh * price;
        totAll += usd;
        if (isTW) totTW += usd; else totUS += usd;
      }
      if (totAll > 0) {
        newAll[year] = fmt(totAll);
        if (totUS > 0) newUS[year] = fmt(totUS);
        if (totTW > 0) newTW[year] = fmt(totTW);
      }
    }

    if (Object.keys(newAll).length > 0) {
      setAssetsHistory((prev) => {
        const updated = { all: { ...newAll }, US: { ...newUS }, TW: { ...newTW } };
        if (prev.all?.[CURRENT_YEAR] !== undefined) updated.all[CURRENT_YEAR] = prev.all[CURRENT_YEAR];
        if (prev.US?.[CURRENT_YEAR]  !== undefined) updated.US[CURRENT_YEAR]  = prev.US[CURRENT_YEAR];
        if (prev.TW?.[CURRENT_YEAR]  !== undefined) updated.TW[CURRENT_YEAR]  = prev.TW[CURRENT_YEAR];
        saveAssetsHistory(updated);
        return updated;
      });
    }
  }, [addToast]);

  useEffect(() => {
    if (loading || hasFetchedHistory.current || transactions.length === 0) return;
    hasFetchedHistory.current = true;
    fetchHistoricalAssets(transactions);
  }, [loading, transactions, fetchHistoricalAssets]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") setChartPos(null); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  // Inline row editing — independent of the "Add transaction" form.
  function startEditTx(tx: Transaction) {
    setEditingTxId(tx.id);
    setEditTx({
      date: tx.date,
      ticker: tx.ticker,
      stockName: tx.stockName ?? "",
      type: tx.type,
      shares: String(tx.shares),
      price: String(tx.price),
      fee: String(tx.fee),
    });
  }

  function cancelEditTx() {
    setEditingTxId(null);
  }

  function saveEditTx() {
    const f = editTx;
    if (!f.ticker || !f.date) return;
    const updated = transactions
      .map((t) => t.id === editingTxId
        ? { ...t, date: f.date, ticker: f.ticker.trim().toUpperCase(), stockName: f.stockName.trim(), type: f.type, shares: parseFloat(f.shares) || 0, price: parseFloat(f.price) || 0, fee: parseFloat(f.fee) || 0 }
        : t
      )
      .sort((a, b) => a.date.localeCompare(b.date));
    setTransactions(updated);
    saveTransactions(updated);
    setEditingTxId(null);
  }

  function editTxKeys(ev: React.KeyboardEvent) {
    if (ev.key === "Enter") { ev.preventDefault(); saveEditTx(); }
    else if (ev.key === "Escape") cancelEditTx();
  }

  async function openChart(p: ActivePosition) {
    setChartPos(p);
    setChartPoints([]);
    setChartLoading(true);
    try {
      const res = await fetch(`/api/stock/history?ticker=${encodeURIComponent(p.symbol)}`);
      const data = await res.json();
      setChartPoints(data.points ?? []);
    } catch {
      // leave empty
    }
    setChartLoading(false);
  }

  function addTransaction() {
    if (!form.ticker || !form.date) return;
    {
      const tx: Transaction = {
        id: crypto.randomUUID(),
        date: form.date,
        ticker: form.ticker.trim().toUpperCase(),
        stockName: form.stockName.trim(),
        type: form.type,
        shares: parseFloat(form.shares) || 0,
        price: parseFloat(form.price) || 0,
        fee: parseFloat(form.fee) || 0,
      };
      const updated = [...transactions, tx].sort((a, b) => a.date.localeCompare(b.date));
      setTransactions(updated);
      saveTransactions(updated);
      setForm(EMPTY_FORM);
      setShowForm(false);
    }
  }

  function removeTransaction(id: string) {
    const updated = transactions.filter((t) => t.id !== id);
    setTransactions(updated);
    saveTransactions(updated);
  }

  function exportCSV() {
    const header = "Date,Ticker,Stock Name,Type,Shares,Price,Fee,Cash Flow";
    const rows = transactions.map((tx) => {
      const fields = [tx.date, tx.ticker, tx.stockName, tx.type, tx.shares, tx.price, tx.fee, tx.cashFlow ?? ""];
      return fields.map((f) => { const s = String(f); return s.includes(",") ? `"${s}"` : s; }).join(",");
    });
    const blob = new Blob([[header, ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `finview-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function generateReport() {
    const totalMktValue = active.reduce((s, p) => s + p.marketValue, 0);
    if (totalMktValue === 0) {
      alert("No portfolio data to generate a report. Make sure prices are loaded.");
      return;
    }
    const cur = displayCurrency === "TWD" ? "NT$" : "$";
    const reportDate = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    const totalCapGain = active.reduce((s, p) => s + p.capitalGain, 0);
    const totalDivs = active.reduce((s, p) => s + p.totalDividends, 0) + closed.reduce((s, p) => s + p.totalDividends, 0);
    const totalCost = active.reduce((s, p) => s + p.avgCost * p.shares, 0);
    const blendedReturn = totalCost > 0 ? (totalCapGain / totalCost) * 100 : 0;

    const alloc = [...active]
      .map((p) => ({ ...p, allocPct: (p.marketValue / totalMktValue) * 100 }))
      .sort((a, b) => b.marketValue - a.marketValue);

    const usValue = active.filter((p) => p.currency === "USD").reduce((s, p) => s + p.marketValue, 0);
    const twValue = active.filter((p) => p.currency === "TWD").reduce((s, p) => s + p.marketValue, 0);
    const usPct = (usValue / totalMktValue) * 100;
    const twPct = (twValue / totalMktValue) * 100;

    const byReturn = [...alloc].sort((a, b) => b.totalPct - a.totalPct);
    const best = byReturn.filter((p) => p.totalPct > 0).slice(0, 3);
    const worst = byReturn.filter((p) => p.totalPct < 0).reverse().slice(0, 3);

    // Auto-generated observations
    const obs: string[] = [];
    const top = alloc[0];
    if (top && top.allocPct > 30) obs.push(`⚠️ <strong>Concentration risk:</strong> ${top.symbol} makes up ${top.allocPct.toFixed(1)}% of your portfolio — a single stock drawdown could significantly impact overall performance.`);
    if (alloc.length <= 3) obs.push(`⚠️ <strong>Low diversification:</strong> Only ${alloc.length} active position${alloc.length !== 1 ? "s" : ""}. A broader spread across sectors or markets may reduce single-stock risk.`);
    if (alloc.length >= 10) obs.push(`✓ <strong>Well diversified:</strong> ${alloc.length} positions across your portfolio.`);
    if (usPct > 0 && twPct > 0) obs.push(`✓ <strong>Cross-market exposure:</strong> Portfolio spans US (${usPct.toFixed(1)}%) and TW (${twPct.toFixed(1)}%) markets, providing geographic diversification.`);
    else if (usPct >= 99) obs.push(`ℹ️ <strong>US-only portfolio:</strong> 100% US equities. Consider whether international exposure fits your strategy.`);
    else if (twPct >= 99) obs.push(`ℹ️ <strong>TW-only portfolio:</strong> 100% Taiwan equities. Consider whether international exposure fits your strategy.`);
    if (blendedReturn >= 20) obs.push(`✓ <strong>Strong performance:</strong> Overall portfolio is up <strong>+${blendedReturn.toFixed(2)}%</strong> on average cost basis.`);
    else if (blendedReturn < -10) obs.push(`⚠️ <strong>Significant unrealized losses:</strong> Portfolio is down <strong>${blendedReturn.toFixed(2)}%</strong>. Review whether fundamentals support holding each position.`);
    else if (blendedReturn < 0) obs.push(`ℹ️ <strong>Slight underperformance:</strong> Portfolio is down ${blendedReturn.toFixed(2)}% on average cost. Monitor closely.`);
    if (totalDivs > 0) obs.push(`✓ <strong>Dividend income:</strong> ${cur}${num2(totalDivs)} received — contributing to total return beyond capital gains.`);
    if (closed.length > 0) {
      const realizedPL = closed.reduce((s, p) => s + p.realizedPL, 0);
      obs.push(`ℹ️ <strong>Closed positions:</strong> ${closed.length} realized position${closed.length !== 1 ? "s" : ""} with ${realizedPL >= 0 ? "+" : ""}${cur}${num2(realizedPL)} total realized P/L.`);
    }
    if (obs.length === 0) obs.push(`✓ Portfolio looks balanced. Continue monitoring your positions regularly.`);

    const f = (n: number) => `${cur}${num2(Math.abs(n))}`;
    const sign = (n: number) => n >= 0 ? "+" : "−";
    const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
    const clr = (n: number) => n >= 0 ? "#16a34a" : "#dc2626";

    const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8">
<title>Portfolio Report — ${reportDate}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:900px;margin:0 auto;padding:40px 32px;color:#111;font-size:14px;line-height:1.6}
.print-btn{background:#2563eb;color:#fff;border:none;padding:8px 20px;border-radius:6px;cursor:pointer;font-size:13px;margin-bottom:28px;font-weight:500}
h1{font-size:26px;font-weight:700;margin-bottom:3px}
.sub{color:#666;font-size:13px;margin-bottom:32px}
.kpi-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:28px}
.kpi{background:#f8f8f8;border-radius:10px;padding:14px 16px}
.kpi-l{font-size:10px;font-weight:700;color:#888;text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px}
.kpi-v{font-size:19px;font-weight:700}
.split{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin-bottom:28px}
.sc{background:#f0f4ff;border-radius:10px;padding:14px 16px}
.sc-l{font-size:10px;font-weight:700;color:#5567a0;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px}
.sc-v{font-size:16px;font-weight:700;margin-bottom:1px}
.sc-p{font-size:12px;color:#666}
h2{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#555;border-bottom:1px solid #e5e5e5;padding-bottom:6px;margin:24px 0 12px}
table{width:100%;border-collapse:collapse}
th{text-align:left;padding:7px 10px;background:#f3f4f6;font-size:10px;font-weight:700;color:#555;text-transform:uppercase;letter-spacing:.04em}
th.r,td.r{text-align:right}
td{padding:8px 10px;border-bottom:1px solid #f0f0f0;font-size:13px}
td.m{font-family:'SF Mono','Fira Code',monospace;font-size:12px}
.bar-bg{background:#e5e7eb;border-radius:3px;height:5px;margin-top:4px}
.bar-f{background:#3b82f6;border-radius:3px;height:5px}
.perf-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.obs{background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:16px 18px}
.obs p{margin:5px 0;font-size:13px}
.foot{margin-top:40px;font-size:11px;color:#aaa;text-align:center}
@media print{.print-btn{display:none!important}body{padding:16px}}
</style></head><body>
<button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
<h1>Portfolio Report</h1>
<p class="sub">Generated ${reportDate} · ${displayCurrency} · Prices via Yahoo Finance</p>

<div class="kpi-grid">
  <div class="kpi"><div class="kpi-l">Market Value</div><div class="kpi-v">${cur}${num2(totalMktValue)}</div></div>
  <div class="kpi"><div class="kpi-l">Capital Gain</div><div class="kpi-v" style="color:${clr(totalCapGain)}">${sign(totalCapGain)}${f(totalCapGain)}</div></div>
  <div class="kpi"><div class="kpi-l">Blended Return</div><div class="kpi-v" style="color:${clr(blendedReturn)}">${pct(blendedReturn)}</div></div>
  <div class="kpi"><div class="kpi-l">Positions</div><div class="kpi-v">${active.length}${closed.length > 0 ? ` <span style="font-size:13px;color:#888">+${closed.length} closed</span>` : ""}</div></div>
</div>

${usPct > 0 || twPct > 0 ? `<div class="split">
  ${usPct > 0 ? `<div class="sc"><div class="sc-l">🇺🇸 US Market</div><div class="sc-v">${cur}${num2(usValue)}</div><div class="sc-p">${usPct.toFixed(1)}% of portfolio</div></div>` : ""}
  ${twPct > 0 ? `<div class="sc"><div class="sc-l">🇹🇼 TW Market</div><div class="sc-v">${cur}${num2(twValue)}</div><div class="sc-p">${twPct.toFixed(1)}% of portfolio</div></div>` : ""}
  ${totalDivs > 0 ? `<div class="sc"><div class="sc-l">Total Dividends</div><div class="sc-v" style="color:#16a34a">+${cur}${num2(totalDivs)}</div><div class="sc-p">across all positions</div></div>` : ""}
</div>` : ""}

<h2>Asset Allocation</h2>
<table>
  <thead><tr>
    <th>Symbol</th><th>Name</th><th class="r">Shares</th>
    <th class="r">Avg Cost</th><th class="r">Price</th>
    <th class="r">Market Value</th><th class="r">Cap Gain</th><th class="r">Return %</th>
    <th>Allocation</th>
  </tr></thead>
  <tbody>
  ${alloc.map((p) => `<tr>
    <td><strong>${p.symbol}</strong></td>
    <td style="color:#666;font-size:12px">${p.stockName || "—"}</td>
    <td class="r m">${p.shares.toFixed(p.shares % 1 === 0 ? 0 : 2)}</td>
    <td class="r m">${cur}${num2(p.avgCost)}</td>
    <td class="r m">${cur}${num2(p.currentPrice)}</td>
    <td class="r m">${cur}${num2(p.marketValue)}</td>
    <td class="r m" style="color:${clr(p.capitalGain)}">${sign(p.capitalGain)}${f(p.capitalGain)}</td>
    <td class="r m" style="color:${clr(p.totalPct)}">${pct(p.totalPct)}</td>
    <td style="width:90px;padding-left:12px">
      <span style="font-size:11px;color:#444">${p.allocPct.toFixed(1)}%</span>
      <div class="bar-bg"><div class="bar-f" style="width:${Math.min(p.allocPct, 100).toFixed(1)}%"></div></div>
    </td>
  </tr>`).join("")}
  </tbody>
</table>

${best.length > 0 || worst.length > 0 ? `<h2>Performance Highlights</h2>
<div class="perf-grid">
  ${best.length > 0 ? `<div>
    <div style="font-size:12px;font-weight:600;color:#16a34a;margin-bottom:8px">▲ Top Performers</div>
    <table><thead><tr><th>Symbol</th><th class="r">Return %</th><th class="r">Cap Gain</th></tr></thead><tbody>
    ${best.map((p) => `<tr><td><strong>${p.symbol}</strong></td><td class="r m" style="color:#16a34a">+${p.totalPct.toFixed(2)}%</td><td class="r m" style="color:#16a34a">+${f(p.capitalGain)}</td></tr>`).join("")}
    </tbody></table>
  </div>` : ""}
  ${worst.length > 0 ? `<div>
    <div style="font-size:12px;font-weight:600;color:#dc2626;margin-bottom:8px">▼ Underperformers</div>
    <table><thead><tr><th>Symbol</th><th class="r">Return %</th><th class="r">Cap Gain</th></tr></thead><tbody>
    ${worst.map((p) => `<tr><td><strong>${p.symbol}</strong></td><td class="r m" style="color:#dc2626">${p.totalPct.toFixed(2)}%</td><td class="r m" style="color:#dc2626">−${f(p.capitalGain)}</td></tr>`).join("")}
    </tbody></table>
  </div>` : ""}
</div>` : ""}

${closed.length > 0 ? `<h2>Closed Positions</h2>
<table>
  <thead><tr><th>Symbol</th><th class="r">Invested</th><th class="r">Realized P/L</th><th class="r">Dividends</th><th class="r">Return %</th></tr></thead>
  <tbody>
  ${closed.map((p) => `<tr>
    <td><strong>${p.symbol}</strong>${p.stockName ? `<span style="color:#888;font-size:11px;margin-left:6px">${p.stockName}</span>` : ""}</td>
    <td class="r m">${cur}${num2(p.totalInvested)}</td>
    <td class="r m" style="color:${clr(p.realizedPL)}">${sign(p.realizedPL)}${f(p.realizedPL)}</td>
    <td class="r m">${p.totalDividends > 0 ? `+${f(p.totalDividends)}` : "—"}</td>
    <td class="r m" style="color:${clr(p.totalPct)}">${pct(p.totalPct)}</td>
  </tr>`).join("")}
  </tbody>
</table>` : ""}

<h2>Analysis &amp; Observations</h2>
<div class="obs">${obs.map((o) => `<p>${o}</p>`).join("")}</div>

<div class="foot">FinView · Portfolio Report · ${reportDate}</div>
</body></html>`;

    const w = window.open("", "_blank");
    if (w) { w.document.write(html); w.document.close(); }
  }

  function parseCSVLine(line: string): string[] {
    const result: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
        else inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        result.push(current); current = "";
      } else {
        current += ch;
      }
    }
    result.push(current);
    return result;
  }

  function importCSV(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (
      transactions.length > 0 &&
      !window.confirm(
        `Importing will replace all ${transactions.length} existing transaction${transactions.length === 1 ? "" : "s"} with the data from your CSV. This cannot be undone.\n\nContinue?`
      )
    ) {
      e.target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const lines = (ev.target?.result as string).trim().split(/\r?\n/);
      if (lines.length < 2) return;
      const headers = parseCSVLine(lines[0]).map((h) => h.trim().toLowerCase().replace(/[\s_]/g, ""));
      const col = (name: string) => headers.indexOf(name);
      const iDate = col("date");
      const iTicker = col("ticker");
      const iStockName = col("stockname");
      const iType = col("type");
      const iShares = col("shares");
      const iPrice = col("price");
      const iFee = col("fee");
      const iCashFlow = col("cashflow");
      if (iDate === -1 || iTicker === -1 || iType === -1) return;
      const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
      const newTxs: Transaction[] = [];
      for (let i = 1; i < lines.length; i++) {
        const parts = parseCSVLine(lines[i]).map((p) => p.trim());
        const ticker = parts[iTicker] ?? "";
        if (!ticker) continue;
        const type = capitalize(parts[iType] ?? "") as Transaction["type"];
        if (!TX_TYPES.includes(type)) continue;
        const date = parts[iDate] ?? "";
        if (!date) continue;
        const cashFlow = iCashFlow >= 0 ? parseFloat(parts[iCashFlow]) || 0 : 0;
        newTxs.push({
          id: crypto.randomUUID(),
          date,
          ticker: ticker.toUpperCase(),
          stockName: iStockName >= 0 ? (parts[iStockName] ?? "") : "",
          type,
          shares: iShares >= 0 ? parseFloat(parts[iShares]) || 0 : 0,
          price: iPrice >= 0 ? parseFloat(parts[iPrice]) || 0 : 0,
          fee: iFee >= 0 ? parseFloat(parts[iFee]) || 0 : 0,
          ...(cashFlow !== 0 ? { cashFlow } : {}),
        });
      }
      if (newTxs.length === 0) return;
      const updated = newTxs.sort((a, b) => a.date.localeCompare(b.date));
      setTransactions(updated);
      saveTransactions(updated);
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  const { active, closed } = aggregatePortfolio(transactions, prices, fxRate, displayCurrency);

  const filteredActive = marketFilter === "all" ? active
    : active.filter((p) => marketFilter === "TW" ? p.currency === "TWD" : p.currency === "USD");
  const filteredClosed = marketFilter === "all" ? closed
    : closed.filter((p) => marketFilter === "TW" ? p.currency === "TWD" : p.currency === "USD");
  const filteredTransactions = marketFilter === "all"
    ? transactions
    : transactions.filter((tx) => {
        const sym = normalizeTicker(tx.ticker);
        const isTW = detectCurrency(sym) === "TWD";
        return marketFilter === "TW" ? isTW : !isTW;
      });

  const q = searchQuery.trim().toLowerCase();
  const searchedActive = q
    ? filteredActive.filter((p) => p.symbol.toLowerCase().includes(q) || p.stockName?.toLowerCase().includes(q))
    : filteredActive;
  const searchedClosed = q
    ? filteredClosed.filter((p) => p.symbol.toLowerCase().includes(q) || p.stockName?.toLowerCase().includes(q))
    : filteredClosed;
  const searchedTransactions = q
    ? filteredTransactions.filter((tx) =>
        normalizeTicker(tx.ticker).toLowerCase().includes(q) ||
        tx.type.toLowerCase().includes(q) ||
        (tx.stockName ?? "").toLowerCase().includes(q)
      )
    : filteredTransactions;

  const cSym = displayCurrency === "TWD" ? "NT$" : "$";
  const totalAssets = filteredActive.reduce((s, p) => s + p.marketValue, 0);
  const totalReturn = filteredActive.reduce((s, p) => s + p.totalReturn, 0) + filteredClosed.reduce((s, p) => s + p.totalReturn, 0);
  const totalDivs = filteredActive.reduce((s, p) => s + p.totalDividends, 0) + filteredClosed.reduce((s, p) => s + p.totalDividends, 0);

  const todayPL = filteredActive.reduce((s, p) => {
    const dailyChange = (changes[p.symbol] ?? 0) * p.shares;
    const inDisplay =
      p.currency === "TWD" && displayCurrency === "USD" ? dailyChange / fxRate :
      p.currency === "USD" && displayCurrency === "TWD" ? dailyChange * fxRate :
      dailyChange;
    return s + inDisplay;
  }, 0);
  const prevTotal = totalAssets - todayPL;
  const todayPLPct = prevTotal !== 0 ? (todayPL / prevTotal) * 100 : 0;

  // Current-year totals (USD) come from live prices; past years from saved/fetched history.
  const toUSD = (v: number) => displayCurrency === "TWD" ? v / fxRate : v;
  const round2 = (n: number) => parseFloat(n.toFixed(2));
  const snapAll = round2(toUSD(active.reduce((s, p) => s + p.marketValue, 0)));
  const snapUS = round2(toUSD(active.filter((p) => p.currency === "USD").reduce((s, p) => s + p.marketValue, 0)));
  const snapTW = round2(toUSD(active.filter((p) => p.currency === "TWD").reduce((s, p) => s + p.marketValue, 0)));
  const hasLive = !loading && snapAll > 0;
  const withLive = (h: Record<string, Record<number, number>>) => ({
    all: { ...h.all, [CURRENT_YEAR]: snapAll },
    US: { ...h.US, [CURRENT_YEAR]: snapUS },
    TW: { ...h.TW, [CURRENT_YEAR]: snapTW },
  });
  const liveHistory = hasLive ? withLive(assetsHistory) : assetsHistory;
  // Persist so other pages (Net Worth, Home) see this year's value.
  useEffect(() => {
    if (hasLive) saveAssetsHistory(withLive(assetsHistory));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- withLive is derived from the listed values
  }, [hasLive, snapAll, snapUS, snapTW, assetsHistory]);

  // ── Allocation: largest holdings, the rest folded into "Other" ──
  const allocTotal = filteredActive.reduce((s, p) => s + Math.max(0, p.marketValue), 0);
  const sortedByValue = [...filteredActive].filter((p) => p.marketValue > 0).sort((a, b) => b.marketValue - a.marketValue);
  const TOP_N = 7;
  const allocRows = sortedByValue.slice(0, TOP_N).map((p) => ({ key: p.symbol, label: p.symbol, sub: p.stockName, value: p.marketValue }));
  const restValue = sortedByValue.slice(TOP_N).reduce((s, p) => s + p.marketValue, 0);
  if (restValue > 0) allocRows.push({ key: "__other", label: "Other", sub: `${sortedByValue.length - TOP_N} holdings`, value: restValue });
  const usValue = filteredActive.filter((p) => p.currency === "USD").reduce((s, p) => s + p.marketValue, 0);
  const twValue = filteredActive.filter((p) => p.currency === "TWD").reduce((s, p) => s + p.marketValue, 0);

  // ── Today's movers ──
  const movers = filteredActive
    .filter((p) => changePcts[p.symbol] != null)
    .map((p) => ({ p, pct: changePcts[p.symbol] }))
    .sort((a, b) => b.pct - a.pct);
  const gainers = movers.filter((x) => x.pct > 0).slice(0, 3);
  const losers = movers.filter((x) => x.pct < 0).reverse().slice(0, 3);

  const marketHistory = liveHistory[marketFilter] ?? {};
  const assetsChartData = Object.entries(marketHistory)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([year, usd]) => ({
      year: Number(year) === CURRENT_YEAR ? `${year} YTD` : String(year),
      value: parseFloat((displayCurrency === "TWD" ? usd * fxRate : usd).toFixed(2)),
    }));

  const costBasis = filteredActive.reduce((s, p) => s + p.avgCost * p.shares, 0);
  const unrealized = filteredActive.reduce((s, p) => s + p.capitalGain, 0);
  const unrealizedPct = costBasis > 0 ? (unrealized / costBasis) * 100 : 0;
  const compact = (n: number) =>
    Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : Math.abs(n) >= 1_000 ? `${(n / 1_000).toFixed(0)}k` : `${Math.round(n)}`;
  const signed = (n: number) => `${n >= 0 ? "+" : "−"}${cSym}${num2(Math.abs(n))}`;
  const tone = (n: number) => (n > 0 ? "text-pos" : n < 0 ? "text-neg" : "text-subtle");
  const sharesFmt = (n: number) => n.toFixed(n % 1 === 0 ? 0 : 2);

  return (
    <>
    <div className="page max-w-7xl">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Stock Portfolio</h1>
          <p className="page-sub">
            US &amp; Taiwan stocks, live prices via Yahoo Finance
            {updatedAt && !loading && <> · updated {updatedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="segmented" aria-label="Market">
            {(["all", "US", "TW"] as const).map((f) => (
              <button key={f} onClick={() => setMarketFilter(f)} data-active={marketFilter === f}>{f === "all" ? "All" : f}</button>
            ))}
          </div>
          <div className="segmented" aria-label="Currency">
            {(["USD", "TWD"] as const).map((c) => (
              <button key={c} onClick={() => setDisplayCurrency(c)} data-active={displayCurrency === c}>{c}</button>
            ))}
          </div>
          <button onClick={() => fetchPricesAndFx(transactions)} disabled={loading} className="icon-btn" aria-label="Refresh prices" title="Refresh prices">
            <svg className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" />
            </svg>
          </button>
          <button onClick={() => { setShowForm(true); setActiveTab("transactions"); }} className="btn-primary btn-sm">
            <Icon name="plus" className="w-4 h-4" />Add trade
          </button>
        </div>
      </div>

      {/* Hero */}
      <section className="card relative overflow-hidden p-5 sm:p-7 mb-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_90%_at_100%_0%,var(--accent-soft),transparent)]" />
        <div className="relative grid gap-6 lg:grid-cols-[1fr_1.4fr] lg:items-center">
          <div>
            <p className="kicker">Market value{marketFilter !== "all" ? ` · ${marketFilter}` : ""}</p>
            <p className="mt-2 text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums">{cSym}{num2(totalAssets)}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className={todayPL > 0 ? "chip-pos" : todayPL < 0 ? "chip-neg" : "chip"}>
                <Icon name={todayPL >= 0 ? "trendUp" : "trendDown"} className="w-3.5 h-3.5" />
                {loading ? "Loading…" : `${signed(todayPL)} · ${fmtPct(todayPLPct)}`}
              </span>
              <span className="text-xs text-subtle">today</span>
            </div>
            <dl className="mt-6 grid grid-cols-3 gap-4 text-sm">
              <div>
                <dt className="text-xs text-subtle">Total P/L</dt>
                <dd className={`mt-0.5 font-semibold tabular-nums ${tone(totalReturn)}`}>{signed(totalReturn)}</dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Unrealized</dt>
                <dd className={`mt-0.5 font-semibold tabular-nums ${tone(unrealized)}`}>{fmtPct(unrealizedPct)}</dd>
              </div>
              <div>
                <dt className="text-xs text-subtle">Dividends</dt>
                <dd className="mt-0.5 font-semibold tabular-nums">{cSym}{num2(totalDivs)}</dd>
              </div>
            </dl>
          </div>
          <div className="h-44 sm:h-52 -mx-2">
            {assetsChartData.length > 1 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={assetsChartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="pfGrow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="year" tickLine={false} axisLine={false} />
                  <YAxis tickLine={false} axisLine={false} width={40} tickFormatter={compact} />
                  <Tooltip formatter={(v) => [`${cSym}${num2(Number(v))}`, "Year-end value"]} />
                  <Area type="monotone" dataKey="value" stroke="var(--accent)" strokeWidth={2.25} fill="url(#pfGrow)"
                    dot={{ r: 3, fill: "var(--accent)", strokeWidth: 0 }} activeDot={{ r: 5 }} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="grid h-full place-items-center rounded-2xl border border-dashed border-line text-xs text-subtle">
                Year-end values appear here once you have holdings across years.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Allocation + movers */}
      {allocRows.length > 0 && (
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-3 lg:items-start mb-6">
          <section className="card p-5 sm:p-6 lg:col-span-2">
            <div className="flex items-baseline justify-between mb-4">
              <p className="card-title">Allocation</p>
              <p className="text-xs text-subtle">{sortedByValue.length} holdings</p>
            </div>
            {marketFilter === "all" && usValue > 0 && twValue > 0 && (
              <div className="mb-5">
                <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full">
                  <div style={{ width: `${(usValue / allocTotal) * 100}%`, background: "var(--series-1)" }} />
                  <div style={{ width: `${(twValue / allocTotal) * 100}%`, background: "var(--series-2)" }} />
                </div>
                <div className="mt-2 flex justify-between text-xs text-muted">
                  <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: "var(--series-1)" }} />US {((usValue / allocTotal) * 100).toFixed(0)}%</span>
                  <span><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: "var(--series-2)" }} />Taiwan {((twValue / allocTotal) * 100).toFixed(0)}%</span>
                </div>
              </div>
            )}
            <ul className="space-y-3">
              {allocRows.map((r) => {
                const w = allocTotal > 0 ? (r.value / allocTotal) * 100 : 0;
                return (
                  <li key={r.key} className="grid grid-cols-[5.5rem_1fr_auto] sm:grid-cols-[7rem_1fr_6.5rem_3rem] items-center gap-3 text-sm">
                    <span className="min-w-0">
                      <span className="block font-medium truncate">{r.label}</span>
                    </span>
                    <span className="h-2 rounded-full bg-surface-3 overflow-hidden">
                      <span className={`block h-full rounded-full ${r.key === "__other" ? "bg-line-strong" : "bg-accent"}`} style={{ width: `${w}%` }} />
                    </span>
                    <span className="hidden sm:block text-right tabular-nums text-muted">{cSym}{compact(r.value)}</span>
                    <span className="text-right tabular-nums font-medium">{w.toFixed(1)}%</span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="card p-5 sm:p-6">
            <p className="card-title mb-4">Today&apos;s movers</p>
            {movers.length === 0 ? (
              <p className="text-xs text-subtle">{loading ? "Loading prices…" : "No price changes yet."}</p>
            ) : (
              <div className="space-y-5">
                {[{ title: "Up", list: gainers }, { title: "Down", list: losers }].map(({ title, list }) => (
                  <div key={title}>
                    <p className="text-xs text-subtle mb-2">{title}</p>
                    {list.length === 0 ? <p className="text-xs text-subtle">—</p> : (
                      <ul className="space-y-2">
                        {list.map(({ p, pct }) => (
                          <li key={p.symbol}>
                            <button onClick={() => openChart(p)} className="w-full flex items-center justify-between rounded-xl px-3 py-2 hover:bg-surface-2 transition-colors">
                              <span className="text-left min-w-0">
                                <span className="block text-sm font-medium">{p.symbol}</span>
                                <span className="block text-xs text-subtle truncate">{p.stockName}</span>
                              </span>
                              <span className={pct >= 0 ? "chip-pos" : "chip-neg"}>{fmtPct(pct)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Add / Edit Transaction Form */}
      {showForm && (
        <div className="card mb-6 overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
            <span className="flex items-center gap-2 font-semibold text-sm">
              <Icon name="plus" className="w-4 h-4 text-accent" />Add transaction
            </span>
            <button onClick={() => { setForm(EMPTY_FORM); setShowForm(false); }} className="icon-btn h-8 w-8" aria-label="Close">
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
          <div className="px-5 pb-5 pt-4">
            <div className="segmented mb-4">
              {TX_TYPES.map((t) => (
                <button key={t} onClick={() => setForm((f) => ({ ...f, type: t }))} data-active={form.type === t}>{t}</button>
              ))}
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="label">Date</label>
                <input type="date" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} className="input" />
              </div>
              <div>
                <label className="label">Ticker</label>
                <input type="text" placeholder="AAPL / 2330" value={form.ticker}
                  onChange={(e) => setForm((f) => ({ ...f, ticker: e.target.value }))} className="input uppercase" />
              </div>
              <div className="col-span-2 lg:col-span-1">
                <label className="label">Stock name</label>
                <input type="text" placeholder="Apple Inc." value={form.stockName}
                  onChange={(e) => setForm((f) => ({ ...f, stockName: e.target.value }))} className="input" />
              </div>
              <div>
                <label className="label">{form.type === "Dividend" ? "Shares (0 ok)" : "Shares"}</label>
                <input type="number" inputMode="decimal" placeholder="100" value={form.shares}
                  onChange={(e) => setForm((f) => ({ ...f, shares: e.target.value }))} className="input" />
              </div>
              <div>
                <label className="label">{form.type === "Dividend" ? "Dividend amount" : "Price per share"}</label>
                <input type="number" inputMode="decimal" placeholder="0.00" value={form.price}
                  onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))} className="input" />
              </div>
              <div>
                <label className="label">Fee</label>
                <input type="number" inputMode="decimal" placeholder="0" value={form.fee}
                  onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))} className="input" />
              </div>
            </div>
            <p className="mt-3 text-xs text-subtle">Numeric tickers (e.g. 2330) are Taiwan stocks priced in NT$; everything else is USD.</p>
            <div className="flex gap-2 mt-4">
              <button onClick={addTransaction} className="btn-primary">Add</button>
              <button onClick={() => { setForm(EMPTY_FORM); setShowForm(false); }} className="btn-secondary">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Tabs + tools */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="segmented">
          {(["active", "closed", "transactions"] as const).map((tab) => (
            <button key={tab} onClick={() => setActiveTab(tab)} data-active={activeTab === tab}>
              {tab === "active" ? `Holdings${searchedActive.length ? ` · ${searchedActive.length}` : ""}` : tab === "closed" ? "Closed" : "Transactions"}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-subtle pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
            </svg>
            <input type="text" placeholder="Search…" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              className="input !py-1.5 !pl-8 w-36 sm:focus:w-48 transition-all" />
          </div>
          <button onClick={generateReport} className="btn-secondary btn-sm" title="Copy a Markdown report">
            <Icon name="sparkles" className="w-3.5 h-3.5" />Report
          </button>
          <button onClick={exportCSV} className="btn-secondary btn-sm"><Icon name="download" className="w-3.5 h-3.5" />Export</button>
          <label className="btn-secondary btn-sm cursor-pointer">
            <Icon name="upload" className="w-3.5 h-3.5" />Import
            <input type="file" accept=".csv" className="hidden" onChange={importCSV} />
          </label>
        </div>
      </div>

      {/* Holdings */}
      {activeTab === "active" && (
        loading && searchedActive.length === 0 ? (
          <div className="card px-4 py-10 text-center text-sm text-subtle">Fetching live prices…</div>
        ) : searchedActive.length === 0 ? (
          <div className="card px-4 py-10 text-center text-sm text-subtle">
            {q ? `No results for "${searchQuery}".` : `No active positions${marketFilter !== "all" ? ` in ${marketFilter}` : ""}. Add a trade to get started.`}
          </div>
        ) : (
          <>
            {/* Phone: cards */}
            <ul className="md:hidden space-y-2">
              {[...searchedActive].sort((a, b) => b.marketValue - a.marketValue).map((p) => (
                <li key={p.symbol}>
                  <button onClick={() => openChart(p)} className="card w-full p-4 text-left active:bg-surface-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold">{p.symbol}</p>
                        <p className="text-xs text-subtle truncate">{p.stockName}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold tabular-nums">{cSym}{num2(p.marketValue)}</p>
                        <p className={`text-xs tabular-nums ${tone(p.capitalGain)}`}>{signed(p.capitalGain)} · {fmtPct(p.totalPct)}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex justify-between text-xs text-subtle tabular-nums">
                      <span>{sharesFmt(p.shares)} sh · avg {cSym}{num2(p.avgCost)}</span>
                      <span>
                        {cSym}{num2(p.currentPrice)}
                        {changePcts[p.symbol] != null && <span className={`ml-1.5 ${tone(changePcts[p.symbol])}`}>{fmtPct(changePcts[p.symbol])}</span>}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>

            {/* Desktop: table */}
            <div className="hidden md:block card overflow-x-auto">
              <table className="w-full text-sm min-w-[860px]">
                <thead>
                  <tr>
                    <th className="text-left px-4 py-3">Symbol</th>
                    <th className="text-right px-4 py-3">Shares</th>
                    <th className="text-right px-4 py-3">Avg cost</th>
                    <th className="text-right px-4 py-3">Price</th>
                    <th className="text-right px-4 py-3">Today</th>
                    <th className="text-right px-4 py-3">Market value</th>
                    <th className="text-right px-4 py-3">Weight</th>
                    <th className="text-right px-4 py-3">Unrealized</th>
                    <th className="text-right px-4 py-3">Realized</th>
                    <th className="text-right px-4 py-3">Return</th>
                  </tr>
                </thead>
                <tbody>
                  {[...searchedActive].sort((a, b) => b.marketValue - a.marketValue).map((p) => (
                    <tr key={p.symbol} onClick={() => openChart(p)} className="cursor-pointer">
                      <td className="px-4 py-3">
                        <p className="font-medium">{p.symbol}</p>
                        <p className="text-xs text-subtle max-w-[160px] truncate">{p.stockName}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">{sharesFmt(p.shares)}</td>
                      <td className="px-4 py-3 text-right font-mono">{cSym}{num2(p.avgCost)}</td>
                      <td className="px-4 py-3 text-right font-mono">{cSym}{num2(p.currentPrice)}</td>
                      <td className={`px-4 py-3 text-right font-mono ${tone(changePcts[p.symbol] ?? 0)}`}>
                        {changePcts[p.symbol] != null ? fmtPct(changePcts[p.symbol]) : "—"}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-medium">{cSym}{num2(p.marketValue)}</td>
                      <td className="px-4 py-3 text-right font-mono text-muted">{totalAssets > 0 ? `${((p.marketValue / totalAssets) * 100).toFixed(1)}%` : "—"}</td>
                      <td className={`px-4 py-3 text-right font-mono ${tone(p.capitalGain)}`}>{signed(p.capitalGain)}</td>
                      <td className={`px-4 py-3 text-right font-mono ${tone(p.realizedPL)}`}>{p.realizedPL === 0 ? "—" : signed(p.realizedPL)}</td>
                      <td className={`px-4 py-3 text-right font-mono ${tone(p.totalPct)}`}>{fmtPct(p.totalPct)}</td>
                    </tr>
                  ))}
                  {searchedActive.length > 1 && (() => {
                    const totMktVal = searchedActive.reduce((s, p) => s + p.marketValue, 0);
                    const totCapGain = searchedActive.reduce((s, p) => s + p.capitalGain, 0);
                    const totRealized = searchedActive.reduce((s, p) => s + p.realizedPL, 0);
                    const totCost = searchedActive.reduce((s, p) => s + p.avgCost * p.shares, 0);
                    const blendedPct = totCost > 0 ? (totCapGain / totCost) * 100 : 0;
                    return (
                      <tr className="bg-surface-2/60 font-semibold">
                        <td className="px-4 py-3 text-muted">Total</td>
                        <td colSpan={4} />
                        <td className="px-4 py-3 text-right font-mono">{cSym}{num2(totMktVal)}</td>
                        <td />
                        <td className={`px-4 py-3 text-right font-mono ${tone(totCapGain)}`}>{signed(totCapGain)}</td>
                        <td className={`px-4 py-3 text-right font-mono ${tone(totRealized)}`}>{totRealized === 0 ? "—" : signed(totRealized)}</td>
                        <td className={`px-4 py-3 text-right font-mono ${tone(blendedPct)}`}>{fmtPct(blendedPct)}</td>
                      </tr>
                    );
                  })()}
                </tbody>
              </table>
            </div>
          </>
        )
      )}

      {/* Closed Positions */}
      {activeTab === "closed" && (
        searchedClosed.length === 0 ? (
          <div className="card px-4 py-10 text-center text-sm text-subtle">
            {q ? `No results for "${searchQuery}".` : `No closed positions${marketFilter !== "all" ? ` in ${marketFilter}` : ""}.`}
          </div>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-sm min-w-[600px]">
              <thead>
                <tr>
                  <th className="text-left px-4 py-3">Symbol</th>
                  <th className="text-right px-4 py-3">Invested</th>
                  <th className="text-right px-4 py-3">Realized</th>
                  <th className="text-right px-4 py-3">Dividends</th>
                  <th className="text-right px-4 py-3">Total return</th>
                  <th className="text-right px-4 py-3">Return</th>
                </tr>
              </thead>
              <tbody>
                {searchedClosed.map((p) => (
                  <tr key={p.symbol}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{p.symbol}</p>
                      <p className="text-xs text-subtle max-w-[160px] truncate">{p.stockName}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{cSym}{num2(p.totalInvested)}</td>
                    <td className={`px-4 py-3 text-right font-mono ${tone(p.realizedPL)}`}>{signed(p.realizedPL)}</td>
                    <td className="px-4 py-3 text-right font-mono">{cSym}{num2(p.totalDividends)}</td>
                    <td className={`px-4 py-3 text-right font-mono ${tone(p.totalReturn)}`}>{signed(p.totalReturn)}</td>
                    <td className={`px-4 py-3 text-right font-mono ${tone(p.totalPct)}`}>{fmtPct(p.totalPct)}</td>
                  </tr>
                ))}
                {searchedClosed.length > 1 && (() => {
                  const totInvested = searchedClosed.reduce((s, p) => s + p.totalInvested, 0);
                  const totRealized = searchedClosed.reduce((s, p) => s + p.realizedPL, 0);
                  const totDivs = searchedClosed.reduce((s, p) => s + p.totalDividends, 0);
                  const totReturn = searchedClosed.reduce((s, p) => s + p.totalReturn, 0);
                  const blendedPct = totInvested > 0 ? (totRealized / totInvested) * 100 : 0;
                  return (
                    <tr className="bg-surface-2/60 font-semibold">
                      <td className="px-4 py-3 text-muted">Total</td>
                      <td className="px-4 py-3 text-right font-mono">{cSym}{num2(totInvested)}</td>
                      <td className={`px-4 py-3 text-right font-mono ${tone(totRealized)}`}>{signed(totRealized)}</td>
                      <td className="px-4 py-3 text-right font-mono">{cSym}{num2(totDivs)}</td>
                      <td className={`px-4 py-3 text-right font-mono ${tone(totReturn)}`}>{signed(totReturn)}</td>
                      <td className={`px-4 py-3 text-right font-mono ${tone(blendedPct)}`}>{fmtPct(blendedPct)}</td>
                    </tr>
                  );
                })()}
              </tbody>
            </table>
          </div>
        )
      )}

      {/* Transactions */}
      {activeTab === "transactions" && (
        searchedTransactions.length === 0 ? (
          <div className="card px-4 py-10 text-center text-sm text-subtle">
            {q ? `No results for "${searchQuery}".` : `No transactions${marketFilter !== "all" ? ` in ${marketFilter}` : ""} yet.`}
          </div>
        ) : (
          <div className="card overflow-hidden">
            <ul className="divide-y divide-line">
              {[...searchedTransactions].reverse().map((tx) => {
                const sym = normalizeTicker(tx.ticker);
                const native = detectCurrency(sym) === "TWD" ? "NT$" : "$";
                const amount = tx.type === "Dividend" ? tx.price : tx.shares * tx.price;
                if (editingTxId === tx.id) {
                  const div = editTx.type === "Dividend";
                  return (
                    <li key={tx.id} className="px-4 sm:px-5 py-3 bg-accent-soft/60" onKeyDown={editTxKeys}>
                      <div className="grid grid-cols-2 sm:grid-cols-[0.9fr_1.1fr_0.9fr_1.3fr_0.8fr_0.9fr_0.7fr] gap-2">
                        <select aria-label="Type" value={editTx.type} autoFocus
                          onChange={(e) => setEditTx((f) => ({ ...f, type: e.target.value as Transaction["type"] }))} className="input py-1.5!">
                          {TX_TYPES.map((t) => <option key={t}>{t}</option>)}
                        </select>
                        <input type="date" aria-label="Date" value={editTx.date}
                          onChange={(e) => setEditTx((f) => ({ ...f, date: e.target.value }))} className="input py-1.5!" />
                        <input type="text" aria-label="Ticker" placeholder="Ticker" value={editTx.ticker}
                          onChange={(e) => setEditTx((f) => ({ ...f, ticker: e.target.value }))} className="input py-1.5! uppercase" />
                        <input type="text" aria-label="Stock name" placeholder="Stock name" value={editTx.stockName}
                          onChange={(e) => setEditTx((f) => ({ ...f, stockName: e.target.value }))} className="input py-1.5!" />
                        <input type="number" inputMode="decimal" aria-label="Shares" placeholder={div ? "Shares (0 ok)" : "Shares"} value={editTx.shares}
                          onChange={(e) => setEditTx((f) => ({ ...f, shares: e.target.value }))} className="input py-1.5! tabular-nums" />
                        <input type="number" inputMode="decimal" aria-label={div ? "Dividend amount" : "Price per share"}
                          placeholder={div ? "Dividend" : "Price"} value={editTx.price}
                          onChange={(e) => setEditTx((f) => ({ ...f, price: e.target.value }))} className="input py-1.5! tabular-nums" />
                        <input type="number" inputMode="decimal" aria-label="Fee" placeholder="Fee" value={editTx.fee}
                          onChange={(e) => setEditTx((f) => ({ ...f, fee: e.target.value }))} className="input py-1.5! tabular-nums" />
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <button onClick={saveEditTx} className="btn-primary btn-sm"><Icon name="check" className="w-3.5 h-3.5" />Save</button>
                        <button onClick={cancelEditTx} className="btn-ghost btn-sm">Cancel</button>
                        <span className="hidden sm:inline text-xs text-subtle ml-1">
                          {div ? "Price = total dividend amount · " : ""}Enter to save · Esc to cancel
                        </span>
                      </div>
                    </li>
                  );
                }
                return (
                  <li key={tx.id} className="group flex items-center gap-3 px-4 sm:px-5 py-3 hover:bg-surface-2/60">
                    <span className={`w-[4.5rem] shrink-0 text-center ${
                      tx.type === "Buy" ? "chip-pos" : tx.type === "Sell" ? "chip-neg" : tx.type === "Dividend" ? "chip-accent" : "chip"
                    }`}>{tx.type}</span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{sym}{tx.stockName && <span className="ml-2 font-normal text-subtle">{tx.stockName}</span>}</p>
                      <p className="text-xs text-subtle tabular-nums">
                        {tx.date}
                        {tx.type !== "Dividend" && <> · {tx.shares} @ {native}{num2(tx.price)}</>}
                        {tx.fee ? <> · fee {native}{num2(tx.fee)}</> : null}
                      </p>
                    </div>
                    <span className="hidden sm:block text-sm font-mono tabular-nums">{tx.type === "Split" ? `${tx.shares} sh` : `${native}${num2(amount)}`}</span>
                    <div className="flex items-center sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                      <button onClick={() => startEditTx(tx)} className="icon-btn h-8 w-8 hover:text-accent" aria-label="Edit">
                        <Icon name="pencil" className="w-4 h-4" />
                      </button>
                      <button onClick={() => removeTransaction(tx.id)} className="icon-btn h-8 w-8 hover:text-neg" aria-label="Delete">
                        <Icon name="x" className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      )}
    </div>
    <ToastContainer toasts={toasts} dismiss={dismiss} />

    {/* Price chart sheet */}
    {chartPos && (() => {
      const pct = changePcts[chartPos.symbol];
      const pts = chartPoints;
      const first = pts[0]?.close;
      const last = pts[pts.length - 1]?.close;
      const sixMo = first && last ? ((last - first) / first) * 100 : null;
      const lineColor = sixMo == null || sixMo >= 0 ? "var(--pos)" : "var(--neg)";
      const nativeSym = chartPos.currency === "TWD" ? "NT$" : "$";
      // Chart prices come from Yahoo in the stock's own currency; convert the avg-cost line to match.
      const toNative = chartPos.currency === "TWD" && displayCurrency === "USD" ? fxRate
        : chartPos.currency === "USD" && displayCurrency === "TWD" ? 1 / fxRate : 1;
      const avgNative = chartPos.avgCost * toNative;
      return (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm" onClick={() => setChartPos(null)}>
          <div className="bg-surface border border-line rounded-t-3xl sm:rounded-3xl w-full sm:max-w-xl p-5 sm:p-6 pb-safe shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line-strong sm:hidden" />
            <div className="flex items-start justify-between mb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-semibold">{chartPos.symbol}</h2>
                  {pct != null && <span className={pct >= 0 ? "chip-pos" : "chip-neg"}>{fmtPct(pct)} today</span>}
                </div>
                {chartPos.stockName && <p className="text-xs text-subtle mt-0.5">{chartPos.stockName}</p>}
                <p className="text-3xl font-semibold tracking-tight tabular-nums mt-2">{nativeSym}{num2(chartPos.currentPrice * toNative)}</p>
              </div>
              <button onClick={() => setChartPos(null)} className="icon-btn" aria-label="Close"><Icon name="x" className="w-4 h-4" /></button>
            </div>

            {chartLoading ? (
              <div className="h-48 flex items-center justify-center text-subtle text-sm">Loading chart…</div>
            ) : pts.length === 0 ? (
              <div className="h-48 flex items-center justify-center text-subtle text-sm">No chart data available</div>
            ) : (() => {
              const allValues = pts.map((p) => p.close).concat(avgNative);
              const minVal = Math.min(...allValues) * 0.98;
              const maxVal = Math.max(...allValues) * 1.02;
              return (
                <>
                  <p className="text-xs text-subtle mb-2">
                    6 months{sixMo != null && <> · <span className={tone(sixMo)}>{fmtPct(sixMo)}</span></>}
                  </p>
                  <div className="h-52 -ml-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={pts} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                        <defs>
                          <linearGradient id="pxFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={lineColor} stopOpacity={0.25} />
                            <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} strokeDasharray="3 3" />
                        <XAxis dataKey="date" tickLine={false} axisLine={false} tickFormatter={(d) => d.slice(5)} minTickGap={32} />
                        <YAxis tickLine={false} axisLine={false} domain={[minVal, maxVal]} width={48}
                          tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Number(v).toFixed(0))} />
                        <Tooltip formatter={(v) => [`${nativeSym}${num2(Number(v))}`, "Close"]} />
                        <ReferenceLine y={avgNative} stroke="var(--warn)" strokeDasharray="4 3" strokeWidth={1.5}
                          label={{ value: `Your avg ${nativeSym}${num2(avgNative)}`, position: "insideTopRight", fontSize: 11, fill: "var(--warn)" }} />
                        <Area type="monotone" dataKey="close" stroke={lineColor} strokeWidth={2} fill="url(#pxFill)" dot={false} activeDot={{ r: 4 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </>
              );
            })()}

            <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-line">
              {[
                ["Shares", sharesFmt(chartPos.shares), ""],
                ["Avg cost", `${cSym}${num2(chartPos.avgCost)}`, ""],
                ["Market value", `${cSym}${num2(chartPos.marketValue)}`, ""],
                ["Unrealized", signed(chartPos.capitalGain), tone(chartPos.capitalGain)],
              ].map(([l, v, c]) => (
                <div key={l}>
                  <p className="text-xs text-subtle">{l}</p>
                  <p className={`text-sm font-semibold mt-0.5 tabular-nums ${c}`}>{v}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    })()}
    </>
  );
}
