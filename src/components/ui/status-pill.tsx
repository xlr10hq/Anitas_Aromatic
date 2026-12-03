import { cx } from "@/lib/cx";

/** Operational signal tones allowed by DESIGN.md §6. */
export type StatusTone = "healthy" | "warning" | "critical" | "neutral";

export interface StatusPillProps {
  tone: StatusTone;
  label: string;
  className?: string;
}

const TONES: Record<StatusTone, { container: string; dot: string }> = {
  healthy: {
    container: "bg-status-healthy-soft text-status-healthy border-status-healthy-line",
    dot: "bg-status-healthy",
  },
  warning: {
    container: "bg-status-warning-soft text-status-warning border-status-warning-line",
    dot: "bg-status-warning",
  },
  critical: {
    container: "bg-status-critical-soft text-status-critical border-status-critical-line",
    dot: "bg-status-critical",
  },
  neutral: {
    container: "bg-canvas text-muted border-hairline",
    dot: "bg-muted",
  },
};

/**
 * Status signal pill. Colour is reserved strictly for operational state —
 * never for roles, tags or decoration.
 */
export function StatusPill({ tone, label, className }: StatusPillProps) {
  const theme = TONES[tone];

  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4",
        theme.container,
        className,
      )}
    >
      <span aria-hidden="true" className={cx("size-1.5 rounded-full", theme.dot)} />
      {label}
    </span>
  );
}
