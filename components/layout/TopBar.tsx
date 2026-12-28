"use client";

import Link from "next/link";
import { useSession, signIn, signOut } from "next-auth/react";
import { useLayout } from "./LayoutContext";
import { useTheme } from "./ThemeContext";
import { useDriveSync } from "./DriveSync";
import Icon from "@/components/ui/Icon";

function GoogleMark() {
  return (
    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="currentColor" />
      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="currentColor" />
      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" fill="currentColor" />
      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="currentColor" />
    </svg>
  );
}

export default function TopBar() {
  const { toggleSidebar, hideValues, toggleHideValues } = useLayout();
  const { dark, toggle } = useTheme();
  const { data: session, status } = useSession();
  const { syncStatus, syncError, manualPush, manualPull } = useDriveSync();
  const busy = syncStatus === "pushing" || syncStatus === "pulling";

  return (
    <header className="sticky top-0 z-30 h-14 shrink-0 flex items-center justify-between gap-2 px-3 sm:px-4 border-b border-line bg-surface/80 backdrop-blur-xl">
      <div className="flex items-center gap-2">
        <button onClick={toggleSidebar} className="icon-btn hidden lg:inline-flex" aria-label="Toggle sidebar">
          <Icon name="sidebar" className="w-[18px] h-[18px]" />
        </button>
        <Link href="/" className="flex items-center gap-2 pl-1 lg:pl-0">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">
            <Icon name="trendUp" className="w-4 h-4" strokeWidth={2.25} />
          </span>
          <span className="text-[15px] font-semibold tracking-tight">FinView</span>
        </Link>
      </div>

      <div className="flex items-center gap-0.5 sm:gap-1">
        {status === "authenticated" && (
          <div className="relative flex items-center gap-0.5 mr-1 rounded-xl border border-line bg-surface-2 pl-2 pr-0.5">
            <span title={syncStatus === "error" ? "Sync error" : "Drive sync"}>
              {busy ? (
                <svg className="w-3.5 h-3.5 text-accent animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                </svg>
              ) : syncStatus === "error" ? (
                <Icon name="x" className="w-3.5 h-3.5 text-neg" strokeWidth={2.5} />
              ) : (
                <Icon name="cloud" className="w-3.5 h-3.5 text-pos" strokeWidth={2} />
              )}
            </span>
            <button onClick={manualPush} disabled={busy} className="icon-btn h-8 w-8 disabled:opacity-40" title="Push local data to Drive">
              <Icon name="upload" className="w-4 h-4" />
            </button>
            <button onClick={manualPull} disabled={busy} className="icon-btn h-8 w-8 disabled:opacity-40" title="Pull latest data from Drive">
              <Icon name="download" className="w-4 h-4" />
            </button>
            {syncStatus === "error" && syncError && (
              <div className="absolute top-full right-0 mt-2 z-50 w-64 rounded-xl border border-neg/30 bg-surface px-3 py-2 shadow-lg">
                <p className="text-xs text-neg leading-snug">{syncError}</p>
              </div>
            )}
          </div>
        )}

        <button onClick={toggleHideValues} className="icon-btn" aria-label="Toggle value visibility"
          title={hideValues ? "Show values" : "Hide values"}>
          <Icon name={hideValues ? "eyeOff" : "eye"} className="w-[18px] h-[18px]" />
        </button>
        <button onClick={toggle} className="icon-btn" aria-label="Toggle theme"
          title={dark ? "Switch to light mode" : "Switch to dark mode"}>
          <Icon name={dark ? "sun" : "moon"} className="w-[18px] h-[18px]" />
        </button>

        {status === "loading" ? (
          <div className="ml-1 w-8 h-8 rounded-full bg-surface-2 animate-pulse" />
        ) : session?.user ? (
          <div className="flex items-center gap-2 ml-1">
            {session.user.image && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={session.user.image} alt="" className="w-8 h-8 rounded-full ring-2 ring-line" />
            )}
            <button onClick={() => signOut()} className="hidden sm:inline text-xs text-subtle hover:text-neg transition-colors px-1">
              Sign out
            </button>
          </div>
        ) : (
          <button onClick={() => signIn("google")} className="btn-primary btn-sm ml-1">
            <GoogleMark />
            Sign in
          </button>
        )}
      </div>
    </header>
  );
}
