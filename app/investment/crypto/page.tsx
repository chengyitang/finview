"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { CryptoTransaction, CryptoTxType } from "@/types";
import { loadCryptoTransactions, saveCryptoTransactions, saveCryptoSnapshot, loadCryptoSnapshot, loadOkxBills, saveOkxBills } from "@/lib/storage";
import { OkxBill, billLabel, externalBills, STABLE_CCYS } from "@/lib/okxBills";
import { priceAt, cryptoTicker } from "@/lib/performance";
import type { PriceSeries } from "@/lib/yahooFinance";
import KPICard from "@/components/ui/KPICard";
import Icon from "@/components/ui/Icon";
import { useToast, ToastContainer } from "@/components/ui/Toast";
import {
  BarChart, Bar, Cell, CartesianGrid, XAxis, YAxis, Tooltip,
  ResponsiveContainer, PieChart, Pie,
} from "recharts";

const COIN_COLORS = [
"#f59e0b", "#6366f1", "#10b981", "#f43f5e", "#22d3ee",
"#8b5cf6", "#fb923c", "#14b8a6", "#a78bfa", "#e879f9",
];

const INPUT = "input";

const fmt = (n: number) =>
  `$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtAmt = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 8 });
const fmtPct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
const fmtSigned = (n: number) => `${n >= 0 ? "+" : "−"}${fmt(n)}`;
const STABLECOINS = new Set(["USDT", "USDC", "USDG", "DAI", "FDUSD", "PYUSD", "TUSD", "BUSD", "USD"]);

interface OkxTickerData {
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  vol24h: number;
}

type OkxBalances = Record<string, { trading: number; funding: number; valueUSD: number }>;

interface Holding {
  symbol: string;
  coinName: string;
  amount: number;
  totalCost: number;
  avgCost: number;
  price: number;
  marketValue: number;
  capitalGain: number;
  totalPct: number;
}

interface OkxTrade {
  tradeId: string;
  date: string;
  symbol: string;
  coinName: string;
  type: string;
  amount: number;
  priceUSD: number;
  fee: number;
}

function aggregateHoldings(txs: CryptoTransaction[], prices: Record<string, number>): Holding[] {
  const map = new Map<string, { symbol: string; coinName: string; amount: number; totalCost: number }>();

  for (const tx of txs.slice().sort((a, b) => a.date.localeCompare(b.date))) {
    if (!map.has(tx.symbol))
      map.set(tx.symbol, { symbol: tx.symbol, coinName: tx.coinName, amount: 0, totalCost: 0 });
    const h = map.get(tx.symbol)!;

    if (tx.type === "Buy" || tx.type === "Receive") {
      // WAVG: blend new purchase into running cost
      h.totalCost += tx.amount * tx.priceUSD + tx.fee;
      h.amount += tx.amount;
    } else {
      // Sell/Send: reduce cost proportionally, then reset if position fully closed
      const cpu = h.amount > 0 ? h.totalCost / h.amount : 0;
      h.totalCost -= cpu * tx.amount;
      h.amount -= tx.amount;
      if (h.amount < 1e-9) {
        // Position fully closed — reset so a future rebuy starts fresh
        h.amount = 0;
        h.totalCost = 0;
      }
    }
  }

  return Array.from(map.values())
    .filter((h) => h.amount > 1e-9)
    .map((h) => {
      const price = prices[h.symbol] ?? 0;
      const marketValue = h.amount * price;
      const avgCost = h.amount > 0 ? h.totalCost / h.amount : 0;
      const capitalGain = marketValue - h.totalCost;
      const totalPct = h.totalCost > 0 ? (capitalGain / h.totalCost) * 100 : 0;
      return { ...h, price, marketValue, avgCost, capitalGain, totalPct };
    })
    .sort((a, b) => b.marketValue - a.marketValue);
}

export default function CryptoPage() {
  const [transactions, setTransactions] = useState<CryptoTransaction[]>([]);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [tickers, setTickers] = useState<Record<string, OkxTickerData>>({});

  const [okxKey, setOkxKey] = useState("");
  const [okxSecret, setOkxSecret] = useState("");
  const [okxPassphrase, setOkxPassphrase] = useState("");
  const [showOkxPanel, setShowOkxPanel] = useState(false);
  const [okxBalances, setOkxBalances] = useState<OkxBalances | null>(null);
  const [lastSynced, setLastSynced] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [bills, setBills] = useState<OkxBill[]>([]);
  const [loadingBills, setLoadingBills] = useState(false);
  const [depositPx, setDepositPx] = useState<Record<string, PriceSeries>>({});

  const { toasts, addToast, dismiss } = useToast();
  const didAutoSync = useRef(false);

  const fetchOkxPrices = useCallback(async (syms: string[]) => {
    if (syms.length === 0) return;
    try {
      const res = await fetch(`/api/okx/prices?symbols=${syms.join(",")}`);
      if (!res.ok) return;
      const data: Record<string, OkxTickerData> = await res.json();
      const priceMap: Record<string, number> = {};
      for (const [sym, td] of Object.entries(data)) priceMap[sym] = td.price;
      setPrices((p) => ({ ...p, ...priceMap }));
      setTickers((t) => ({ ...t, ...data }));
    } catch { /* silent */ }
  }, []);

  // Load data + auto-sync OKX on mount
  useEffect(() => {
    setTransactions(loadCryptoTransactions());
    setBills(loadOkxBills());
    if (typeof window === "undefined") return;
    const key = localStorage.getItem("fv_okx_key") ?? "";
    const secret = localStorage.getItem("fv_okx_secret") ?? "";
    const pass = localStorage.getItem("fv_okx_passphrase") ?? "";
    setOkxKey(key);
    setOkxSecret(secret);
    setOkxPassphrase(pass);

    if (key && secret && pass && !didAutoSync.current) {
      didAutoSync.current = true;
      const hdrs = { "x-okx-key": key, "x-okx-secret": secret, "x-okx-passphrase": pass };
      setSyncing(true);
      fetch("/api/okx/balances", { headers: hdrs })
        .then((r) => r.json())
        .then((data: OkxBalances) => {
          setOkxBalances(data);
          setLastSynced(new Date().toLocaleTimeString());
          const syms = Object.keys(data);
          if (syms.length) fetchOkxPrices(syms);
        })
        .catch(() => {})
        .finally(() => setSyncing(false));
    }
  }, [fetchOkxPrices]);

  // Fetch CoinGecko prices for transaction symbols not covered by OKX prices
  useEffect(() => {
    if (transactions.length === 0) return;
    const syms = [...new Set(transactions.map((t) => t.symbol))];
    const missing = syms.filter((s) => !prices[s]);
    if (missing.length === 0) return;
    // Try OKX first, then CoinGecko fallback
    fetchOkxPrices(missing).then(() => {
      const stillMissing = missing.filter((s) => !prices[s]);
      if (stillMissing.length === 0) return;
      fetch(`/api/crypto?symbols=${stillMissing.join(",")}`)
        .then((r) => r.json())
        .then((data) => { if (data) setPrices((p) => ({ ...p, ...data })); })
        .catch(() => {});
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transactions]);

  // Historical prices for crypto deposits/withdrawals, so they can be valued on the day they moved.
  useEffect(() => {
    const ext = externalBills(bills).filter((b) => !STABLE_CCYS.has(b.ccy));
    if (ext.length === 0) return;
    const from = new Date(Math.min(...ext.map((b) => b.ts)) - 7 * 86_400_000).toISOString().slice(0, 10);
    Promise.all(
      [...new Set(ext.map((b) => b.ccy))].map(async (ccy) => {
        try {
          const r = await fetch(`/api/stock/series?ticker=${encodeURIComponent(cryptoTicker(ccy))}&from=${from}`);
          return r.ok ? ([ccy, (await r.json()) as PriceSeries] as const) : null;
        } catch { return null; }
      })
    ).then((rows) => setDepositPx(Object.fromEntries(rows.filter((r) => r !== null))));
  }, [bills]);

  const holdings = aggregateHoldings(transactions, prices);

  // OKX only returns a USD value (eqUsd) for the trading account. Value the full
  // balance (trading + funding) at the live price so funding-account coins count too.
  const okxValued: OkxBalances | null = okxBalances
    ? Object.fromEntries(
        Object.entries(okxBalances).map(([ccy, b]) => {
          const px = STABLECOINS.has(ccy) ? 1 : prices[ccy];
          return [ccy, { ...b, valueUSD: px ? (b.trading + b.funding) * px : b.valueUSD }];
        })
      )
    : null;
  const okxTotalUSD = okxValued
    ? Object.values(okxValued).reduce((s, b) => s + b.valueUSD, 0)
    : 0;
  const liveValue = okxValued ? okxTotalUSD : holdings.reduce((s, h) => s + h.marketValue, 0);

  // All-time P&L — only on coin amounts whose cost is known from imported trades.
  //   For each coin in the OKX balance, the part backed by fills (up to the fills-implied
  //   amount) is valued against its WAVG cost. Any extra amount (deposits, converts,
  //   fiat buys, rewards) has no known cost, so it is reported as "untracked" instead of
  //   being assigned the fills' average cost.
  //   Without OKX balances, falls back to transaction-only computation.
  const holdingsBySymbol = new Map(holdings.map((h) => [h.symbol, h]));
  let plGain = 0;
  let plCost = 0;
  let untrackedValue = 0;

  if (okxValued) {
    for (const [ccy, bal] of Object.entries(okxValued)) {
      const totalAmt = bal.trading + bal.funding;
      const unitValue = totalAmt > 0 ? bal.valueUSD / totalAmt : 0;
      const h = holdingsBySymbol.get(ccy);
      const trackedAmt = h && h.avgCost > 0 && !STABLECOINS.has(ccy) ? Math.min(totalAmt, h.amount) : 0;
      if (trackedAmt > 0) {
        const cost = trackedAmt * h!.avgCost;
        plCost += cost;
        plGain += trackedAmt * unitValue - cost;
      }
      untrackedValue += (totalAmt - trackedAmt) * unitValue;
    }
  } else {
    plCost = holdings.reduce((s, h) => s + h.totalCost, 0);
    plGain = holdings.reduce((s, h) => s + h.capitalGain, 0);
  }

  // Account-level P&L once OKX account history is loaded: value now − net money deposited.
  const ext = externalBills(bills);
  let netDeposited = 0;
  let depositsPriced = ext.length > 0;
  for (const b of ext) {
    const d = new Date(b.ts).toISOString().slice(0, 10);
    const p = STABLE_CCYS.has(b.ccy) ? 1 : priceAt(depositPx[b.ccy], d, "close");
    if (p == null) { depositsPriced = false; break; }
    netDeposited += b.balChg * p;
  }
  const accountLevel = !!okxValued && depositsPriced && netDeposited > 0;
  if (accountLevel) {
    plGain = liveValue - netDeposited;
    plCost = netDeposited;
  }

  const allTimeGain = plGain;
  const allTimePct = plCost > 0 ? (plGain / plCost) * 100 : 0;

  // 24h portfolio change from OKX ticker data
  const dayGain = okxValued
    ? Object.entries(okxValued).reduce((sum, [ccy, bal]) => {
        const tk = tickers[ccy];
        if (!tk || tk.change24h === 0) return sum;
        const totalAmt = bal.trading + bal.funding;
        const open24h = tk.price / (1 + tk.change24h / 100);
        return sum + totalAmt * (tk.price - open24h);
      }, 0)
    : 0;
  const dayPct = liveValue > 0 ? (dayGain / (liveValue - dayGain)) * 100 : 0;

  const holdingsKey = okxValued
    ? JSON.stringify(Object.fromEntries(Object.entries(okxValued).map(([c, b]) => [c, b.trading + b.funding])))
    : "";
  useEffect(() => {
    if (liveValue > 0) {
      saveCryptoSnapshot({
        valueUSD: liveValue,
        updatedAt: new Date().toISOString().slice(0, 10),
        ...(holdingsKey && { holdings: JSON.parse(holdingsKey) }),
      });
    } else if (transactions.length === 0 && loadCryptoSnapshot() !== null) {
      saveCryptoSnapshot({ valueUSD: 0, updatedAt: new Date().toISOString().slice(0, 10) });
    }
  }, [liveValue, transactions.length, holdingsKey]);

  // Chart data — prefer OKX live balances, fall back to computed holdings
  const pieData = (okxValued
    ? Object.entries(okxValued)
        .filter(([, b]) => b.valueUSD > 0.01)
        .sort(([, a], [, b]) => b.valueUSD - a.valueUSD)
        .map(([ccy, b]) => ({ name: ccy, value: b.valueUSD }))
    : holdings.map((h) => ({ name: h.symbol, value: h.marketValue }))
  ).slice(0, 10);

  const totalPieValue = pieData.reduce((s, d) => s + d.value, 0);

  function okxCreds() {
    return { "x-okx-key": okxKey, "x-okx-secret": okxSecret, "x-okx-passphrase": okxPassphrase };
  }

  function saveOkxCredentials() {
    localStorage.setItem("fv_okx_key", okxKey);
    localStorage.setItem("fv_okx_secret", okxSecret);
    localStorage.setItem("fv_okx_passphrase", okxPassphrase);
    addToast("Credentials saved");
  }

  async function syncOkxBalances() {
    if (!okxKey || !okxSecret || !okxPassphrase) { addToast("Enter credentials first"); return; }
    setSyncing(true);
    try {
      const res = await fetch("/api/okx/balances", { headers: okxCreds() });
      const data = await res.json();
      if (!res.ok) { addToast(`Sync failed: ${data.error}`); return; }
      setOkxBalances(data);
      setLastSynced(new Date().toLocaleTimeString());
      const syms = Object.keys(data);
      if (syms.length) fetchOkxPrices(syms);
    } catch (err) {
      addToast(`Sync failed: ${err instanceof Error ? err.message : "Network error"}`);
    } finally {
      setSyncing(false);
    }
  }

  async function importOkxTrades() {
    if (!okxKey || !okxSecret || !okxPassphrase) { addToast("Enter credentials first"); return; }
    setImporting(true);
    try {
      const res = await fetch("/api/okx/trades", { headers: okxCreds() });
      const data = await res.json();
      if (!res.ok) { addToast(`Import failed: ${data.error}`); return; }

      const existingIds = new Set(transactions.map((t) => t.id));
      const newTrades: CryptoTransaction[] = (data.trades as OkxTrade[])
        .filter((t) => !existingIds.has(`okx-${t.tradeId}`))
        .map((t) => ({
          id: `okx-${t.tradeId}`,
          date: t.date,
          symbol: t.symbol,
          coinName: t.coinName,
          type: t.type as CryptoTxType,
          amount: t.amount,
          priceUSD: t.priceUSD,
          fee: t.fee,
        }));

      if (newTrades.length === 0) { addToast("No new trades to import"); return; }

      const updated = [...transactions, ...newTrades].sort((a, b) => a.date.localeCompare(b.date));
      setTransactions(updated);
      saveCryptoTransactions(updated);
      addToast(`Imported ${newTrades.length} of ${data.total} trades from OKX`);

      const newSyms = [...new Set(newTrades.map((t) => t.symbol))].filter((s) => !prices[s]);
      if (newSyms.length) fetchOkxPrices(newSyms);
    } catch (err) {
      addToast(`Import failed: ${err instanceof Error ? err.message : "Network error"}`);
    } finally {
      setImporting(false);
    }
  }

  async function loadAccountHistory() {
    if (!okxKey || !okxSecret || !okxPassphrase) { addToast("Enter credentials first"); return; }
    setLoadingBills(true);
    try {
      const res = await fetch("/api/okx/bills", { headers: okxCreds() });
      const data = await res.json();
      if (!res.ok) { addToast(`History failed: ${data.error}`); return; }
      setBills(data.bills);
      saveOkxBills(data.bills);
      addToast(`Loaded ${data.total} account history records`);
    } catch (err) {
      addToast(`History failed: ${err instanceof Error ? err.message : "Network error"}`);
    } finally {
      setLoadingBills(false);
    }
  }

  // Funding-account history summary: one row per bill type × currency
  const billSummary = Object.values(
    bills.reduce<Record<string, { label: string; ccy: string; count: number; net: number; first: number; last: number }>>((acc, b) => {
      const k = `${b.type}|${b.ccy}`;
      const row = (acc[k] ??= { label: billLabel(b.type), ccy: b.ccy, count: 0, net: 0, first: b.ts, last: b.ts });
      row.count += 1;
      row.net += b.balChg;
      row.first = Math.min(row.first, b.ts);
      row.last = Math.max(row.last, b.ts);
      return acc;
    }, {})
  ).sort((a, b) => a.first - b.first);
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

  const okxConnected = !!(okxKey && okxSecret && okxPassphrase);

  return (
    <>
      <div className="page max-w-6xl">

        {/* Header */}
        <div className="flex items-center justify-between mb-1">
          <div className="flex items-center gap-3">
            <h1 className="page-title">Crypto</h1>
            {okxConnected && (
              <span className="flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-full bg-pos-soft text-pos">
                <span className={`w-1.5 h-1.5 rounded-full bg-pos ${syncing ? "animate-pulse" : ""}`} />
                {syncing ? "Syncing…" : "OKX Live"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {lastSynced && <span className="text-xs text-subtle">Updated {lastSynced}</span>}
            {okxConnected && (
              <button onClick={syncOkxBalances} disabled={syncing}
                className="text-xs px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-medium">
                ↻ Refresh
              </button>
            )}
          </div>
        </div>
        <p className="page-sub mb-6 sm:mb-8">
          Live balances via OKX. Import trades for P&amp;L tracking.
        </p>

        {/* KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-6">
          <KPICard label="Total Value" value={fmt(liveValue)} />
          <KPICard
            label="24h Change"
            value={okxValued ? fmtSigned(dayGain) : "—"}
            positive={dayGain > 0}
            negative={dayGain < 0}
          />
          <KPICard
            label="All-time P&L"
            value={plCost > 0 ? fmtSigned(allTimeGain) : "—"}
            sub={accountLevel
              ? `Value − ${fmt(netDeposited)} net deposited`
              : untrackedValue > 0.5 ? `Excludes ${fmt(untrackedValue)} with no trade history — load account history` : undefined}
            positive={plCost > 0 && allTimeGain > 0}
            negative={plCost > 0 && allTimeGain < 0}
          />
          <KPICard
            label={accountLevel ? "Return" : "Return (tracked)"}
            value={plCost > 0 ? `${allTimePct >= 0 ? "+" : ""}${allTimePct.toFixed(1)}%` : "—"}
            positive={plCost > 0 && allTimePct > 0}
            negative={plCost > 0 && allTimePct < 0}
          />
        </div>

        {/* Ticker Strip */}
        {okxValued && pieData.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-2 mb-6" style={{ scrollbarWidth: "none" }}>
            {pieData.map((d, i) => {
              const tk = tickers[d.name];
              const chg = tk?.change24h ?? 0;
              return (
                <div key={d.name} className="flex-shrink-0 card px-4 py-3 min-w-[148px]">
                  <div className="flex items-center justify-between mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COIN_COLORS[i % COIN_COLORS.length] }} />
                      <span className="font-bold text-sm text-fg">{d.name}</span>
                    </div>
                    <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${
                      chg > 0 ? "bg-pos-soft text-pos" :
                      chg < 0 ? "bg-neg-soft text-neg" :
"bg-surface-2 text-muted"
                    }`}>
                      {chg >= 0 ? "+" : ""}{chg.toFixed(2)}%
                    </span>
                  </div>
                  <p className="text-base font-mono font-semibold text-fg">
                    {tk ? fmt(tk.price) : "—"}
                  </p>
                  <p className="text-xs text-subtle mt-0.5">
                    {fmt(d.value)} · {totalPieValue > 0 ? ((d.value / totalPieValue) * 100).toFixed(1) : 0}%
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {/* Charts — Donut + Bar */}
        {pieData.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-6">
            {/* Donut Pie */}
            <div className="md:col-span-2 card p-4 flex flex-col">
              <p className="text-sm font-medium mb-2 text-muted">Allocation</p>
              <div className="flex-1 flex flex-col items-center justify-center">
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart>
                    <Pie
                      data={pieData}
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={90}
                      paddingAngle={2}
                      dataKey="value"
                    >
                      {pieData.map((_, i) => (
                        <Cell key={i} fill={COIN_COLORS[i % COIN_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v) => [fmt(Number(v)), "Value"]}
                      labelStyle={{ color: "#111" }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex flex-wrap gap-x-4 gap-y-1.5 justify-center mt-1">
                  {pieData.map((d, i) => (
                    <div key={d.name} className="flex items-center gap-1.5 text-xs">
                      <div className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: COIN_COLORS[i % COIN_COLORS.length] }} />
                      <span className="text-muted">{d.name}</span>
                      <span className="text-subtle">
                        {totalPieValue > 0 ? ((d.value / totalPieValue) * 100).toFixed(1) : 0}%
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Bar Chart */}
            <div className="md:col-span-3 card p-4">
              <p className="text-sm font-medium mb-3 text-muted">Holdings by Value</p>
              <ResponsiveContainer width="100%" height={Math.max(180, pieData.length * 36)}>
                <BarChart data={pieData} layout="vertical" margin={{ left: 0, right: 16, top: 4, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" className="" horizontal={false} />
                  <XAxis type="number" tick={{ fill: "#71717a", fontSize: 11 }}
                    tickFormatter={(v) => v >= 1000 ? `$${(v / 1000).toFixed(0)}k` : `$${v}`} />
                  <YAxis type="category" dataKey="name" width={52} tick={{ fill: "#71717a", fontSize: 11 }} />
                  <Tooltip formatter={(v) => [fmt(Number(v)), "Value"]} labelStyle={{ color: "#111" }} />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {pieData.map((_, i) => <Cell key={i} fill={COIN_COLORS[i % COIN_COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* OKX Account Panel */}
        <div className="card mb-6 overflow-hidden">
          <button
            onClick={() => setShowOkxPanel(!showOkxPanel)}
            className="w-full flex items-center justify-between px-5 py-3 hover:bg-surface-2 transition-colors"
          >
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm">OKX Account</span>
              {okxConnected && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-pos-soft text-pos">
                  Connected
                </span>
              )}
              {okxValued && (
                <span className="text-xs text-muted">— {fmt(okxTotalUSD)} total</span>
              )}
            </div>
            <Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${showOkxPanel ? "rotate-180" : ""}`} />
          </button>

          {showOkxPanel && (
            <div className="px-5 pb-5 border-t border-line pt-4">
              <p className="text-xs text-muted mb-3">
                Credentials stored locally. Create a read-only key at{" "}
                <a href="https://app.okx.com/en-us/account/my-api" target="_blank" rel="noopener noreferrer"
                  className="text-accent hover:underline">
                  OKX → Account → API
                </a>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                <div>
                  <label className="text-xs text-muted mb-1 block">API Key</label>
                  <input type="text" value={okxKey} onChange={(e) => setOkxKey(e.target.value)} placeholder="API Key" className={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-muted mb-1 block">Secret Key</label>
                  <input type="password" value={okxSecret} onChange={(e) => setOkxSecret(e.target.value)} placeholder="Secret Key" className={INPUT} />
                </div>
                <div>
                  <label className="text-xs text-muted mb-1 block">Passphrase</label>
                  <input type="password" value={okxPassphrase} onChange={(e) => setOkxPassphrase(e.target.value)} placeholder="Passphrase" className={INPUT} />
                </div>
              </div>
              <div className="flex gap-2 flex-wrap">
                <button onClick={saveOkxCredentials}
                  className="btn-secondary btn-sm">
                  Save Credentials
                </button>
                <button onClick={syncOkxBalances} disabled={syncing}
                  className="btn-primary btn-sm">
                  {syncing ? "Syncing…" : "Sync Balances"}
                </button>
                <button onClick={importOkxTrades} disabled={importing}
                  className="btn-primary btn-sm">
                  {importing ? "Importing…" : "Import All Trades"}
                </button>
                <button onClick={loadAccountHistory} disabled={loadingBills}
                  className="btn-primary btn-sm">
                  {loadingBills ? "Loading history… (about 1s per 100 records)" : "Load Account History"}
                </button>
              </div>

              {billSummary.length > 0 && (
                <div className="mt-4 overflow-x-auto">
                  <p className="text-xs font-medium text-muted mb-2">
                    Funding account history — {bills.length} records, {day(bills[0].ts)} → {day(bills[bills.length - 1].ts)}
                  </p>
                  <table className="w-full text-sm min-w-[480px]">
                    <thead>
                      <tr className="border-b border-line text-muted text-xs">
                        <th className="text-left px-3 py-2">Type</th>
                        <th className="text-left px-3 py-2">Coin</th>
                        <th className="text-right px-3 py-2">Count</th>
                        <th className="text-right px-3 py-2">Net change</th>
                        <th className="text-left px-3 py-2">First</th>
                        <th className="text-left px-3 py-2">Last</th>
                      </tr>
                    </thead>
                    <tbody>
                      {billSummary.map((r) => (
                        <tr key={`${r.label}|${r.ccy}`} className="border-b border-line">
                          <td className="px-3 py-2">{r.label}</td>
                          <td className="px-3 py-2 font-medium">{r.ccy}</td>
                          <td className="px-3 py-2 text-right font-mono">{r.count}</td>
                          <td className="px-3 py-2 text-right font-mono">{r.net >= 0 ? "+" : "−"}{fmtAmt(Math.abs(r.net))}</td>
                          <td className="px-3 py-2 text-xs text-muted">{day(r.first)}</td>
                          <td className="px-3 py-2 text-xs text-muted">{day(r.last)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Live balances table */}
              {okxValued && Object.keys(okxValued).length > 0 && (
                <div className="mt-4 overflow-x-auto">
                  <p className="text-xs font-medium text-muted mb-2">Live Balances</p>
                  <table className="w-full text-sm min-w-[400px]">
                    <thead>
                      <tr className="border-b border-line text-muted">
                        <th className="text-left px-2 py-2">Coin</th>
                        <th className="text-right px-2 py-2">Trading</th>
                        <th className="text-right px-2 py-2">Funding</th>
                        <th className="text-right px-2 py-2">24h</th>
                        <th className="text-right px-2 py-2">Value (USD)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(okxValued)
                        .sort(([, a], [, b]) => b.valueUSD - a.valueUSD)
                        .map(([ccy, bal]) => {
                          const tk = tickers[ccy];
                          const chg = tk?.change24h ?? 0;
                          return (
                            <tr key={ccy} className="border-b border-line">
                              <td className="px-2 py-2 font-medium">{ccy}</td>
                              <td className="px-2 py-2 text-right font-mono text-xs text-muted">
                                {bal.trading > 0 ? fmtAmt(bal.trading) : "—"}
                              </td>
                              <td className="px-2 py-2 text-right font-mono text-xs text-muted">
                                {bal.funding > 0 ? fmtAmt(bal.funding) : "—"}
                              </td>
                              <td className={`px-2 py-2 text-right text-xs font-medium ${
                                chg > 0 ? "text-pos" :
                                chg < 0 ? "text-neg" : "text-subtle"
                              }`}>
                                {tk ? fmtPct(chg) : "—"}
                              </td>
                              <td className="px-2 py-2 text-right font-mono">
                                {bal.valueUSD > 0 ? fmt(bal.valueUSD) : "—"}
                              </td>
                            </tr>
                          );
                        })}
                      <tr className="border-t border-line">
                        <td colSpan={3} className="px-2 py-2 text-right text-xs text-muted">
                          24h Portfolio Change
                        </td>
                        <td className={`px-2 py-2 text-right text-xs font-semibold ${
                          dayGain > 0 ? "text-pos" :
                          dayGain < 0 ? "text-neg" : "text-subtle"
                        }`}>
                          {dayGain !== 0 ? fmtPct(dayPct) : "—"}
                        </td>
                        <td className={`px-2 py-2 text-right font-mono font-semibold ${
                          dayGain > 0 ? "text-pos" :
                          dayGain < 0 ? "text-neg" : ""
                        }`}>
                          {dayGain !== 0 ? `${dayGain >= 0 ? "+" : ""}${fmt(dayGain)}` : fmt(okxTotalUSD)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <ToastContainer toasts={toasts} dismiss={dismiss} />
    </>
  );
}
