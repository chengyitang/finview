"use client";

import { useState } from "react";
import { useLayout } from "@/components/layout/LayoutContext";
import Icon, { IconName } from "@/components/ui/Icon";

interface Props {
  label: string;
  value: string;
  sub?: string;
  positive?: boolean;
  negative?: boolean;
  icon?: IconName;
  /** Plain-language explanation, shown in place of `sub` when the (i) is tapped. */
  hint?: string;
}

export default function KPICard({ label, value, sub, positive, negative, icon, hint }: Props) {
  const { hideValues } = useLayout();
  const [showHint, setShowHint] = useState(false);
  const displayValue = hideValues ? "••••••" : value;
  const valueColor = positive ? "text-pos" : negative ? "text-neg" : "text-fg";
  const textSize =
    displayValue.length > 13 ? "text-lg sm:text-xl" :
    displayValue.length > 9 ? "text-xl sm:text-2xl" :
    "text-2xl sm:text-[1.75rem]";

  return (
    <div className="card relative overflow-hidden px-4 py-4 sm:px-5 sm:py-5">
      <div className="flex items-center justify-between gap-2">
        <p className="kicker truncate">{label}</p>
        {hint ? (
          <button type="button" onClick={() => setShowHint(!showHint)} aria-expanded={showHint}
            aria-label={`What is ${label}?`}
            className={`-m-1.5 p-1.5 rounded-full shrink-0 transition-colors ${showHint ? "text-accent" : "text-subtle hover:text-fg"}`}>
            <Icon name="info" className="w-4 h-4" />
          </button>
        ) : icon && <Icon name={icon} className="w-4 h-4 shrink-0 text-subtle" />}
      </div>
      <p className={`mt-2 ${textSize} font-semibold tracking-tight tabular-nums leading-none ${hideValues ? "text-subtle" : valueColor}`}>
        {displayValue}
      </p>
      {showHint && hint ? (
        <p className="mt-2 text-xs text-muted leading-snug">{hint}</p>
      ) : sub && (
        <p className="mt-2 text-xs text-subtle leading-snug line-clamp-2">
          {hideValues ? "——" : sub}
        </p>
      )}
    </div>
  );
}
