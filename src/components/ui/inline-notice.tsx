import type { ReactNode } from "react";
import { AlertCircle, CheckCircle2, Info } from "lucide-react";

import { cx } from "@/lib/cx";

export type NoticeTone = "neutral" | "critical" | "healthy";

export interface InlineNoticeProps {
  tone?: NoticeTone;
  title: string;
  children?: ReactNode;
  className?: string;
}

const TONES: Record<
  NoticeTone,
  { container: string; icon: string; Icon: typeof Info }
> = {
  neutral: {
    container: "border-hairline bg-canvas text-muted",
    icon: "text-muted",
    Icon: Info,
  },
  critical: {
    container: "border-status-critical-line bg-status-critical-soft text-status-critical",
    icon: "text-status-critical",
    Icon: AlertCircle,
  },
  healthy: {
    container: "border-status-healthy-line bg-status-healthy-soft text-status-healthy",
    icon: "text-status-healthy",
    Icon: CheckCircle2,
  },
};

/** Small inline banner for load errors and successful saves. */
export function InlineNotice({
  tone = "neutral",
  title,
  children,
  className,
}: InlineNoticeProps) {
  const { container, icon, Icon } = TONES[tone];

  return (
    <div
      role={tone === "critical" ? "alert" : "status"}
      className={cx("flex items-start gap-2.5 rounded-card border px-3.5 py-3", container, className)}
    >
      <Icon aria-hidden="true" className={cx("mt-0.5 size-4 shrink-0", icon)} />
      <div className="min-w-0 space-y-0.5">
        <p className="text-xs font-medium">{title}</p>
        {children ? <div className="text-[11px] leading-5">{children}</div> : null}
      </div>
    </div>
  );
}
