"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession, signIn } from "next-auth/react";
import {
  AreaChart, Area, ResponsiveContainer, XAxis, YAxis, Tooltip, BarChart, Bar, CartesianGrid, PieChart, Pie, Cell,
} from "recharts";
import {
  loadNetWorthItems, loadVehicles, loadNetWorthHistory, loadIncome, loadExpenses, loadTax, loadRetirement,
} from "@/lib/storage";
import { computeNetWorth } from "@/lib/netWorth";
import { useLayout } from "@/components/layout/LayoutContext";
import Icon, { IconName } from "@/components/ui/Icon";
import { NAV } from "@/components/layout/nav";
import HowItWorks from "@/components/home/HowItWorks";
import { IncomeEntry, ExpenseEntry, NetWorthSnapshot, TaxEntry, RetirementAccount } from "@/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const usd = (n: number, digits = 0) =>
  `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
const compact = (n: number) =>
  Math.abs(n) >= 1_000_000 ? `$${(n / 1_000_000).toFixed(2)}M` : Math.abs(n) >= 10_000 ? `$${(n / 1_000).toFixed(1)}k` : usd(n);

interface HomeData {
  nw: ReturnType<typeof computeNetWorth>;
  history: NetWorthSnapshot[];
  income: IncomeEntry[];
  expenses: ExpenseEntry[];
  tax: TaxEntry[];
  retirement: RetirementAccount[];
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

/** One point per month (latest snapshot in each month). */
function monthlyHistory(history: NetWorthSnapshot[]) {
  const byMonth = new Map<string, NetWorthSnapshot>();
  for (const s of [...history].sort((a, b) => a.date.localeCompare(b.date))) byMonth.set(s.date.slice(0, 7), s);
  return [...byMonth.values()];
}

function Delta({ value, pct }: { value: number; pct: number | null }) {
  const up = value >= 0;
  return (
    <span className={up ? "chip-pos" : "chip-neg"}>
      <Icon name={up ? "trendUp" : "trendDown"} className="w-3.5 h-3.5" strokeWidth={2} />
      {up ? "+" : "−"}{usd(Math.abs(value))}{pct != null && ` · ${up ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`}
    </span>
  );
}

function Tile({ href, icon, label, value, sub, tone }: {
  href: string; icon: IconName; label: string; value: string; sub?: string; tone?: "pos" | "neg";
}) {
  return (
    <Link href={href} className="card group flex flex-col justify-between gap-3 p-4 sm:p-5 transition-colors hover:border-line-strong">
      <div className="flex items-center justify-between">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-surface-2 text-muted group-hover:text-accent transition-colors">
          <Icon name={icon} className="w-[18px] h-[18px]" />
        </span>
        <Icon name="chevronRight" className="w-4 h-4 text-subtle opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />
      </div>
      <div>
        <p className="kicker">{label}</p>
        <p className={`mt-1 text-xl sm:text-2xl font-semibold tracking-tight tabular-nums ${tone === "pos" ? "text-pos" : tone === "neg" ? "text-neg" : "text-fg"}`}>{value}</p>
        {sub && <p className="mt-1 text-xs text-subtle truncate">{sub}</p>}
      </div>
    </Link>
  );
}

export default function HomePage() {
  const { data: session, status } = useSession();
  const { hideValues } = useLayout();
  const [data, setData] = useState<HomeData | null>(null);

  useEffect(() => {
    fetch("/api/fx")
      .then((r) => r.json())
      .then((d) => (typeof d.rate === "number" ? d.rate : 30))
      .catch(() => 30)
      .then((fx: number) =>
        setData({
          nw: computeNetWorth(loadNetWorthItems(), loadVehicles(), fx),
          history: loadNetWorthHistory(),
          income: loadIncome(),
          expenses: loadExpenses(),
          tax: loadTax(),
          retirement: loadRetirement(),
        })
      );
  }, []);

  const m = (s: string) => (hideValues ? "••••" : s);
  const year = new Date().getFullYear();
  const month = new Date().getMonth() + 1;
  const firstName = session?.user?.name?.split(" ")[0];
  const today = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  // ── Derived ──
  const nw = data?.nw;
  const hist = data ? monthlyHistory(data.history) : [];
  const prev = hist.length >= 2 ? hist[hist.length - 2] : null;
  const change = nw && prev ? nw.netWorth - prev.netWorth : null;
  const changePct = change != null && prev && prev.netWorth !== 0 ? (change / Math.abs(prev.netWorth)) * 100 : null;
  const spark = [...hist.slice(0, -1).map((s) => ({ d: s.date.slice(0, 7), v: s.netWorth })), ...(nw ? [{ d: "Now", v: nw.netWorth }] : [])];

  const incY = data?.income.filter((e) => e.year === year) ?? [];
  const expY = data?.expenses.filter((e) => e.year === year) ?? [];
  const incomeYTD = incY.reduce((s, e) => s + e.amountUSD, 0);
  const expenseYTD = expY.reduce((s, e) => s + e.amountUSD, 0);
  const savingsRate = incomeYTD > 0 ? ((incomeYTD - expenseYTD) / incomeYTD) * 100 : null;
  const flowData = MONTHS.slice(0, month).map((label, i) => ({
    label,
    income: incY.filter((e) => e.month === i + 1).reduce((s, e) => s + e.amountUSD, 0),
    expenses: expY.filter((e) => e.month === i + 1).reduce((s, e) => s + e.amountUSD, 0),
  }));
  const thisMonthSpend = flowData[month - 1]?.expenses ?? 0;

  const taxY = data?.tax.find((t) => t.year === year) ?? data?.tax.find((t) => t.year === year - 1);
  const taxBalance = taxY ? taxY.federalPaid + taxY.statePaid - taxY.federalOwed - taxY.stateOwed : null;

  const retContribYTD = (data?.retirement ?? [])
    .filter((e) => e.year === year)
    .reduce((s, e) => s + e.contributions + (e.employerMatch ?? 0), 0);

  const alloc = (nw?.allocation ?? []).filter((a) => a.value > 0);
  const allocTotal = alloc.reduce((s, a) => s + a.value, 0);

  return (
    <div className="page max-w-7xl">
      {/* Header */}
      <div className="mb-6 sm:mb-8 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-subtle">{today}</p>
          <h1 className="page-title mt-0.5">{greeting()}{firstName ? `, ${firstName}` : ""}</h1>
        </div>
        {status !== "loading" && !session && (
          <button onClick={() => signIn("google")} className="btn-secondary btn-sm">
            <Icon name="cloud" className="w-4 h-4" /> Back up to Google Drive
          </button>
        )}
      </div>

      {/* Hero: net worth */}
      <section className="relative overflow-hidden rounded-3xl border border-line bg-surface mb-4 sm:mb-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_120%_at_0%_0%,var(--accent-soft),transparent_60%)]" />
        <div className="relative grid gap-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:items-center">
          <div>
            <p className="kicker">Net worth</p>
            <p className="mt-2 text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums">
              {nw ? m(usd(nw.netWorth)) : <span className="inline-block h-11 w-56 rounded-xl bg-surface-2 animate-pulse" />}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2 min-h-6">
              {change != null && !hideValues && <Delta value={change} pct={changePct} />}
              {prev && <span className="text-xs text-subtle">vs {new Date(`${prev.date}T00:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</span>}
            </div>
            {nw && (
              <dl className="mt-6 grid grid-cols-3 gap-3 max-w-md">
                {[
                  ["Assets", usd(nw.totalAssets)],
                  ["Liabilities", usd(nw.totalLiabilities)],
                  ["Debt ratio", `${nw.debtToAsset.toFixed(1)}%`],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-subtle">{k}</dt>
                    <dd className="mt-0.5 text-sm sm:text-base font-semibold tabular-nums">{k === "Debt ratio" ? v : m(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <div className="h-40 sm:h-48 -mx-2 sm:mx-0">
            {spark.length >= 2 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={spark} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
                  <defs>
                    <linearGradient id="nwFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="d" hide />
                  <YAxis hide domain={["dataMin", "dataMax"]} />
                  <Tooltip formatter={(v) => [m(usd(Number(v))), "Net worth"]} />
                  <Area type="monotone" dataKey="v" stroke="var(--accent)" strokeWidth={2.25} fill="url(#nwFill)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="grid h-full place-items-center rounded-2xl border border-dashed border-line text-xs text-subtle">
                Your net worth trend appears here after a couple of months.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-4 sm:mb-6">
        <Tile href="/investment/portfolio" icon="chart" label="Stocks" value={nw ? m(compact(nw.portfolioUSD)) : "—"}
          sub={nw?.portfolioYear ? "Brokerage portfolio" : "Add your first trade"} />
        <Tile href="/retirement" icon="piggy" label="Retirement" value={nw ? m(compact(nw.retirementTotal)) : "—"}
          sub={retContribYTD > 0 ? `${m(compact(retContribYTD))} contributed in ${year}` : "401(k) · HSA · IRA"} />
        <Tile href="/investment/crypto" icon="bitcoin" label="Crypto" value={nw ? m(compact(nw.cryptoUSD)) : "—"}
          sub={nw?.cryptoSnap ? `OKX · ${nw.cryptoSnap.updatedAt}` : "Connect OKX"} />
        <Tile href="/net-worth" icon="wallet" label="Cash" value={nw ? m(compact(nw.cashUSD)) : "—"} sub="Bank accounts" />
      </div>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3 mb-4 sm:mb-6">
        {/* Cash flow */}
        <section className="card p-5 sm:p-6 lg:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div>
              <p className="card-title">Cash flow · {year}</p>
              <p className="text-xs text-subtle mt-0.5">Income vs. expenses by month</p>
            </div>
            <Link href="/expenses" className="btn-ghost btn-sm -mr-2">Details <Icon name="chevronRight" className="w-3.5 h-3.5" /></Link>
          </div>
          <div className="grid grid-cols-3 gap-3 mb-5">
            <div><p className="text-xs text-subtle">Income YTD</p><p className="mt-0.5 font-semibold tabular-nums text-pos">{m(usd(incomeYTD))}</p></div>
            <div><p className="text-xs text-subtle">Spent YTD</p><p className="mt-0.5 font-semibold tabular-nums">{m(usd(expenseYTD))}</p></div>
            <div><p className="text-xs text-subtle">Savings rate</p><p className="mt-0.5 font-semibold tabular-nums">{savingsRate != null ? `${savingsRate.toFixed(0)}%` : "—"}</p></div>
          </div>
          <div className="h-52 -ml-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={flowData} barGap={3} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} />
                <YAxis tickLine={false} axisLine={false} width={44}
                  tickFormatter={(v) => (hideValues ? "" : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)} />
                <Tooltip formatter={(v, name) => [m(usd(Number(v))), name === "income" ? "Income" : "Expenses"]} />
                <Bar dataKey="income" fill="var(--pos)" radius={[6, 6, 0, 0]} maxBarSize={18} />
                <Bar dataKey="expenses" fill="var(--accent)" radius={[6, 6, 0, 0]} maxBarSize={18} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Allocation */}
        <section className="card p-5 sm:p-6">
          <div className="flex items-start justify-between mb-2">
            <div>
              <p className="card-title">Allocation</p>
              <p className="text-xs text-subtle mt-0.5">Share of total assets</p>
            </div>
            <Link href="/net-worth" className="btn-ghost btn-sm -mr-2">Net worth <Icon name="chevronRight" className="w-3.5 h-3.5" /></Link>
          </div>
          {alloc.length > 0 ? (
            <>
              <div className="h-40">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={alloc} dataKey="value" nameKey="label" innerRadius="62%" outerRadius="92%" paddingAngle={2} stroke="none">
                      {alloc.map((a) => <Cell key={a.label} fill={a.color} />)}
                    </Pie>
                    <Tooltip formatter={(v, name) => [`${((Number(v) / allocTotal) * 100).toFixed(1)}%`, name]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-3 space-y-2">
                {alloc.map((a) => (
                  <li key={a.label} className="flex items-center gap-2 text-sm">
                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: a.color }} />
                    <span className="text-muted flex-1 truncate">{a.label}</span>
                    <span className="tabular-nums font-medium">{((a.value / allocTotal) * 100).toFixed(1)}%</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-subtle py-10 text-center">No assets yet.</p>
          )}
        </section>
      </div>

      {/* Smaller stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-8 sm:mb-10">
        <Link href="/expenses" className="card flex items-center gap-4 p-4 sm:p-5 hover:border-line-strong transition-colors">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-accent-soft text-accent"><Icon name="expenses" className="w-5 h-5" /></span>
          <div className="min-w-0">
            <p className="text-xs text-subtle">Spent in {MONTHS[month - 1]}</p>
            <p className="font-semibold tabular-nums">{m(usd(thisMonthSpend))}</p>
          </div>
        </Link>
        <Link href="/tax" className="card flex items-center gap-4 p-4 sm:p-5 hover:border-line-strong transition-colors">
          <span className={`grid h-10 w-10 place-items-center rounded-xl ${taxBalance != null && taxBalance < 0 ? "bg-neg-soft text-neg" : "bg-pos-soft text-pos"}`}>
            <Icon name="tax" className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs text-subtle">Tax {taxY ? taxY.year : ""}</p>
            <p className="font-semibold tabular-nums">
              {taxBalance == null ? "No estimate yet" : `${m(usd(Math.abs(taxBalance)))} ${taxBalance >= 0 ? "refund" : "due"}`}
            </p>
          </div>
        </Link>
        <Link href="/investment/performance" className="card flex items-center gap-4 p-4 sm:p-5 hover:border-line-strong transition-colors">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-warn-soft text-warn"><Icon name="trophy" className="w-5 h-5" /></span>
          <div className="min-w-0">
            <p className="text-xs text-subtle">Performance</p>
            <p className="font-semibold">All accounts vs VOO or 0050</p>
          </div>
        </Link>
      </div>

      {/* All sections */}
      <section>
        <p className="kicker mb-3">All sections</p>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {NAV.flatMap((g) => g.items).filter((i) => i.href !== "/").map((item) => (
            <Link key={item.href} href={item.href}
              className="card group flex items-start gap-3 p-3.5 sm:p-4 hover:border-line-strong transition-colors">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-2 text-muted group-hover:bg-accent-soft group-hover:text-accent transition-colors">
                <Icon name={item.icon} className="w-[18px] h-[18px]" />
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-fg">{item.label}</span>
                <span className="block text-xs text-subtle leading-snug mt-0.5 line-clamp-2">{item.desc}</span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      <HowItWorks />
    </div>
  );
}
