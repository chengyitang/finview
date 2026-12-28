"use client";

import { useEffect, useState } from "react";
import {
  AreaChart, Area, Line, ComposedChart, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { RetirementAccount } from "@/types";
import { loadRetirement, saveRetirement } from "@/lib/storage";
import { contributionLimit, HsaCoverage } from "@/lib/retirementLimits";
import { useLayout } from "@/components/layout/LayoutContext";
import KPICard from "@/components/ui/KPICard";
import Icon, { IconName } from "@/components/ui/Icon";

export type AccountKey = "401k" | "hsa" | "ira";
export type Tab = "all" | AccountKey;

const ACCOUNTS: Record<AccountKey, { label: string; type: RetirementAccount["type"]; icon: IconName; color: string }> = {
  "401k": { label: "401(k)", type: "401k", icon: "piggy", color: "var(--series-1)" },
  hsa: { label: "HSA", type: "HSA", icon: "heart", color: "var(--series-3)" },
  ira: { label: "IRA / Roth IRA", type: "IRA", icon: "shield", color: "var(--series-2)" },
};
const KEYS = Object.keys(ACCOUNTS) as AccountKey[];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NOW = new Date();
const CURRENT_YEAR = NOW.getFullYear();
const CURRENT_MONTH = NOW.getMonth() + 1;
const HSA_COVERAGE_KEY = "fv_hsa_coverage";

const keyOf = (t: RetirementAccount["type"]): AccountKey => (t === "401k" ? "401k" : t === "HSA" ? "hsa" : "ira");
const periodIndex = (e: { year: number; month?: number }) => e.year * 12 + ((e.month ?? 12) - 1);
const periodLabel = (i: number) => `${MONTHS[i % 12]} ${String(Math.floor(i / 12)).slice(2)}`;
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const kFmt = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`);

const EMPTY_FORM = {
  year: CURRENT_YEAR, month: CURRENT_MONTH, isMonthly: true,
  contributions: "", employerMatch: "", balance: "", investedBalance: "", investedInflow: "", notes: "",
};

interface AccountStats {
  entries: RetirementAccount[]; // ascending
  balance: number;
  latestLabel: string | null;
  ytdContrib: number;
  ytdMatch: number;
  limit: ReturnType<typeof contributionLimit>;
  remaining: number;
  perMonthToMax: number | null;
  opening: number;
  addedSince: number;
  growth: number;
  growthSince: string | null;
  invested: number | null;
  series: { label: string; i: number; balance: number; invested: number }[];
}

function statsFor(key: AccountKey, all: RetirementAccount[], coverage: HsaCoverage): AccountStats {
  const entries = all.filter((e) => keyOf(e.type) === key).sort((a, b) => periodIndex(a) - periodIndex(b));
  const latest = entries[entries.length - 1];
  const thisYear = entries.filter((e) => e.year === CURRENT_YEAR);
  const ytdContrib = thisYear.reduce((s, e) => s + e.contributions, 0);
  const ytdMatch = thisYear.reduce((s, e) => s + (e.employerMatch ?? 0), 0);
  const limit = contributionLimit(key, CURRENT_YEAR, coverage);
  const remaining = Math.max(0, limit.value - ytdContrib);
  const lastLoggedMonth = thisYear.reduce((m, e) => Math.max(m, e.month ?? 12), 0);
  const monthsLeft = 12 - Math.max(lastLoggedMonth, CURRENT_MONTH - 1);
  const perMonthToMax = remaining > 0 && monthsLeft > 0 ? remaining / monthsLeft : null;

  // First entry's balance = opening balance (includes everything before tracking started).
  const opening = entries[0]?.balance ?? 0;
  let added = 0;
  const series = entries.map((e, idx) => {
    if (idx > 0) added += e.contributions + (e.employerMatch ?? 0);
    return { label: periodLabel(periodIndex(e)), i: periodIndex(e), balance: e.balance, invested: opening + added };
  });
  const balance = latest?.balance ?? 0;
  return {
    entries, balance, ytdContrib, ytdMatch, limit, remaining, perMonthToMax, opening,
    latestLabel: latest ? (latest.month ? `${MONTHS[latest.month - 1]} ${latest.year}` : `${latest.year}`) : null,
    addedSince: added,
    growth: entries.length > 1 ? balance - opening - added : 0,
    growthSince: entries.length > 1 ? series[0].label : null,
    invested: latest?.investedBalance ?? null,
    series,
  };
}

function LimitBar({ stats, compact }: { stats: AccountStats; compact?: boolean }) {
  const { hideValues } = useLayout();
  const m = (s: string) => (hideValues ? "••••" : s);
  const pct = Math.min(100, (stats.ytdContrib / stats.limit.value) * 100);
  const done = stats.remaining <= 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-muted">
          {m(usd(stats.ytdContrib))} of {usd(stats.limit.value)} · {CURRENT_YEAR} limit{stats.limit.estimated ? "*" : ""}
        </span>
        <span className={`font-medium tabular-nums ${done ? "text-pos" : "text-fg"}`}>{pct.toFixed(0)}%</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-surface-3 overflow-hidden">
        <div className={`h-full rounded-full transition-all ${done ? "bg-pos" : "bg-accent"}`} style={{ width: `${pct}%` }} />
      </div>
      {!compact && (
        <p className="mt-2 text-xs text-subtle">
          {done
            ? "You've reached this year's limit."
            : stats.perMonthToMax != null
              ? <>{m(usd(stats.remaining))} left — about <span className="text-fg font-medium">{m(usd(stats.perMonthToMax))}/month</span> for the rest of {CURRENT_YEAR} to max out.</>
              : <>{m(usd(stats.remaining))} left this year.</>}
        </p>
      )}
    </div>
  );
}

function GrowthChart({ series, color, id }: { series: AccountStats["series"]; color: string; id: string }) {
  const { hideValues } = useLayout();
  if (series.length < 2) {
    return (
      <div className="grid h-56 place-items-center rounded-2xl border border-dashed border-line text-xs text-subtle">
        Add a second entry to see your balance grow.
      </div>
    );
  }
  return (
    <div className="h-56 sm:h-64 -ml-2">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`grow-${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.3} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="3 3" />
          <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v) => (hideValues ? "" : kFmt(v))} />
          <Tooltip formatter={(v, name) => [hideValues ? "••••" : usd(Number(v)), name]} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Area type="monotone" dataKey="balance" name="Balance" stroke={color} strokeWidth={2.25} fill={`url(#grow-${id})`} />
          <Line type="stepAfter" dataKey="invested" name="Money put in" stroke="var(--subtle)" strokeDasharray="4 4" strokeWidth={1.5} dot={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function RetirementView({ initialTab }: { initialTab: Tab }) {
  const { hideValues } = useLayout();
  const m = (s: string) => (hideValues ? "••••" : s);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [all, setAll] = useState<RetirementAccount[]>([]);
  const [coverage, setCoverage] = useState<HsaCoverage>("self");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [editForm, setEditForm] = useState({ ...EMPTY_FORM });

  useEffect(() => {
    // Read storage after mount (localStorage isn't available during prerender).
    queueMicrotask(() => {
      setAll(loadRetirement());
      if (localStorage.getItem(HSA_COVERAGE_KEY) === "family") setCoverage("family");
    });
  }, []);

  function selectTab(t: Tab) {
    setTab(t);
    setShowForm(false);
    setEditingId(null);
    window.history.replaceState(null, "", t === "all" ? "/retirement" : `/retirement/${t}`);
  }

  function changeCoverage(c: HsaCoverage) {
    setCoverage(c);
    localStorage.setItem(HSA_COVERAGE_KEY, c);
  }

  const stats = Object.fromEntries(KEYS.map((k) => [k, statsFor(k, all, coverage)])) as Record<AccountKey, AccountStats>;

  // ── Entry form (per account) ──
  function saveEntry(key: AccountKey) {
    const meta = ACCOUNTS[key];
    const month = form.isMonthly ? form.month : undefined;
    const id = month ? `${meta.type}-${form.year}-${month}` : `${meta.type}-${form.year}`;
    const current = loadRetirement();
    const others = current.filter((e) => !(e.type === meta.type && e.year === form.year && e.month === month));
    const entry: RetirementAccount = {
      id, type: meta.type, year: form.year, month,
      contributions: parseFloat(form.contributions) || 0,
      employerMatch: parseFloat(form.employerMatch) || 0,
      balance: parseFloat(form.balance) || 0,
      ...(key === "hsa" && form.investedBalance !== "" && {
        investedBalance: parseFloat(form.investedBalance) || 0,
        investedInflow: parseFloat(form.investedInflow) || 0,
      }),
      notes: form.notes,
    };
    const updated = [...others, entry].sort((a, b) => periodIndex(b) - periodIndex(a));
    saveRetirement(updated);
    setAll(updated);
    setForm({ ...EMPTY_FORM });
    setShowForm(false);
  }

  // Inline row editing — the period stays fixed; values and notes change in place.
  function startEdit(e: RetirementAccount) {
    setEditForm({
      year: e.year, month: e.month ?? CURRENT_MONTH, isMonthly: e.month !== undefined,
      contributions: String(e.contributions), employerMatch: String(e.employerMatch ?? 0), balance: String(e.balance),
      investedBalance: e.investedBalance?.toString() ?? "", investedInflow: e.investedInflow?.toString() ?? "", notes: e.notes,
    });
    setEditingId(e.id);
  }

  function saveEdit(key: AccountKey) {
    const f = editForm;
    const updated = loadRetirement().map((e) => {
      if (e.id !== editingId) return e;
      const next: RetirementAccount = {
        ...e,
        contributions: parseFloat(f.contributions) || 0,
        employerMatch: parseFloat(f.employerMatch) || 0,
        balance: parseFloat(f.balance) || 0,
        notes: f.notes,
      };
      if (key === "hsa") {
        if (f.investedBalance === "") { delete next.investedBalance; delete next.investedInflow; }
        else { next.investedBalance = parseFloat(f.investedBalance) || 0; next.investedInflow = parseFloat(f.investedInflow) || 0; }
      }
      return next;
    });
    saveRetirement(updated);
    setAll(updated);
    setEditingId(null);
  }

  function editKeys(ev: React.KeyboardEvent, key: AccountKey) {
    if (ev.key === "Enter") { ev.preventDefault(); saveEdit(key); }
    else if (ev.key === "Escape") setEditingId(null);
  }

  function remove(id: string) {
    const updated = loadRetirement().filter((e) => e.id !== id);
    saveRetirement(updated);
    setAll(updated);
  }

  // ── Overview data ──
  const totalBalance = KEYS.reduce((s, k) => s + stats[k].balance, 0);
  const totalYtd = KEYS.reduce((s, k) => s + stats[k].ytdContrib, 0);
  const totalMatch = KEYS.reduce((s, k) => s + stats[k].ytdMatch, 0);
  const totalGrowth = KEYS.reduce((s, k) => s + stats[k].growth, 0);
  const periods = [...new Set(KEYS.flatMap((k) => stats[k].series.map((p) => p.i)))].sort((a, b) => a - b);
  const stacked = periods.map((i) => {
    const row: Record<string, number | string> = { label: periodLabel(i) };
    for (const k of KEYS) {
      const pts = stats[k].series.filter((p) => p.i <= i);
      row[k] = pts.length ? pts[pts.length - 1].balance : 0;
    }
    return row;
  });

  const tabs: { key: Tab; label: string }[] = [{ key: "all", label: "Overview" }, ...KEYS.map((k) => ({ key: k, label: ACCOUNTS[k].label }))];

  return (
    <div className="page max-w-6xl">
      <div className="mb-6 sm:mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Retirement</h1>
          <p className="page-sub">401(k), HSA and IRA in one place — balances, contributions and this year&apos;s limits.</p>
        </div>
      </div>

      <div className="segmented mb-6 max-w-full overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.key} onClick={() => selectTab(t.key)} data-active={tab === t.key} className="whitespace-nowrap">
            {t.label}
          </button>
        ))}
      </div>

      {tab === "all" ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
            <KPICard label="Total balance" value={usd(totalBalance)} icon="piggy" />
            <KPICard label={`${CURRENT_YEAR} contributions`} value={usd(totalYtd)} sub="Your contributions, all accounts" />
            <KPICard label={`${CURRENT_YEAR} employer match`} value={usd(totalMatch)} positive={totalMatch > 0} sub="Free money from your employer" />
            <KPICard label="Market growth" value={usd(totalGrowth)} positive={totalGrowth > 0} negative={totalGrowth < 0}
              sub="Balance − opening balance − money added" />
          </div>

          <section className="card p-5 sm:p-6 mb-6">
            <p className="card-title">Balances over time</p>
            <p className="text-xs text-subtle mt-0.5 mb-4">Stacked by account; months without an entry carry the last balance forward.</p>
            {stacked.length >= 2 ? (
              <div className="h-64 sm:h-72 -ml-2">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={stacked} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
                    <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v) => (hideValues ? "" : kFmt(v))} />
                    <Tooltip formatter={(v, name) => [m(usd(Number(v))), ACCOUNTS[name as AccountKey]?.label ?? name]} />
                    <Legend formatter={(v) => ACCOUNTS[v as AccountKey]?.label ?? v} wrapperStyle={{ fontSize: 12 }} />
                    {KEYS.map((k) => (
                      <Area key={k} type="monotone" dataKey={k} stackId="1" stroke={ACCOUNTS[k].color} fill={ACCOUNTS[k].color} fillOpacity={0.25} strokeWidth={2} />
                    ))}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="grid h-48 place-items-center rounded-2xl border border-dashed border-line text-xs text-subtle">
                Add entries to see your balances over time.
              </div>
            )}
          </section>

          <div className="grid gap-3 sm:gap-4 md:grid-cols-3">
            {KEYS.map((k) => {
              const s = stats[k];
              return (
                <button key={k} onClick={() => selectTab(k)} className="card group p-5 text-left hover:border-line-strong transition-colors">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2.5">
                      <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: `color-mix(in oklab, ${ACCOUNTS[k].color} 14%, transparent)`, color: ACCOUNTS[k].color }}>
                        <Icon name={ACCOUNTS[k].icon} className="w-[18px] h-[18px]" />
                      </span>
                      <span className="font-medium">{ACCOUNTS[k].label}</span>
                    </span>
                    <Icon name="chevronRight" className="w-4 h-4 text-subtle group-hover:text-fg transition-colors" />
                  </div>
                  <p className="mt-4 text-2xl font-semibold tracking-tight tabular-nums">{m(usd(s.balance))}</p>
                  <p className="text-xs text-subtle mt-0.5">{s.latestLabel ? `as of ${s.latestLabel}` : "No entries yet"}</p>
                  <div className="mt-4"><LimitBar stats={s} compact /></div>
                </button>
              );
            })}
          </div>
          <p className="mt-4 text-xs text-subtle">
            Limits are the IRS employee limits for {CURRENT_YEAR} without age-50 catch-up contributions.
          </p>
        </>
      ) : (
        (() => {
          const k = tab;
          const s = stats[k];
          const meta = ACCOUNTS[k];
          const cash = s.invested != null ? s.balance - s.invested : null;
          return (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
                <KPICard label="Balance" value={usd(s.balance)} sub={s.latestLabel ? `as of ${s.latestLabel}` : undefined} icon={meta.icon} />
                <KPICard label={`${CURRENT_YEAR} contributions`} value={usd(s.ytdContrib)} sub={`${((s.ytdContrib / s.limit.value) * 100).toFixed(0)}% of the limit`} />
                {k === "401k" ? (
                  <KPICard label={`${CURRENT_YEAR} employer match`} value={usd(s.ytdMatch)} positive={s.ytdMatch > 0}
                    sub={s.ytdContrib > 0 ? `+${((s.ytdMatch / s.ytdContrib) * 100).toFixed(0)}% on top of what you put in` : undefined} />
                ) : (
                  <KPICard label="Money added" value={usd(s.addedSince)} sub={s.growthSince ? `since ${s.growthSince}` : undefined} />
                )}
                <KPICard label="Market growth" value={usd(s.growth)} positive={s.growth > 0} negative={s.growth < 0}
                  sub={s.growthSince ? `since ${s.growthSince}` : "Needs two entries"} />
              </div>

              <div className="grid gap-4 sm:gap-6 lg:grid-cols-3 mb-6">
                <section className="card p-5 sm:p-6 lg:col-span-2">
                  <p className="card-title">Balance vs. money put in</p>
                  <p className="text-xs text-subtle mt-0.5 mb-4">The gap between the two lines is market growth.</p>
                  <GrowthChart series={s.series} color={meta.color} id={k} />
                </section>

                <section className="card p-5 sm:p-6 flex flex-col gap-6">
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <p className="card-title">{CURRENT_YEAR} limit</p>
                      {k === "hsa" && (
                        <div className="segmented">
                          <button data-active={coverage === "self"} onClick={() => changeCoverage("self")}>Self</button>
                          <button data-active={coverage === "family"} onClick={() => changeCoverage("family")}>Family</button>
                        </div>
                      )}
                    </div>
                    <LimitBar stats={s} />
                  </div>
                  {k === "hsa" && (
                    <div>
                      <p className="card-title mb-3">Cash vs. invested</p>
                      {cash != null && s.balance > 0 ? (
                        <>
                          <div className="flex h-2 rounded-full overflow-hidden bg-surface-3">
                            <div className="bg-pos" style={{ width: `${(s.invested! / s.balance) * 100}%` }} />
                          </div>
                          <div className="mt-2 flex justify-between text-xs">
                            <span className="text-muted"><span className="inline-block h-2 w-2 rounded-full bg-pos mr-1.5" />Invested {m(usd(s.invested!))}</span>
                            <span className="text-muted">Cash {m(usd(cash))}</span>
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-subtle">Add the invested balance to an entry to see the split. Performance uses only the invested part.</p>
                      )}
                    </div>
                  )}
                </section>
              </div>

              {/* Add / edit entry */}
              <div className="card mb-6 overflow-hidden">
                <button onClick={() => setShowForm(!showForm)}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-surface-2 transition-colors">
                  <span className="flex items-center gap-2 font-semibold text-sm">
                    <Icon name="plus" className="w-4 h-4 text-accent" />Add entry
                  </span>
                  <Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${showForm ? "rotate-180" : ""}`} />
                </button>
                {showForm && (
                  <div className="px-5 pb-5 border-t border-line pt-4">
                    <div className="segmented mb-4">
                      <button data-active={form.isMonthly} onClick={() => setForm((f) => ({ ...f, isMonthly: true }))}>Monthly</button>
                      <button data-active={!form.isMonthly} onClick={() => setForm((f) => ({ ...f, isMonthly: false }))}>Annual</button>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                      <div>
                        <label className="label">Year</label>
                        <input type="number" value={form.year} onChange={(e) => setForm((f) => ({ ...f, year: +e.target.value }))} className="input" />
                      </div>
                      {form.isMonthly && (
                        <div>
                          <label className="label">Month</label>
                          <select value={form.month} onChange={(e) => setForm((f) => ({ ...f, month: +e.target.value }))} className="input">
                            {MONTHS.map((mo, i) => <option key={mo} value={i + 1}>{mo}</option>)}
                          </select>
                        </div>
                      )}
                      <div>
                        <label className="label">Your contributions</label>
                        <input type="number" inputMode="decimal" placeholder="0" value={form.contributions}
                          onChange={(e) => setForm((f) => ({ ...f, contributions: e.target.value }))} className="input" />
                      </div>
                      {k === "401k" && (
                        <div>
                          <label className="label">Employer match</label>
                          <input type="number" inputMode="decimal" placeholder="0" value={form.employerMatch}
                            onChange={(e) => setForm((f) => ({ ...f, employerMatch: e.target.value }))} className="input" />
                        </div>
                      )}
                      <div>
                        <label className="label">Balance (end of {form.isMonthly ? "month" : "year"})</label>
                        <input type="number" inputMode="decimal" placeholder="0" value={form.balance}
                          onChange={(e) => setForm((f) => ({ ...f, balance: e.target.value }))} className="input" />
                      </div>
                      {k === "hsa" && (
                        <>
                          <div>
                            <label className="label">Invested balance</label>
                            <input type="number" inputMode="decimal" placeholder="Optional" value={form.investedBalance}
                              onChange={(e) => setForm((f) => ({ ...f, investedBalance: e.target.value }))} className="input" />
                          </div>
                          <div>
                            <label className="label">Moved into investments</label>
                            <input type="number" inputMode="decimal" placeholder="0" value={form.investedInflow}
                              onChange={(e) => setForm((f) => ({ ...f, investedInflow: e.target.value }))} className="input" />
                          </div>
                        </>
                      )}
                      <div className="col-span-2 md:col-span-1">
                        <label className="label">Notes</label>
                        <input type="text" placeholder="Optional" value={form.notes}
                          onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="input" />
                      </div>
                    </div>
                    <div className="flex gap-2 mt-4">
                      <button onClick={() => saveEntry(k)} className="btn-primary">Save</button>
                      <button onClick={() => { setForm({ ...EMPTY_FORM }); setShowForm(false); }} className="btn-secondary">Cancel</button>
                    </div>
                  </div>
                )}
              </div>

              {/* History */}
              <div className="card overflow-x-auto">
                <table className="w-full text-sm min-w-[600px]">
                  <thead>
                    <tr>
                      <th className="text-left px-4 py-3">Period</th>
                      <th className="text-right px-4 py-3">Contributions</th>
                      {k === "401k" && <th className="text-right px-4 py-3">Match</th>}
                      <th className="text-right px-4 py-3">Balance</th>
                      {k === "hsa" && <th className="text-right px-4 py-3">Invested</th>}
                      <th className="text-left px-4 py-3">Notes</th>
                      <th className="px-4 py-3"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.entries.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-10 text-center text-subtle">No entries yet — add your latest statement above.</td></tr>
                    ) : [...s.entries].reverse().map((e) => editingId === e.id ? (
                      <tr key={e.id} className="bg-accent-soft/60 align-top" onKeyDown={(ev) => editKeys(ev, k)}>
                        <td className="px-4 py-3 font-medium whitespace-nowrap">{e.month ? `${MONTHS[e.month - 1]} ${e.year}` : `${e.year} (annual)`}</td>
                        <td className="px-2 py-2">
                          <input type="number" inputMode="decimal" aria-label="Contributions" autoFocus value={editForm.contributions}
                            onChange={(ev) => setEditForm((f) => ({ ...f, contributions: ev.target.value }))} className="input py-1.5! text-right tabular-nums" />
                        </td>
                        {k === "401k" && (
                          <td className="px-2 py-2">
                            <input type="number" inputMode="decimal" aria-label="Employer match" value={editForm.employerMatch}
                              onChange={(ev) => setEditForm((f) => ({ ...f, employerMatch: ev.target.value }))} className="input py-1.5! text-right tabular-nums" />
                          </td>
                        )}
                        <td className="px-2 py-2">
                          <input type="number" inputMode="decimal" aria-label="Balance" value={editForm.balance}
                            onChange={(ev) => setEditForm((f) => ({ ...f, balance: ev.target.value }))} className="input py-1.5! text-right tabular-nums" />
                        </td>
                        {k === "hsa" && (
                          <td className="px-2 py-2 space-y-1.5">
                            <input type="number" inputMode="decimal" aria-label="Invested balance" placeholder="Invested" value={editForm.investedBalance}
                              onChange={(ev) => setEditForm((f) => ({ ...f, investedBalance: ev.target.value }))} className="input py-1.5! text-right tabular-nums" />
                            <input type="number" inputMode="decimal" aria-label="Moved into investments" placeholder="Moved in" value={editForm.investedInflow}
                              onChange={(ev) => setEditForm((f) => ({ ...f, investedInflow: ev.target.value }))} className="input py-1.5! text-right tabular-nums" />
                          </td>
                        )}
                        <td className="px-2 py-2">
                          <input type="text" aria-label="Notes" placeholder="Notes" value={editForm.notes}
                            onChange={(ev) => setEditForm((f) => ({ ...f, notes: ev.target.value }))} className="input py-1.5!" />
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <button onClick={() => saveEdit(k)} className="icon-btn h-8 w-8 text-accent" aria-label="Save">
                            <Icon name="check" className="w-4 h-4" />
                          </button>
                          <button onClick={() => setEditingId(null)} className="icon-btn h-8 w-8" aria-label="Cancel">
                            <Icon name="x" className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ) : (
                      <tr key={e.id}>
                        <td className="px-4 py-3 font-medium">{e.month ? `${MONTHS[e.month - 1]} ${e.year}` : `${e.year} (annual)`}</td>
                        <td className="px-4 py-3 text-right font-mono">{m(usd(e.contributions))}</td>
                        {k === "401k" && <td className="px-4 py-3 text-right font-mono text-pos">{m(usd(e.employerMatch ?? 0))}</td>}
                        <td className={`px-4 py-3 text-right font-mono ${e.balance === 0 ? "text-warn" : ""}`} title={e.balance === 0 ? "Balance is $0 — treated as missing" : undefined}>
                          {m(usd(e.balance))}
                        </td>
                        {k === "hsa" && <td className="px-4 py-3 text-right font-mono">{e.investedBalance != null ? m(usd(e.investedBalance)) : "—"}</td>}
                        <td className="px-4 py-3 text-xs text-subtle max-w-[220px] truncate">{e.notes}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button onClick={() => startEdit(e)} className="icon-btn h-8 w-8 hover:text-accent" aria-label="Edit">
                            <Icon name="pencil" className="w-4 h-4" />
                          </button>
                          <button onClick={() => remove(e.id)} className="icon-btn h-8 w-8 hover:text-neg" aria-label="Delete">
                            <Icon name="x" className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          );
        })()
      )}
    </div>
  );
}
