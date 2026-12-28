import Link from "next/link";

const features = [
  {
    title: "Stock Portfolio",
    href: "/investment/portfolio",
    desc: "Track US & Taiwan stock positions with live prices, P/L, and dividends. Enter transactions directly — no file uploads needed.",
    icon: "📊",
  },
  {
    title: "Crypto",
    href: "/investment/crypto",
    desc: "Track crypto holdings across BTC, ETH, SOL, and more. Live prices via CoinGecko. P&L automatically flows into Net Worth.",
    icon: "₿",
  },
  {
    title: "RSU",
    href: "/investment/rsu",
    desc: "Calculate vested and unvested RSU value for Amazon, Google, Meta, NVIDIA, and more. Supports custom companies and multiple grants.",
    icon: "📈",
  },
  {
    title: "Performance vs VOO",
    href: "/investment/performance",
    desc: "All accounts combined — brokerage, 401(k), HSA, IRA, crypto, vested RSUs. XIRR and TWR against VOO or Taiwan 0050 with the same cash flows.",
    icon: "🏁",
  },
];

export default function InvestmentPage() {
  return (
    <div className="page max-w-5xl">
      <h1 className="page-title">Investment</h1>
      <p className="page-sub mb-6 sm:mb-8">Sub-features within the investment section.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {features.map((f) => (
          <Link key={f.href} href={f.href}
            className="block card p-5 hover:bg-surface-2 transition-colors">
            <div className="text-2xl mb-2">{f.icon}</div>
            <h2 className="text-fg font-semibold text-base mb-1">{f.title}</h2>
            <p className="text-muted text-sm leading-relaxed">{f.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
