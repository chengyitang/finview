"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { CryptoTransaction, CryptoTxType } from "@/types";
import { loadCryptoTransactions, saveCryptoTransactions, saveCryptoSnapshot, loadCryptoSnapshot, loadOkxBills, saveOkxBills } from "@/lib/storage";
import { OkxBill, billLabel, externalBills, STABLE_CCYS } from "@/lib/okxBills";
import { priceAt, cryptoTicker } from "@/lib/performance";
import type { PriceSeries } from "@/lib/yahooFinance";
import Icon from "@/components/ui/Icon";
import { useToast, ToastContainer } from "@/components/ui/Toast";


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
  const [flowsExpanded, setFlowsExpanded] = useState(false);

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
          setLastSynced(new Date().toLocaleTimeString("en-US"));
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
      setLastSynced(new Date().toLocaleTimeString("en-US"));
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

  // ── Holdings rows (live OKX balances, else trade-derived holdings) ──
  const rows = (okxValued
    ? Object.entries(okxValued).map(([ccy, b]) => ({ ccy, amount: b.trading + b.funding, value: b.valueUSD }))
    : holdings.map((h) => ({ ccy: h.symbol, amount: h.amount, value: h.marketValue }))
  ).filter((r) => r.value > 0.01).sort((a, b) => b.value - a.value);
  const rowsTotal = rows.reduce((s, r) => s + r.value, 0);
  // Allocation bar: first three validated series slots, everything else folded into "Other".
  const SLOT = ["var(--series-1)", "var(--series-2)", "var(--series-3)"];
  const allocSegs = rows.slice(0, 3).map((r, i) => ({ label: r.ccy, value: r.value, color: SLOT[i] }));
  const allocRest = rows.slice(3).reduce((s, r) => s + r.value, 0);
  if (allocRest > 0) allocSegs.push({ label: "Other", value: allocRest, color: "var(--line-strong)" });

  // ── Deposits / withdrawals timeline ──
  const flows = ext
    .map((b) => {
      const d = new Date(b.ts).toISOString().slice(0, 10);
      const px = STABLE_CCYS.has(b.ccy) ? 1 : priceAt(depositPx[b.ccy], d, "close");
      return { id: `${b.ts}-${b.ccy}-${b.balChg}`, date: d, ccy: b.ccy, amount: b.balChg, usd: px != null ? b.balChg * px : null, label: billLabel(b.type) };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const depositsUSD = flows.filter((f) => (f.usd ?? 0) > 0).reduce((s, f) => s + (f.usd ?? 0), 0);
  const withdrawalsUSD = -flows.filter((f) => (f.usd ?? 0) < 0).reduce((s, f) => s + (f.usd ?? 0), 0);
  const tone = (n: number) => (n > 0 ? "text-pos" : n < 0 ? "text-neg" : "text-subtle");
  const coinPrice = (ccy: string) => (STABLECOINS.has(ccy) ? 1 : tickers[ccy]?.price ?? prices[ccy]);
  const [showAllFlows, setShowAllFlows] = [flowsExpanded, setFlowsExpanded];
  const visibleFlows = showAllFlows ? flows : flows.slice(0, 6);
  const barMax = Math.max(liveValue, netDeposited, 1);

  return (
    <>
      <div className="page max-w-6xl">
        {/* Header */}
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="page-title">Crypto</h1>
              {okxConnected && (
                <span className="chip-pos">
                  <span className={`h-1.5 w-1.5 rounded-full bg-pos ${syncing ? "animate-pulse" : ""}`} />
                  {syncing ? "Syncing…" : "OKX live"}
                </span>
              )}
            </div>
            <p className="page-sub">
              Balances from your OKX account{lastSynced && <> · updated {lastSynced}</>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {okxConnected && (
              <button onClick={syncOkxBalances} disabled={syncing} className="icon-btn" aria-label="Refresh balances" title="Refresh balances">
                <svg className={`w-4 h-4 ${syncing ? "animate-spin" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" />
                </svg>
              </button>
            )}
            <button onClick={() => setShowOkxPanel(!showOkxPanel)} className="btn-secondary btn-sm">
              {okxConnected ? "Connection & data" : "Connect OKX"}
            </button>
          </div>
        </div>

        {!okxConnected && rows.length === 0 && !showOkxPanel && (
          <section className="card relative overflow-hidden p-6 sm:p-8 mb-6">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_80%_at_100%_0%,var(--accent-soft),transparent)]" />
            <div className="relative max-w-lg">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-accent-soft text-accent mb-4"><Icon name="bitcoin" className="w-5 h-5" /></span>
              <h2 className="text-lg font-semibold tracking-tight">Connect your OKX account</h2>
              <p className="mt-1.5 text-sm text-muted">Use a read-only API key. Balances, prices and your deposit history load automatically; nothing is ever traded.</p>
              <button onClick={() => setShowOkxPanel(true)} className="btn-primary mt-5">Connect OKX</button>
            </div>
          </section>
        )}

        {/* Hero */}
        {(rows.length > 0 || okxValued) && (
          <section className="card relative overflow-hidden p-5 sm:p-7 mb-6">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_90%_at_100%_0%,color-mix(in_oklab,var(--series-2)_14%,transparent),transparent)]" />
            <div className="relative grid gap-8 lg:grid-cols-2 lg:items-center">
              <div>
                <p className="kicker">Total value</p>
                <p className="mt-2 text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums">{fmt(liveValue)}</p>
                {okxValued && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className={dayGain > 0 ? "chip-pos" : dayGain < 0 ? "chip-neg" : "chip"}>
                      <Icon name={dayGain >= 0 ? "trendUp" : "trendDown"} className="w-3.5 h-3.5" />
                      {fmtSigned(dayGain)} · {fmtPct(dayPct)}
                    </span>
                    <span className="text-xs text-subtle">24h</span>
                  </div>
                )}
                <dl className="mt-6 grid grid-cols-2 gap-4 text-sm max-w-sm">
                  <div>
                    <dt className="text-xs text-subtle">{accountLevel ? "All-time P&L" : "P&L (tracked trades)"}</dt>
                    <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${plCost > 0 ? tone(allTimeGain) : ""}`}>{plCost > 0 ? fmtSigned(allTimeGain) : "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-subtle">Return</dt>
                    <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${plCost > 0 ? tone(allTimePct) : ""}`}>
                      {plCost > 0 ? `${allTimePct >= 0 ? "+" : ""}${allTimePct.toFixed(1)}%` : "—"}
                    </dd>
                  </div>
                </dl>
                {!accountLevel && untrackedValue > 0.5 && (
                  <p className="mt-3 text-xs text-subtle">
                    Excludes {fmt(untrackedValue)} with no trade history.{" "}
                    {okxConnected && <button onClick={loadAccountHistory} disabled={loadingBills} className="text-accent hover:underline">{loadingBills ? "Loading history…" : "Load account history"}</button>}
                  </p>
                )}
              </div>

              {accountLevel ? (
                <div>
                  <p className="card-title mb-4">Money in vs. value now</p>
                  <div className="space-y-4">
                    {[
                      { label: "Net deposited", value: netDeposited, color: "var(--subtle)", sub: withdrawalsUSD > 0 ? `${fmt(depositsUSD)} in · ${fmt(withdrawalsUSD)} out` : `${flows.length} deposit${flows.length === 1 ? "" : "s"}` },
                      { label: "Value now", value: liveValue, color: allTimeGain >= 0 ? "var(--pos)" : "var(--neg)", sub: `${fmtSigned(allTimeGain)} vs. deposited` },
                    ].map((b) => (
                      <div key={b.label}>
                        <div className="flex items-baseline justify-between text-sm">
                          <span className="text-muted">{b.label}</span>
                          <span className="font-semibold tabular-nums">{fmt(b.value)}</span>
                        </div>
                        <div className="mt-1.5 h-3 rounded-full bg-surface-3 overflow-hidden">
                          <div className="h-full rounded-full" style={{ width: `${(b.value / barMax) * 100}%`, background: b.color }} />
                        </div>
                        <p className="mt-1 text-xs text-subtle">{b.sub}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : allocSegs.length > 0 ? (
                <div>
                  <p className="card-title mb-4">Allocation</p>
                  <div className="flex h-3 gap-0.5 overflow-hidden rounded-full">
                    {allocSegs.map((a) => <div key={a.label} style={{ width: `${(a.value / rowsTotal) * 100}%`, background: a.color }} />)}
                  </div>
                  <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted">
                    {allocSegs.map((a) => (
                      <li key={a.label}><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: a.color }} />{a.label} {((a.value / rowsTotal) * 100).toFixed(1)}%</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </section>
        )}

        {/* Holdings */}
        {rows.length > 0 && (
          <section className="card overflow-hidden mb-6">
            <div className="flex items-baseline justify-between px-5 pt-5 pb-3">
              <p className="card-title">Holdings</p>
              <p className="text-xs text-subtle">{rows.length} coin{rows.length === 1 ? "" : "s"}</p>
            </div>
            {accountLevel && allocSegs.length > 1 && (
              <div className="px-5 pb-4">
                <div className="flex h-2 gap-0.5 overflow-hidden rounded-full">
                  {allocSegs.map((a) => <div key={a.label} title={a.label} style={{ width: `${(a.value / rowsTotal) * 100}%`, background: a.color }} />)}
                </div>
              </div>
            )}
            <ul className="divide-y divide-line border-t border-line">
              {rows.map((r, i) => {
                const tk = tickers[r.ccy];
                const px = coinPrice(r.ccy);
                const w = rowsTotal > 0 ? (r.value / rowsTotal) * 100 : 0;
                return (
                  <li key={r.ccy} className="grid grid-cols-[auto_1fr_auto] sm:grid-cols-[auto_1.2fr_1fr_1fr_auto] items-center gap-3 sm:gap-4 px-5 py-3.5">
                    <span className="grid h-9 w-9 place-items-center rounded-full text-[11px] font-bold"
                      style={{ background: `color-mix(in oklab, ${i < 3 ? SLOT[i] : "var(--subtle)"} 16%, transparent)`, color: i < 3 ? SLOT[i] : "var(--muted)" }}>
                      {r.ccy.slice(0, 4)}
                    </span>
                    <div className="min-w-0">
                      <p className="font-medium">{r.ccy}</p>
                      <p className="text-xs text-subtle tabular-nums truncate">{fmtAmt(r.amount)} {r.ccy}</p>
                    </div>
                    <div className="hidden sm:block text-right">
                      <p className="text-sm tabular-nums">{px ? fmt(px) : "—"}</p>
                      {tk && !STABLECOINS.has(r.ccy) ? <p className={`text-xs tabular-nums ${tone(tk.change24h)}`}>{fmtPct(tk.change24h)} 24h</p> : <p className="text-xs text-subtle">{STABLECOINS.has(r.ccy) ? "Stablecoin" : ""}</p>}
                    </div>
                    <div className="hidden sm:flex items-center gap-2">
                      <span className="flex-1 h-1.5 rounded-full bg-surface-3 overflow-hidden">
                        <span className="block h-full rounded-full bg-accent" style={{ width: `${w}%` }} />
                      </span>
                      <span className="w-12 text-right text-xs tabular-nums text-muted">{w.toFixed(1)}%</span>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">{fmt(r.value)}</p>
                      <p className="sm:hidden text-xs tabular-nums text-subtle">
                        {tk && !STABLECOINS.has(r.ccy) ? <span className={tone(tk.change24h)}>{fmtPct(tk.change24h)}</span> : null}
                        {tk && !STABLECOINS.has(r.ccy) ? " · " : ""}{w.toFixed(0)}%
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Deposits & withdrawals */}
        {flows.length > 0 && (
          <section className="card overflow-hidden mb-6">
            <div className="flex items-baseline justify-between px-5 pt-5 pb-3">
              <p className="card-title">Deposits &amp; withdrawals</p>
              <p className="text-xs text-subtle">valued on the day they moved</p>
            </div>
            <ul className="divide-y divide-line border-t border-line">
              {visibleFlows.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-5 py-3">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${f.amount >= 0 ? "bg-pos-soft text-pos" : "bg-neg-soft text-neg"}`}>
                    <Icon name={f.amount >= 0 ? "download" : "upload"} className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm">{f.label}</p>
                    <p className="text-xs text-subtle tabular-nums">{f.date}</p>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-medium tabular-nums ${tone(f.amount)}`}>{f.amount >= 0 ? "+" : "−"}{fmtAmt(Math.abs(f.amount))} {f.ccy}</p>
                    {f.usd != null && !STABLE_CCYS.has(f.ccy) && <p className="text-xs text-subtle tabular-nums">{fmt(f.usd)}</p>}
                  </div>
                </li>
              ))}
            </ul>
            {flows.length > 6 && (
              <button onClick={() => setShowAllFlows(!showAllFlows)} className="w-full border-t border-line px-5 py-2.5 text-xs text-muted hover:text-fg hover:bg-surface-2">
                {showAllFlows ? "Show less" : `Show all ${flows.length}`}
              </button>
            )}
          </section>
        )}

        {/* OKX connection & data */}
        {showOkxPanel && (
          <section className="card mb-6 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
              <span className="flex items-center gap-2 font-semibold text-sm">
                OKX connection
                {okxConnected && <span className="chip-pos">Connected</span>}
              </span>
              <button onClick={() => setShowOkxPanel(false)} className="icon-btn h-8 w-8" aria-label="Close"><Icon name="x" className="w-4 h-4" /></button>
            </div>
            <div className="px-5 pb-5 pt-4">
              <p className="text-xs text-muted mb-4">
                Credentials stay in this browser and are never included in the Drive backup. Create a <span className="text-fg font-medium">read-only</span> key at{" "}
                <a href="https://app.okx.com/en-us/account/my-api" target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">OKX → Account → API</a>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
                <div>
                  <label className="label">API key</label>
                  <input type="text" value={okxKey} onChange={(e) => setOkxKey(e.target.value)} placeholder="API key" className="input" autoComplete="off" />
                </div>
                <div>
                  <label className="label">Secret key</label>
                  <input type="password" value={okxSecret} onChange={(e) => setOkxSecret(e.target.value)} placeholder="Secret key" className="input" autoComplete="off" />
                </div>
                <div>
                  <label className="label">Passphrase</label>
                  <input type="password" value={okxPassphrase} onChange={(e) => setOkxPassphrase(e.target.value)} placeholder="Passphrase" className="input" autoComplete="off" />
                </div>
              </div>
              <div className="flex gap-2 flex-wrap">
                <button onClick={saveOkxCredentials} className="btn-primary btn-sm">Save credentials</button>
                <button onClick={syncOkxBalances} disabled={syncing} className="btn-secondary btn-sm">{syncing ? "Syncing…" : "Sync balances"}</button>
                <button onClick={loadAccountHistory} disabled={loadingBills} className="btn-secondary btn-sm">
                  {loadingBills ? "Loading history… (~1s per 100 records)" : "Load account history"}
                </button>
                <button onClick={importOkxTrades} disabled={importing} className="btn-secondary btn-sm">{importing ? "Importing…" : "Import trades"}</button>
              </div>
              <p className="mt-2 text-xs text-subtle">Account history (deposits and withdrawals) gives the true all-time P&amp;L. Trades are only needed for per-coin cost.</p>

              {okxValued && Object.keys(okxValued).length > 0 && (
                <div className="mt-6 overflow-x-auto">
                  <p className="text-xs font-medium text-muted mb-2">Balances by account</p>
                  <table className="w-full text-sm min-w-[400px]">
                    <thead>
                      <tr>
                        <th className="text-left px-3 py-2">Coin</th>
                        <th className="text-right px-3 py-2">Trading</th>
                        <th className="text-right px-3 py-2">Funding</th>
                        <th className="text-right px-3 py-2">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(okxValued).sort(([, a], [, b]) => b.valueUSD - a.valueUSD).map(([ccy, bal]) => (
                        <tr key={ccy}>
                          <td className="px-3 py-2 font-medium">{ccy}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs text-muted">{bal.trading > 0 ? fmtAmt(bal.trading) : "—"}</td>
                          <td className="px-3 py-2 text-right font-mono text-xs text-muted">{bal.funding > 0 ? fmtAmt(bal.funding) : "—"}</td>
                          <td className="px-3 py-2 text-right font-mono">{bal.valueUSD > 0 ? fmt(bal.valueUSD) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {billSummary.length > 0 && (
                <div className="mt-6 overflow-x-auto">
                  <p className="text-xs font-medium text-muted mb-2">
                    Funding account history · {bills.length} records, {day(bills[0].ts)} → {day(bills[bills.length - 1].ts)}
                  </p>
                  <table className="w-full text-sm min-w-[480px]">
                    <thead>
                      <tr>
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
                        <tr key={`${r.label}|${r.ccy}`}>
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
            </div>
          </section>
        )}
      </div>
      <ToastContainer toasts={toasts} dismiss={dismiss} />
    </>
  );
}
