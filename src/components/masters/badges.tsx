import type { ReactNode } from "react";

import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";

export interface MasterBadgeProps {
  children: ReactNode;
  className?: string;
}

/** Neutral category pill — colour is reserved for operational status. */
export function MasterBadge({ children, className }: MasterBadgeProps) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium leading-4 text-muted",
        className,
      )}
    >
      {children}
    </span>
  );
}

export interface ActiveIndicatorProps {
  active: boolean;
  className?: string;
}

/**
 * Active masters read as `healthy`; inactive masters fall back to the neutral
 * surface tone. Amber/red stay reserved for stock and procurement pressure.
 */
export function ActiveIndicator({ active, className }: ActiveIndicatorProps) {
  return (
    <StatusPill
      tone={active ? "healthy" : "neutral"}
      label={active ? "Active" : "Inactive"}
      className={className}
    />
  );
}
