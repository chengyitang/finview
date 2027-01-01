// Parse Chase CSV exports (credit card and checking) into spending rows.

export type RowKind = "purchase" | "refund" | "fee" | "payment" | "transfer" | "income";

export interface ImportRow {
  date: string;          // YYYY-MM-DD (transaction date when available)
  description: string;   // statement text as exported
  amount: number;        // spending in USD: positive = money spent, negative = refund
  bankCategory?: string; // Chase's own category (credit cards only)
  kind: RowKind;
  include: boolean;      // default: purchases, refunds and fees in; payments, transfers, income out
  importId: string;      // stable id to recognise the same transaction on a re-import
}

export type ChaseFormat = "chase-card" | "chase-checking";

/** RFC 4180-style CSV: quoted fields, escaped quotes, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((f) => f.trim() !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.trim() !== "")) rows.push(row);
  return rows;
}

const isoDate = (mdy: string): string | null => {
  const m = mdy.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
};
const money = (s: string) => parseFloat(s.replace(/[$,\s]/g, ""));

// Paying the card from checking, or the card's "payment received" line: not spending.
const CARD_PAYMENT = /PAYMENT TO CHASE CARD|CHASE CREDIT CRD|CRCARDPMT|CREDIT CARD PAYMENT|AUTOPAY|AUTOMATIC PAYMENT|PAYMENT THANK YOU|EPAY/i;
const TRANSFER = /ONLINE TRANSFER|TRANSFER (TO|FROM)|ROBINHOOD|SCHWAB|FIDELITY|VANGUARD|WEALTHFRONT|BETTERMENT|COINBASE|BROKERAGE/i;

export function detectFormat(header: string[]): ChaseFormat | null {
  const h = header.map((x) => x.trim().toLowerCase());
  if (h.includes("transaction date") && h.includes("description") && h.includes("amount")) return "chase-card";
  if (h.includes("details") && h.includes("posting date") && h.includes("amount")) return "chase-checking";
  return null;
}

export function parseChaseCsv(text: string): { format: ChaseFormat; rows: ImportRow[] } {
  const table = parseCsv(text);
  if (table.length === 0) throw new Error("The file is empty.");
  const format = detectFormat(table[0]);
  if (!format) throw new Error("This doesn't look like a Chase CSV export (expected a credit card or checking account download).");
  const col = (name: string) => table[0].findIndex((x) => x.trim().toLowerCase() === name);

  const rows: Omit<ImportRow, "importId">[] = [];
  if (format === "chase-card") {
    const [iDate, iDesc, iCat, iType, iAmt] = ["transaction date", "description", "category", "type", "amount"].map(col);
    for (const r of table.slice(1)) {
      const date = isoDate(r[iDate] ?? "");
      const amt = money(r[iAmt] ?? "");
      if (!date || Number.isNaN(amt)) continue;
      const type = (r[iType] ?? "").trim().toLowerCase();
      const description = (r[iDesc] ?? "").trim();
      const spend = -amt; // card exports: purchases negative, payments/returns positive
      let kind: RowKind;
      if (type === "payment" || CARD_PAYMENT.test(description)) kind = "payment";
      else if (type === "fee") kind = "fee";
      else kind = spend >= 0 ? "purchase" : "refund";
      rows.push({ date, description, amount: spend, bankCategory: (r[iCat] ?? "").trim() || undefined, kind, include: kind !== "payment" });
    }
  } else {
    const [iDetails, iDate, iDesc, iAmt, iType] = ["details", "posting date", "description", "amount", "type"].map(col);
    for (const r of table.slice(1)) {
      const date = isoDate(r[iDate] ?? "");
      const amt = money(r[iAmt] ?? "");
      if (!date || Number.isNaN(amt)) continue;
      const details = (r[iDetails] ?? "").trim().toUpperCase();
      const type = (r[iType] ?? "").trim().toUpperCase();
      const description = (r[iDesc] ?? "").trim();
      let kind: RowKind;
      if (amt > 0 || details === "CREDIT" || details === "DSLIP") kind = "income";
      else if (CARD_PAYMENT.test(description) || type === "LOAN_PMT") kind = "payment";
      else if (type === "ACCT_XFER" || type === "ATM" || TRANSFER.test(description)) kind = "transfer";
      else if (type === "FEE_TRANSACTION") kind = "fee";
      else kind = "purchase";
      rows.push({ date, description, amount: -amt, kind, include: kind === "purchase" || kind === "fee" });
    }
  }

  // Same date + amount + text can legitimately repeat (two coffees); number the repeats.
  const seen = new Map<string, number>();
  const withIds = rows.map((r) => {
    const base = `${r.date}|${r.amount.toFixed(2)}|${r.description.toUpperCase().replace(/\s+/g, " ")}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return { ...r, importId: `chase:${base}|${n}` };
  });
  return { format, rows: withIds.sort((a, b) => b.date.localeCompare(a.date)) };
}
