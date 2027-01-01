"use client";

import { useState, useEffect } from "react";
import { ExpenseEntry, ExpenseCategory, ExpenseRule, IncomeEntry, RetirementAccount } from "@/types";
import { loadExpenses, saveExpenses, loadIncome, loadRetirement, loadExpenseRules, saveExpenseRules } from "@/lib/storage";
import { useLayout } from "@/components/layout/LayoutContext";
import KPICard from "@/components/ui/KPICard";
import Icon from "@/components/ui/Icon";
import { buildExpenseMarkdown, buildExpenseCSV, downloadFile, filterByRange, ymLabel, YearMonth } from "@/lib/expenseReport";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  Cell, ResponsiveContainer, ReferenceLine,
} from "recharts";
import { MONTHS, MONTHS_LONG, usd, usdCents, axisMoney, shortDate } from "@/lib/format";
import { CATEGORIES, SUBCATEGORIES } from "@/lib/expenseCategories";
import { CategorySource, learnHistory, suggestCategory } from "@/lib/categorize";
import ImportPanel from "@/components/expenses/ImportPanel";


// Ten categories is too many for distinct hues, so categories get a short
// glyph instead of a color; bar length carries the amount.
const CATEGORY_GLYPH: Record<ExpenseCategory, string> = {
  Housing: "🏠", Food: "🍽", Transport: "🚗", Healthcare: "🩺", Entertainment: "🎟",
  Subscriptions: "🔁", Education: "📚", Shopping: "🛍", Travel: "✈️", Other: "•",
};

const CURRENT_YEAR = new Date().getFullYear();
const CURRENT_MONTH = new Date().getMonth() + 1;

const sum = (es: ExpenseEntry[]) => es.reduce((s, e) => s + e.amountUSD, 0);
const pctChange = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);

const EMPTY_FORM = {
  year: CURRENT_YEAR,
  month: CURRENT_MONTH,
  category: "Housing" as ExpenseCategory,
  subCategory: SUBCATEGORIES["Housing"][0],
  description: "",
  amountUSD: "",
  auto: null as CategorySource | null, // category was filled in from the description
  touched: false,                      // you picked the category yourself: stop suggesting
};


const byDate = (a: ExpenseEntry, b: ExpenseEntry) => (a.year !== b.year ? b.year - a.year : b.month - a.month);

export default function ExpensesPage() {
  const { hideValues } = useLayout();
  const m = (s: string) => (hideValues ? "••••" : s);
  const [entries, setEntries] = useState<ExpenseEntry[]>([]);
  const [income, setIncome] = useState<IncomeEntry[]>([]);
  const [retirement, setRetirement] = useState<RetirementAccount[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [rules, setRules] = useState<ExpenseRule[]>([]);
  const [filterYear, setFilterYear] = useState(CURRENT_YEAR);
  const [filterMonth, setFilterMonth] = useState<number>(0);
  const [filterCategory, setFilterCategory] = useState<ExpenseCategory | "All">("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openCat, setOpenCat] = useState<ExpenseCategory | null>(null);
  // null = default view: only the most recent month is open.
  const [expanded, setExpanded] = useState<Set<number> | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [exportFrom, setExportFrom] = useState<YearMonth>({ year: CURRENT_YEAR, month: 1 });
  const [exportTo, setExportTo] = useState<YearMonth>({ year: CURRENT_YEAR, month: CURRENT_MONTH });
  const [exportFormat, setExportFormat] = useState<"md" | "csv">("md");
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editForm, setEditForm] = useState(EMPTY_FORM);

  useEffect(() => {
    queueMicrotask(() => {
      setEntries(loadExpenses());
      setIncome(loadIncome());
      setRetirement(loadRetirement());
      setRules(loadExpenseRules());
      setLoaded(true);
    });
  }, []);

  function handleCategoryChange(cat: ExpenseCategory) {
    setForm((f) => ({ ...f, category: cat, subCategory: SUBCATEGORIES[cat][0], auto: null, touched: true }));
  }

  // Typing a description fills in the category until you pick one yourself.
  function handleDescriptionChange(description: string) {
    setForm((f) => {
      if (f.touched) return { ...f, description };
      const s = suggestCategory(description, { rules, history: learnHistory(entries) });
      return s.source === "none"
        ? { ...f, description, auto: null }
        : { ...f, description, category: s.category, subCategory: s.subCategory, auto: s.source };
    });
  }

  function importEntries(added: ExpenseEntry[]) {
    if (added.length === 0) return;
    const updated = [...entries, ...added].sort(byDate);
    setEntries(updated);
    saveExpenses(updated);
    setFilterYear(Math.max(...added.map((e) => e.year)));
    setFilterMonth(0);
    setExpanded(null);
  }

  function changeRules(next: ExpenseRule[]) {
    setRules(next);
    saveExpenseRules(next);
  }

  function applyRule(rule: ExpenseRule) {
    const m = rule.match.trim().toUpperCase().replace(/\*/g, " ");
    const updated = entries.map((e) =>
      (e.rawDescription || e.description).toUpperCase().replace(/\*/g, " ").includes(m)
        ? { ...e, category: rule.category, subCategory: rule.subCategory }
        : e
    );
    setEntries(updated);
    saveExpenses(updated);
  }

  // Inline row editing — independent of the "Add expense" form.
  function startEdit(entry: ExpenseEntry) {
    setEditingId(entry.id);
    setEditForm({
      year: entry.year,
      month: entry.month,
      category: entry.category,
      subCategory: entry.subCategory ?? SUBCATEGORIES[entry.category][0],
      description: entry.description,
      amountUSD: String(entry.amountUSD),
      auto: null,
      touched: true,
    });
  }

  function cancelEdit() {
    setEditingId(null);
  }

  function saveEdit() {
    if (!editForm.amountUSD || isNaN(Number(editForm.amountUSD))) return;
    const f = editForm;
    const updated = entries
      .map((e) => e.id === editingId
        ? { ...e, year: f.year, month: f.month, category: f.category, subCategory: f.subCategory || undefined, description: f.description, amountUSD: parseFloat(f.amountUSD) }
        : e
      )
      .sort(byDate);
    setEntries(updated);
    saveExpenses(updated);
    setEditingId(null);
  }

  function editKeys(ev: React.KeyboardEvent) {
    if (ev.key === "Enter") { ev.preventDefault(); saveEdit(); }
    else if (ev.key === "Escape") cancelEdit();
  }

  function closeForm() {
    setShowForm(false);
    setForm(EMPTY_FORM);
  }

  function saveEntry() {
    if (!form.amountUSD || isNaN(Number(form.amountUSD))) return;
    {
      const entry: ExpenseEntry = {
        id: crypto.randomUUID(),
        year: form.year,
        month: form.month,
        category: form.category,
        subCategory: form.subCategory || undefined,
        description: form.description,
        amountUSD: parseFloat(form.amountUSD),
      };
      const updated = [...entries, entry].sort(byDate);
      setEntries(updated);
      saveExpenses(updated);
      setFilterYear(form.year);
      setForm((f) => ({ ...f, description: "", amountUSD: "", auto: null, touched: false }));
    }
  }

  function setExportPreset(preset: "month" | "3m" | "12m" | "ytd" | "lastYear" | "all") {
    const back = (n: number): YearMonth => {
      const k = CURRENT_YEAR * 12 + (CURRENT_MONTH - 1) - n;
      return { year: Math.floor(k / 12), month: (k % 12) + 1 };
    };
    const now = { year: CURRENT_YEAR, month: CURRENT_MONTH };
    if (preset === "month") { setExportFrom(now); setExportTo(now); }
    if (preset === "3m") { setExportFrom(back(2)); setExportTo(now); }
    if (preset === "12m") { setExportFrom(back(11)); setExportTo(now); }
    if (preset === "ytd") { setExportFrom({ year: CURRENT_YEAR, month: 1 }); setExportTo(now); }
    if (preset === "lastYear") { setExportFrom({ year: CURRENT_YEAR - 1, month: 1 }); setExportTo({ year: CURRENT_YEAR - 1, month: 12 }); }
    if (preset === "all" && entries.length > 0) {
      const keys = entries.map((e) => e.year * 12 + (e.month - 1));
      const lo = Math.min(...keys), hi = Math.max(...keys);
      setExportFrom({ year: Math.floor(lo / 12), month: (lo % 12) + 1 });
      setExportTo({ year: Math.floor(hi / 12), month: (hi % 12) + 1 });
    }
  }

  function buildExport() {
    return exportFormat === "md"
      ? buildExpenseMarkdown({ entries, income, from: exportFrom, to: exportTo })
      : buildExpenseCSV({ entries, from: exportFrom, to: exportTo });
  }

  function exportFilename() {
    const iso = (ym: YearMonth) => `${ym.year}-${String(ym.month).padStart(2, "0")}`;
    return `finview-expenses-${iso(exportFrom)}_to_${iso(exportTo)}.${exportFormat}`;
  }

  function downloadExport() {
    downloadFile(buildExport(), exportFilename(), exportFormat === "md" ? "text/markdown" : "text/csv");
  }

  async function copyExport() {
    await navigator.clipboard.writeText(buildExport());
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function remove(id: string) {
    const updated = entries.filter((e) => e.id !== id);
    setEntries(updated);
    saveExpenses(updated);
  }

  function toggleMonth(month: number, current: Set<number>) {
    const next = new Set(current);
    if (next.has(month)) next.delete(month);
    else next.add(month);
    setExpanded(next);
  }

  function pickYear(y: number) {
    setFilterYear(y);
    setFilterMonth(0);
    setOpenCat(null);
    setExpanded(null);
  }

  function pickMonth(mo: number) {
    setFilterMonth(mo === filterMonth ? 0 : mo);
    setOpenCat(null);
    setExpanded(null);
  }

  // ── Numbers ──
  const years = Array.from(new Set([CURRENT_YEAR, ...entries.map((e) => e.year)])).sort((a, b) => b - a);
  const yearEntries = entries.filter((e) => e.year === filterYear);
  const prevYearEntries = entries.filter((e) => e.year === filterYear - 1);
  const periodEntries = yearEntries.filter((e) => filterMonth === 0 || e.month === filterMonth);
  const yearTotal = sum(yearEntries);
  const periodTotal = sum(periodEntries);

  const thisMonthTotal = sum(entries.filter((e) => e.year === CURRENT_YEAR && e.month === CURRENT_MONTH));
  const lastMonthKey = CURRENT_MONTH === 1 ? { y: CURRENT_YEAR - 1, mo: 12 } : { y: CURRENT_YEAR, mo: CURRENT_MONTH - 1 };
  const lastMonthTotal = sum(entries.filter((e) => e.year === lastMonthKey.y && e.month === lastMonthKey.mo));
  const momChange = pctChange(thisMonthTotal, lastMonthTotal);

  const latestMonth = yearEntries.reduce((mx, e) => Math.max(mx, e.month), 0);
  const prevSamePeriod = sum(prevYearEntries.filter((e) => e.month <= latestMonth));
  const yoy = pctChange(yearTotal, prevSamePeriod);

  const monthsWithData = new Set(yearEntries.map((e) => e.month)).size;
  const avgMonthly = monthsWithData > 0 ? yearTotal / monthsWithData : 0;

  // 401k + HSA contributions are savings that never reach take-home pay,
  // so include them in the income base for an accurate savings rate.
  const yearIncome = income.filter((e) => e.year === filterYear).reduce((s, e) => s + e.amountUSD, 0);
  const retirementEntries = retirement.filter((e) => e.year === filterYear);
  const year401k = retirementEntries
    .filter((e) => e.type === "401k")
    .reduce((s, e) => s + e.contributions + (e.employerMatch ?? 0), 0);
  const yearHSA = retirementEntries
    .filter((e) => e.type === "HSA")
    .reduce((s, e) => s + e.contributions, 0);
  const yearRetirement = year401k + yearHSA;
  const totalIncome = yearIncome + yearRetirement;
  const savingsRate = totalIncome > 0 ? ((totalIncome - yearTotal) / totalIncome) * 100 : null;

  const monthlyData = MONTHS.map((label, i) => ({
    label,
    month: i + 1,
    total: sum(yearEntries.filter((e) => e.month === i + 1)),
  }));

  const byCategory = CATEGORIES
    .map((cat) => {
      const items = periodEntries.filter((e) => e.category === cat);
      const subs = Object.entries(
        items.reduce<Record<string, number>>((acc, e) => {
          const sub = e.subCategory ?? "Other";
          acc[sub] = (acc[sub] ?? 0) + e.amountUSD;
          return acc;
        }, {})
      ).sort((a, b) => b[1] - a[1]);
      return { cat, total: sum(items), count: items.length, subs };
    })
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);
  const maxCat = byCategory[0]?.total ?? 0;
  const periodLabel = filterMonth ? `${MONTHS_LONG[filterMonth - 1]} ${filterYear}` : String(filterYear);

  // ── Entries list ──
  const q = searchQuery.trim().toLowerCase();
  const filtering = !!q || filterCategory !== "All";
  const listEntries = periodEntries
    .filter((e) => filterCategory === "All" || e.category === filterCategory)
    .filter((e) =>
      !q ||
      e.description.toLowerCase().includes(q) ||
      (e.subCategory ?? "").toLowerCase().includes(q) ||
      (e.rawDescription ?? "").toLowerCase().includes(q) ||
      e.category.toLowerCase().includes(q)
    );
  const byMonth = Array.from(new Set(listEntries.map((e) => e.month)))
    .sort((a, b) => b - a)
    .map((month) => {
      const items = listEntries.filter((e) => e.month === month)
        .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.amountUSD - a.amountUSD);
      return { month, items, total: sum(items) };
    });
  const openMonths = filtering || filterMonth
    ? new Set(byMonth.map((g) => g.month))
    : expanded ?? new Set(byMonth.length ? [byMonth[0].month] : []);
  const allOpen = byMonth.length > 0 && byMonth.every((g) => openMonths.has(g.month));

  const exportRangeInvalid =
    exportFrom.year * 12 + exportFrom.month > exportTo.year * 12 + exportTo.month;
  const exportEntries = exportRangeInvalid ? [] : filterByRange(entries, exportFrom, exportTo);

  return (
    <div className="page max-w-6xl">
      <div className="mb-6 sm:mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Expenses</h1>
          <p className="page-sub">Where the money goes, month by month. All amounts in USD.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="segmented max-w-full overflow-x-auto">
            {years.map((y) => (
              <button key={y} onClick={() => pickYear(y)} data-active={filterYear === y}>{y}</button>
            ))}
          </div>
          <button onClick={() => { setShowImport(!showImport); setShowExport(false); setShowForm(false); }} className="btn-secondary">
            <Icon name="upload" className="w-4 h-4" />Import
          </button>
          <button onClick={() => { setShowExport(!showExport); setShowForm(false); setShowImport(false); }} className="btn-secondary">
            <Icon name="download" className="w-4 h-4" />Export
          </button>
          <button onClick={() => { if (showForm) closeForm(); else { setShowForm(true); setShowExport(false); setShowImport(false); } }} className="btn-primary">
            <Icon name="plus" className="w-4 h-4" />Add expense
          </button>
        </div>
      </div>

      {/* Add / edit */}
      {showForm && (
        <section className="card p-5 sm:p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <p className="card-title">Add expense</p>
            <button onClick={closeForm} className="icon-btn h-8 w-8" aria-label="Close">
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <div>
              <label className="label">Month</label>
              <select value={form.month} onChange={(e) => setForm((f) => ({ ...f, month: +e.target.value }))} className="input">
                {MONTHS.map((mo, i) => <option key={mo} value={i + 1}>{mo}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Year</label>
              <input type="number" value={form.year} onChange={(e) => setForm((f) => ({ ...f, year: +e.target.value }))} className="input" />
            </div>
            <div className="col-span-2 md:col-span-1">
              <label className="label">Amount (USD)</label>
              <input type="number" inputMode="decimal" placeholder="1500" value={form.amountUSD}
                onChange={(e) => setForm((f) => ({ ...f, amountUSD: e.target.value }))}
                onKeyDown={(e) => e.key === "Enter" && saveEntry()} className="input" />
            </div>
            <div>
              <label className="label">
                Category
                {form.auto && <span className="ml-1.5 normal-case tracking-normal font-normal text-accent">· {form.auto === "rule" ? "your rule" : form.auto === "history" ? "learned" : "auto"}</span>}
              </label>
              <select value={form.category} onChange={(e) => handleCategoryChange(e.target.value as ExpenseCategory)} className="input">
                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Subcategory</label>
              <select value={form.subCategory} onChange={(e) => setForm((f) => ({ ...f, subCategory: e.target.value }))} className="input">
                {SUBCATEGORIES[form.category].map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div className="col-span-2 md:col-span-1">
              <label className="label">Description</label>
              <input type="text" placeholder="e.g. Costco — fills in the category" value={form.description}
                onChange={(e) => handleDescriptionChange(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && saveEntry()} className="input" />
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button onClick={saveEntry} className="btn-primary">Add</button>
          </div>
        </section>
      )}

      {showImport && (
        <ImportPanel entries={entries} rules={rules} mask={m} onImport={importEntries}
          onRulesChange={changeRules} onApplyRule={applyRule} onClose={() => setShowImport(false)} />
      )}

      {/* Export */}
      {showExport && (
        <section className="card p-5 sm:p-6 mb-6">
          <div className="flex items-center justify-between mb-1">
            <p className="card-title">Export report</p>
            <button onClick={() => setShowExport(false)} className="icon-btn h-8 w-8" aria-label="Close">
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-muted mb-4">
            Markdown includes summaries, category and subcategory breakdowns, monthly trends and every transaction, ready to paste into an AI assistant.
          </p>
          <div className="flex flex-wrap gap-2 mb-4">
            {([
              ["month", "This month"], ["3m", "Last 3 months"], ["12m", "Last 12 months"],
              ["ytd", "Year to date"], ["lastYear", `${CURRENT_YEAR - 1}`], ["all", "All time"],
            ] as const).map(([key, label]) => (
              <button key={key} onClick={() => setExportPreset(key)} className="btn-secondary btn-sm">{label}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {([["From", exportFrom, setExportFrom], ["To", exportTo, setExportTo]] as const).map(([label, ym, setYm]) => (
              <div key={label} className="contents">
                <div>
                  <label className="label">{label} month</label>
                  <select value={ym.month} onChange={(e) => setYm({ ...ym, month: +e.target.value })} className="input">
                    {MONTHS.map((mo, i) => <option key={mo} value={i + 1}>{mo}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">{label} year</label>
                  <input type="number" value={ym.year} onChange={(e) => setYm({ ...ym, year: +e.target.value })} className="input" />
                </div>
              </div>
            ))}
            <div className="col-span-2 sm:col-span-1">
              <label className="label">Format</label>
              <div className="segmented w-full">
                <button className="flex-1" data-active={exportFormat === "md"} onClick={() => setExportFormat("md")}>Markdown</button>
                <button className="flex-1" data-active={exportFormat === "csv"} onClick={() => setExportFormat("csv")}>CSV</button>
              </div>
            </div>
          </div>
          {exportRangeInvalid ? (
            <p className="text-xs text-neg mt-3">“From” must be on or before “To”.</p>
          ) : (
            <p className="text-xs text-subtle mt-3">
              {ymLabel(exportFrom)} – {ymLabel(exportTo)} · {exportEntries.length} entr{exportEntries.length === 1 ? "y" : "ies"} · {m(usdCents(sum(exportEntries)))}
            </p>
          )}
          <div className="flex gap-2 mt-4">
            <button onClick={downloadExport} disabled={exportRangeInvalid} className="btn-primary disabled:opacity-40">
              <Icon name="download" className="w-4 h-4" />Download
            </button>
            <button onClick={copyExport} disabled={exportRangeInvalid} className="btn-secondary disabled:opacity-40">
              {copied ? <><Icon name="check" className="w-4 h-4" />Copied</> : "Copy to clipboard"}
            </button>
          </div>
        </section>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <KPICard label={`${MONTHS_LONG[CURRENT_MONTH - 1]} so far`} value={usd(thisMonthTotal)} icon="expenses"
          sub={momChange != null ? `${momChange >= 0 ? "+" : "−"}${Math.abs(momChange).toFixed(0)}% vs ${MONTHS[lastMonthKey.mo - 1]} (${m(usd(lastMonthTotal))})` : undefined} />
        <KPICard label={`Total ${filterYear}`} value={usd(yearTotal)}
          sub={yoy != null && latestMonth ? `${yoy >= 0 ? "+" : "−"}${Math.abs(yoy).toFixed(1)}% vs ${filterYear - 1} (Jan–${MONTHS[latestMonth - 1]})` : undefined} />
        <KPICard label="Average month" value={avgMonthly > 0 ? usd(avgMonthly) : "—"}
          sub={monthsWithData ? `over ${monthsWithData} month${monthsWithData === 1 ? "" : "s"} with spending` : undefined} />
        <KPICard
          label={`Savings rate ${filterYear}`}
          value={savingsRate !== null ? `${savingsRate.toFixed(1)}%` : "—"}
          positive={savingsRate !== null && savingsRate >= 20}
          negative={savingsRate !== null && savingsRate < 0}
          sub={savingsRate !== null
            ? `of ${usd(totalIncome)} income${yearRetirement > 0 ? `, incl. ${usd(yearRetirement)} 401(k)/HSA` : ""}`
            : "Add income to see this"}
        />
      </div>

      <div className="grid gap-4 sm:gap-6 lg:grid-cols-5 lg:items-start mb-6">
        {/* Monthly chart */}
        <section className="card p-5 sm:p-6 lg:col-span-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="card-title">Monthly spending · {filterYear}</p>
              <p className="text-xs text-subtle mt-0.5">Tap a month to focus on it.</p>
            </div>
            {filterMonth > 0 && (
              <button onClick={() => pickMonth(0)} className="chip-accent">
                {MONTHS[filterMonth - 1]}<Icon name="x" className="w-3 h-3" />
              </button>
            )}
          </div>
          {yearTotal > 0 ? (
            <div className="h-60 sm:h-72 -ml-2 mt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyData} margin={{ top: 16, right: 30, bottom: 0, left: 0 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} interval={0} tick={{ fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} width={40} tickFormatter={(v) => (hideValues ? "" : axisMoney(v))} />
                  <Tooltip cursor={{ fill: "var(--surface-2)" }} formatter={(v) => [m(usdCents(Number(v))), "Spent"]} />
                  {avgMonthly > 0 && (
                    <ReferenceLine y={avgMonthly} stroke="var(--muted)" strokeDasharray="4 4"
                      label={{ value: "avg", position: "right", fill: "var(--muted)", fontSize: 11 }} />
                  )}
                  <Bar dataKey="total" maxBarSize={36} radius={[4, 4, 0, 0]} className="cursor-pointer"
                    onClick={(d) => { const mo = (d as unknown as { month?: number }).month; if (mo) pickMonth(mo); }}>
                    {monthlyData.map((d) => (
                      <Cell key={d.month} fill="var(--series-1)"
                        fillOpacity={filterMonth === 0 || filterMonth === d.month ? 1 : 0.3} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="mt-4 grid h-60 place-items-center rounded-2xl border border-dashed border-line text-xs text-subtle">
              {loaded ? `No spending logged for ${filterYear}.` : "Loading…"}
            </div>
          )}
        </section>

        {/* Category breakdown */}
        <section className="card p-5 sm:p-6 lg:col-span-2">
          <div className="flex items-baseline justify-between gap-3 mb-4">
            <p className="card-title">Where it went</p>
            <p className="text-xs text-subtle">{periodLabel}</p>
          </div>
          {byCategory.length === 0 ? (
            <p className="text-xs text-subtle">Nothing to break down yet.</p>
          ) : (
            <>
              <ul className="space-y-1">
                {byCategory.map((c) => {
                  const open = openCat === c.cat;
                  return (
                    <li key={c.cat}>
                      <button onClick={() => setOpenCat(open ? null : c.cat)}
                        className="w-full rounded-xl px-2 py-2 -mx-2 text-left hover:bg-surface-2 transition-colors" aria-expanded={open}>
                        <div className="flex items-center gap-2.5 text-sm">
                          <span className="w-5 text-center text-base leading-none" aria-hidden>{CATEGORY_GLYPH[c.cat]}</span>
                          <span className="flex-1 truncate">{c.cat}</span>
                          <span className="tabular-nums font-medium">{m(usd(c.total))}</span>
                          <span className="w-9 text-right text-xs text-subtle tabular-nums">{((c.total / periodTotal) * 100).toFixed(0)}%</span>
                          <Icon name="chevronDown" className={`w-3.5 h-3.5 text-subtle transition-transform ${open ? "" : "-rotate-90"}`} />
                        </div>
                        <div className="ml-[30px] mr-6 mt-1.5 h-1.5 rounded-full bg-surface-3 overflow-hidden">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${(c.total / maxCat) * 100}%` }} />
                        </div>
                      </button>
                      {open && (
                        <ul className="ml-[30px] mr-6 mt-1 mb-3 space-y-2 border-l border-line pl-3">
                          {c.subs.map(([name, v]) => (
                            <li key={name} className="text-xs">
                              <div className="flex justify-between gap-2">
                                <span className="text-muted truncate">{name}</span>
                                <span className="tabular-nums">{m(usd(v))}</span>
                              </div>
                              <div className="mt-1 h-1 rounded-full bg-surface-3 overflow-hidden">
                                <div className="h-full rounded-full bg-accent/60" style={{ width: `${(v / c.total) * 100}%` }} />
                              </div>
                            </li>
                          ))}
                          <li>
                            <button onClick={() => setFilterCategory(c.cat)} className="text-xs text-accent hover:underline">
                              Show {c.count} {c.cat.toLowerCase()} entr{c.count === 1 ? "y" : "ies"} ↓
                            </button>
                          </li>
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="mt-4 pt-4 border-t border-line flex justify-between text-sm">
                <span className="text-muted">Total</span>
                <span className="font-semibold tabular-nums">{m(usd(periodTotal))}</span>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Entries */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h2 className="text-sm font-semibold mr-auto">Entries · {periodLabel}</h2>
        <select value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value as ExpenseCategory | "All")}
          className="input w-auto! py-1.5!">
          <option value="All">All categories</option>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
        <div className="relative">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-subtle pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11A6 6 0 1 1 5 11a6 6 0 0 1 12 0z" />
          </svg>
          <input type="text" placeholder="Search…" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
            className="input w-36! sm:w-44! py-1.5! pl-8!" />
        </div>
        {!filtering && !filterMonth && byMonth.length > 1 && (
          <button className="text-xs text-muted hover:text-fg"
            onClick={() => setExpanded(allOpen ? new Set() : new Set(byMonth.map((g) => g.month)))}>
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>
      {filtering && (
        <p className="mb-3 text-xs text-subtle">
          {listEntries.length} match{listEntries.length === 1 ? "" : "es"} · {m(usdCents(sum(listEntries)))}
          <button onClick={() => { setFilterCategory("All"); setSearchQuery(""); }} className="ml-2 text-accent hover:underline">Clear filters</button>
        </p>
      )}

      {byMonth.length === 0 ? (
        <div className="card px-4 py-10 text-center text-sm text-subtle">
          {!loaded ? "Loading…" : filtering ? "No entries match your filters." : `No expenses for ${periodLabel}.`}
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
                  <span className="ml-auto text-sm font-semibold tabular-nums">{m(usdCents(g.total))}</span>
                </button>
                {open && (
                  <ul className="border-t border-line divide-y divide-line">
                    {g.items.map((e) => editingId === e.id ? (
                      <li key={e.id} className="px-4 sm:px-5 py-3 bg-accent-soft/60" onKeyDown={editKeys}>
                        <div className="grid grid-cols-2 sm:grid-cols-[1.6fr_1fr_1fr_1fr_0.9fr_0.8fr] gap-2">
                          <input type="text" aria-label="Description" placeholder="Description" autoFocus
                            value={editForm.description} onChange={(ev) => setEditForm((f) => ({ ...f, description: ev.target.value }))}
                            className="input py-1.5! col-span-2 sm:col-span-1" />
                          <input type="number" inputMode="decimal" aria-label="Amount (USD)" placeholder="Amount"
                            value={editForm.amountUSD} onChange={(ev) => setEditForm((f) => ({ ...f, amountUSD: ev.target.value }))}
                            className="input py-1.5! tabular-nums" />
                          <select aria-label="Category" value={editForm.category}
                            onChange={(ev) => { const c = ev.target.value as ExpenseCategory; setEditForm((f) => ({ ...f, category: c, subCategory: SUBCATEGORIES[c][0] })); }}
                            className="input py-1.5!">
                            {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                          </select>
                          <select aria-label="Subcategory" value={editForm.subCategory}
                            onChange={(ev) => setEditForm((f) => ({ ...f, subCategory: ev.target.value }))} className="input py-1.5!">
                            {(SUBCATEGORIES[editForm.category] as readonly string[]).includes(editForm.subCategory) || !editForm.subCategory
                              ? null : <option>{editForm.subCategory}</option>}
                            {SUBCATEGORIES[editForm.category].map((x) => <option key={x}>{x}</option>)}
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
                          <button onClick={cancelEdit} className="btn-ghost btn-sm">Cancel</button>
                          <span className="hidden sm:inline text-xs text-subtle ml-1">Enter to save · Esc to cancel</span>
                        </div>
                      </li>
                    ) : (
                      <li key={e.id} className="group flex items-center gap-3 px-4 sm:px-5 py-2.5 hover:bg-surface-2/60">
                        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-sm" aria-hidden>
                          {CATEGORY_GLYPH[e.category]}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm truncate">{e.description || e.subCategory || e.category}</p>
                          <p className="text-xs text-subtle truncate">
                            {e.date && <span className="tabular-nums">{shortDate(e.date).replace(/, \d{4}$/, "")} · </span>}
                            {e.category}{e.subCategory ? ` · ${e.subCategory}` : ""}
                          </p>
                        </div>
                        <span className="text-sm tabular-nums font-mono">{m(usdCents(e.amountUSD))}</span>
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
