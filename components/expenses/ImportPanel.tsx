"use client";

import { useState } from "react";
import { ExpenseCategory, ExpenseEntry, ExpenseRule } from "@/types";
import Icon from "@/components/ui/Icon";
import { CATEGORIES, SUBCATEGORIES } from "@/lib/expenseCategories";
import { CategorySource, learnHistory, merchantKey, merchantName, suggestCategory } from "@/lib/categorize";
import { ImportRow, RowKind, parseChaseCsv } from "@/lib/chaseCsv";
import { shortDate, usdCents } from "@/lib/format";

type Source = CategorySource | "edited";

interface PreviewRow extends ImportRow {
  name: string;
  category: ExpenseCategory;
  subCategory: string;
  source: Source;
  duplicate: boolean;
}

const SOURCE_CHIP: Record<Source, [string, string]> = {
  rule: ["Your rule", "chip-accent"],
  history: ["Learned", "chip-accent"],
  keyword: ["Guess", "chip"],
  bank: ["From Chase", "chip"],
  none: ["Needs a category", "chip-neg"],
  edited: ["Edited", "chip-pos"],
};

const SKIP_REASON: Partial<Record<RowKind, string>> = {
  payment: "Card payment",
  transfer: "Transfer",
  income: "Money in",
};

interface Props {
  entries: ExpenseEntry[];
  rules: ExpenseRule[];
  mask: (s: string) => string;
  onImport: (added: ExpenseEntry[]) => void;
  onRulesChange: (rules: ExpenseRule[]) => void;
  onApplyRule: (rule: ExpenseRule) => void;
  onClose: () => void;
}

export default function ImportPanel({ entries, rules, mask, onImport, onRulesChange, onApplyRule, onClose }: Props) {
  const [tab, setTab] = useState<"import" | "rules">("import");
  const [rows, setRows] = useState<PreviewRow[] | null>(null);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [showSkipped, setShowSkipped] = useState(false);
  const [done, setDone] = useState<string>("");
  const [ruleForm, setRuleForm] = useState({ match: "", category: "Food" as ExpenseCategory, subCategory: SUBCATEGORIES.Food[0] });

  async function readFile(file: File) {
    setError(""); setDone(""); setFileName(file.name);
    try {
      const { rows: parsed } = parseChaseCsv(await file.text());
      const ctx = { rules, history: learnHistory(entries) };
      const existing = new Set(entries.map((e) => e.importId).filter(Boolean));
      setRows(parsed.map((r) => {
        const s = suggestCategory(r.description, ctx, r.bankCategory);
        const duplicate = existing.has(r.importId);
        return { ...r, name: merchantName(r.description), ...s, duplicate, include: r.include && !duplicate };
      }));
    } catch (e) {
      setRows(null);
      setError(e instanceof Error ? e.message : "Couldn't read that file.");
    }
  }

  function update(i: number, patch: Partial<PreviewRow>) {
    setRows((rs) => rs && rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }

  // Picking a category for one row fills in the other rows from the same merchant
  // that you haven't touched yet.
  function setCategory(i: number, category: ExpenseCategory, subCategory: string) {
    setRows((rs) => {
      if (!rs) return rs;
      const key = merchantKey(rs[i].description);
      return rs.map((r, j) =>
        j === i || (r.source !== "edited" && merchantKey(r.description) === key)
          ? { ...r, category, subCategory, source: "edited" }
          : r
      );
    });
  }

  function commit() {
    if (!rows) return;
    const added: ExpenseEntry[] = rows.filter((r) => r.include).map((r) => ({
      id: crypto.randomUUID(),
      year: +r.date.slice(0, 4),
      month: +r.date.slice(5, 7),
      date: r.date,
      category: r.category,
      subCategory: r.subCategory,
      description: r.name.trim() || r.description,
      rawDescription: r.description,
      amountUSD: Math.round(r.amount * 100) / 100,
      importId: r.importId,
    }));
    onImport(added);
    setDone(`Imported ${added.length} expense${added.length === 1 ? "" : "s"} from ${fileName}.`);
    setRows(null);
  }

  function addRule() {
    const match = ruleForm.match.trim();
    if (!match) return;
    onRulesChange([...rules.filter((r) => r.match.trim().toLowerCase() !== match.toLowerCase()),
      { id: crypto.randomUUID(), match, category: ruleForm.category, subCategory: ruleForm.subCategory }]);
    setRuleForm((f) => ({ ...f, match: "" }));
  }

  const ruleMatches = (rule: ExpenseRule) => {
    const m = rule.match.trim().toUpperCase().replace(/\*/g, " ");
    return entries.filter((e) =>
      (e.rawDescription || e.description).toUpperCase().replace(/\*/g, " ").includes(m) &&
      (e.category !== rule.category || (e.subCategory ?? "Other") !== (rule.subCategory ?? "Other"))
    ).length;
  };

  const included = rows?.filter((r) => r.include) ?? [];
  const dupes = rows?.filter((r) => r.duplicate).length ?? 0;
  const skipped = rows?.filter((r) => !r.duplicate && SKIP_REASON[r.kind]).length ?? 0;
  const needsReview = included.filter((r) => r.source === "none").length;
  const visible = rows?.map((r, i) => [r, i] as const).filter(([r]) => showSkipped || r.include || (!r.duplicate && !SKIP_REASON[r.kind])) ?? [];

  return (
    <section className="card p-5 sm:p-6 mb-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="segmented">
          <button onClick={() => setTab("import")} data-active={tab === "import"}>Import from Chase</button>
          <button onClick={() => setTab("rules")} data-active={tab === "rules"}>Rules{rules.length ? ` · ${rules.length}` : ""}</button>
        </div>
        <button onClick={onClose} className="icon-btn h-8 w-8" aria-label="Close">
          <Icon name="x" className="w-4 h-4" />
        </button>
      </div>

      {tab === "import" && (
        <>
          {!rows && (
            <>
              <p className="text-sm text-muted mb-3">
                On chase.com, open a card or checking account → <span className="text-fg">Download account activity</span> → CSV.
                Each purchase becomes one entry, categorized from your rules, how you categorized the same place before, and common merchants.
                Card payments, transfers and money coming in are left out. The file never leaves your browser.
              </p>
              <label className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-8 text-sm text-muted cursor-pointer hover:bg-surface-2 transition-colors">
                <Icon name="upload" className="w-5 h-5" />
                <span>Choose a Chase CSV file</span>
                <input type="file" accept=".csv,text/csv" className="sr-only"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f); e.target.value = ""; }} />
              </label>
              {error && <p className="mt-3 text-sm text-neg">{error}</p>}
              {done && <p className="mt-3 text-sm text-pos flex items-center gap-1.5"><Icon name="check" className="w-4 h-4" />{done}</p>}
            </>
          )}

          {rows && (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-3 text-sm">
                <span className="font-medium">{fileName}</span>
                <span className="text-muted">{included.length} to import · {mask(usdCents(included.reduce((s, r) => s + r.amount, 0)))}</span>
                {needsReview > 0 && <span className="chip-neg">{needsReview} need a category</span>}
                {(dupes > 0 || skipped > 0) && (
                  <button onClick={() => setShowSkipped(!showSkipped)} className="text-xs text-muted hover:text-fg">
                    {[dupes && `${dupes} already imported`, skipped && `${skipped} left out`].filter(Boolean).join(" · ")}
                    {" · "}{showSkipped ? "hide" : "show"}
                  </button>
                )}
              </div>

              <ul className="rounded-xl border border-line divide-y divide-line max-h-[60vh] overflow-y-auto">
                {visible.map(([r, i]) => (
                  <li key={r.importId} className={`px-3 py-2.5 ${r.include ? "" : "opacity-55"}`}>
                    <div className="grid grid-cols-[auto_1fr_auto] sm:grid-cols-[auto_5.5rem_1.4fr_1fr_1fr_6.5rem] items-center gap-x-2 gap-y-1.5">
                      <input type="checkbox" checked={r.include} aria-label={`Import ${r.name}`}
                        onChange={(e) => update(i, { include: e.target.checked })} className="h-4 w-4 accent-[var(--accent)]" />
                      <span className="hidden sm:block text-xs text-subtle tabular-nums">{shortDate(r.date).replace(/, \d{4}$/, "")}</span>
                      <div className="min-w-0">
                        <input type="text" value={r.name} aria-label="Description" title={r.description}
                          onChange={(e) => update(i, { name: e.target.value })} className="input py-1! text-sm" />
                        <p className="mt-0.5 text-[11px] text-subtle truncate">
                          <span className="sm:hidden">{shortDate(r.date)} · </span>
                          {r.duplicate ? "Already imported" : SKIP_REASON[r.kind] ?? (r.kind === "refund" ? "Refund" : r.kind === "fee" ? "Fee" : r.description)}
                        </p>
                      </div>
                      <span className={`sm:order-last text-sm tabular-nums font-mono text-right ${r.amount < 0 ? "text-pos" : ""}`}>
                        {mask(usdCents(r.amount))}
                      </span>
                      <select aria-label="Category" value={r.category}
                        onChange={(e) => { const c = e.target.value as ExpenseCategory; setCategory(i, c, SUBCATEGORIES[c][0]); }}
                        className="input py-1! text-sm col-start-2 sm:col-start-auto">
                        {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                      </select>
                      <div className="flex items-center gap-2 col-start-2 sm:col-start-auto min-w-0">
                        <select aria-label="Subcategory" value={r.subCategory}
                          onChange={(e) => setCategory(i, r.category, e.target.value)} className="input py-1! text-sm min-w-0">
                          {SUBCATEGORIES[r.category].map((s) => <option key={s}>{s}</option>)}
                        </select>
                      </div>
                    </div>
                    {r.include && (
                      <div className="mt-1 pl-6 sm:pl-[7.5rem]">
                        <span className={`${SOURCE_CHIP[r.source][1]} text-[10px]!`}>{SOURCE_CHIP[r.source][0]}</span>
                      </div>
                    )}
                  </li>
                ))}
                {visible.length === 0 && <li className="px-3 py-8 text-center text-sm text-subtle">Nothing new to import in this file.</li>}
              </ul>

              <div className="flex flex-wrap items-center gap-2 mt-4">
                <button onClick={commit} disabled={included.length === 0} className="btn-primary disabled:opacity-50">
                  <Icon name="check" className="w-4 h-4" />Import {included.length}
                </button>
                <button onClick={() => setRows(null)} className="btn-ghost">Cancel</button>
                <span className="text-xs text-subtle">Changing one row&apos;s category updates the others from the same place.</span>
              </div>
            </>
          )}
        </>
      )}

      {tab === "rules" && (
        <>
          <p className="text-sm text-muted mb-3">
            A rule wins over everything else: any expense whose description contains the text gets that category. The longest match wins,
            so &ldquo;Amazon Prime&rdquo; can beat &ldquo;Amazon&rdquo;. You usually don&apos;t need rules: FinView already learns from how you categorize.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-[1.4fr_1fr_1fr_auto] gap-2 mb-4"
            onKeyDown={(e) => e.key === "Enter" && addRule()}>
            <input type="text" placeholder="Text contains… e.g. costco" value={ruleForm.match}
              onChange={(e) => setRuleForm((f) => ({ ...f, match: e.target.value }))} className="input col-span-2 sm:col-span-1" aria-label="Match text" />
            <select value={ruleForm.category} aria-label="Category"
              onChange={(e) => { const c = e.target.value as ExpenseCategory; setRuleForm((f) => ({ ...f, category: c, subCategory: SUBCATEGORIES[c][0] })); }}
              className="input">
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select value={ruleForm.subCategory} aria-label="Subcategory"
              onChange={(e) => setRuleForm((f) => ({ ...f, subCategory: e.target.value }))} className="input">
              {SUBCATEGORIES[ruleForm.category].map((s) => <option key={s}>{s}</option>)}
            </select>
            <button onClick={addRule} className="btn-primary col-span-2 sm:col-span-1"><Icon name="plus" className="w-4 h-4" />Add rule</button>
          </div>
          {rules.length === 0 ? (
            <p className="text-sm text-subtle">No rules yet.</p>
          ) : (
            <ul className="rounded-xl border border-line divide-y divide-line">
              {[...rules].sort((a, b) => a.match.localeCompare(b.match)).map((r) => {
                const n = ruleMatches(r);
                return (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm">
                    <span className="font-mono">&ldquo;{r.match}&rdquo;</span>
                    <Icon name="chevronRight" className="w-3.5 h-3.5 text-subtle" />
                    <span>{r.category}{r.subCategory ? ` · ${r.subCategory}` : ""}</span>
                    <span className="ml-auto flex items-center gap-1">
                      {n > 0 && (
                        <button onClick={() => onApplyRule(r)} className="btn-ghost btn-sm">
                          Apply to {n} existing entr{n === 1 ? "y" : "ies"}
                        </button>
                      )}
                      <button onClick={() => onRulesChange(rules.filter((x) => x.id !== r.id))} aria-label="Delete rule" className="icon-btn h-8 w-8 hover:text-neg">
                        <Icon name="x" className="w-4 h-4" />
                      </button>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
