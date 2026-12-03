import type { ReactNode } from "react";

export interface PageHeaderProps {
  /** Small uppercase context line above the title (e.g. "Master data"). */
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}

/** Shared screen heading so every module route starts on the same baseline. */
export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 space-y-1.5">
        {eyebrow ? (
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-[28px] font-normal leading-tight tracking-[-0.02em] text-ink sm:text-[30px]">
          {title}
        </h1>
        <p className="max-w-2xl text-[13px] leading-6 text-muted">{description}</p>
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </div>
  );
}
