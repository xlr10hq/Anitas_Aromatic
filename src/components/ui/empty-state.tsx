import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export type EmptyStateProps = {
  /** A 16px Solar icon — rendered inside the approved 28px circular badge. */
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
};

/**
 * DESIGN.md §3.3 — empty states use a 28×28px `rounded-full` solid circle
 * badge. The banned pattern is a bordered 36×36px square icon box.
 */
export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-2xl border border-hairline bg-surface px-6 py-12 text-center",
        className,
      )}
    >
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-action text-action-foreground">
        {icon}
      </span>
      <div>
        <p className="text-[13px] font-medium text-ink">{title}</p>
        <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-muted">{description}</p>
      </div>
      {action}
    </div>
  );
}
