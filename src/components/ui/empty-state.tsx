import type { ReactNode } from "react";
import type { Icon } from "@solar-icons/react/lib/types";

import { cx } from "@/lib/cx";

export interface EmptyStateProps {
  icon: Icon;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

/** Standard zero-data state used by every module screen. */
export function EmptyState({ icon: IconComponent, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cx(
        "flex flex-col items-center justify-center gap-3 px-6 py-12 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-11 place-items-center rounded-full bg-canvas text-muted"
      >
        <IconComponent size={20} />
      </span>
      <div className="space-y-1">
        <p className="text-[13px] font-medium text-ink">{title}</p>
        <p className="mx-auto max-w-sm text-xs leading-5 text-muted">{description}</p>
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
