import type { ReactNode } from "react";

import { cx } from "@/lib/cx";

export interface MasterBadgeProps {
  children: ReactNode;
  className?: string;
}

/** Neutral hairline badge — colour is reserved for operational status. */
export function MasterBadge({ children, className }: MasterBadgeProps) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[10px] font-medium text-muted",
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

/** Emerald is used only for the active/healthy operational signal. */
export function ActiveIndicator({ active, className }: ActiveIndicatorProps) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[10px] font-medium",
        active ? "text-ink" : "text-muted",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cx("size-1.5 rounded-full", active ? "bg-status-healthy" : "bg-muted")}
      />
      {active ? "Active" : "Inactive"}
    </span>
  );
}
