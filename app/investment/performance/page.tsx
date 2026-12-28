"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AreaChart, Area, LineChart, Line, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine,
} from "recharts";
import Icon from "@/components/ui/Icon";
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
  BENCHMARKS, BenchKey, FX_TICKER, SLEEVE_LABELS, benchmarkSeries, SleeveKey, Sleeve, Prices,
  buildGrid, brokerageSleeve, cryptoSleeve, cryptoTicker, evaluate, firstActiveIndex,
  okxAccountSleeve, retirementSleeve, rsuSleeve, todayISO,
} from "@/lib/performance";
import { Company, CryptoTransaction, Grant, RetirementAccount, Transaction } from "@/types";

const ALL_SLEEVES: SleeveKey[] = ["brokerage", "401k", "hsa", "ira", "crypto", "rsu"];
const SETTINGS_KEY = "fv_perf_sleeves"; // UI preference only — not synced
const BENCH_KEY = "fv_perf_bench"; // UI preference only — not synced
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

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const shortDate = (d: string) => `${MONTHS[+d.slice(5, 7) - 1]} ${+d.slice(8, 10)}, ${d.slice(0, 4)}`;
const monthTick = (d: string) => `${MONTHS[+d.slice(5, 7) - 1]} '${d.slice(2, 4)}`;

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
  const set = new Set<string>([...Object.values(BENCHMARKS).map((b) => b.ticker), FX_TICKER]);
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
  const [benchKey, setBenchKey] = useState<BenchKey>("VOO");
  const [openRow, setOpenRow] = useState<SleeveKey | "total" | null>(null);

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
      const b = localStorage.getItem(BENCH_KEY);
      if (b && b in BENCHMARKS) setBenchKey(b as BenchKey);
      setData(d);
      setPrices(Object.fromEntries(entries));
      setLoading(false);
    });
  }, []);

  function pickBench(k: BenchKey) {
    setBenchKey(k);
    localStorage.setItem(BENCH_KEY, k);
  }

  function toggle(k: SleeveKey) {
    const next = enabled.includes(k) ? enabled.filter((x) => x !== k) : [...enabled, k];
    setEnabled(next);
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  }

  if (!data || loading) {
    return (
      <div className="page max-w-7xl">
        <h1 className="page-title">Performance</h1>
        <p className="page-sub mb-6 sm:mb-8">Loading price history for your holdings…</p>
        <div className="card p-5 sm:p-7 mb-6 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
          <div className="space-y-3">
            <div className="h-3 w-32 rounded bg-surface-2 animate-pulse" />
            <div className="h-11 w-60 rounded-xl bg-surface-2 animate-pulse" />
            <div className="h-6 w-44 rounded-full bg-surface-2 animate-pulse" />
          </div>
          <div className="h-48 sm:h-56 rounded-2xl bg-surface-2 animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[0, 1, 2, 3].map((i) => <div key={i} className="card h-28 bg-surface-2/50 animate-pulse" />)}
        </div>
      </div>
    );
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

  const B = BENCHMARKS[benchKey].label;
  const bench = benchmarkSeries(benchKey, prices);
  if (!bench) warnings.push(`Could not load ${B} history — benchmark figures are unavailable.`);
  else if (bench.dates[0] > data.from) warnings.push(`${B} history starts ${bench.dates[0]}; earlier flows use its first price.`);
  if (BENCHMARKS[benchKey].currency === "TWD" && !prices[FX_TICKER]) {
    warnings.push(`Could not load USD/TWD history — ${B} is converted at a fallback rate of 30.`);
  }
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

  const m = (s: string) => (hideValues ? "••••" : s);
  const diff = total ? total.endValue - total.shadowEnd : 0;
  const ahead = diff >= 0;
  const diffPct = total && total.shadowEnd > 0 ? diff / total.shadowEnd : null;
  const edge = (r: { xirr: number | null; shadowXirr: number | null }) =>
    r.xirr != null && r.shadowXirr != null ? r.xirr - r.shadowXirr : null;
  const totalEdge = total ? edge(total) : null;
  const chartData = total?.series ?? [];
  const uniqueWarnings = [...new Set(warnings)];
  const beats = (a: number | null, b: number | null) => (a != null && b != null ? a > b : undefined);

  const periodToolbar = (
    <div className="segmented">
      {PERIODS.map((p) => (
        <button key={p} onClick={() => setPeriod(p)} data-active={period === p}>{p}</button>
      ))}
    </div>
  );

  return (
    <div className="page max-w-7xl">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-6 sm:mb-8">
        <div>
          <h1 className="page-title">Performance vs {B}</h1>
          <p className="page-sub">
            Would you have done better putting the same money into {BENCHMARKS[benchKey].name} on the same dates?
          </p>
        </div>
        {hasAny && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="segmented" aria-label="Compare with">
              {(Object.keys(BENCHMARKS) as BenchKey[]).map((k) => (
                <button key={k} onClick={() => pickBench(k)} data-active={benchKey === k}
                  title={BENCHMARKS[k].name}>vs {BENCHMARKS[k].label}</button>
              ))}
            </div>
            {periodToolbar}
          </div>
        )}
      </div>

      {!hasAny ? (
        <section className="card p-8 sm:p-12 text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent">
            <Icon name="trendUp" className="w-6 h-6" />
          </div>
          <p className="font-semibold">Nothing to compare yet</p>
          <p className="mt-1 text-sm text-muted max-w-md mx-auto">
            Add stock trades, retirement balances, crypto or RSU grants, and this page will compare them with an index fund.
          </p>
          <Link href="/investment/portfolio" className="mt-5 btn-primary inline-flex">
            <Icon name="plus" className="w-4 h-4" />Add a trade
          </Link>
        </section>
      ) : (
        <>
          {/* Account filter */}
          <div className="flex flex-wrap items-center gap-2 mb-4">
            <span className="text-xs text-subtle mr-1">Accounts</span>
            {ALL_SLEEVES.filter((k) => available[k]).map((k) => {
              const on = enabled.includes(k);
              return (
                <button key={k} onClick={() => toggle(k)} aria-pressed={on}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${on
                    ? "bg-accent-soft border-accent/30 text-accent"
                    : "bg-transparent border-line text-subtle hover:bg-surface-2 hover:text-fg"}`}>
                  {on ? <Icon name="check" className="w-3 h-3" /> : <span className="h-1.5 w-1.5 rounded-full bg-line-strong" />}
                  {SLEEVE_LABELS[k]}
                </button>
              );
            })}
          </div>

          {!total ? (
            <section className="card p-8 text-center text-sm text-muted">
              Pick at least one account above to see how it compares with {B}.
            </section>
          ) : (
            <>
              {/* Hero */}
              <section className="card relative overflow-hidden p-5 sm:p-7 mb-6">
                <div className={`pointer-events-none absolute inset-0 ${ahead
                  ? "bg-[radial-gradient(70%_90%_at_100%_0%,var(--pos-soft),transparent)]"
                  : "bg-[radial-gradient(70%_90%_at_100%_0%,var(--neg-soft),transparent)]"}`} />
                <div className="relative grid gap-6 lg:grid-cols-[1fr_1.5fr] lg:items-center">
                  <div>
                    <p className="kicker">
                      {shortDate(total.startDate)} → {shortDate(total.endDate)}
                      {clipped && <span className="normal-case tracking-normal font-normal"> · your history starts here</span>}
                    </p>
                    <p className={`mt-2 text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums ${ahead ? "text-pos" : "text-neg"}`}>
                      {hideValues ? (ahead ? "Ahead" : "Behind") : usd(Math.abs(diff))}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {ahead ? "ahead of" : "behind"} putting the same money into {B}
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-2 min-h-6">
                      {diffPct != null && (
                        <span className={ahead ? "chip-pos" : "chip-neg"}>
                          <Icon name={ahead ? "trendUp" : "trendDown"} className="w-3.5 h-3.5" />
                          {ahead ? "+" : "−"}{Math.abs(diffPct * 100).toFixed(1)}% vs {B}
                        </span>
                      )}
                      {totalEdge != null && (
                        <span className="text-xs text-subtle">
                          {pct(total.xirr)} a year vs {B}&apos;s {pct(total.shadowXirr)}
                        </span>
                      )}
                    </div>
                    <dl className="mt-6 grid grid-cols-3 gap-4 text-sm">
                      <div>
                        <dt className="flex items-center gap-1.5 text-xs text-subtle">
                          <span className="h-2 w-2 rounded-full" style={{ background: "var(--series-1)" }} />You
                        </dt>
                        <dd className="mt-0.5 font-semibold tabular-nums">{m(usd(total.endValue))}</dd>
                      </div>
                      <div>
                        <dt className="flex items-center gap-1.5 text-xs text-subtle">
                          <span className="h-2 w-2 rounded-full" style={{ background: "var(--series-2)" }} />In {B}
                        </dt>
                        <dd className="mt-0.5 font-semibold tabular-nums">{m(usd(total.shadowEnd))}</dd>
                      </div>
                      <div>
                        <dt className="flex items-center gap-1.5 text-xs text-subtle">
                          <span className="w-2.5 border-t-2 border-dashed border-subtle" />Put in
                        </dt>
                        <dd className="mt-0.5 font-semibold tabular-nums">{m(usd(total.startValue + total.netFlows))}</dd>
                      </div>
                    </dl>
                  </div>
                  <div>
                    <p className="text-xs text-subtle mb-2">Value over time</p>
                    <div className="h-52 sm:h-60 -ml-2">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                          <CartesianGrid vertical={false} strokeDasharray="3 3" />
                          <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={28} tickFormatter={monthTick} />
                          <YAxis tickLine={false} axisLine={false} width={44}
                            tickFormatter={(v) => (hideValues ? "" : kFmt(v))} />
                          <Tooltip labelFormatter={(l) => shortDate(String(l))}
                            formatter={(v, name) => [m(usd(Number(v))), name]} />
                          <Line type="stepAfter" dataKey="invested" name="Put in" stroke="var(--subtle)"
                            strokeDasharray="4 4" strokeWidth={1.5} dot={false} />
                          <Line type="monotone" dataKey="shadow" name={`Same money in ${B}`} stroke="var(--series-2)"
                            strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                          <Line type="monotone" dataKey="value" name="You" stroke="var(--series-1)"
                            strokeWidth={2.25} dot={false} activeDot={{ r: 5 }} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              </section>

              {/* KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
                <KPICard label="Yearly return" value={pct(total.xirr)}
                  sub={`${B}, same deposits: ${pct(total.shadowXirr)}`}
                  positive={beats(total.xirr, total.shadowXirr)} negative={beats(total.shadowXirr, total.xirr)}
                  hint={`What your money actually earned per year, counting when you added it (XIRR). The fairest comparison with ${B}.`} />
                <KPICard label="Picking skill" value={pct(total.twrAnnualized)}
                  sub={`${B}: ${pct(total.benchAnnualized)} a year`}
                  positive={beats(total.twrAnnualized, total.benchAnnualized)} negative={beats(total.benchAnnualized, total.twrAnnualized)}
                  hint="Yearly return with the timing and size of deposits removed (time-weighted return). Shows how well your picks did, like a fund's reported return." />
                <KPICard label="Total gain" value={`${total.gain < 0 ? "−" : "+"}${usd(Math.abs(total.gain))}`}
                  sub={`On ${usd(total.netFlows)} added in this period`}
                  positive={total.gain > 0} negative={total.gain < 0} />
                <KPICard label="Growth since start" value={pct(total.twr)}
                  sub={`${B}: ${pct(total.benchTwr)}`}
                  positive={beats(total.twr, total.benchTwr)} negative={beats(total.benchTwr, total.twr)}
                  hint={`How much $1 kept invested the whole time would have grown (cumulative time-weighted return), next to ${B}'s total return.`} />
              </div>

              <div className="grid gap-4 sm:gap-6 lg:grid-cols-2 lg:items-start mb-6">
                {/* Return chart */}
                <section className="card p-5 sm:p-6">
                  <div className="flex items-baseline justify-between gap-3 mb-1">
                    <p className="card-title">Growth of $1</p>
                    <div className="flex items-center gap-3 text-xs text-subtle">
                      <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "var(--series-1)" }} />You</span>
                      <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "var(--series-2)" }} />{B}</span>
                    </div>
                  </div>
                  <p className="text-xs text-subtle mb-4">Time-weighted, so deposits don&apos;t move the line</p>
                  <div className="h-56 sm:h-64 -ml-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={chartData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                        <defs>
                          <linearGradient id="perfGrow" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="var(--series-1)" stopOpacity={0.25} />
                            <stop offset="100%" stopColor="var(--series-1)" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} strokeDasharray="3 3" />
                        <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={28} tickFormatter={monthTick} />
                        <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v) => `${Number(v).toFixed(0)}%`} />
                        <Tooltip labelFormatter={(l) => shortDate(String(l))}
                          formatter={(v, name) => [`${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(1)}%`, name]} />
                        <ReferenceLine y={0} stroke="var(--line-strong)" />
                        <Line type="monotone" dataKey="benchPct" name={B} stroke="var(--series-2)" strokeWidth={2}
                          dot={false} activeDot={{ r: 4 }} />
                        <Area type="monotone" dataKey="twrPct" name="You" stroke="var(--series-1)" strokeWidth={2.25}
                          fill="url(#perfGrow)" dot={false} activeDot={{ r: 5 }} />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </section>

                {/* Accounts */}
                <section className="card overflow-hidden">
                  <div className="px-5 sm:px-6 pt-5 pb-3">
                    <p className="card-title">By account</p>
                    <p className="mt-0.5 text-xs text-subtle">Yearly return vs the same deposits into {B} · tap for details</p>
                  </div>
                  <ul className="divide-y divide-line border-t border-line">
                    {[...rows, { key: "total" as const, r: total }].map(({ key, r }) => {
                      const e = edge(r);
                      const isTotal = key === "total";
                      const open = openRow === key;
                      return (
                        <li key={key} className={isTotal ? "bg-surface-2/50" : ""}>
                          <button onClick={() => setOpenRow(open ? null : key)} aria-expanded={open}
                            className="w-full flex items-center gap-3 px-5 sm:px-6 py-3.5 text-left hover:bg-surface-2 transition-colors">
                            <div className="min-w-0 flex-1">
                              <p className={`text-sm truncate ${isTotal ? "font-semibold" : "font-medium"}`}>
                                {isTotal ? "All selected" : SLEEVE_LABELS[key]}
                              </p>
                              <p className="text-xs text-subtle tabular-nums">
                                {m(usd(r.endValue))}
                                <span className={r.gain >= 0 ? "text-pos" : "text-neg"}>
                                  {" · "}{hideValues ? "••••" : `${r.gain < 0 ? "−" : "+"}${usd(Math.abs(r.gain))}`}
                                </span>
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-sm font-semibold tabular-nums">{pct(r.xirr)}</p>
                              <p className="text-xs text-subtle tabular-nums">{B} {pct(r.shadowXirr)}</p>
                            </div>
                            <span className={`w-20 shrink-0 text-center ${e == null ? "chip" : e >= 0 ? "chip-pos" : "chip-neg"}`}>
                              {e == null ? "—" : `${e >= 0 ? "+" : "−"}${Math.abs(e * 100).toFixed(1)} pts`}
                            </span>
                            <Icon name="chevronDown" className={`w-4 h-4 shrink-0 text-subtle transition-transform ${open ? "rotate-180" : ""}`} />
                          </button>
                          {open && (
                            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 px-5 sm:px-6 pb-4 text-sm">
                              {([
                                ["Value now", m(usd(r.endValue))],
                                [`Same money in ${B}`, m(usd(r.shadowEnd))],
                                ["Added in period", m(usd(r.netFlows))],
                                ["Picking skill", pct(r.twrAnnualized)],
                                [B, `${pct(r.benchAnnualized)} a year`],
                                ["Measured from", shortDate(r.startDate)],
                              ] as [string, string][]).map(([l, v]) => (
                                <div key={l}>
                                  <dt className="text-xs text-subtle">{l}</dt>
                                  <dd className="mt-0.5 font-medium tabular-nums">{v}</dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              </div>
            </>
          )}

          {uniqueWarnings.length > 0 && (
            <details className="notice-warn mb-4 group">
              <summary className="cursor-pointer list-none flex items-center gap-2 text-xs font-semibold">
                <Icon name="info" className="w-4 h-4 shrink-0" />
                {uniqueWarnings.length} data note{uniqueWarnings.length > 1 ? "s" : ""} that may affect these numbers
                <Icon name="chevronDown" className="w-3.5 h-3.5 ml-auto transition-transform group-open:rotate-180" />
              </summary>
              <ul className="mt-2 text-xs text-fg/80 list-disc pl-5 space-y-1">
                {uniqueWarnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            </details>
          )}

          <details className="card px-5 py-4 text-xs text-muted group">
            <summary className="cursor-pointer list-none flex items-center gap-2 font-medium text-fg">
              How this is calculated
              <Icon name="chevronDown" className="w-3.5 h-3.5 ml-auto text-subtle transition-transform group-open:rotate-180" />
            </summary>
            <ul className="mt-3 list-disc pl-4 space-y-1.5 leading-relaxed">
              <li><b>Same money in {B}</b> sends each of your deposits and withdrawals into {B}, dividends reinvested, on the same date. It is the like-for-like comparison.</li>
              <li><b>0050</b> is priced in TWD and converted to USD at each day&apos;s USD/TWD rate, the same way your Taiwan stocks are, so the exchange rate is part of its return.</li>
              <li><b>Yearly return</b> is the money-weighted return (XIRR): it counts when you added money, so it answers &quot;how did my dollars do&quot;. The &quot;pts&quot; next to each account is the difference from {B}&apos;s XIRR with the same deposits.</li>
              <li><b>Picking skill</b> and <b>Growth of $1</b> are the time-weighted return (TWR): monthly returns chained together (Modified Dietz), so the size and timing of deposits don&apos;t affect it. Compare it with {B}&apos;s total return.</li>
              <li><b>Deposits:</b> brokerage buys add money; sells and cash dividends take it out. Retirement contributions and employer match add money in the middle of each month. Each vested RSU counts as added money at that day&apos;s price. Crypto deposits add money; withdrawals take it out.</li>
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
