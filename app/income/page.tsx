"use client";

import { useState, useEffect } from "react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from "recharts";
import { IncomeEntry } from "@/types";
import { loadIncome, saveIncome } from "@/lib/storage";
import { useLayout } from "@/components/layout/LayoutContext";
import KPICard from "@/components/ui/KPICard";
import Icon from "@/components/ui/Icon";

const CATEGORIES = ["Salary", "Bonus", "Freelance", "Other"] as const;
type Category = (typeof CATEGORIES)[number];
// Fixed order = fixed color: a category keeps its color whatever the year shows.
const CATEGORY_COLOR: Record<Category, string> = {
  Salary: "var(--series-1)",
  Bonus: "var(--series-2)",
  Freelance: "var(--series-3)",
  Other: "var(--series-4)",
};

const NOW = new Date();
const CURRENT_YEAR = NOW.getFullYear();
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const fmt = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const kFmt = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`);
const sum = (es: IncomeEntry[]) => es.reduce((s, e) => s + e.amountUSD, 0);

export default function IncomePage() {
  const { hideValues } = useLayout();
  const m = (s: string) => (hideValues ? "••••" : s);
  const [entries, setEntries] = useState<IncomeEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [filterYear, setFilterYear] = useState(CURRENT_YEAR);
  // null = default view: only the most recent month is open.
  const [expanded, setExpanded] = useState<Set<number> | null>(null);
  const [form, setForm] = useState({
    year: CURRENT_YEAR,
    month: NOW.getMonth() + 1,
    category: "Salary" as IncomeEntry["category"],
    description: "",
    amountUSD: "",
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ year: CURRENT_YEAR, month: 1, category: "Salary" as IncomeEntry["category"], description: "", amountUSD: "" });

  useEffect(() => {
    queueMicrotask(() => {
      setEntries(loadIncome());
      setLoaded(true);
    });
  }, []);

  function addEntry() {
    if (!form.amountUSD || isNaN(Number(form.amountUSD))) return;
    const entry: IncomeEntry = {
      id: crypto.randomUUID(),
      year: form.year,
      month: form.month,
      category: form.category,
      description: form.description,
      amountUSD: parseFloat(form.amountUSD),
    };
    const updated = [...entries, entry].sort((a, b) => (a.year !== b.year ? b.year - a.year : b.month - a.month));
    setEntries(updated);
    saveIncome(updated);
    setFilterYear(form.year);
    setForm((f) => ({ ...f, description: "", amountUSD: "" }));
  }

  function startEdit(e: IncomeEntry) {
    setEditingId(e.id);
    setEditForm({ year: e.year, month: e.month, category: e.category, description: e.description, amountUSD: String(e.amountUSD) });
  }

  function saveEdit() {
    if (!editForm.amountUSD || isNaN(Number(editForm.amountUSD))) return;
    const f = editForm;
    const updated = entries
      .map((e) => e.id === editingId
        ? { ...e, year: f.year, month: f.month, category: f.category, description: f.description, amountUSD: parseFloat(f.amountUSD) }
        : e)
      .sort((a, b) => (a.year !== b.year ? b.year - a.year : b.month - a.month));
    setEntries(updated);
    saveIncome(updated);
    setEditingId(null);
  }

  function editKeys(ev: React.KeyboardEvent) {
    if (ev.key === "Enter") { ev.preventDefault(); saveEdit(); }
    else if (ev.key === "Escape") setEditingId(null);
  }

  function remove(id: string) {
    const updated = entries.filter((e) => e.id !== id);
    setEntries(updated);
    saveIncome(updated);
  }

  function toggleMonth(month: number, current: Set<number>) {
    setExpanded(() => {
      const next = new Set(current);
      if (next.has(month)) next.delete(month);
      else next.add(month);
      return next;
    });
  }

  const years = Array.from(new Set([CURRENT_YEAR, ...entries.map((e) => e.year)])).sort((a, b) => b - a);
  const yearEntries = entries.filter((e) => e.year === filterYear);
  const prevEntries = entries.filter((e) => e.year === filterYear - 1);
  const total = sum(yearEntries);
  const byCat = (c: Category, es = yearEntries) => sum(es.filter((e) => e.category === c));

  // Same-period comparison: last year up to the latest month logged this year.
  const lastMonth = yearEntries.reduce((mx, e) => Math.max(mx, e.month), 0);
  const prevSamePeriod = sum(prevEntries.filter((e) => e.month <= lastMonth));
  const yoy = prevSamePeriod > 0 ? (total - prevSamePeriod) / prevSamePeriod : null;
  const monthsWithIncome = new Set(yearEntries.map((e) => e.month)).size;
  const avgMonth = monthsWithIncome ? total / monthsWithIncome : 0;
  const otherTotal = byCat("Freelance") + byCat("Other");

  const usedCats = CATEGORIES.filter((c) => byCat(c) !== 0);
  const monthly = MONTHS.map((label, i) => {
    const row: Record<string, number | string> = { label };
    for (const c of CATEGORIES) row[c] = byCat(c, yearEntries.filter((e) => e.month === i + 1));
    return row;
  });

  const byMonth = Array.from(new Set(yearEntries.map((e) => e.month)))
    .sort((a, b) => b - a)
    .map((month) => {
      const items = yearEntries.filter((e) => e.month === month).sort((a, b) => b.amountUSD - a.amountUSD);
      return { month, items, total: sum(items) };
    });
  const openMonths = expanded ?? new Set(byMonth.length ? [byMonth[0].month] : []);
  const allOpen = byMonth.length > 0 && byMonth.every((g) => openMonths.has(g.month));

  return (
    <div className="page max-w-6xl">
      <div className="mb-6 sm:mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Income</h1>
          <p className="page-sub">Salary, bonuses and everything else that comes in. All amounts in USD.</p>
        </div>
        <div className="segmented max-w-full overflow-x-auto">
          {years.map((y) => (
            <button key={y} onClick={() => { setFilterYear(y); setExpanded(null); }} data-active={filterYear === y}>{y}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <KPICard label={`Total ${filterYear}`} value={fmt0(total)} icon="income"
          sub={yoy != null ? `${yoy >= 0 ? "+" : "−"}${Math.abs(yoy * 100).toFixed(1)}% vs ${filterYear - 1} (Jan–${MONTHS[lastMonth - 1]})` : undefined} />
        <KPICard label="Salary" value={fmt0(byCat("Salary"))} sub={total ? `${((byCat("Salary") / total) * 100).toFixed(0)}% of income` : undefined} />
        <KPICard label="Bonus" value={fmt0(byCat("Bonus"))} sub={total ? `${((byCat("Bonus") / total) * 100).toFixed(0)}% of income` : undefined} />
        <KPICard label="Average month" value={fmt0(avgMonth)}
          sub={otherTotal ? `incl. ${m(fmt0(otherTotal))} freelance & other` : `${monthsWithIncome} month${monthsWithIncome === 1 ? "" : "s"} with income`} />
      </div>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-3 mb-6">
        <section className="card p-5 sm:p-6 lg:col-span-2">
          <p className="card-title">Monthly income · {filterYear}</p>
          <p className="text-xs text-subtle mt-0.5 mb-4">Stacked by category.</p>
          {total > 0 ? (
            <div className="h-60 sm:h-72 -ml-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthly} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} width={40} tickFormatter={(v) => (hideValues ? "" : kFmt(v))} />
                  <Tooltip cursor={{ fill: "var(--surface-2)" }}
                    formatter={(v, name) => (Number(v) ? [m(fmt(Number(v))), name] : [null, null])} />
                  {usedCats.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
                  {usedCats.map((c, i) => (
                    <Bar key={c} dataKey={c} stackId="a" fill={CATEGORY_COLOR[c]} maxBarSize={36}
                      stroke="var(--surface)" strokeWidth={2}
                      radius={i === usedCats.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="grid h-60 place-items-center rounded-2xl border border-dashed border-line text-xs text-subtle">
              No income logged for {filterYear}.
            </div>
          )}
        </section>

        <section className="card p-5 sm:p-6">
          <p className="card-title mb-4">By category</p>
          {total > 0 ? (
            <>
              <div className="flex h-2.5 rounded-full overflow-hidden bg-surface-3 gap-0.5">
                {usedCats.map((c) => (
                  <div key={c} style={{ width: `${(byCat(c) / total) * 100}%`, background: CATEGORY_COLOR[c] }} />
                ))}
              </div>
              <ul className="mt-5 space-y-3.5">
                {CATEGORIES.map((c) => {
                  const v = byCat(c);
                  const prev = byCat(c, prevEntries);
                  return (
                    <li key={c} className="flex items-center gap-3 text-sm">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: CATEGORY_COLOR[c] }} />
                      <span className="flex-1 text-muted">{c}</span>
                      <span className="tabular-nums font-medium">{m(fmt0(v))}</span>
                      <span className="w-10 text-right text-xs text-subtle tabular-nums">{total ? `${((v / total) * 100).toFixed(0)}%` : ""}</span>
                      {prev > 0 && (
                        <span className="hidden sm:inline w-20 text-right text-xs text-subtle tabular-nums" title={`Full year ${filterYear - 1}`}>
                          {m(fmt0(prev))} ’{String(filterYear - 1).slice(2)}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="mt-5 pt-4 border-t border-line flex justify-between text-sm">
                <span className="text-muted">Total</span>
                <span className="font-semibold tabular-nums">{m(fmt0(total))}</span>
              </div>
            </>
          ) : (
            <p className="text-xs text-subtle">Nothing to break down yet.</p>
          )}
        </section>
      </div>

      {/* Add entry */}
      <div className="card mb-6 overflow-hidden">
        <button onClick={() => setShowForm(!showForm)}
          className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-surface-2 transition-colors">
          <span className="flex items-center gap-2 font-semibold text-sm">
            <Icon name="plus" className="w-4 h-4 text-accent" />Add income
          </span>
          <Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${showForm ? "rotate-180" : ""}`} />
        </button>
        {showForm && (
          <div className="px-5 pb-5 border-t border-line pt-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="label">Year</label>
                <input type="number" value={form.year} onChange={(e) => setForm((f) => ({ ...f, year: +e.target.value }))} className="input" />
              </div>
              <div>
                <label className="label">Month</label>
                <select value={form.month} onChange={(e) => setForm((f) => ({ ...f, month: +e.target.value }))} className="input">
                  {MONTHS.map((mo, i) => <option key={mo} value={i + 1}>{mo}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Category</label>
                <select value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as IncomeEntry["category"] }))} className="input">
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="label">Amount (USD)</label>
                <input type="number" inputMode="decimal" placeholder="5000" value={form.amountUSD}
                  onChange={(e) => setForm((f) => ({ ...f, amountUSD: e.target.value }))}
                  onKeyDown={(e) => e.key === "Enter" && addEntry()} className="input" />
              </div>
              <div className="col-span-2 md:col-span-4">
                <label className="label">Description</label>
                <input type="text" placeholder="e.g. Monthly salary" value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  onKeyDown={(e) => e.key === "Enter" && addEntry()} className="input" />
              </div>
            </div>
            <button onClick={addEntry} className="mt-4 btn-primary">Add</button>
          </div>
        )}
      </div>

      {/* Entries grouped by month */}
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-sm font-semibold">Entries · {filterYear}</h2>
        {byMonth.length > 1 && (
          <button className="text-xs text-muted hover:text-fg"
            onClick={() => setExpanded(allOpen ? new Set() : new Set(byMonth.map((g) => g.month)))}>
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>
      {byMonth.length === 0 ? (
        <div className="card px-4 py-10 text-center text-sm text-subtle">
          {loaded ? `No entries for ${filterYear}.` : "Loading…"}
        </div>
      ) : (
        <div className="space-y-3">
          {byMonth.map((g) => {
            const open = openMonths.has(g.month);
            return (
              <section key={g.month} className="card overflow-hidden">
                <button onClick={() => toggleMonth(g.month, openMonths)}
                  className="w-full flex items-center gap-3 px-4 sm:px-5 py-3 hover:bg-surface-2 transition-colors">
                  <Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${open ? "" : "-rotate-90"}`} />
                  <span className="font-medium text-sm">{MONTHS_LONG[g.month - 1]}</span>
                  <span className="text-xs text-subtle">{g.items.length} entr{g.items.length === 1 ? "y" : "ies"}</span>
                  <span className="ml-auto flex items-center gap-1" aria-hidden>
                    {CATEGORIES.filter((c) => g.items.some((e) => e.category === c)).map((c) => (
                      <span key={c} className="h-1.5 w-1.5 rounded-full" style={{ background: CATEGORY_COLOR[c] }} />
                    ))}
                  </span>
                  <span className="w-28 text-right text-sm font-semibold tabular-nums">{m(fmt(g.total))}</span>
                </button>
                {open && (
                  <ul className="border-t border-line divide-y divide-line">
                    {g.items.map((e) => editingId === e.id ? (
                      <li key={e.id} className="px-4 sm:px-5 py-3 bg-accent-soft/60" onKeyDown={editKeys}>
                        <div className="grid grid-cols-2 sm:grid-cols-[1.8fr_1fr_1fr_1fr_0.8fr] gap-2">
                          <input type="text" aria-label="Description" placeholder="Description" autoFocus
                            value={editForm.description} onChange={(ev) => setEditForm((f) => ({ ...f, description: ev.target.value }))}
                            className="input py-1.5! col-span-2 sm:col-span-1" />
                          <input type="number" inputMode="decimal" aria-label="Amount (USD)" placeholder="Amount"
                            value={editForm.amountUSD} onChange={(ev) => setEditForm((f) => ({ ...f, amountUSD: ev.target.value }))}
                            className="input py-1.5! tabular-nums" />
                          <select aria-label="Category" value={editForm.category}
                            onChange={(ev) => setEditForm((f) => ({ ...f, category: ev.target.value as IncomeEntry["category"] }))} className="input py-1.5!">
                            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                          </select>
                          <select aria-label="Month" value={editForm.month}
                            onChange={(ev) => setEditForm((f) => ({ ...f, month: +ev.target.value }))} className="input py-1.5!">
                            {MONTHS.map((mo, i) => <option key={mo} value={i + 1}>{mo}</option>)}
                          </select>
                          <input type="number" aria-label="Year" value={editForm.year}
                            onChange={(ev) => setEditForm((f) => ({ ...f, year: +ev.target.value }))} className="input py-1.5! tabular-nums" />
                        </div>
                        <div className="mt-2 flex items-center gap-2">
                          <button onClick={saveEdit} className="btn-primary btn-sm"><Icon name="check" className="w-3.5 h-3.5" />Save</button>
                          <button onClick={() => setEditingId(null)} className="btn-ghost btn-sm">Cancel</button>
                          <span className="hidden sm:inline text-xs text-subtle ml-1">Enter to save · Esc to cancel</span>
                        </div>
                      </li>
                    ) : (
                      <li key={e.id} className="group flex items-center gap-3 px-4 sm:px-5 py-2.5 hover:bg-surface-2/60">
                        <span className="h-2 w-2 rounded-full shrink-0" style={{ background: CATEGORY_COLOR[e.category as Category] ?? "var(--subtle)" }} />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm truncate">{e.description || e.category}</p>
                          <p className="text-xs text-subtle">{e.category}</p>
                        </div>
                        <span className="text-sm tabular-nums font-mono text-pos">{m(fmt(e.amountUSD))}</span>
                        <div className="flex sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                          <button onClick={() => startEdit(e)} aria-label="Edit entry" className="icon-btn h-8 w-8 hover:text-accent">
                            <Icon name="pencil" className="w-4 h-4" />
                          </button>
                          <button onClick={() => remove(e.id)} aria-label="Delete entry" className="icon-btn h-8 w-8 hover:text-neg">
                            <Icon name="x" className="w-4 h-4" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
