import type { ReactNode } from "react";

export type PageHeaderProps = {
  title: string;
  description: string;
  actions?: ReactNode;
};

/**
 * DESIGN.md §2 — 28px regular-weight page header with a 13px muted subtitle.
 * Heavy `font-extrabold` headings are intentionally avoided.
 */
export function PageHeader({ title, description, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[28px] font-normal leading-tight tracking-[-0.02em] text-ink">
          {title}
        </h1>
        <p className="mt-1 text-[13px] text-muted">{description}</p>
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </header>
  );
}
