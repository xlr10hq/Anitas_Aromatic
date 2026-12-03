import type { ReactNode } from "react";
import type { Icon } from "@solar-icons/react/lib/types";
import {
  CheckCircleIcon,
  DangerCircleIcon,
  DangerTriangleIcon,
  InfoCircleIcon,
} from "@solar-icons/react/linear";

import { cx } from "@/lib/cx";

export type NoticeTone = "neutral" | "warning" | "critical" | "healthy";

export interface InlineNoticeProps {
  tone?: NoticeTone;
  title: string;
  children?: ReactNode;
  className?: string;
}

const TONES: Record<NoticeTone, { container: string; icon: string; Icon: Icon }> = {
  neutral: {
    container: "border-hairline bg-canvas text-muted",
    icon: "text-muted",
    Icon: InfoCircleIcon,
  },
  critical: {
    container: "border-status-critical-line bg-status-critical-soft text-status-critical",
    icon: "text-status-critical",
    Icon: DangerCircleIcon,
  },
  warning: {
    container: "border-status-warning-line bg-status-warning-soft text-status-warning",
    icon: "text-status-warning",
    Icon: DangerTriangleIcon,
  },
  healthy: {
    container: "border-status-healthy-line bg-status-healthy-soft text-status-healthy",
    icon: "text-status-healthy",
    Icon: CheckCircleIcon,
  },
};

/** Small inline banner for load errors and successful saves. */
export function InlineNotice({ tone = "neutral", title, children, className }: InlineNoticeProps) {
  const { container, icon, Icon: NoticeIcon } = TONES[tone];

  return (
    <div
      role={tone === "critical" ? "alert" : "status"}
      className={cx("flex items-start gap-2.5 rounded-xl border px-3.5 py-3", container, className)}
    >
      <NoticeIcon aria-hidden="true" size={16} className={cx("mt-0.5 shrink-0", icon)} />
      <div className="min-w-0 space-y-0.5">
        <p className="text-[13px] font-medium">{title}</p>
        {children ? <div className="text-[11px] leading-5">{children}</div> : null}
      </div>
    </div>
  );
}
