// OKX funding-account bill (GET /api/v5/asset/bills-history — all time since 2021-02-01).
export interface OkxBill {
  billId: string;
  ccy: string;
  balChg: number; // change in funding-account balance
  bal: number;    // funding-account balance after this bill
  type: string;
  ts: number;     // ms
}

export const BILL_TYPE_LABELS: Record<string, string> = {
  "1": "Deposit",
  "2": "Withdrawal",
  "13": "Canceled withdrawal",
  "28": "Airdrop (claimed)",
  "47": "System reversal",
  "48": "Event reward",
  "49": "Event giveaway",
  "72": "Token received",
  "73": "Token given away",
  "74": "Token refunded",
  "75": "Simple Earn subscribe",
  "76": "Simple Earn redeem",
  "80": "Staking subscribe",
  "82": "Staking redeem",
  "83": "Staking yield",
  "89": "Deposit yield",
  "116": "[Fiat] Place order",
  "117": "[Fiat] Fulfill order",
  "118": "[Fiat] Cancel order",
  "130": "From trading account",
  "131": "To trading account",
  "150": "Affiliate commission",
  "151": "Referral reward",
  "200": "Buy",
  "221": "Withdrawal fee",
  "222": "Withdrawal fee refund",
  "229": "Airdrop",
  "272": "[Convert] Buy crypto/fiat",
  "273": "[Convert] Sell crypto/fiat",
};

export const billLabel = (type: string) => BILL_TYPE_LABELS[type] ?? `Type ${type}`;

// Bills that move money into or out of OKX. Everything else (buys, converts, transfers between
// trading and funding, earn/staking/rewards) happens inside the account and isn't a contribution.
export const EXTERNAL_BILL_TYPES = new Set(["1", "2", "13"]); // deposit, withdrawal, canceled withdrawal

/** Coins valued at $1. Single source of truth for every page. */
export const STABLECOINS = new Set(["USD", "USDT", "USDC", "USDG", "DAI", "FDUSD", "PYUSD", "TUSD", "BUSD"]);

export const externalBills = (bills: OkxBill[]) =>
  bills.filter((b) => EXTERNAL_BILL_TYPES.has(b.type) && b.balChg !== 0);

export interface CryptoSnapshot {
  valueUSD: number;
  updatedAt: string;
  holdings?: Record<string, number>; // coin → total amount (trading + funding)
}
