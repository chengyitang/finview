"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useSession, signIn, signOut } from "next-auth/react";
import Icon from "@/components/ui/Icon";
import { ALL_NAV, MOBILE_TABS, NAV, isActivePath } from "./nav";

/** Phone navigation: a bottom tab bar plus a "More" sheet with every section. */
export default function MobileNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const { data: session } = useSession();
  const tabs = MOBILE_TABS.map((h) => ALL_NAV.find((n) => n.href === h)!);
  const moreActive = !tabs.some((t) => isActivePath(pathname, t.href));

  return (
    <>
      {open && (
        <div className="lg:hidden fixed inset-0 z-40" onClick={() => setOpen(false)}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" />
          <div
            className="absolute inset-x-0 bottom-0 max-h-[80dvh] overflow-y-auto rounded-t-3xl border-t border-line bg-surface px-4 pt-3 pb-24"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-line-strong" />
            {NAV.map((group) => (
              <div key={group.label} className="mb-4">
                <p className="kicker px-1 mb-2">{group.label}</p>
                <div className="grid grid-cols-2 gap-2">
                  {group.items.map((item) => {
                    const active = isActivePath(pathname, item.href);
                    return (
                      <Link key={item.href} href={item.href} onClick={() => setOpen(false)}
                        className={`flex items-center gap-2.5 rounded-2xl border px-3 py-3 text-sm ${
                          active ? "border-accent/30 bg-accent-soft text-accent font-medium" : "border-line bg-surface-2 text-fg"
                        }`}>
                        <Icon name={item.icon} className="w-[18px] h-[18px] shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="mt-2 flex items-center justify-between rounded-2xl border border-line bg-surface-2 px-3 py-3">
              <span className="text-xs text-muted truncate">
                {session?.user ? `Signed in · Drive backup on` : "Not signed in · data on this device only"}
              </span>
              {session?.user ? (
                <button onClick={() => signOut()} className="btn-ghost btn-sm text-neg">Sign out</button>
              ) : (
                <button onClick={() => signIn("google")} className="btn-primary btn-sm">Sign in</button>
              )}
            </div>
          </div>
        </div>
      )}

      <nav className="lg:hidden fixed inset-x-0 bottom-0 z-50 border-t border-line bg-surface/85 backdrop-blur-xl pb-safe">
        <div className="grid grid-cols-5">
          {tabs.map((t) => {
            const active = !open && isActivePath(pathname, t.href);
            return (
              <Link key={t.href} href={t.href} onClick={() => setOpen(false)}
                className={`flex flex-col items-center gap-1 pt-2.5 pb-1 text-[10.5px] font-medium ${active ? "text-accent" : "text-subtle"}`}>
                <Icon name={t.icon} className="w-[22px] h-[22px]" strokeWidth={active ? 2 : 1.75} />
                {t.label}
              </Link>
            );
          })}
          <button onClick={() => setOpen(!open)}
            className={`flex flex-col items-center gap-1 pt-2.5 pb-1 text-[10.5px] font-medium ${open || moreActive ? "text-accent" : "text-subtle"}`}>
            <Icon name={open ? "x" : "grid"} className="w-[22px] h-[22px]" />
            More
          </button>
        </div>
      </nav>
    </>
  );
}
