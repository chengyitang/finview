"use client";

import { useState, useEffect } from "react";
import { useParams } from "next/navigation";
import { RetirementAccount } from "@/types";
import { loadRetirement, saveRetirement } from "@/lib/storage";
import KPICard from "@/components/ui/KPICard";
import Icon from "@/components/ui/Icon";

const ACCOUNT_META: Record<string, { label: string; type: RetirementAccount["type"]; limit2025: number }> = {
"401k": { label: "401(k)", type: "401k", limit2025: 23500 },
  hsa: { label: "HSA", type: "HSA", limit2025: 4300 },
  ira: { label: "IRA / Roth IRA", type: "IRA", limit2025: 7000 },
};

const MONTH_NAMES = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const CURRENT_YEAR = new Date().getFullYear();
const CURRENT_MONTH = new Date().getMonth() + 1;

const INPUT = "input";

const EMPTY_FORM = {
  year: CURRENT_YEAR,
  month: CURRENT_MONTH,
  isMonthly: true,
  contributions: "",
  employerMatch: "",
  balance: "",
  investedBalance: "",
  investedInflow: "",
  notes: "",
};

function sortEntries(arr: RetirementAccount[]) {
  return [...arr].sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    return (b.month ?? 0) - (a.month ?? 0);
  });
}

function buildId(type: string, year: number, month?: number) {
  return month ? `${type}-${year}-${month}` : `${type}-${year}`;
}

export default function RetirementPage() {
  const { account } = useParams<{ account: string }>();
  const meta = ACCOUNT_META[account] ?? ACCOUNT_META["401k"];

  const [entries, setEntries] = useState<RetirementAccount[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });

  useEffect(() => {
    setEntries(sortEntries(loadRetirement().filter((e) => e.type === meta.type)));
  }, [meta.type]);

  function saveEntry() {
    const newMonth = form.isMonthly ? form.month : undefined;
    const id = editingId ?? buildId(meta.type, form.year, newMonth);
    const all = loadRetirement();
    const filtered = editingId
      ? all.filter((e) => e.id !== editingId)
      : all.filter((e) => !(e.type === meta.type && e.year === form.year && e.month === newMonth));

    const entry: RetirementAccount = {
      id,
      type: meta.type,
      year: form.year,
      month: newMonth,
      contributions: parseFloat(form.contributions) || 0,
      employerMatch: parseFloat(form.employerMatch) || 0,
      balance: parseFloat(form.balance) || 0,
      ...(meta.type === "HSA" && form.investedBalance !== "" && {
        investedBalance: parseFloat(form.investedBalance) || 0,
        investedInflow: parseFloat(form.investedInflow) || 0,
      }),
      notes: form.notes,
    };
    const updated = sortEntries([...filtered, entry]);
    saveRetirement(updated);
    setEntries(updated.filter((e) => e.type === meta.type));
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setShowForm(false);
  }

  function startEdit(e: RetirementAccount) {
    setForm({
      year: e.year,
      month: e.month ?? CURRENT_MONTH,
      isMonthly: e.month !== undefined,
      contributions: e.contributions.toString(),
      employerMatch: (e.employerMatch ?? 0).toString(),
      balance: e.balance.toString(),
      investedBalance: e.investedBalance?.toString() ?? "",
      investedInflow: e.investedInflow?.toString() ?? "",
      notes: e.notes,
    });
    setEditingId(e.id);
    setShowForm(true);
  }

  function cancelEdit() {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
    setShowForm(false);
  }

  function remove(id: string) {
    const all = loadRetirement().filter((e) => e.id !== id);
    saveRetirement(all);
    setEntries(sortEntries(all.filter((e) => e.type === meta.type)));
  }

  const fmt = (n: number) =>
    `$${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;

  const latest = entries[0];
  const thisYearContrib = entries
    .filter((e) => e.year === CURRENT_YEAR)
    .reduce((s, e) => s + e.contributions, 0);
  const thisMonthEntry = entries.find(
    (e) => e.year === CURRENT_YEAR && e.month === CURRENT_MONTH
  );

  return (
    <div className="page max-w-5xl">
      <h1 className="page-title">{meta.label}</h1>
      <p className="page-sub mb-6 sm:mb-8">
        2025 contribution limit: {fmt(meta.limit2025)}
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 mb-6 sm:mb-8">
        <KPICard label="Current Balance" value={latest ? fmt(latest.balance) : "—"} />
        <KPICard label={`${CURRENT_YEAR} Contributions`} value={thisYearContrib > 0 ? fmt(thisYearContrib) : "—"} />
        <KPICard label="This Month" value={thisMonthEntry ? fmt(thisMonthEntry.contributions) : "—"} />
      </div>

      <div className="card mb-6 overflow-hidden">
        <button
          onClick={() => {
            if (showForm && editingId) { cancelEdit(); } else { setShowForm(!showForm); }
          }}
          className="w-full flex items-center justify-between px-5 py-3 hover:bg-surface-2 transition-colors"
        >
          <span className="font-semibold text-sm">{editingId ? "Edit Entry" : "Add Entry"}</span>
          <Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${showForm ? "rotate-180" : ""}`} />
        </button>
        {showForm && (
          <div className="px-5 pb-5 border-t border-line pt-4">
            <div className="flex items-center gap-3 mb-4">
              <span className="text-xs text-muted">Mode:</span>
              <button
                onClick={() => setForm((f) => ({ ...f, isMonthly: true }))}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${form.isMonthly ? "bg-accent text-accent-fg" : "bg-surface-2 text-muted hover:bg-surface-3"}`}
              >Monthly</button>
              <button
                onClick={() => setForm((f) => ({ ...f, isMonthly: false }))}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${!form.isMonthly ? "bg-accent text-accent-fg" : "bg-surface-2 text-muted hover:bg-surface-3"}`}
              >Annual</button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              <div>
                <label className="text-xs text-muted mb-1 block">Year</label>
                <input type="number" value={form.year}
                  onChange={(e) => setForm((f) => ({ ...f, year: +e.target.value }))}
                  className={INPUT} />
              </div>
              {form.isMonthly && (
                <div>
                  <label className="text-xs text-muted mb-1 block">Month</label>
                  <select value={form.month}
                    onChange={(e) => setForm((f) => ({ ...f, month: +e.target.value }))}
                    className={INPUT}>
                    {MONTH_NAMES.map((m, i) => (
                      <option key={i + 1} value={i + 1}>{m}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="text-xs text-muted mb-1 block">Contributions</label>
                <input type="number" placeholder="0" value={form.contributions}
                  onChange={(e) => setForm((f) => ({ ...f, contributions: e.target.value }))}
                  className={INPUT} />
              </div>
              {meta.type === "401k" && (
                <div>
                  <label className="text-xs text-muted mb-1 block">Employer Match</label>
                  <input type="number" placeholder="0" value={form.employerMatch}
                    onChange={(e) => setForm((f) => ({ ...f, employerMatch: e.target.value }))}
                    className={INPUT} />
                </div>
              )}
              <div>
                <label className="text-xs text-muted mb-1 block">
                  Balance (end of {form.isMonthly ? "month" : "year"})
                </label>
                <input type="number" placeholder="0" value={form.balance}
                  onChange={(e) => setForm((f) => ({ ...f, balance: e.target.value }))}
                  className={INPUT} />
              </div>
              {meta.type === "HSA" && (
                <>
                  <div>
                    <label className="text-xs text-muted mb-1 block">
                      Invested balance (end of {form.isMonthly ? "month" : "year"})
                    </label>
                    <input type="number" placeholder="Optional" value={form.investedBalance}
                      onChange={(e) => setForm((f) => ({ ...f, investedBalance: e.target.value }))}
                      className={INPUT} />
                  </div>
                  <div>
                    <label className="text-xs text-muted mb-1 block">Moved into investments (net)</label>
                    <input type="number" placeholder="0" value={form.investedInflow}
                      onChange={(e) => setForm((f) => ({ ...f, investedInflow: e.target.value }))}
                      className={INPUT} />
                  </div>
                </>
              )}
              <div>
                <label className="text-xs text-muted mb-1 block">Notes</label>
                <input type="text" placeholder="Optional" value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  className={INPUT} />
              </div>
            </div>
            <div className="flex gap-2 mt-3">
              <button onClick={saveEntry}
                className="btn-primary">
                Save
              </button>
              {editingId && (
                <button onClick={cancelEdit}
                  className="btn-secondary">
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-muted">
              <th className="text-left px-4 py-3">Period</th>
              <th className="text-right px-4 py-3">Contributions</th>
              {meta.type === "401k" && <th className="text-right px-4 py-3">Employer Match</th>}
              <th className="text-right px-4 py-3">Balance</th>
              {meta.type === "HSA" && <th className="text-right px-4 py-3">Invested</th>}
              <th className="text-left px-4 py-3">Notes</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody>
            {entries.length === 0 ? (
              <tr>
                <td colSpan={meta.type === "401k" || meta.type === "HSA" ? 6 : 5} className="px-4 py-8 text-center text-subtle">
                  No records yet.
                </td>
              </tr>
            ) : entries.map((e) => (
              <tr key={e.id}
                className={`border-b border-line hover:bg-surface-2 ${editingId === e.id ? "bg-accent-soft" : ""}`}>
                <td className="px-4 py-3 font-medium">
                  {e.month ? `${MONTH_NAMES[e.month - 1]} ${e.year}` : e.year}
                </td>
                <td className="px-4 py-3 text-right font-mono">{fmt(e.contributions)}</td>
                {meta.type === "401k" && (
                  <td className="px-4 py-3 text-right font-mono text-pos">
                    {fmt(e.employerMatch ?? 0)}
                  </td>
                )}
                <td className="px-4 py-3 text-right font-mono">{fmt(e.balance)}</td>
                {meta.type === "HSA" && (
                  <td className="px-4 py-3 text-right font-mono">
                    {e.investedBalance !== undefined ? fmt(e.investedBalance) : "—"}
                  </td>
                )}
                <td className="px-4 py-3 text-muted text-xs">{e.notes}</td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button onClick={() => startEdit(e)}
                    className="text-subtle hover:text-accent text-xs mr-2">✎</button>
                  <button onClick={() => remove(e.id)}
                    className="text-subtle hover:text-neg text-xs">✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
