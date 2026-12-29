import { Transaction, ActivePosition, ClosedPosition } from "@/types";

export function normalizeTicker(ticker: string): string {
  const t = ticker.trim().toUpperCase();
  return /^\d+$/.test(t) ? `${t}.TW` : t;
}

export function detectCurrency(symbol: string): "USD" | "TWD" {
  return symbol.endsWith(".TW") || symbol.endsWith(".TWO") ? "TWD" : "USD";
}

export function computeCashFlow(tx: Transaction): number {
  if (tx.cashFlow !== undefined && tx.cashFlow !== 0) return tx.cashFlow;
  const { shares, price, fee, type } = tx;
  if (type === "Buy") return -(shares * price + fee);
  if (type === "Sell") return shares * price - fee;
  if (type === "Dividend") return price; // price field holds dividend amount
  return 0;
}

export function aggregatePortfolio(
  transactions: Transaction[],
  prices: Record<string, number>,
  fxRate: number,
  displayCurrency: "USD" | "TWD"
): { active: ActivePosition[]; closed: ClosedPosition[] } {
  const grouped: Record<string, Transaction[]> = {};
  for (const tx of transactions) {
    const sym = normalizeTicker(tx.ticker);
    if (!grouped[sym]) grouped[sym] = [];
    grouped[sym].push({ ...tx, ticker: sym });
  }

  const active: ActivePosition[] = [];
  const closed: ClosedPosition[] = [];

  for (const [symbol, txs] of Object.entries(grouped)) {
    const nativeCurrency = detectCurrency(symbol);
    const conversionRate =
      nativeCurrency === "USD" && displayCurrency === "TWD"
        ? fxRate
        : nativeCurrency === "TWD" && displayCurrency === "USD"
        ? 1 / fxRate
        : 1;

    const stockName = txs[txs.length - 1].stockName || symbol;

    let totalBuyShares = 0;
    let totalBuyCostNative = 0;
    let totalSellProceedsNative = 0;
    let dividendsNative = 0;
    let sumCashFlowsNative = 0;

    // Running WAVG to correctly reset cost basis when position fully closes
    let runningShares = 0;
    let runningCostNative = 0;

    const sortedTxs = [...txs].sort((a, b) => a.date.localeCompare(b.date));

    for (const tx of sortedTxs) {
      const cf = computeCashFlow(tx);
      sumCashFlowsNative += cf;

      if (tx.type === "Buy") {
        totalBuyShares += tx.shares;
        totalBuyCostNative += Math.abs(cf);
        runningShares += tx.shares;
        runningCostNative += Math.abs(cf);
      } else if (tx.type === "Sell") {
        totalSellProceedsNative += cf;
        if (runningShares > 0) {
          const runningAvg = runningCostNative / runningShares;
          runningCostNative -= tx.shares * runningAvg;
          runningShares -= tx.shares;
          if (runningShares < 0.0001) {
            runningShares = 0;
            runningCostNative = 0;
          }
        }
      } else if (tx.type === "Dividend") {
        dividendsNative += cf;
      } else if (tx.type === "Split") {
        totalBuyShares += tx.shares;
        runningShares += tx.shares;
      }
    }

    const currentShares = runningShares;

    if (currentShares > 0.0001) {
      const avgCostNative = runningShares > 0 ? runningCostNative / runningShares : 0;
      const currPriceNative = prices[symbol] ?? 0;
      const marketValueNative = currentShares * currPriceNative;
      const capitalGainNative = (currPriceNative - avgCostNative) * currentShares;
      const realizedPLNative = (sumCashFlowsNative - dividendsNative) + runningCostNative;
      const totalReturnNative = marketValueNative + sumCashFlowsNative;
      const netInvestedNative = totalBuyCostNative - totalSellProceedsNative - dividendsNative;
      const adjAvgCostNative = netInvestedNative / currentShares;
      const totalPct = avgCostNative > 0 ? ((currPriceNative - avgCostNative) / avgCostNative) * 100 : 0;

      active.push({
        symbol,
        stockName,
        currency: nativeCurrency,
        shares: currentShares,
        avgCost: avgCostNative * conversionRate,
        currentPrice: currPriceNative * conversionRate,
        marketValue: marketValueNative * conversionRate,
        totalDividends: dividendsNative * conversionRate,
        capitalGain: capitalGainNative * conversionRate,
        realizedPL: realizedPLNative * conversionRate,
        totalReturn: totalReturnNative * conversionRate,
        adjustedAvgCost: adjAvgCostNative * conversionRate,
        totalPct,
      });
    } else if (totalBuyShares > 0 || dividendsNative > 0) {
      const totalReturnNative = sumCashFlowsNative;
      const realizedPLNative = totalReturnNative - dividendsNative;
      const totalPct = totalBuyCostNative > 0 ? (realizedPLNative / totalBuyCostNative) * 100 : 0;

      closed.push({
        symbol,
        stockName,
        currency: nativeCurrency,
        realizedPL: (totalReturnNative - dividendsNative) * conversionRate,
        totalReturn: totalReturnNative * conversionRate,
        totalDividends: dividendsNative * conversionRate,
        totalInvested: totalBuyCostNative * conversionRate,
        totalPct,
      });
    }
  }

  return { active, closed };
}
