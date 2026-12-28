"use client";

import { useLayout } from "@/components/layout/LayoutContext";
import Icon, { IconName } from "@/components/ui/Icon";

interface Props {
  label: string;
  value: string;
  sub?: string;
  positive?: boolean;
  negative?: boolean;
  icon?: IconName;
}

export default function KPICard({ label, value, sub, positive, negative, icon }: Props) {
  const { hideValues } = useLayout();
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
        {icon && <Icon name={icon} className="w-4 h-4 shrink-0 text-subtle" />}
      </div>
      <p className={`mt-2 ${textSize} font-semibold tracking-tight tabular-nums leading-none ${hideValues ? "text-subtle" : valueColor}`}>
        {displayValue}
      </p>
      {sub && (
        <p className="mt-2 text-xs text-subtle leading-snug line-clamp-2">
          {hideValues ? "——" : sub}
        </p>
      )}
    </div>
  );
}
