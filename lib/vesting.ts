import { Company, Grant, VestingEvent } from "@/types";

// Grant dates are calendar dates ("YYYY-MM-DD"). Do the month arithmetic in UTC so the day
// never shifts with the viewer's timezone or daylight saving.
function addMonthsISO(isoDate: string, months: number): string {
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/** Today's calendar date in the viewer's timezone. */
function localTodayISO(): string {
  const t = new Date();
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
}

export function getVestingEvents(grant: Grant, company: Company): VestingEvent[] {
  const today = localTodayISO();
  return company.tranches.map((tranche) => {
    const vestDate = addMonthsISO(grant.grantDate, tranche.monthsFromGrant);
    return {
      vestDate,
      shares: Math.round((tranche.percentage / 100) * grant.totalShares),
      percentage: tranche.percentage,
      vested: vestDate <= today, // vested on the vest day itself
    };
  });
}

export function splitVestedUnvested(events: VestingEvent[]) {
  const vested = events.filter((e) => e.vested);
  const unvested = events.filter((e) => !e.vested);
  return { vested, unvested };
}

export function calcTotalValue(
  events: VestingEvent[],
  currentPrice: number
): {
  vestedShares: number;
  unvestedShares: number;
  vestedValue: number;
  unvestedValue: number;
  totalValue: number;
} {
  const { vested, unvested } = splitVestedUnvested(events);
  const vestedShares = vested.reduce((sum, e) => sum + e.shares, 0);
  const unvestedShares = unvested.reduce((sum, e) => sum + e.shares, 0);
  return {
    vestedShares,
    unvestedShares,
    vestedValue: vestedShares * currentPrice,
    unvestedValue: unvestedShares * currentPrice,
    totalValue: (vestedShares + unvestedShares) * currentPrice,
  };
}
