"use client";

import { useState } from "react";
import Icon from "@/components/ui/Icon";

export const HOW_IT_WORKS = [
  {
    title: "Stock Portfolio",
    items: [
      { label: "Cost basis", detail: "Weighted Average (WAVG) — every new buy blends purchase price + fees into the running average. Subsequent buys raise or lower the avg proportionally." },
      { label: "Sells", detail: "Reduce the remaining cost basis proportionally (WAVG cost × shares sold). When all shares are sold the position fully closes and the cost resets to zero, so a future rebuy starts a brand-new cost cycle." },
      { label: "Dividends", detail: "Tracked separately and improve the adjusted avg cost, but do not change the raw cost basis or the Capital Gain figure." },
      { label: "Taiwan stocks", detail: "Pure-numeric tickers automatically get a .TW suffix. Prices are fetched in TWD and divided by the live USD/TWD rate so every position can be viewed in either currency." },
      { label: "Amazon RSUs", detail: "Uses a 30-day trailing average price — not the live spot — anchored to the last Friday before the 15th of the prior month (OKX-style reference date)." },
    ],
  },
  {
    title: "Crypto",
    items: [
      { label: "Total value", detail: "Your full OKX balance (trading + funding accounts) at live OKX prices. Stablecoins count at $1." },
      { label: "All-time P&L", detail: "Once account history is loaded: value now minus the money you deposited into OKX (deposits − withdrawals, from OKX's funding-account history since 2021). Rewards and staking yield count as gains." },
      { label: "Without history", detail: "Before account history is loaded, P&L only covers coin amounts bought through imported spot trades, at their weighted-average cost. Anything else is shown as untracked." },
      { label: "Data source", detail: "OKX API (us.okx.com) with a read-only key: live balances, funding-account bills, and spot fills (OKX keeps only the last 3 months of fills)." },
    ],
  },
  {
    title: "Performance vs VOO",
    items: [
      { label: "Scope", detail: "Brokerage, 401(k), HSA (invested part), IRA, crypto and vested RSUs combined into one USD cash-flow series. Each account can be toggled." },
      { label: "XIRR", detail: "Money-weighted annual return: counts when and how much you added. Compared against a shadow portfolio that puts the exact same cash flows into VOO or 0050 (dividends reinvested) on the same dates." },
      { label: "TWR", detail: "Time-weighted return, chained monthly (Modified Dietz), compared with VOO's total return. Not affected by contribution timing." },
      { label: "Estimates", detail: "Retirement balances between entries and crypto values between deposits are interpolated; the page lists every estimate under Data notes." },
    ],
  },
  {
    title: "Net Worth",
    items: [
      { label: "Formula", detail: "Net Worth = Total Assets − Total Liabilities." },
      { label: "Auto-imported values", detail: "Stock portfolio market value, crypto OKX balance, and vested RSU value are read automatically from those modules — no double entry." },
      { label: "Manual entries", detail: "Bank accounts, real estate, vehicles, loans, credit cards, etc. Each entry stores the amount in USD or TWD (converted at the live rate)." },
      { label: "Trend chart", detail: "Deduplicates to one snapshot per month (the latest entry for that month) so multiple updates in the same month don't create duplicate data points." },
    ],
  },
  {
    title: "RSU",
    items: [
      { label: "Vesting schedule", detail: "Computed from grant date + each company's tranche schedule (percentage at each monthsFromGrant milestone). Built-in schedules for AMZN, GOOGL, META, NVDA, NFLX, MSFT, AAPL." },
      { label: "Valuation", detail: "Vested shares × current spot price. Unvested shares × spot price (or trailing avg for Amazon). Total RSU value flows into Net Worth automatically." },
      { label: "Amazon reference date", detail: "The last Friday that falls before the 15th of the prior calendar month. Amazon uses this date's 30-day trailing average price for RSU valuations instead of the live quote." },
      { label: "Custom companies", detail: "Add any private or public company with a custom vesting tranche schedule. Private companies use a manually entered share price." },
    ],
  },
  {
    title: "Expenses",
    items: [
      { label: "Tracking", detail: "Every expense entry has a year, month, category, and optional sub-category. The monthly chart aggregates entries by month." },
      { label: "Export report", detail: "Export any month range as Markdown (summaries, category/subcategory breakdowns, monthly trend, full ledger — ready to paste into an AI) or raw CSV. Download or copy to clipboard." },
    ],
  },
  {
    title: "Retirement Accounts",
    items: [
      { label: "Entries", detail: "Each record stores contributions, employer match (401k only), end-of-period balance and, for HSA, the invested part. Entries can be monthly or annual." },
      { label: "Contribution limit", detail: "IRS employee limits for the current year, without age-50 catch-up (2026: 401(k) $24,500 · HSA $4,400 self / $8,750 family · IRA $7,500). The progress bar compares your contributions this year with the limit, and 'per month to max out' spreads what's left over the remaining months. A reminder only — not enforced." },
      { label: "Market growth", detail: "Latest balance − first entry's balance − every contribution and match added after the first entry. The chart's dashed line is the money put in (opening balance + contributions + match); the gap above it is growth." },
      { label: "Overview", detail: "Stacks the three accounts' balances. A month without an entry carries that account's last balance forward." },
    ],
  },
  {
    title: "Data & Privacy",
    items: [
      { label: "Storage", detail: "All data lives in your browser's localStorage under fv_* keys. Nothing is sent to any server by default." },
      { label: "Google Drive sync", detail: "Optional. When signed in, data is backed up to a private file in your own Google Drive. Only you can access it. Sync triggers automatically on every save." },
      { label: "OKX credentials", detail: "API key, secret, and passphrase are stored in localStorage only and are intentionally excluded from the Drive backup. Use a read-only OKX API key with no trade or withdraw permissions." },
      { label: "Currency", detail: "A live USD/TWD rate is fetched from Yahoo Finance on pages that need it (portfolio, net worth). A fallback rate of 30.0 is used if the request fails." },
    ],
  },
];

function AccordionSection({ title, items }: { title: string; items: { label: string; detail: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="card overflow-hidden">
      <button onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between px-4 sm:px-5 py-3.5 hover:bg-surface-2 transition-colors text-left">
        <span className="font-semibold text-sm text-fg">{title}</span>
        <Icon name="chevronDown" className={`w-4 h-4 text-subtle transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-line space-y-3">
          {items.map((item) => (
            <div key={item.label} className="flex flex-col gap-0.5 sm:flex-row sm:gap-4">
              <span className="text-xs font-semibold text-fg sm:w-40 shrink-0 sm:pt-0.5">{item.label}</span>
              <span className="text-xs text-muted leading-relaxed">{item.detail}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}


export default function HowItWorks() {
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-10">
      <button onClick={() => setOpen(!open)} className="btn-ghost -ml-3">
        <Icon name="info" className="w-4 h-4" />
        How calculations work
        <Icon name="chevronDown" className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="mt-3 space-y-2">
          <p className="text-xs text-subtle mb-3">Reference for every formula and data source used across FinView.</p>
          {HOW_IT_WORKS.map((section) => (
            <AccordionSection key={section.title} title={section.title} items={section.items} />
          ))}
        </div>
      )}
    </section>
  );
}
