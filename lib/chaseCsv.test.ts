import { describe, expect, it } from "vitest";
import { parseChaseCsv, parseCsv } from "@/lib/chaseCsv";

// Made-up rows in the shape of Chase's exports.
const CARD = `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
12/20/2026,12/21/2026,COSTCO WHSE #0123,Groceries,Sale,-152.37,
12/19/2026,12/20/2026,"STARBUCKS, STORE 1234",Food & Drink,Sale,-6.45,
12/19/2026,12/20/2026,"STARBUCKS, STORE 1234",Food & Drink,Sale,-6.45,
12/15/2026,12/15/2026,Payment Thank You-Mobile,,Payment,1500.00,
12/10/2026,12/11/2026,AMAZON MKTPL*AB12C3,Shopping,Return,24.99,
12/01/2026,12/01/2026,ANNUAL MEMBERSHIP FEE,Fees & Adjustments,Fee,-95.00,
`;

const CHECKING = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
DEBIT,12/22/2026,"PUGET SOUND ENERGY BILLPAY",-88.10,ACH_DEBIT,5000.00,,
DEBIT,12/20/2026,"Payment to Chase card ending in 1234",-1500.00,LOAN_PMT,5088.10,,
CREDIT,12/15/2026,"ACME CORP PAYROLL",4200.00,ACH_CREDIT,6588.10,,
DEBIT,12/12/2026,"ONLINE TRANSFER TO SAV ...5678",-500.00,ACCT_XFER,2388.10,,
CHECK,12/05/2026,"CHECK 1042",-1800.00,CHECK_PAID,2888.10,1042,
`;

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, CRLF and a BOM", () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
  });
});

describe("Chase credit card", () => {
  const { format, rows } = parseChaseCsv(CARD);

  it("detects the format and flips signs to spending", () => {
    expect(format).toBe("chase-card");
    const costco = rows.find((r) => r.description.startsWith("COSTCO"))!;
    expect(costco).toMatchObject({ date: "2026-12-20", amount: 152.37, bankCategory: "Groceries", kind: "purchase", include: true });
  });

  it("excludes card payments and keeps refunds as negative spending", () => {
    expect(rows.find((r) => r.kind === "payment")).toMatchObject({ include: false });
    expect(rows.find((r) => r.kind === "refund")).toMatchObject({ amount: -24.99, include: true });
    expect(rows.find((r) => r.kind === "fee")).toMatchObject({ amount: 95, include: true });
  });

  it("gives identical transactions distinct, stable ids", () => {
    const sb = rows.filter((r) => r.description.startsWith("STARBUCKS"));
    expect(sb).toHaveLength(2);
    expect(sb[0].importId).not.toBe(sb[1].importId);
    expect(parseChaseCsv(CARD).rows.map((r) => r.importId)).toEqual(rows.map((r) => r.importId));
  });

  it("sorts newest first", () => {
    expect(rows[0].date).toBe("2026-12-20");
    expect(rows.at(-1)!.date).toBe("2026-12-01");
  });
});

describe("Chase checking", () => {
  const { format, rows } = parseChaseCsv(CHECKING);
  const by = (s: string) => rows.find((r) => r.description.includes(s))!;

  it("detects the format", () => expect(format).toBe("chase-checking"));

  it("keeps bills and checks, skips card payments, transfers and income", () => {
    expect(by("PUGET")).toMatchObject({ amount: 88.1, kind: "purchase", include: true });
    expect(by("CHECK 1042")).toMatchObject({ amount: 1800, include: true });
    expect(by("Payment to Chase")).toMatchObject({ kind: "payment", include: false });
    expect(by("TRANSFER")).toMatchObject({ kind: "transfer", include: false });
    expect(by("PAYROLL")).toMatchObject({ kind: "income", include: false });
  });
});

describe("errors", () => {
  it("rejects files that aren't Chase exports", () => {
    expect(() => parseChaseCsv("Date,Amount\n1/1/2026,5\n")).toThrow(/Chase/);
    expect(() => parseChaseCsv("")).toThrow(/empty/);
  });
});
