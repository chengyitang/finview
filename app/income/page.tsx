"use client";

import { useState, useEffect } from "react";
import { IncomeEntry } from "@/types";
import { loadIncome, saveIncome } from "@/lib/storage";
import KPICard from "@/components/ui/KPICard";
import Icon from "@/components/ui/Icon";

const CATEGORIES = ["Salary", "Bonus", "Freelance", "Other"] as const;

const CURRENT_YEAR = new Date().getFullYear();
const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

const INPUT = "input";

export default function IncomePage() {
  const [entries, setEntries] = useState<IncomeEntry[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [filterYear, setFilterYear] = useState(CURRENT_YEAR);
  const [form, setForm] = useState({
    year: CURRENT_YEAR,
    month: new Date().getMonth() + 1,
    category: "Salary" as IncomeEntry["category"],
    description: "",
    amountUSD: "",
  });

  useEffect(() => {
    setEntries(loadIncome());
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
    const updated = [...entries, entry].sort((a, b) =>
      a.year !== b.year ? b.year - a.year : b.month - a.month
    );
    setEntries(updated);
    saveIncome(updated);
    setForm((f) => ({ ...f, description: "", amountUSD: "" }));
  }

  function remove(id: string) {
    const updated = entries.filter((e) => e.id !== id);
    setEntries(updated);
    saveIncome(updated);
  }

  const yearEntries = entries.filter((e) => e.year === filterYear);
  const totalYear = yearEntries.reduce((s, e) => s + e.amountUSD, 0);
  const bySalary = yearEntries.filter((e) => e.category === "Salary").reduce((s, e) => s + e.amountUSD, 0);
  const byBonus = yearEntries.filter((e) => e.category === "Bonus").reduce((s, e) => s + e.amountUSD, 0);

  const fmt = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const years = Array.from(new Set([CURRENT_YEAR, ...entries.map((e) => e.year)])).sort((a, b) => b - a);

  return (
    <div className="page max-w-5xl">
      <h1 className="page-title">Income</h1>
      <p className="page-sub mb-6 sm:mb-8">Log income by month and category. All amounts in USD.</p>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 mb-6 sm:mb-8">
        <KPICard label={`Total ${filterYear}`} value={fmt(totalYear)} />
        <KPICard label="Salary" value={fmt(bySalary)} />
        <KPICard label="Bonus" value={fmt(byBonus)} />
      </div>

      <div className="card mb-6 overflow-hidden">
        <button
          onClick={() => setShowForm(!showForm)}
          className="w-full flex items-center justify-between px-5 py-3 hover:bg-surface-2 transition-colors"
        >
          <span className="font-semibold text-sm">Add Entry</span>
          <Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${showForm ? "rotate-180" : ""}`} />
        </button>
        {showForm && (
          <div className="px-5 pb-5 border-t border-line pt-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-muted mb-1 block">Year</label>
                <input type="number" value={form.year}
                  onChange={(e) => setForm((f) => ({ ...f, year: +e.target.value }))}
                  className={INPUT} />
              </div>
              <div>
                <label className="text-xs text-muted mb-1 block">Month</label>
                <select value={form.month}
                  onChange={(e) => setForm((f) => ({ ...f, month: +e.target.value }))}
                  className={INPUT}>
                  {MONTHS.map((m, i) => (
                    <option key={m} value={i + 1}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-muted mb-1 block">Category</label>
                <select value={form.category}
                  onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as IncomeEntry["category"] }))}
                  className={INPUT}>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-xs text-muted mb-1 block">Description</label>
                <input type="text" placeholder="e.g. Monthly salary" value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                  className={INPUT} />
              </div>
              <div>
                <label className="text-xs text-muted mb-1 block">Amount (USD)</label>
                <input type="number" placeholder="5000" value={form.amountUSD}
                  onChange={(e) => setForm((f) => ({ ...f, amountUSD: e.target.value }))}
                  className={INPUT} />
              </div>
            </div>
            <button onClick={addEntry}
              className="mt-3 btn-primary">
              Add
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2 mb-3">
        <span className="text-sm text-muted">Filter year:</span>
        <select value={filterYear}
          onChange={(e) => setFilterYear(+e.target.value)}
          className="bg-surface-2 border border-line-strong rounded-lg px-3 py-1.5 text-sm text-fg">
          {years.map((y) => <option key={y}>{y}</option>)}
        </select>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm min-w-[500px]">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="text-left px-4 py-3">Date</th>
              <th className="text-left px-4 py-3">Category</th>
              <th className="text-left px-4 py-3">Description</th>
              <th className="text-right px-4 py-3">Amount</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {yearEntries.length === 0 ? (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-subtle">No entries for {filterYear}.</td></tr>
            ) : (
              yearEntries.map((e) => (
                <tr key={e.id} className="border-b border-line hover:bg-surface-2">
                  <td className="px-4 py-3 text-muted">{MONTHS[e.month - 1]} {e.year}</td>
                  <td className="px-4 py-3">
                    <span className="bg-surface-3 text-fg/90 px-2 py-0.5 rounded text-xs">{e.category}</span>
                  </td>
                  <td className="px-4 py-3 text-muted">{e.description}</td>
                  <td className="px-4 py-3 text-right font-mono text-pos">{fmt(e.amountUSD)}</td>
                  <td className="px-4 py-3 text-right">
                    <button onClick={() => remove(e.id)} className="text-subtle hover:text-neg text-xs">✕</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
