# FinView

A personal finance dashboard that runs in your browser. Your data stays in `localStorage` on your device; if you sign in with Google, it's also backed up to a private app folder in your own Google Drive. There's no FinView database.

**Live demo**: https://finview-zeta.vercel.app

![Home: net worth, accounts and cash flow at a glance](docs/screenshots/home.jpg)

<sub>Screenshots use made-up demo data.</sub>

## Features

- **Home**: net worth, accounts, this year's cash flow and allocation at a glance
- **Net worth**: stocks, retirement and crypto pulled in automatically, plus bank accounts (USD or TWD), vehicles and debts, with daily history
- **Performance**: all your investment accounts compared with putting the same money into VOO or Taiwan's 0050 on the same dates (XIRR and time-weighted return)
- **Stock portfolio**: US and Taiwan stocks with live prices; pure-numeric tickers (e.g. `2330`) are treated as Taiwan stocks (`.TW`)
- **RSUs**: vested and unvested value across grants, with built-in vesting schedules for Amazon, Google, Meta, NVIDIA, Netflix, Microsoft and Apple
- **Crypto**: OKX balances, deposits and withdrawals through a read-only API key
- **Expenses**: spending by month and category, savings rate, Chase CSV import with automatic categorization, and Markdown/CSV export
- **Income, tax and retirement**: income by month, tax owed vs. withheld, and 401(k)/HSA/IRA contributions against the yearly limits

Every page works on a phone, and amounts can be hidden with one tap.

<table>
  <tr>
    <td><img src="docs/screenshots/performance.jpg" alt="Performance compared with VOO" /></td>
    <td><img src="docs/screenshots/net-worth.jpg" alt="Net worth" /></td>
  </tr>
  <tr>
    <td align="center"><b>Performance</b> vs VOO or 0050</td>
    <td align="center"><b>Net worth</b> over time</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/portfolio.jpg" alt="US and Taiwan stock portfolio" /></td>
    <td><img src="docs/screenshots/expenses.jpg" alt="Expenses by month and category" /></td>
  </tr>
  <tr>
    <td align="center"><b>Portfolio</b>: US and Taiwan stocks</td>
    <td align="center"><b>Expenses</b> and savings rate</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/rsu.jpg" alt="RSU vesting" /></td>
    <td></td>
  </tr>
  <tr>
    <td align="center"><b>RSUs</b>: vesting across grants</td>
    <td></td>
  </tr>
</table>

## Getting Started

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # unit tests for the calculations
```

## Environment Variables

Everything works without configuration: stock prices come from Yahoo Finance and no key is needed.

| Variable | Purpose |
|---|---|
| `ALPHA_VANTAGE_API_KEY` | Optional. US stock quotes from [Alpha Vantage](https://www.alphavantage.co/support/#api-key) instead of Yahoo Finance |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `AUTH_SECRET` | Optional. Google sign-in for the Drive backup |

Put them in `.env.local`, or on Vercel under **Project → Settings → Environment Variables** (or `vercel env add`).

## Stack

- Next.js 16 (App Router) · React 19 · TypeScript
- Tailwind CSS v4 · Recharts · Vitest
