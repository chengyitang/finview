import { NextRequest, NextResponse } from "next/server";
import { yahooSeries } from "@/lib/yahooFinance";

// GET /api/stock/series?ticker=X&from=YYYY-MM-DD — daily closes (raw, split-adjusted, total-return adjusted)
export async function GET(req: NextRequest) {
  const ticker = req.nextUrl.searchParams.get("ticker");
  const from = req.nextUrl.searchParams.get("from");
  if (!ticker || !from || !/^\d{4}-\d{2}-\d{2}$/.test(from)) {
    return NextResponse.json({ error: "ticker and from=YYYY-MM-DD are required" }, { status: 400 });
  }
  try {
    return NextResponse.json(await yahooSeries(ticker, from));
  } catch (e) {
    return NextResponse.json({ error: `Failed to fetch series: ${e}` }, { status: 502 });
  }
}
