"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayout } from "./LayoutContext";
import Icon from "@/components/ui/Icon";
import { NAV, isActivePath } from "./nav";

/** Desktop sidebar (lg and up). Phones use MobileNav instead. */
export default function Sidebar() {
  const pathname = usePathname();
  const { sidebarOpen } = useLayout();

  return (
    <aside
      className={`hidden lg:flex flex-col shrink-0 border-r border-line bg-surface/60 backdrop-blur transition-[width] duration-200 ${
        sidebarOpen ? "w-60" : "w-[68px]"
      }`}
    >
      <nav className="flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 space-y-5">
        {NAV.map((group) => (
          <div key={group.label}>
            {sidebarOpen ? (
              <p className="kicker px-3 mb-1.5">{group.label}</p>
            ) : (
              <div className="mx-3 mb-2 h-px bg-line" />
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActivePath(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={!sidebarOpen ? item.label : undefined}
                    className={`group flex items-center gap-3 rounded-xl text-sm transition-colors ${
                      sidebarOpen ? "px-3 py-2" : "justify-center py-2.5"
                    } ${
                      active
                        ? "bg-accent-soft text-accent font-medium"
                        : "text-muted hover:bg-surface-2 hover:text-fg"
                    }`}
                  >
                    <Icon name={item.icon} className="w-[18px] h-[18px] shrink-0" />
                    {sidebarOpen && <span className="truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {sidebarOpen && (
        <div className="m-3 rounded-xl bg-surface-2 px-3 py-2.5">
          <p className="text-[11px] leading-snug text-subtle">
            Data stays in your browser. Signed in, it&apos;s backed up to your own Google Drive.
          </p>
        </div>
      )}
    </aside>
  );
}
