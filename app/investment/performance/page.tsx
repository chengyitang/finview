"use client";

import { useEffect, useState } from "react";
import {
  LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, ReferenceLine,
} from "recharts";
import KPICard from "@/components/ui/KPICard";
import { useLayout } from "@/components/layout/LayoutContext";
import {
  loadTransactions, loadRetirement, loadCryptoTransactions, loadGrants, loadCustomCompanies,
  loadCryptoSnapshot, loadOkxBills,
} from "@/lib/storage";
import { CryptoSnapshot, OkxBill, STABLE_CCYS, externalBills } from "@/lib/okxBills";
import { BUILTIN_COMPANIES } from "@/lib/companies";
import { normalizeTicker } from "@/lib/portfolio";
import { getVestingEvents } from "@/lib/vesting";
import type { PriceSeries } from "@/lib/yahooFinance";
import {
  BENCH_TICKER, FX_TICKER, SLEEVE_LABELS, SleeveKey, Sleeve, Prices,
  buildGrid, brokerageSleeve, cryptoSleeve, cryptoTicker, evaluate, firstActiveIndex,
  okxAccountSleeve, retirementSleeve, rsuSleeve, todayISO,
} from "@/lib/performance";
import { Company, CryptoTransaction, Grant, RetirementAccount, Transaction } from "@/types";

const ALL_SLEEVES: SleeveKey[] = ["brokerage", "401k", "hsa", "ira", "crypto", "rsu"];
const SETTINGS_KEY = "fv_perf_sleeves"; // UI preference only — not synced
const PERIODS = ["All", "YTD", "1Y", "3Y", "5Y"] as const;
type Period = (typeof PERIODS)[number];
const STABLE = new Set(["USDT", "USDC", "DAI", "USDG", "FDUSD", "PYUSD", "TUSD", "BUSD", "USD"]);

interface Data {
  txs: Transaction[];
  retirement: RetirementAccount[];
  crypto: CryptoTransaction[];
  grants: Grant[];
  companies: Company[];
  bills: OkxBill[];
  snap: CryptoSnapshot | null;
  from: string;
}

const pct = (r: number | null, digits = 1) => (r == null ? "—" : `${r >= 0 ? "+" : ""}${(r * 100).toFixed(digits)}%`);
const usd = (n: number) =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const kFmt = (v: number) =>
  Math.abs(v) >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : `${(v / 1_000).toFixed(0)}k`;

function retirementKey(t: RetirementAccount["type"]): "401k" | "hsa" | "ira" {
  return t === "401k" ? "401k" : t === "HSA" ? "hsa" : "ira";
}

function loadData(): Data {
  const txs = loadTransactions();
  const retirement = loadRetirement();
  const crypto = loadCryptoTransactions();
  const grants = loadGrants();
  const companies = [...BUILTIN_COMPANIES, ...loadCustomCompanies()];
  const bills = loadOkxBills();
  const snap = loadCryptoSnapshot();

  const dates: string[] = [
    ...txs.map((t) => t.date),
    ...crypto.map((t) => t.date.slice(0, 10)),
    ...retirement.map((e) => `${e.year}-${String(e.month ?? 1).padStart(2, "0")}-01`),
    ...externalBills(bills).map((b) => new Date(b.ts).toISOString().slice(0, 10)),
  ];
  for (const g of grants) {
    const c = companies.find((x) => x.id === g.companyId);
    if (c) for (const ev of getVestingEvents(g, c)) if (ev.vested) dates.push(ev.vestDate);
  }
  const from = dates.filter(Boolean).sort()[0] ?? todayISO();
  return { txs, retirement, crypto, grants, companies, bills, snap, from };
}

function tickersFor(d: Data): string[] {
  const set = new Set<string>([BENCH_TICKER, FX_TICKER]);
  for (const t of d.txs) set.add(normalizeTicker(t.ticker));
  for (const t of d.crypto) if (!STABLE.has(t.symbol.toUpperCase())) set.add(cryptoTicker(t.symbol));
  for (const c of [...Object.keys(d.snap?.holdings ?? {}), ...externalBills(d.bills).map((b) => b.ccy)]) {
    if (!STABLE_CCYS.has(c)) set.add(cryptoTicker(c));
  }
  for (const g of d.grants) {
    const c = d.companies.find((x) => x.id === g.companyId);
    if (c && !c.private && c.ticker) set.add(c.ticker);
  }
  return [...set];
}

export default function PerformancePage() {
  const { hideValues } = useLayout();
  const [data, setData] = useState<Data | null>(null);
  const [prices, setPrices] = useState<Prices>({});
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState<SleeveKey[]>(ALL_SLEEVES);
  const [period, setPeriod] = useState<Period>("All");

  useEffect(() => {
    let saved: SleeveKey[] | null = null;
    try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null"); } catch { /* ignore */ }
    const d = loadData();

    // Pad the start so FX and prices exist on/before the first flow.
    const from = new Date(Date.parse(`${d.from}T00:00:00Z`) - 10 * 86_400_000).toISOString().slice(0, 10);
    Promise.all(
      tickersFor(d).map(async (t) => {
        try {
          const res = await fetch(`/api/stock/series?ticker=${encodeURIComponent(t)}&from=${from}`);
          if (!res.ok) return [t, undefined] as const;
          const s: PriceSeries = await res.json();
          return [t, s.dates?.length ? s : undefined] as const;
        } catch {
          return [t, undefined] as const;
        }
      })
    ).then((entries) => {
      if (saved) setEnabled(saved);
      setData(d);
      setPrices(Object.fromEntries(entries));
      setLoading(false);
    });
  }, []);

  function toggle(k: SleeveKey) {
    const next = enabled.includes(k) ? enabled.filter((x) => x !== k) : [...enabled, k];
    setEnabled(next);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  }

  if (!data || loading) {
    return <div className="p-8 text-sm text-zinc-500">Loading price history…</div>;
  }

  // ── Build sleeves ──
  const grid = buildGrid(data.from);
  const warnings: string[] = [];
  const byType = (k: "401k" | "hsa" | "ira") => data.retirement.filter((e) => retirementKey(e.type) === k);
  const available: Partial<Record<SleeveKey, Sleeve>> = {};
  if (data.txs.length) available.brokerage = brokerageSleeve(data.txs, grid, prices, warnings);
  for (const k of ["401k", "hsa", "ira"] as const) {
    if (byType(k).length) available[k] = retirementSleeve(k, byType(k), grid, warnings);
  }
  const okxSleeve = data.bills.length ? okxAccountSleeve(data.bills, data.snap, grid, prices, warnings) : null;
  if (okxSleeve) {
    available.crypto = okxSleeve;
  } else if (data.crypto.length) {
    available.crypto = cryptoSleeve(data.crypto, grid, prices, warnings);
    const okxSnap = data.snap;
    if (okxSnap && okxSnap.valueUSD > 0) {
      const fromTrades = available.crypto.values[grid.length - 1];
      const gap = okxSnap.valueUSD - fromTrades;
      if (Math.abs(gap) > Math.max(50, 0.05 * okxSnap.valueUSD)) {
        warnings.push(
          `Crypto: your imported trades explain ${usd(fromTrades)} of your ${usd(okxSnap.valueUSD)} OKX balance ` +
          `(as of ${okxSnap.updatedAt}). Click "Load Account History" on the Crypto page so deposits are used instead.`
        );
      }
    }
  }
  if (data.grants.length) available.rsu = rsuSleeve(data.grants, data.companies, grid, prices, warnings);

  const bench = prices[BENCH_TICKER];
  if (!bench) warnings.push("Could not load VOO history — benchmark figures are unavailable.");
  else if (bench.dates[0] > data.from) warnings.push(`VOO history starts ${bench.dates[0]}; earlier flows use its first price.`);
  if (!prices[FX_TICKER] && data.txs.some((t) => normalizeTicker(t.ticker).endsWith(".TW"))) {
    warnings.push("Could not load USD/TWD history — Taiwan holdings use a fallback rate of 30.");
  }

  const active = ALL_SLEEVES.filter((k) => available[k] && enabled.includes(k)).map((k) => available[k]!);
  const hasAny = Object.keys(available).length > 0;

  // ── Window ──
  const activeStart = active.length ? firstActiveIndex(active, grid) : 0;
  const today = todayISO();
  const target =
    period === "All" ? null :
    period === "YTD" ? `${+today.slice(0, 4) - 1}-12-31` :
    `${+today.slice(0, 4) - +period[0]}${today.slice(4)}`;
  let startIdx = activeStart;
  if (target) {
    for (let i = 0; i < grid.length; i++) if (grid[i] <= target) startIdx = Math.max(i, activeStart);
  }
  const clipped = target != null && startIdx === activeStart && grid[activeStart] > target;

  const total = active.length && startIdx < grid.length - 1 ? evaluate(active, grid, startIdx, bench) : null;
  // Each account is measured from the later of the window start and its own first activity,
  // so an account opened recently isn't annualized over years it didn't exist.
  const rows = active.map((s) => ({
    key: s.key,
    r: evaluate([s], grid, Math.min(grid.length - 2, Math.max(startIdx, firstActiveIndex([s], grid))), bench),
  }));

  const mask = (s: string) => (hideValues ? "••••" : s);
  const diff = total ? total.endValue - total.shadowEnd : 0;
  const chartData = total?.series.map((p) => ({ ...p, label: p.date.slice(0, 7) })) ?? [];

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto">
      <h1 className="text-2xl font-bold mb-1">Performance vs VOO</h1>
      <p className="text-zinc-500 dark:text-zinc-400 text-sm mb-6">
        All selected accounts combined into one portfolio, in USD. Compared with a shadow portfolio that puts
        the exact same contributions and withdrawals into VOO on the same dates.
      </p>

      {!hasAny ? (
        <p className="text-sm text-zinc-500">No transactions, retirement entries, crypto, or RSU grants yet.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 mb-4">
            {ALL_SLEEVES.filter((k) => available[k]).map((k) => {
              const on = enabled.includes(k);
              return (
                <button key={k} onClick={() => toggle(k)}
                  className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${on
                    ? "bg-blue-600 border-blue-600 text-white"
                    : "bg-transparent border-gray-300 dark:border-zinc-700 text-zinc-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800"}`}>
                  {on ? "✓ " : ""}{SLEEVE_LABELS[k]}
                </button>
              );
            })}
            <span className="flex-1" />
            {PERIODS.map((p) => (
              <button key={p} onClick={() => setPeriod(p)}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${period === p
                  ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                  : "bg-gray-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-gray-200 dark:hover:bg-zinc-700"}`}>
                {p}
              </button>
            ))}
          </div>

          {!total ? (
            <p className="text-sm text-zinc-500">Select at least one account.</p>
          ) : (
            <>
              <p className="text-sm text-zinc-600 dark:text-zinc-300 mb-4">
                {total.startDate} → {total.endDate}
                {clipped && <span className="text-zinc-400"> (history starts here)</span>}
                {" · "}
                {hideValues ? "Same cash flows into VOO" : (
                  <>Same cash flows into VOO would be worth <b>{usd(total.shadowEnd)}</b> —{" "}
                    you are <b className={diff >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}>
                      {usd(Math.abs(diff))} {diff >= 0 ? "ahead" : "behind"}</b>.</>
                )}
              </p>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
                <KPICard label="Portfolio Value" value={usd(total.endValue)}
                  sub={`Gain ${usd(total.gain)} on ${usd(total.netFlows)} net added`} />
                <KPICard label="Your XIRR" value={pct(total.xirr)}
                  sub={`VOO, same flows: ${pct(total.shadowXirr)}`}
                  positive={total.xirr != null && total.shadowXirr != null && total.xirr > total.shadowXirr}
                  negative={total.xirr != null && total.shadowXirr != null && total.xirr < total.shadowXirr} />
                <KPICard label="Your TWR (annualized)" value={pct(total.twrAnnualized)}
                  sub={`VOO: ${pct(total.benchAnnualized)}`}
                  positive={total.twrAnnualized != null && total.benchAnnualized != null && total.twrAnnualized > total.benchAnnualized}
                  negative={total.twrAnnualized != null && total.benchAnnualized != null && total.twrAnnualized < total.benchAnnualized} />
                <KPICard label="Your TWR (cumulative)" value={pct(total.twr)} sub={`VOO: ${pct(total.benchTwr)}`} />
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-6">
                <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl p-4">
                  <p className="text-sm font-medium mb-3 text-zinc-600 dark:text-zinc-300">Value: you vs same cash into VOO</p>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" className="dark:stroke-zinc-700" />
                      <XAxis dataKey="label" tick={{ fill: "#71717a", fontSize: 11 }} minTickGap={24} />
                      <YAxis tick={{ fill: "#71717a", fontSize: 11 }} tickFormatter={(v) => (hideValues ? "" : kFmt(v))} width={48} />
                      <Tooltip formatter={(v, name) => [mask(usd(Number(v))), name]} labelStyle={{ color: "#111" }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Line type="monotone" dataKey="value" name="Your portfolio" stroke="#3b82f6" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="shadow" name="Shadow VOO" stroke="#f59e0b" strokeWidth={2} dot={false} />
                      <Line type="stepAfter" dataKey="invested" name="Net contributed" stroke="#a1a1aa" strokeDasharray="4 4" strokeWidth={1.5} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
                <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl p-4">
                  <p className="text-sm font-medium mb-3 text-zinc-600 dark:text-zinc-300">Time-weighted return vs VOO total return</p>
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={chartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" className="dark:stroke-zinc-700" />
                      <XAxis dataKey="label" tick={{ fill: "#71717a", fontSize: 11 }} minTickGap={24} />
                      <YAxis tick={{ fill: "#71717a", fontSize: 11 }} tickFormatter={(v) => `${Number(v).toFixed(0)}%`} width={48} />
                      <Tooltip formatter={(v, name) => [`${Number(v).toFixed(1)}%`, name]} labelStyle={{ color: "#111" }} />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <ReferenceLine y={0} stroke="#a1a1aa" />
                      <Line type="monotone" dataKey="twrPct" name="Your TWR" stroke="#3b82f6" strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="benchPct" name="VOO" stroke="#f59e0b" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl overflow-x-auto mb-6">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                      <th className="text-left px-4 py-3">Account</th>
                      <th className="text-right px-4 py-3">Value</th>
                      <th className="text-right px-4 py-3">Net added</th>
                      <th className="text-right px-4 py-3">Gain</th>
                      <th className="text-right px-4 py-3">XIRR</th>
                      <th className="text-right px-4 py-3">VOO XIRR (same flows)</th>
                      <th className="text-right px-4 py-3">TWR (ann.)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...rows, { key: "total" as const, r: total }].map(({ key, r }) => (
                      <tr key={key} className={`border-b border-gray-100 dark:border-zinc-800/50 ${key === "total" ? "font-semibold" : ""}`}>
                        <td className="px-4 py-3">{key === "total" ? "Total" : SLEEVE_LABELS[key]}</td>
                        <td className="px-4 py-3 text-right font-mono">{mask(usd(r.endValue))}</td>
                        <td className="px-4 py-3 text-right font-mono">{mask(usd(r.netFlows))}</td>
                        <td className={`px-4 py-3 text-right font-mono ${r.gain >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-500 dark:text-red-400"}`}>
                          {mask(usd(r.gain))}
                        </td>
                        <td className="px-4 py-3 text-right font-mono">{pct(r.xirr)}</td>
                        <td className="px-4 py-3 text-right font-mono text-zinc-500">{pct(r.shadowXirr)}</td>
                        <td className="px-4 py-3 text-right font-mono">{pct(r.twrAnnualized)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {warnings.length > 0 && (
            <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-900/40 rounded-xl px-4 py-3 mb-6">
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400 mb-1">Data notes</p>
              <ul className="text-xs text-amber-800 dark:text-amber-300/80 list-disc pl-4 space-y-0.5">
                {[...new Set(warnings)].map((w) => <li key={w}>{w}</li>)}
              </ul>
            </div>
          )}

          <details className="text-xs text-zinc-500 dark:text-zinc-400">
            <summary className="cursor-pointer font-medium mb-2">How this is calculated</summary>
            <ul className="list-disc pl-4 space-y-1">
              <li><b>Cash flows:</b> brokerage buys add money; sells and cash dividends take it out. Retirement contributions and employer match add money in the middle of each month. Each vested RSU counts as added money at that day&apos;s price. Crypto buys and receives add money; sells and sends take it out.</li>
              <li><b>XIRR</b> (money-weighted) answers &quot;how did my dollars do,&quot; so it counts when you added money. <b>VOO XIRR (same flows)</b> sends each of your cash flows into VOO, dividends reinvested, on the same date. That makes it the like-for-like comparison.</li>
              <li><b>TWR</b> (time-weighted) chains monthly returns (Modified Dietz method), so the size and timing of contributions don&apos;t affect it. Compare it with VOO&apos;s total return.</li>
              <li><b>Retirement accounts</b> only have a balance at each entry. Between two entries, a constant monthly return is solved for that links them given the contributions. The first entry&apos;s balance counts as an opening deposit, so no return is credited before it. After the latest entry, the balance is held flat.</li>
              <li><b>HSA</b> uses the invested balance and money moved into investments, if you entered them on the HSA page.</li>
              <li><b>RSU</b> counts vested shares only and assumes you still hold them. Sales recorded in the RSU tracker aren&apos;t tracked, so turn this off if you have sold vested shares. Turn it off too if you also entered vested shares as buys in Portfolio, or they&apos;ll count twice.</li>
              <li><b>Taiwan stocks</b> are converted at the USD/TWD rate on each date, so currency gains and losses are part of your return.</li>
              <li>Prices come from Yahoo Finance daily closes. Splits use your recorded Split transactions.</li>
            </ul>
          </details>
        </>
      )}
    </div>
  );
}
