import type { IconName } from "@/components/ui/Icon";

export interface NavItem { label: string; href: string; icon: IconName; desc: string }
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Home", href: "/", icon: "home", desc: "Your financial snapshot" },
      { label: "Net Worth", href: "/net-worth", icon: "wallet", desc: "Assets minus liabilities" },
    ],
  },
  {
    label: "Cash flow",
    items: [
      { label: "Income", href: "/income", icon: "income", desc: "Salary, bonus and other income" },
      { label: "Expenses", href: "/expenses", icon: "expenses", desc: "Monthly spending by category" },
      { label: "Tax", href: "/tax", icon: "tax", desc: "Owed vs. withheld by year" },
    ],
  },
  {
    label: "Retirement",
    items: [
      { label: "401(k)", href: "/retirement/401k", icon: "piggy", desc: "Contributions, match, balance" },
      { label: "HSA", href: "/retirement/hsa", icon: "heart", desc: "Health savings account" },
      { label: "IRA / Roth", href: "/retirement/ira", icon: "shield", desc: "IRA and Roth IRA" },
    ],
  },
  {
    label: "Investing",
    items: [
      { label: "Portfolio", href: "/investment/portfolio", icon: "chart", desc: "US & Taiwan stocks" },
      { label: "Crypto", href: "/investment/crypto", icon: "bitcoin", desc: "OKX balances and P&L" },
      { label: "RSU", href: "/investment/rsu", icon: "gift", desc: "Vesting across grants" },
      { label: "Performance", href: "/investment/performance", icon: "trophy", desc: "All accounts vs VOO" },
    ],
  },
];

export const ALL_NAV = NAV.flatMap((g) => g.items);

/** Bottom bar on phones: the four most-used destinations + "More". */
export const MOBILE_TABS = ["/", "/net-worth", "/investment/portfolio", "/expenses"];

export const isActivePath = (pathname: string, href: string) =>
  href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
