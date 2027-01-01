# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev      # start dev server at localhost:3000
npm run build    # production build
npm run lint     # ESLint
npm test         # Vitest unit tests (lib/**/*.test.ts)
```

Unit tests cover the pure calculation modules in `lib/` (performance/XIRR/TWR, portfolio cost basis, vesting, net worth, formatting, expense export). They run in `America/Los_Angeles` by default to catch timezone bugs; override with `TZ=… npm test`. Add a test when changing any calculation in `lib/`.

## Stack

- **Next.js 16.2.4** — App Router, React 19, TypeScript
- **Tailwind CSS v4** (PostCSS plugin, no config file)
- **Recharts** for charts
- **React Compiler** enabled (`reactCompiler: true` in `next.config.ts`) — do not add manual `useMemo`/`useCallback`

## Architecture

All user data lives in the browser's `localStorage` — there is no database. `lib/storage.ts` provides typed load/save helpers for every domain (keys prefixed `fv_`). Signed-in users (Google, via NextAuth in `auth.ts`) get a backup of all `fv_` data in their own Google Drive app-data folder (`components/layout/DriveSync.tsx` → `/api/drive/data` → `lib/drive.ts`).

### Conventions

- **Loading saved data:** read localStorage inside `useEffect(() => queueMicrotask(() => { ... }), [])`, never during render (it isn't available when prerendering) and never with a synchronous `setState` in the effect body (lint error).
- **Derived values over synced state:** compute values like today's net-worth snapshot during render; effects only persist them (`save…`), they don't `setState` them back.
- **Formatting:** use `lib/format.ts` (`usd`, `usdCents`, `usdAbs`, `axisMoney`, `shortDate`, `MONTHS`, …) — don't define per-page formatters.
- **Design system:** CSS tokens and component classes live in `app/globals.css` (`card`, `btn-primary`, `chip-pos`, `segmented`, `input`, …; colours `--accent`, `--pos`, `--neg`, `--series-1..4`). Charts use the token colours, not hex. Icons come from `components/ui/Icon.tsx`.
- **Values masking:** `useLayout().hideValues` hides money amounts; pages wrap amounts in a local `m()` helper.
- **Editing lists:** entries are edited inline in their row (Enter saves, Esc cancels); the add form at the top only adds.
- **Tailwind v4:** the important modifier goes at the end (`w-auto!`). Keep inputs at `text-base` on mobile so iOS doesn't zoom on focus.

### Route structure

| Route | Purpose |
|---|---|
| `/` | Home: net worth, cash flow for the year, allocation, shortcuts |
| `/net-worth` | Assets (auto-pulled + manual), debts, vehicles, daily net-worth history |
| `/income` | Income entries by month and category |
| `/expenses` | Expenses by month/category, savings rate, Markdown/CSV export |
| `/tax` | Federal/state tax owed vs. withheld by year |
| `/retirement`, `/retirement/[account]` | One view with tabs for all accounts, `401k`, `hsa`, `ira` (`components/retirement/RetirementView.tsx`) |
| `/investment` | Investment overview links |
| `/investment/portfolio` | US + Taiwan stock portfolio with live prices |
| `/investment/crypto` | OKX account (balances, deposits/withdrawals via API keys stored in localStorage) |
| `/investment/rsu` | RSU vesting tracker across grants |
| `/investment/performance` | All accounts vs. VOO or 0050 with the same cash flows (XIRR, TWR) |

### API routes (server-side)

| Route | Description |
|---|---|
| `GET /api/stock?ticker=X` | Quote — Alpha Vantage if `ALPHA_VANTAGE_API_KEY` set, else Yahoo Finance |
| `GET /api/stock/history?ticker=X` | Historical closes from Yahoo Finance |
| `GET /api/stock/series?ticker=X&from=YYYY-MM-DD` | Daily closes (raw, split-adjusted, total-return adjusted) for performance |
| `GET /api/stock/avg?ticker=X` | 30-day trailing average price |
| `GET /api/fx` | USD/TWD rate via `USDTWD=X` on Yahoo Finance |
| `GET /api/crypto?symbols=` | CoinGecko price fallback |
| `GET /api/okx/prices?symbols=` | Public OKX spot prices |
| `GET /api/okx/balances`, `/bills`, `/trades` | Private OKX data; credentials sent per request in `x-okx-*` headers |
| `GET/PUT /api/drive/data` | Google Drive backup of localStorage data |
| `/api/auth/[...nextauth]` | NextAuth (Google) |

### Key `lib/` modules

- **`storage.ts`** — localStorage load/save for every domain, plus Drive sync hooks
- **`format.ts`** — shared money/date/axis formatting and month names
- **`yahooFinance.ts`** — Yahoo Finance chart API (quotes, history, daily series); fallback FX rate of 30.0
- **`portfolio.ts`** — Aggregates transactions into `ActivePosition`/`ClosedPosition`; USD↔TWD via `fxRate`; pure-numeric tickers get a `.TW` suffix (Taiwan stocks)
- **`performance.ts`** — Per-account value/flow series, XIRR, Modified Dietz TWR, benchmark shadow portfolio; `BENCHMARKS` (VOO, 0050 converted to USD)
- **`okx.ts` / `okxBills.ts`** — OKX request signing; funding-bill helpers and the shared `STABLECOINS` set
- **`netWorth.ts`** — Net worth totals and allocation (used by Home and Net Worth)
- **`expenseReport.ts`** — Expense export (Markdown/CSV) for a month range
- **`expenseCategories.ts`** — Expense categories and subcategories
- **`categorize.ts`** — Expense auto-categorization: user rules (`fv_expense_rules`) → learned from past entries → built-in merchant keywords → bank category
- **`chaseCsv.ts`** — Parses Chase card/checking CSV exports into import rows (skips card payments, transfers, income; `importId` dedupes re-imports)
- **`vesting.ts`** — RSU vesting events from grant date + tranche schedule
- **`companies.ts`** — Built-in vesting schedules (AMZN, GOOGL, META, NVDA, NFLX, MSFT, AAPL); Amazon uses `priceMethod: "30day-trailing-avg"`
- **`referenceDate.ts`** — Amazon reference date (prior month's last Friday before the 15th)
- **`retirementLimits.ts`** — Annual 401(k)/HSA/IRA contribution limits
- **`drive.ts`** — Google Drive app-data read/write

### Type definitions

Shared types are in `types/index.ts` (`Grant`, `Company`, `Transaction`, `ActivePosition`, `IncomeEntry`, `ExpenseEntry`, `TaxEntry`, `RetirementAccount`, `NetWorthItem`, `VehicleEntry`, …).

## Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `ALPHA_VANTAGE_API_KEY` | Optional | US stock quotes (falls back to Yahoo if absent) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | For sign-in | Google OAuth for Drive backup |
| `AUTH_SECRET` | For sign-in | NextAuth session encryption |
