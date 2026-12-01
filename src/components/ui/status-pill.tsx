import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export type StatusTone = "healthy" | "warning" | "critical" | "neutral";

/**
 * DESIGN.md §1 — status pills may only use the three operational signal colors
 * or a neutral surface. Any other color is a design-system violation.
 */
const TONE_CLASSES: Record<StatusTone, string> = {
  healthy: "bg-status-healthy/10 text-status-healthy",
  warning: "bg-status-warning/10 text-status-warning",
  critical: "bg-status-critical/10 text-status-critical",
  neutral: "bg-canvas text-muted",
};

export type StatusPillProps = {
  tone?: StatusTone;
  children: ReactNode;
  showDot?: boolean;
  className?: string;
};

export function StatusPill({
  tone = "neutral",
  children,
  showDot = true,
  className,
}: StatusPillProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium tabular-nums",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {showDot ? <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}
