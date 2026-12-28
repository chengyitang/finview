const BASE = "https://query1.finance.yahoo.com/v8/finance/chart";

async function fetchChart(ticker: string, range: string, interval = "1d") {
  const url = `${BASE}/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    next: { revalidate: 60 },
  });
  const data = await res.json();
  const result = data?.chart?.result?.[0];
  if (!result) throw new Error("No data from Yahoo Finance");
  return result;
}

export async function yahooQuote(ticker: string) {
  const result = await fetchChart(ticker, "1d");
  const meta = result.meta;
  const price: number = meta.regularMarketPrice;
  const prevClose: number = meta.chartPreviousClose ?? meta.previousClose ?? price;
  const change = price - prevClose;
  const changePercent = prevClose !== 0 ? (change / prevClose) * 100 : 0;
  const lastUpdated = new Date(meta.regularMarketTime * 1000).toISOString().split("T")[0];
  return { price, change, changePercent, lastUpdated };
}

export async function yahooHistory(ticker: string, range = "6mo", interval = "1d"): Promise<{ date: string; close: number }[]> {
  const result = await fetchChart(ticker, range, interval);
  const timestamps: number[] = result.timestamp;
  const closes: number[] = result.indicators.quote[0].close;
  return timestamps
    .map((ts, i) => ({
      date: new Date(ts * 1000).toISOString().split("T")[0],
      close: closes[i],
    }))
    .filter((p) => p.close != null);
}

export async function yahooFxRate(): Promise<number> {
  try {
    const result = await fetchChart("USDTWD=X", "5d");
    const closes: number[] = result.indicators.quote[0].close;
    const valid = closes.filter((c) => c != null);
    return valid.length > 0 ? valid[valid.length - 1] : 30.0;
  } catch {
    return 30.0;
  }
}

export interface PriceSeries {
  dates: string[];
  close: number[]; // actual traded price on that date (split effects undone)
  adj: number[];   // split + dividend adjusted (total-return basis)
  splitAdj: number[]; // Yahoo default close: split-adjusted, not dividend-adjusted
}

// Daily series from `from` (YYYY-MM-DD) to today.
export async function yahooSeries(ticker: string, from: string): Promise<PriceSeries> {
  const p1 = Math.floor(new Date(`${from}T00:00:00Z`).getTime() / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  const url = `${BASE}/${encodeURIComponent(ticker)}?interval=1d&period1=${p1}&period2=${p2}&events=split%7Cdiv`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0" },
    next: { revalidate: 3600 },
  });
  const data = await res.json();
  const result = data?.chart?.result?.[0];
  if (!result?.timestamp) throw new Error("No data from Yahoo Finance");

  const ts: number[] = result.timestamp;
  const closes: (number | null)[] = result.indicators.quote[0].close;
  const adjs: (number | null)[] = result.indicators.adjclose?.[0]?.adjclose ?? closes;
  const splits = Object.values(
    (result.events?.splits ?? {}) as Record<string, { date: number; numerator: number; denominator: number }>
  ).sort((a, b) => a.date - b.date);

  const out: PriceSeries = { dates: [], close: [], adj: [], splitAdj: [] };
  for (let i = 0; i < ts.length; i++) {
    const c = closes[i];
    const a = adjs[i];
    if (c == null || a == null) continue;
    // Yahoo closes are split-adjusted; multiply back every split that happened after this bar.
    let factor = 1;
    for (const s of splits) if (s.date > ts[i] && s.denominator) factor *= s.numerator / s.denominator;
    out.dates.push(new Date(ts[i] * 1000).toISOString().split("T")[0]);
    out.close.push(c * factor);
    out.adj.push(a);
    out.splitAdj.push(c);
  }
  return out;
}
