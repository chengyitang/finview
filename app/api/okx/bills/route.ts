import { NextRequest, NextResponse } from "next/server";
import { OKX_BASE, okxHeaders, credsFromReq } from "@/lib/okx";
import type { OkxBill } from "@/lib/okxBills";

interface RawBill { billId: string; ccy: string; balChg: string; bal: string; type: string; ts: string }

// Funding-account bills, all time (since 2021-02-01). Newest first from OKX; paged by billId.
// Rate limit is 1 request/second, so a long history takes a while.
export async function GET(req: NextRequest) {
  const { key, secret, passphrase } = credsFromReq(req);
  if (!key || !secret || !passphrase)
    return NextResponse.json({ error: "Missing OKX credentials" }, { status: 400 });

  const bills: OkxBill[] = [];
  let after = "";
  try {
    for (let page = 0; page < 250; page++) {
      const qs = `limit=100&pagingType=2${after ? `&after=${after}` : ""}`;
      const path = `/api/v5/asset/bills-history?${qs}`;
      const res = await fetch(OKX_BASE + path, { headers: okxHeaders("GET", path, key, secret, passphrase) });
      const data = await res.json();
      if (data.code !== "0") throw new Error(`bills-history: ${data.msg || data.code}`);
      const rows: RawBill[] = data.data ?? [];
      for (const r of rows) {
        bills.push({
          billId: r.billId, ccy: r.ccy, type: r.type,
          balChg: parseFloat(r.balChg), bal: parseFloat(r.bal), ts: parseInt(r.ts),
        });
      }
      if (rows.length < 100) break;
      after = rows[rows.length - 1].billId;
      await new Promise((r) => setTimeout(r, 1100));
    }
    bills.sort((a, b) => a.ts - b.ts);
    return NextResponse.json({ bills, total: bills.length });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Request failed", partial: bills.length },
      { status: 502 }
    );
  }
}
