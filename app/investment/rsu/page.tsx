"use client";

import { useState, useEffect, useRef } from "react";
import { Company, Grant, VestingEvent } from "@/types";
import { loadGrants, saveGrants, loadCustomCompanies, saveCustomCompanies } from "@/lib/storage";
import { BUILTIN_COMPANIES } from "@/lib/companies";
import { getVestingEvents, calcTotalValue } from "@/lib/vesting";
import { getAmazonReferenceDate, formatDateISO } from "@/lib/referenceDate";
import { useLayout } from "@/components/layout/LayoutContext";
import KPICard from "@/components/ui/KPICard";
import Icon from "@/components/ui/Icon";
import { useToast, ToastContainer } from "@/components/ui/Toast";
import {
  ComposedChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ReferenceLine, ResponsiveContainer, Legend,
} from "recharts";

const VESTING_PRESETS: Record<string, { label: string; tranches: Company["tranches"] }> = {
  annual4: {
    label: "Annual 4-year (25/25/25/25)",
    tranches: [12, 24, 36, 48].map((m) => ({ monthsFromGrant: m, percentage: 25 })),
  },
  amazon: {
    label: "Amazon (5/15/20/20/20/20)",
    tranches: BUILTIN_COMPANIES.find((c) => c.id === "amazon")!.tranches,
  },
  google: {
    label: "Google quarterly (25 → quarterly)",
    tranches: BUILTIN_COMPANIES.find((c) => c.id === "google")!.tranches,
  },
  nvidia: {
    label: "NVIDIA quarterly",
    tranches: BUILTIN_COMPANIES.find((c) => c.id === "nvidia")!.tranches,
  },
};

const fmt2 = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const compact = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`);
const dateLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const daysUntil = (iso: string) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(`${iso}T00:00:00`).getTime() - today.getTime()) / 86_400_000);
};
const inDays = (d: number) => (d <= 0 ? "today" : d === 1 ? "tomorrow" : d < 60 ? `in ${d} days` : `in ${Math.round(d / 30.4)} months`);

type CompanyGroup = { company: Company; grants: Grant[]; price: number; summary: ReturnType<typeof calcTotalValue> };
type Upcoming = VestingEvent & { company: Company; grant: Grant; value: number };

function PriceHistoryChart({
  company,
  cGrants,
  history,
  loading,
  hideValues,
}: {
  company: Company;
  cGrants: Grant[];
  history: { date: string; close: number }[] | undefined;
  loading: boolean;
  hideValues: boolean;
}) {
  if (company.private) return null;
  if (loading && !history?.length) {
    return <div className="h-44 grid place-items-center text-xs text-subtle">Loading price history…</div>;
  }
  if (!history?.length) return null;

  const allEvents = cGrants.flatMap((g) => getVestingEvents(g, company));
  const grantMonths = [...new Set(cGrants.map((g) => g.grantDate.slice(0, 7)))];
  const vestedMonths = [...new Set(allEvents.filter((e) => e.vested).map((e) => e.vestDate.slice(0, 7)))];
  const upcomingMonths = [...new Set(allEvents.filter((e) => !e.vested).map((e) => e.vestDate.slice(0, 7)))];

  const chartMin = history[0].date;
  const chartMax = history[history.length - 1].date;
  const inRange = (ym: string) => ym >= chartMin.slice(0, 7) && ym <= chartMax.slice(0, 7);
  const refX = (ym: string) => history.find((p) => p.date.slice(0, 7) === ym)?.date ?? ym;

  return (
    <div>
      <div className="h-44 sm:h-52 -ml-2">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={history} margin={{ top: 8, right: 20, left: 0, bottom: 0 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis dataKey="date" tickLine={false} axisLine={false} minTickGap={24}
              tickFormatter={(d: string) => d.slice(0, 4)} interval={11} />
            <YAxis tickLine={false} axisLine={false} width={44}
              tickFormatter={(v: number) => (hideValues ? "" : `$${compact(v)}`)} />
            <Tooltip
              formatter={(v) => [hideValues ? "••••" : `$${fmt2(Number(v))}`, "Close"]}
              labelFormatter={(l) => String(l).slice(0, 7)}
            />
            {grantMonths.filter(inRange).map((ym) => (
              <ReferenceLine key={`g-${ym}`} x={refX(ym)} stroke="var(--series-2)" strokeDasharray="4 3" strokeWidth={1.5} />
            ))}
            {vestedMonths.filter(inRange).map((ym) => (
              <ReferenceLine key={`v-${ym}`} x={refX(ym)} stroke="var(--series-3)" strokeOpacity={0.55} strokeWidth={1.5} />
            ))}
            <Line type="monotone" dataKey="close" stroke="var(--series-1)" strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-2" style={{ borderColor: "var(--series-1)" }} />{company.ticker} monthly close
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-2 border-dashed" style={{ borderColor: "var(--series-2)" }} />Grant date
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t-2" style={{ borderColor: "var(--series-3)" }} />Vest date
        </span>
        {upcomingMonths.length > 0 && <span>· {upcomingMonths.length} vest{upcomingMonths.length === 1 ? "" : "s"} still ahead</span>}
      </div>
    </div>
  );
}

export default function RSUPage() {
  const { hideValues } = useLayout();
  const m = (s: string) => (hideValues ? "••••" : s);
  const { toasts, addToast, dismiss } = useToast();
  const [grants, setGrants] = useState<Grant[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [customCompanies, setCustomCompanies] = useState<Company[]>([]);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [priceHistory, setPriceHistory] = useState<Record<string, { date: string; close: number }[]>>({});
  const [historyLoading, setHistoryLoading] = useState<Record<string, boolean>>({});
  const fetchedHistory = useRef(new Set<string>());
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(BUILTIN_COMPANIES[0].id);
  const [showGrantForm, setShowGrantForm] = useState(false);
  const [showCompanyForm, setShowCompanyForm] = useState(false);
  const [expandedGrant, setExpandedGrant] = useState<string | null>(null);
  const [showAllUpcoming, setShowAllUpcoming] = useState(false);
  const [grantForm, setGrantForm] = useState({
    grantDate: new Date().toISOString().slice(0, 10),
    mode: "shares" as "shares" | "dollars",
    totalShares: "",
    dollarValue: "",
    label: "",
    onboardDate: new Date().toISOString().slice(0, 10),
  });
  const [companyForm, setCompanyForm] = useState({
    name: "",
    ticker: "",
    preset: "annual4",
    isPrivate: false,
  });

  const allCompanies = [...BUILTIN_COMPANIES, ...customCompanies];

  useEffect(() => {
    queueMicrotask(() => {
      setGrants(loadGrants());
      setCustomCompanies(loadCustomCompanies());
      setLoaded(true);
    });
  }, []);

  useEffect(() => {
    fetchPricesForVisible(grants, allCompanies);
    allCompanies
      .filter((c) => !c.private && grants.some((g) => g.companyId === c.id))
      .forEach((c) => fetchHistory(c.ticker));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [grants]);

  async function fetchPrice(ticker: string, force = false) {
    if (prices[ticker] && !force) return prices[ticker];
    setLoading((l) => ({ ...l, [ticker]: true }));
    try {
      const res = await fetch(`/api/stock?ticker=${encodeURIComponent(ticker)}`);
      const data = await res.json();
      if (data.price) {
        setPrices((p) => ({ ...p, [ticker]: data.price }));
        setLoading((l) => ({ ...l, [ticker]: false }));
        return data.price as number;
      } else {
        addToast(`Failed to fetch price for ${ticker}.`);
      }
    } catch {
      addToast(`Failed to fetch price for ${ticker}.`);
    }
    setLoading((l) => ({ ...l, [ticker]: false }));
    return 0;
  }

  async function fetchAmazonAvg(onboardDate: string): Promise<number> {
    const refDate = getAmazonReferenceDate(new Date(onboardDate));
    const refStr = formatDateISO(refDate);
    try {
      const res = await fetch(`/api/stock/avg?ticker=AMZN&referenceDate=${refStr}`);
      const data = await res.json();
      if (data.avg) return data.avg;
      addToast("Could not load Amazon reference price — enter grant shares manually.");
      return 0;
    } catch {
      addToast("Could not load Amazon reference price — enter grant shares manually.");
      return 0;
    }
  }

  async function fetchHistory(ticker: string) {
    if (fetchedHistory.current.has(ticker)) return;
    fetchedHistory.current.add(ticker);
    setHistoryLoading((l) => ({ ...l, [ticker]: true }));
    try {
      const res = await fetch(`/api/stock/history?ticker=${encodeURIComponent(ticker)}&range=5y&interval=1mo`);
      const data = await res.json();
      if (Array.isArray(data.points) && data.points.length > 0) {
        setPriceHistory((prev) => ({ ...prev, [ticker]: data.points }));
      } else {
        addToast(`Failed to load price history for ${ticker}.`);
      }
    } catch {
      addToast(`Failed to load price history for ${ticker}.`);
    }
    setHistoryLoading((l) => ({ ...l, [ticker]: false }));
  }

  async function fetchPricesForVisible(grantList: Grant[], companies: Company[]) {
    const tickers = [...new Set(
      grantList.map((g) => companies.find((c) => c.id === g.companyId)?.ticker).filter(Boolean) as string[]
    )];
    await Promise.allSettled(tickers.map((t) => fetchPrice(t)));
  }

  async function addGrant() {
    const company = allCompanies.find((c) => c.id === selectedCompanyId);
    if (!company || !grantForm.grantDate) return;

    let totalShares = parseInt(grantForm.totalShares) || 0;
    let originalValueUSD: number | undefined;

    if (grantForm.mode === "dollars" && grantForm.dollarValue) {
      originalValueUSD = parseFloat(grantForm.dollarValue);
      let priceForCalc: number;
      if (company.priceMethod === "30day-trailing-avg") {
        priceForCalc = await fetchAmazonAvg(grantForm.onboardDate);
      } else {
        priceForCalc = await fetchPrice(company.ticker);
      }
      totalShares = priceForCalc > 0 ? Math.round(originalValueUSD / priceForCalc) : 0;
    }

    if (!totalShares) return;

    const grant: Grant = {
      id: crypto.randomUUID(),
      companyId: selectedCompanyId,
      grantDate: grantForm.grantDate,
      totalShares,
      label: grantForm.label || undefined,
      originalValueUSD,
    };

    const updated = [...grants, grant];
    setGrants(updated);
    saveGrants(updated);
    setGrantForm((f) => ({ ...f, totalShares: "", dollarValue: "", label: "" }));
    setShowGrantForm(false);
    await fetchPrice(company.ticker);
  }

  function removeGrant(id: string) {
    const updated = grants.filter((g) => g.id !== id);
    setGrants(updated);
    saveGrants(updated);
  }

  function addCustomCompany() {
    if (!companyForm.name || !companyForm.ticker) return;
    const preset = VESTING_PRESETS[companyForm.preset];
    const company: Company = {
      id: `custom-${Date.now()}`,
      name: companyForm.name,
      ticker: companyForm.ticker.toUpperCase(),
      tranches: preset.tranches,
      private: companyForm.isPrivate,
      custom: true,
    };
    const updated = [...customCompanies, company];
    setCustomCompanies(updated);
    saveCustomCompanies(updated);
    setCompanyForm({ name: "", ticker: "", preset: "annual4", isPrivate: false });
    setShowCompanyForm(false);
    setSelectedCompanyId(company.id);
    setShowGrantForm(true);
  }

  const groups: CompanyGroup[] = allCompanies.flatMap((company) => {
    const companyGrants = grants.filter((g) => g.companyId === company.id);
    if (companyGrants.length === 0) return [];
    const price = prices[company.ticker] ?? 0;
    const allEvents = companyGrants.flatMap((g) => getVestingEvents(g, company));
    return [{ company, grants: companyGrants, price, summary: calcTotalValue(allEvents, price) }];
  });

  const totalVested = groups.reduce((s, c) => s + c.summary.vestedValue, 0);
  const totalUnvested = groups.reduce((s, c) => s + c.summary.unvestedValue, 0);
  const totalValue = totalVested + totalUnvested;
  const totalShares = groups.reduce((s, c) => s + c.summary.vestedShares + c.summary.unvestedShares, 0);
  const vestedShares = groups.reduce((s, c) => s + c.summary.vestedShares, 0);
  const totalGrantValue = groups.reduce(
    (s, { grants: cGrants }) => s + cGrants.reduce((g, gr) => g + (gr.originalValueUSD ?? 0), 0), 0
  );
  const grantPL = totalValue - totalGrantValue;
  const grantPLPct = totalGrantValue > 0 ? (grantPL / totalGrantValue) * 100 : 0;
  const vestedPct = totalShares > 0 ? (vestedShares / totalShares) * 100 : 0;

  // Every future vest across all grants, soonest first.
  const upcoming: Upcoming[] = groups
    .flatMap(({ company, grants: cGrants, price }) =>
      cGrants.flatMap((grant) =>
        getVestingEvents(grant, company)
          .filter((e) => !e.vested)
          .map((e) => ({ ...e, company, grant, value: e.shares * price }))
      )
    )
    .sort((a, b) => a.vestDate.localeCompare(b.vestDate));
  const nextVest = upcoming[0];
  const nextDate = nextVest?.vestDate;
  const nextBatch = upcoming.filter((u) => u.vestDate === nextDate);
  const nextValue = nextBatch.reduce((s, u) => s + u.value, 0);
  const nextShares = nextBatch.reduce((s, u) => s + u.shares, 0);
  const in12 = new Date();
  in12.setFullYear(in12.getFullYear() + 1);
  const next12Value = upcoming.filter((u) => u.vestDate <= formatDateISO(in12)).reduce((s, u) => s + u.value, 0);

  // Vesting schedule: value per period at today's price, split vested / still to vest.
  const allEvents = groups.flatMap(({ company, grants: cGrants, price }) =>
    cGrants.flatMap((g) => getVestingEvents(g, company).map((e) => ({ ...e, value: e.shares * price })))
  );
  const years = allEvents.map((e) => +e.vestDate.slice(0, 4));
  const spanYears = years.length ? Math.max(...years) - Math.min(...years) + 1 : 0;
  const byQuarter = spanYears <= 4;
  const periodKey = (iso: string) => {
    const y = iso.slice(0, 4);
    return byQuarter ? `${y} Q${Math.floor((+iso.slice(5, 7) - 1) / 3) + 1}` : y;
  };
  const scheduleMap = new Map<string, { period: string; Vested: number; Upcoming: number }>();
  for (const e of [...allEvents].sort((a, b) => a.vestDate.localeCompare(b.vestDate))) {
    const k = periodKey(e.vestDate);
    const row = scheduleMap.get(k) ?? { period: k, Vested: 0, Upcoming: 0 };
    row[e.vested ? "Vested" : "Upcoming"] += e.value;
    scheduleMap.set(k, row);
  }
  // Fill empty periods so the axis spaces time evenly.
  const schedule: { period: string; Vested: number; Upcoming: number }[] = [];
  if (years.length) {
    const lo = Math.min(...years), hi = Math.max(...years);
    for (let y = lo; y <= hi; y++) {
      for (const q of byQuarter ? [1, 2, 3, 4] : [0]) {
        const k = byQuarter ? `${y} Q${q}` : String(y);
        schedule.push(scheduleMap.get(k) ?? { period: k, Vested: 0, Upcoming: 0 });
      }
    }
    // Trim empty leading/trailing quarters.
    while (schedule.length > 1 && !schedule[0].Vested && !schedule[0].Upcoming) schedule.shift();
    while (schedule.length > 1 && !schedule[schedule.length - 1].Vested && !schedule[schedule.length - 1].Upcoming) schedule.pop();
  }
  const nowPeriod = periodKey(formatDateISO(new Date()));

  const selectedCompany = allCompanies.find((c) => c.id === selectedCompanyId);
  const upcomingShown = showAllUpcoming ? upcoming : upcoming.slice(0, 6);

  return (
    <>
    <div className="page max-w-6xl">
      <div className="mb-6 sm:mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">RSUs</h1>
          <p className="page-sub">Vesting schedules and value across every grant, at today&apos;s share price.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => { setShowCompanyForm(!showCompanyForm); setShowGrantForm(false); }} className="btn-secondary">
            Custom company
          </button>
          <button onClick={() => { setShowGrantForm(!showGrantForm); setShowCompanyForm(false); }} className="btn-primary">
            <Icon name="plus" className="w-4 h-4" />Add grant
          </button>
        </div>
      </div>

      {showGrantForm && selectedCompany && (
        <section className="card p-5 sm:p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <p className="card-title">New grant</p>
            <button onClick={() => setShowGrantForm(false)} className="icon-btn h-8 w-8" aria-label="Close">
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="label">Company</label>
              <select value={selectedCompanyId} onChange={(e) => setSelectedCompanyId(e.target.value)} className="input">
                {allCompanies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.ticker}){c.custom ? " · custom" : ""}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Grant date</label>
              <input type="date" value={grantForm.grantDate}
                onChange={(e) => setGrantForm((f) => ({ ...f, grantDate: e.target.value }))} className="input" />
            </div>
            <div>
              <label className="label">Label (optional)</label>
              <input type="text" placeholder="e.g. Sign-on grant" value={grantForm.label}
                onChange={(e) => setGrantForm((f) => ({ ...f, label: e.target.value }))} className="input" />
            </div>
            <div>
              <label className="label">Enter grant as</label>
              <div className="segmented w-full">
                <button className="flex-1" data-active={grantForm.mode === "shares"}
                  onClick={() => setGrantForm((f) => ({ ...f, mode: "shares" }))}>Shares</button>
                <button className="flex-1" data-active={grantForm.mode === "dollars"}
                  onClick={() => setGrantForm((f) => ({ ...f, mode: "dollars" }))}>Dollar value</button>
              </div>
            </div>
            {grantForm.mode === "shares" ? (
              <div>
                <label className="label">Total shares</label>
                <input type="number" inputMode="numeric" placeholder="400" value={grantForm.totalShares}
                  onChange={(e) => setGrantForm((f) => ({ ...f, totalShares: e.target.value }))} className="input" />
              </div>
            ) : (
              <>
                <div>
                  <label className="label">Grant value (USD)</label>
                  <input type="number" inputMode="decimal" placeholder="200000" value={grantForm.dollarValue}
                    onChange={(e) => setGrantForm((f) => ({ ...f, dollarValue: e.target.value }))} className="input" />
                </div>
                {selectedCompany.priceMethod === "30day-trailing-avg" && (
                  <div>
                    <label className="label">Onboard date</label>
                    <input type="date" value={grantForm.onboardDate}
                      onChange={(e) => setGrantForm((f) => ({ ...f, onboardDate: e.target.value }))} className="input" />
                  </div>
                )}
              </>
            )}
          </div>
          {selectedCompany.priceMethod === "30day-trailing-avg" && grantForm.mode === "dollars" && (
            <p className="notice-info mt-4 text-xs">
              <Icon name="info" className="w-4 h-4 shrink-0" />
              Amazon converts dollars to shares with a 30-day trailing average price. Your onboard date sets which 30 days.
            </p>
          )}
          <p className="mt-4 text-xs text-subtle">
            Vests {selectedCompany.tranches.map((t) => `${t.percentage}%`).slice(0, 6).join(" · ")}
            {selectedCompany.tranches.length > 6 ? " …" : ""} over {Math.max(...selectedCompany.tranches.map((t) => t.monthsFromGrant))} months.
          </p>
          <button onClick={addGrant} className="mt-4 btn-primary">Add grant</button>
        </section>
      )}

      {showCompanyForm && (
        <section className="card p-5 sm:p-6 mb-6">
          <div className="flex items-center justify-between mb-4">
            <p className="card-title">Custom company</p>
            <button onClick={() => setShowCompanyForm(false)} className="icon-btn h-8 w-8" aria-label="Close">
              <Icon name="x" className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="label">Company name</label>
              <input type="text" placeholder="Acme Corp" value={companyForm.name}
                onChange={(e) => setCompanyForm((f) => ({ ...f, name: e.target.value }))} className="input" />
            </div>
            <div>
              <label className="label">Ticker</label>
              <input type="text" placeholder="ACME" value={companyForm.ticker}
                onChange={(e) => setCompanyForm((f) => ({ ...f, ticker: e.target.value }))} className="input uppercase" />
            </div>
            <div>
              <label className="label">Vesting schedule</label>
              <select value={companyForm.preset}
                onChange={(e) => setCompanyForm((f) => ({ ...f, preset: e.target.value }))} className="input">
                {Object.entries(VESTING_PRESETS).map(([k, v]) => (
                  <option key={k} value={k}>{v.label}</option>
                ))}
              </select>
            </div>
          </div>
          <label className="mt-4 flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={companyForm.isPrivate}
              onChange={(e) => setCompanyForm((f) => ({ ...f, isPrivate: e.target.checked }))} className="rounded" />
            Private company (no public price chart)
          </label>
          <button onClick={addCustomCompany} className="mt-4 btn-primary">Add company</button>
        </section>
      )}

      {groups.length === 0 ? (
        <section className="card p-8 sm:p-12 text-center">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl bg-accent-soft text-accent">
            <Icon name="gift" className="w-6 h-6" />
          </div>
          <p className="font-semibold">{loaded ? "No grants yet" : "Loading…"}</p>
          {loaded && (
            <>
              <p className="mt-1 text-sm text-muted">Add a grant to see when it vests and what it&apos;s worth today.</p>
              {!showGrantForm && (
                <button onClick={() => setShowGrantForm(true)} className="mt-5 btn-primary">
                  <Icon name="plus" className="w-4 h-4" />Add your first grant
                </button>
              )}
            </>
          )}
        </section>
      ) : (
        <>
          {/* Hero */}
          <section className="card relative overflow-hidden p-5 sm:p-7 mb-6">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_90%_at_100%_0%,var(--accent-soft),transparent)]" />
            <div className="relative grid gap-6 lg:grid-cols-[1fr_1.4fr] lg:items-center">
              <div>
                <p className="kicker">Total RSU value</p>
                <p className="mt-2 text-4xl sm:text-5xl font-semibold tracking-tight tabular-nums">{m(`$${fmt2(totalValue)}`)}</p>
                {totalGrantValue > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className={grantPL >= 0 ? "chip-pos" : "chip-neg"}>
                      <Icon name={grantPL >= 0 ? "trendUp" : "trendDown"} className="w-3.5 h-3.5" />
                      {m(`${grantPL >= 0 ? "+" : "−"}${fmt0(Math.abs(grantPL))}`)} · {grantPLPct >= 0 ? "+" : "−"}{Math.abs(grantPLPct).toFixed(1)}%
                    </span>
                    <span className="text-xs text-subtle">vs {m(fmt0(totalGrantValue))} granted</span>
                  </div>
                )}
                <div className="mt-6">
                  <div className="flex justify-between text-xs text-subtle mb-1.5">
                    <span>{vestedPct.toFixed(0)}% vested</span>
                    <span>{(totalShares - vestedShares).toLocaleString()} of {totalShares.toLocaleString()} shares to go</span>
                  </div>
                  <div className="flex h-2.5 rounded-full overflow-hidden bg-surface-3 gap-0.5">
                    <div style={{ width: `${vestedPct}%`, background: "var(--series-1)" }} />
                    <div style={{ width: `${100 - vestedPct}%`, background: "var(--series-2)" }} />
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-subtle">
                        <span className="h-2 w-2 rounded-full" style={{ background: "var(--series-1)" }} />Vested
                      </dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">{m(fmt0(totalVested))}</dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-subtle">
                        <span className="h-2 w-2 rounded-full" style={{ background: "var(--series-2)" }} />Still to vest
                      </dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">{m(fmt0(totalUnvested))}</dd>
                    </div>
                  </dl>
                </div>
              </div>
              <div>
                <p className="text-xs text-subtle mb-2">Vesting by {byQuarter ? "quarter" : "year"}, valued at today&apos;s price</p>
                <div className="h-48 sm:h-56 -ml-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={schedule} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" />
                      <XAxis dataKey="period" tickLine={false} axisLine={false} minTickGap={16}
                        tickFormatter={(p: string) => (byQuarter ? p.replace(/^20(\d\d) /, "’$1 ") : p)} />
                      <YAxis tickLine={false} axisLine={false} width={44} tickFormatter={(v) => (hideValues ? "" : `$${compact(v)}`)} />
                      <Tooltip cursor={{ fill: "var(--surface-2)" }}
                        formatter={(v, name) => (Number(v) ? [m(fmt0(Number(v))), name === "Upcoming" ? "Still to vest" : name] : [null, null])} />
                      <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => (v === "Upcoming" ? "Still to vest" : v)} />
                      {schedule.some((r) => r.period === nowPeriod) && (
                        <ReferenceLine x={nowPeriod} stroke="var(--line-strong)" strokeDasharray="3 3" />
                      )}
                      <Bar dataKey="Vested" stackId="v" fill="var(--series-1)" maxBarSize={28} stroke="var(--surface)" strokeWidth={2} />
                      <Bar dataKey="Upcoming" stackId="v" fill="var(--series-2)" maxBarSize={28} stroke="var(--surface)" strokeWidth={2} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
            <KPICard label="Next vest" icon="gift"
              value={nextVest ? fmt0(nextValue) : "—"}
              sub={nextVest ? `${nextShares.toLocaleString()} shares · ${dateLabel(nextVest.vestDate)} (${inDays(daysUntil(nextVest.vestDate))})` : "Everything has vested"} />
            <KPICard label="Next 12 months" value={fmt0(next12Value)}
              sub={`${upcoming.filter((u) => u.vestDate <= formatDateISO(in12)).length} vest events`} />
            <KPICard label="Vested so far" value={fmt0(totalVested)} sub={`${vestedShares.toLocaleString()} shares`} />
            <KPICard label="Grants" value={String(grants.length)}
              sub={`${groups.length} compan${groups.length === 1 ? "y" : "ies"}`} />
          </div>

          <div className="grid gap-4 sm:gap-6 lg:grid-cols-3 lg:items-start mb-6">
            {/* Upcoming vests */}
            <section className="card p-5 sm:p-6 lg:order-2">
              <p className="card-title mb-4">Upcoming vests</p>
              {upcoming.length === 0 ? (
                <p className="text-sm text-subtle">All of your grants have fully vested.</p>
              ) : (
                <>
                  <ol className="relative space-y-4 before:absolute before:left-[5px] before:top-1.5 before:bottom-1.5 before:w-px before:bg-line">
                    {upcomingShown.map((u, i) => {
                      const d = daysUntil(u.vestDate);
                      return (
                        <li key={`${u.grant.id}-${u.vestDate}-${i}`} className="relative flex gap-3 pl-6">
                          <span className="absolute left-0 top-1.5 h-[11px] w-[11px] rounded-full border-2 border-surface"
                            style={{ background: i === 0 ? "var(--accent)" : "var(--line-strong)" }} />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium">{dateLabel(u.vestDate)}</p>
                            <p className="text-xs text-subtle truncate">
                              {u.company.ticker} · {u.grant.label || `Grant ${u.grant.grantDate}`} · {u.percentage}%
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-semibold tabular-nums">{m(fmt0(u.value))}</p>
                            <p className="text-xs text-subtle tabular-nums">{u.shares.toLocaleString()} sh · {inDays(d)}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                  {upcoming.length > 6 && (
                    <button onClick={() => setShowAllUpcoming(!showAllUpcoming)} className="mt-4 text-xs text-muted hover:text-fg">
                      {showAllUpcoming ? "Show fewer" : `Show all ${upcoming.length}`}
                    </button>
                  )}
                </>
              )}
            </section>

            {/* Companies */}
            <div className="space-y-4 sm:space-y-6 lg:col-span-2 lg:order-1">
              {groups.map(({ company, grants: cGrants, price, summary }) => (
                <section key={company.id} className="card overflow-hidden">
                  <div className="flex flex-wrap items-center gap-3 px-5 sm:px-6 pt-5">
                    <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent-soft text-accent text-xs font-bold">
                      {company.ticker.slice(0, 4)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{company.name}</p>
                      <p className="text-xs text-subtle">
                        {company.ticker} · {price > 0 ? `$${fmt2(price)}` : loading[company.ticker] ? "Loading price…" : "No price"}
                      </p>
                    </div>
                    <button onClick={() => fetchPrice(company.ticker, true)} className="icon-btn h-9 w-9" aria-label="Refresh price" title="Refresh price">
                      <svg className={`w-4 h-4 ${loading[company.ticker] ? "animate-spin" : ""}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
                        <path d="M21 12a9 9 0 1 1-2.64-6.36" /><path d="M21 3v6h-6" />
                      </svg>
                    </button>
                  </div>
                  <dl className="grid grid-cols-3 gap-4 px-5 sm:px-6 pt-4 text-sm">
                    <div>
                      <dt className="text-xs text-subtle">Value</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">{m(fmt0(summary.totalValue))}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-subtle">Vested</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">{m(fmt0(summary.vestedValue))}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-subtle">Still to vest</dt>
                      <dd className="mt-0.5 font-semibold tabular-nums">{m(fmt0(summary.unvestedValue))}</dd>
                    </div>
                  </dl>
                  <div className="px-5 sm:px-6 pt-4 pb-5">
                    <PriceHistoryChart
                      company={company}
                      cGrants={cGrants}
                      history={priceHistory[company.ticker]}
                      loading={!!historyLoading[company.ticker]}
                      hideValues={hideValues}
                    />
                  </div>
                  <ul className="border-t border-line divide-y divide-line">
                    {cGrants.map((grant) => {
                      const events = getVestingEvents(grant, company);
                      const gs = calcTotalValue(events, price);
                      const total = gs.vestedShares + gs.unvestedShares;
                      const pct = total > 0 ? (gs.vestedShares / total) * 100 : 0;
                      const open = expandedGrant === grant.id;
                      const nextEv = events.find((e) => !e.vested);
                      return (
                        <li key={grant.id}>
                          <div className="group flex items-center gap-3 px-5 sm:px-6 py-3.5 hover:bg-surface-2/60 cursor-pointer"
                            onClick={() => setExpandedGrant(open ? null : grant.id)}>
                            <Icon name="chevronDown" className={`w-4 h-4 text-subtle shrink-0 transition-transform ${open ? "" : "-rotate-90"}`} />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-3">
                                <p className="text-sm font-medium truncate">{grant.label || `Grant · ${dateLabel(grant.grantDate)}`}</p>
                                <p className="text-sm font-semibold tabular-nums">{m(fmt0(gs.totalValue))}</p>
                              </div>
                              <div className="mt-1.5 h-1.5 rounded-full bg-surface-3 overflow-hidden">
                                <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "var(--series-1)" }} />
                              </div>
                              <p className="mt-1.5 text-xs text-subtle">
                                {gs.vestedShares.toLocaleString()} / {total.toLocaleString()} shares vested
                                {nextEv ? ` · next ${dateLabel(nextEv.vestDate)}` : " · fully vested"}
                              </p>
                            </div>
                            <button onClick={(e) => { e.stopPropagation(); removeGrant(grant.id); }} aria-label="Delete grant"
                              className="icon-btn h-8 w-8 hover:text-neg sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity">
                              <Icon name="x" className="w-4 h-4" />
                            </button>
                          </div>
                          {open && (
                            <div className="px-5 sm:px-6 pb-4 overflow-x-auto">
                              <p className="text-xs text-subtle mb-2">
                                Granted {dateLabel(grant.grantDate)} · {grant.totalShares.toLocaleString()} shares
                                {grant.originalValueUSD ? ` · ${m(fmt0(grant.originalValueUSD))} at grant` : ""}
                              </p>
                              <table className="w-full text-xs min-w-[360px]">
                                <thead>
                                  <tr>
                                    <th className="text-left py-1.5">Vest date</th>
                                    <th className="text-right py-1.5">%</th>
                                    <th className="text-right py-1.5">Shares</th>
                                    <th className="text-right py-1.5">Value now</th>
                                    <th className="text-right py-1.5">Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {events.map((ev, i) => (
                                    <tr key={i}>
                                      <td className="py-1.5">{dateLabel(ev.vestDate)}</td>
                                      <td className="text-right py-1.5 tabular-nums">{ev.percentage}%</td>
                                      <td className="text-right py-1.5 tabular-nums">{ev.shares.toLocaleString()}</td>
                                      <td className="text-right py-1.5 tabular-nums">{m(`$${fmt2(ev.shares * price)}`)}</td>
                                      <td className="text-right py-1.5">
                                        {ev.vested ? <span className="chip-pos">Vested</span> : <span className="chip">{inDays(daysUntil(ev.vestDate))}</span>}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
    <ToastContainer toasts={toasts} dismiss={dismiss} />
    </>
  );
}
