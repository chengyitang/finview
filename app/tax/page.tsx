"use client";

import { useState, useEffect } from "react";
import { TaxEntry } from "@/types";
import { loadTax, saveTax, loadIncome } from "@/lib/storage";
import { useLayout } from "@/components/layout/LayoutContext";
import KPICard from "@/components/ui/KPICard";
import Icon from "@/components/ui/Icon";

const CURRENT_YEAR = new Date().getFullYear();
const fmt = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

const EMPTY_FORM = { year: CURRENT_YEAR, federalOwed: "", stateOwed: "", federalPaid: "", statePaid: "", notes: "" };

/** Positive = still owed, negative = refund. */
const balanceOf = (e: TaxEntry) => e.federalOwed + e.stateOwed - (e.federalPaid + e.statePaid);

function OwedPaidBar({ label, owed, paid, hide }: { label: string; owed: number; paid: number; hide: boolean }) {
  const max = Math.max(owed, paid, 1);
  const diff = owed - paid;
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs mb-1.5">
        <span className="font-medium text-muted">{label}</span>
        <span className={diff > 0 ? "text-neg" : diff < 0 ? "text-pos" : "text-subtle"}>
          {diff === 0 ? "Even" : `${diff > 0 ? "Owe" : "Refund"} ${hide ? "••••" : fmt(Math.abs(diff))}`}
        </span>
      </div>
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <div className="flex-1 h-2 rounded-full bg-surface-3 overflow-hidden">
            <div className="h-full rounded-full bg-[var(--series-2)]" style={{ width: `${(owed / max) * 100}%` }} />
          </div>
          <span className="w-24 text-right text-xs tabular-nums text-muted">Owed {hide ? "••••" : fmt(owed)}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex-1 h-2 rounded-full bg-surface-3 overflow-hidden">
            <div className="h-full rounded-full bg-[var(--series-1)]" style={{ width: `${(paid / max) * 100}%` }} />
          </div>
          <span className="w-24 text-right text-xs tabular-nums text-muted">Paid {hide ? "••••" : fmt(paid)}</span>
        </div>
      </div>
    </div>
  );
}

export default function TaxPage() {
  const { hideValues } = useLayout();
  const m = (s: string) => (hideValues ? "••••" : s);
  const [entries, setEntries] = useState<TaxEntry[]>([]);
  const [incomeByYear, setIncomeByYear] = useState<Record<number, number>>({});
  const [loaded, setLoaded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [editYear, setEditYear] = useState<number | null>(null);
  const [editForm, setEditForm] = useState({ ...EMPTY_FORM });

  useEffect(() => {
    queueMicrotask(() => {
      setEntries(loadTax());
      const byYear: Record<number, number> = {};
      for (const e of loadIncome()) byYear[e.year] = (byYear[e.year] ?? 0) + e.amountUSD;
      setIncomeByYear(byYear);
      setLoaded(true);
    });
  }, []);

  function upsert() {
    const entry: TaxEntry = {
      id: form.year.toString(),
      year: form.year,
      federalOwed: parseFloat(form.federalOwed) || 0,
      stateOwed: parseFloat(form.stateOwed) || 0,
      federalPaid: parseFloat(form.federalPaid) || 0,
      statePaid: parseFloat(form.statePaid) || 0,
      notes: form.notes,
    };
    const updated = [...entries.filter((e) => e.year !== form.year), entry].sort((a, b) => b.year - a.year);
    setEntries(updated);
    saveTax(updated);
    setForm({ ...EMPTY_FORM });
    setShowForm(false);
  }

  function remove(year: number) {
    const updated = entries.filter((e) => e.year !== year);
    setEntries(updated);
    saveTax(updated);
  }

  // Inline card editing — the year stays fixed; amounts and notes change in place.
  function startEdit(e: TaxEntry) {
    setEditYear(e.year);
    setEditForm({
      year: e.year,
      federalOwed: e.federalOwed.toString(),
      stateOwed: e.stateOwed.toString(),
      federalPaid: e.federalPaid.toString(),
      statePaid: e.statePaid.toString(),
      notes: e.notes,
    });
  }

  function saveEdit() {
    const f = editForm;
    const updated = entries.map((e) => e.year !== editYear ? e : {
      ...e,
      federalOwed: parseFloat(f.federalOwed) || 0,
      stateOwed: parseFloat(f.stateOwed) || 0,
      federalPaid: parseFloat(f.federalPaid) || 0,
      statePaid: parseFloat(f.statePaid) || 0,
      notes: f.notes,
    });
    setEntries(updated);
    saveTax(updated);
    setEditYear(null);
  }

  function editKeys(ev: React.KeyboardEvent) {
    if (ev.key === "Enter") { ev.preventDefault(); saveEdit(); }
    else if (ev.key === "Escape") setEditYear(null);
  }

  function startNew(year = CURRENT_YEAR) {
    setForm({ ...EMPTY_FORM, year });
    setShowForm(true);
  }

  // Headline = the most recent year on record.
  const latest = entries[0];
  const latestOwed = latest ? latest.federalOwed + latest.stateOwed : 0;
  const latestPaid = latest ? latest.federalPaid + latest.statePaid : 0;
  const latestBal = latest ? balanceOf(latest) : 0;
  const latestIncome = latest ? incomeByYear[latest.year] ?? 0 : 0;
  const latestRate = latestIncome > 0 ? latestOwed / latestIncome : null;
  const incomeYears = Object.keys(incomeByYear).map(Number);
  const suggestYear = incomeYears.length ? Math.max(...incomeYears.filter((y) => y <= CURRENT_YEAR)) : CURRENT_YEAR;

  const field = (key: keyof typeof EMPTY_FORM, label: string, hint?: string) => (
    <div>
      <label className="label">{label}</label>
      <input type="number" inputMode="decimal" placeholder="0" value={form[key] as string}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} className="input" />
      {hint && <p className="mt-1 text-[11px] text-subtle">{hint}</p>}
    </div>
  );

  const formCard = (
    <div className="card mb-6 overflow-hidden">
      <button onClick={() => (showForm ? (setShowForm(false), setForm({ ...EMPTY_FORM })) : startNew())}
        className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-surface-2 transition-colors">
        <span className="flex items-center gap-2 font-semibold text-sm">
          <Icon name="plus" className="w-4 h-4 text-accent" />Add a tax year
        </span>
        <Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${showForm ? "rotate-180" : ""}`} />
      </button>
      {showForm && (
        <div className="px-5 pb-5 border-t border-line pt-4">
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 md:grid-cols-3">
            <div>
              <label className="label">Tax year</label>
              <input type="number" value={form.year} onChange={(e) => setForm((f) => ({ ...f, year: +e.target.value }))} className="input" />
            </div>
            <div className="hidden md:block" />
            <div className="hidden md:block" />
            {field("federalOwed", "Federal tax owed", "Total tax on your 1040")}
            {field("federalPaid", "Federal withheld", "W-2 box 2 + estimated payments")}
            <div className="hidden md:block" />
            {field("stateOwed", "State tax owed", "Total tax on your state return")}
            {field("statePaid", "State withheld", "W-2 box 17 + estimated payments")}
            <div className="col-span-2 md:col-span-1">
              <label className="label">Notes</label>
              <input type="text" placeholder="Optional" value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="input" />
            </div>
          </div>
          <div className="flex gap-2 mt-5">
            <button onClick={upsert} className="btn-primary">Save year</button>
            <button onClick={() => { setShowForm(false); setForm({ ...EMPTY_FORM }); }} className="btn-secondary">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="page max-w-5xl">
      <div className="mb-6 sm:mb-8">
        <h1 className="page-title">Tax</h1>
        <p className="page-sub">Federal and state tax owed vs. withheld, year by year.</p>
      </div>

      {loaded && entries.length === 0 ? (
        <>
          <section className="card relative overflow-hidden p-6 sm:p-8 mb-6">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_80%_at_100%_0%,var(--accent-soft),transparent)]" />
            <div className="relative max-w-xl">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-accent-soft text-accent mb-4">
                <Icon name="tax" className="w-5 h-5" />
              </span>
              <h2 className="text-lg font-semibold tracking-tight">Track your first tax year</h2>
              <p className="mt-1.5 text-sm text-muted">
                Four numbers per year are enough to see whether you&apos;re heading for a refund or a bill —
                and your effective tax rate, using the income you&apos;ve already logged.
              </p>
              <ol className="mt-5 space-y-3 text-sm">
                {[
                  ["Total tax owed", "from your federal 1040 and your state return (or an estimate for this year)"],
                  ["Tax withheld", "W-2 boxes 2 and 17, plus any estimated payments"],
                  ["Save", "the refund or amount due and your effective rate appear here"],
                ].map(([t, d], i) => (
                  <li key={t} className="flex gap-3">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-3 text-xs font-semibold">{i + 1}</span>
                    <span><span className="font-medium">{t}</span> <span className="text-muted">— {d}</span></span>
                  </li>
                ))}
              </ol>
              <button onClick={() => startNew(suggestYear)} className="btn-primary mt-6">
                <Icon name="plus" className="w-4 h-4" />Add {suggestYear}
              </button>
              {incomeByYear[suggestYear] ? (
                <p className="mt-3 text-xs text-subtle">You logged {m(fmt(incomeByYear[suggestYear]))} of income in {suggestYear}.</p>
              ) : null}
            </div>
          </section>
          {showForm && formCard}
        </>
      ) : (
        <>
          {latest && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
              <KPICard label={`${latest.year} tax owed`} value={fmt(latestOwed)} icon="tax" sub="Federal + state" />
              <KPICard label={`${latest.year} withheld`} value={fmt(latestPaid)} sub="Federal + state" />
              <KPICard label={latestBal > 0 ? "Amount due" : "Refund"} value={fmt(Math.abs(latestBal))}
                positive={latestBal <= 0} negative={latestBal > 0}
                sub={latestBal > 0 ? "Still owed for " + latest.year : "Expected back for " + latest.year} />
              <KPICard label="Effective rate" value={latestRate != null ? pct(latestRate) : "—"}
                sub={latestRate != null ? `of ${m(fmt(latestIncome))} income logged` : "Log income for this year to see it"} />
            </div>
          )}

          {formCard}

          <div className="grid gap-4 md:grid-cols-2">
            {entries.map((e) => {
              const bal = balanceOf(e);
              const owed = e.federalOwed + e.stateOwed;
              const income = incomeByYear[e.year] ?? 0;
              const rate = income > 0 ? owed / income : null;
              if (editYear === e.year) {
                const box = (key: "federalOwed" | "federalPaid" | "stateOwed" | "statePaid", label: string, first = false) => (
                  <div>
                    <label className="label">{label}</label>
                    <input type="number" inputMode="decimal" placeholder="0" autoFocus={first} value={editForm[key]}
                      onChange={(ev) => setEditForm((f) => ({ ...f, [key]: ev.target.value }))} className="input py-1.5! tabular-nums" />
                  </div>
                );
                return (
                  <section key={e.year} className="card p-5 ring-2 ring-accent/30" onKeyDown={editKeys}>
                    <p className="text-lg font-semibold tracking-tight">{e.year}</p>
                    <div className="mt-4 grid grid-cols-2 gap-3">
                      {box("federalOwed", "Federal owed", true)}
                      {box("federalPaid", "Federal withheld")}
                      {box("stateOwed", "State owed")}
                      {box("statePaid", "State withheld")}
                      <div className="col-span-2">
                        <label className="label">Notes</label>
                        <input type="text" placeholder="Optional" value={editForm.notes}
                          onChange={(ev) => setEditForm((f) => ({ ...f, notes: ev.target.value }))} className="input py-1.5!" />
                      </div>
                    </div>
                    <div className="mt-4 flex items-center gap-2 border-t border-line pt-3">
                      <button onClick={saveEdit} className="btn-primary btn-sm"><Icon name="check" className="w-3.5 h-3.5" />Save</button>
                      <button onClick={() => setEditYear(null)} className="btn-ghost btn-sm">Cancel</button>
                      <span className="hidden sm:inline text-xs text-subtle ml-1">Enter to save · Esc to cancel</span>
                    </div>
                  </section>
                );
              }
              return (
                <section key={e.year} className="card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-lg font-semibold tracking-tight">{e.year}</p>
                      <p className="text-xs text-subtle mt-0.5">
                        {rate != null ? <>Effective rate <span className="text-fg font-medium">{pct(rate)}</span></> : "No income logged"}
                        {e.notes && <> · {e.notes}</>}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className={bal > 0 ? "chip-neg" : "chip-pos"}>
                        {bal > 0 ? "Owe" : "Refund"} {m(fmt(Math.abs(bal)))}
                      </span>
                    </div>
                  </div>
                  <div className="mt-5 space-y-4">
                    <OwedPaidBar label="Federal" owed={e.federalOwed} paid={e.federalPaid} hide={hideValues} />
                    <OwedPaidBar label="State" owed={e.stateOwed} paid={e.statePaid} hide={hideValues} />
                  </div>
                  <div className="mt-5 flex gap-2 border-t border-line pt-3">
                    <button onClick={() => startEdit(e)} className="btn-ghost btn-sm">Edit</button>
                    <button onClick={() => remove(e.year)} className="btn-ghost btn-sm hover:text-neg">Delete</button>
                  </div>
                </section>
              );
            })}
          </div>
          <p className="mt-4 text-xs text-subtle">
            Effective rate = total tax owed (federal + state) ÷ all income logged on the Income page for that year.
          </p>
        </>
      )}
    </div>
  );
}
