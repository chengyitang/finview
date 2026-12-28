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
    desc: "All accounts combined — brokerage, 401(k), HSA, IRA, crypto, vested RSUs. XIRR and TWR against VOO with the same cash flows.",
    icon: "🏁",
  },
];

export default function InvestmentPage() {
  return (
    <div className="p-8 max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold mb-1">Investment</h1>
      <p className="text-zinc-500 dark:text-zinc-400 text-sm mb-6">Sub-features within the investment section.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {features.map((f) => (
          <Link key={f.href} href={f.href}
            className="block bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl p-5 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors">
            <div className="text-2xl mb-2">{f.icon}</div>
            <h2 className="text-zinc-900 dark:text-white font-semibold text-base mb-1">{f.title}</h2>
            <p className="text-zinc-500 dark:text-zinc-400 text-sm leading-relaxed">{f.desc}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
