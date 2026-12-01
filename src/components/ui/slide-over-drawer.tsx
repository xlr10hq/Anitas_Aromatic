"use client";

import { CloseCircleIcon } from "@solar-icons/react/linear";
import { useEffect, useId, type ReactNode } from "react";

import { cn } from "@/lib/cn";

export type SlideOverDrawerProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Panel width: 500px (`md`) or 720px (`lg`). */
  width?: "md" | "lg";
};

const WIDTH_CLASSES: Record<NonNullable<SlideOverDrawerProps["width"]>, string> = {
  md: "sm:max-w-[500px]",
  lg: "sm:max-w-[720px]",
};

/**
 * DESIGN.md §6 — right-anchored `rounded-2xl` panel with backdrop, title /
 * subtitle header, scrollable body, and sticky footer actions.
 */
export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = "md",
}: SlideOverDrawerProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    const previousOverflow = document.body.style.overflow;

    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        aria-hidden
        onClick={onClose}
        className="absolute inset-0 bg-canvas/70 backdrop-blur-sm"
      />

      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cn(
          "relative flex h-full w-full flex-col bg-surface sm:m-2 sm:h-[calc(100%-1rem)] sm:rounded-2xl sm:border sm:border-hairline",
          WIDTH_CLASSES[width],
        )}
      >
        <header className="flex items-start justify-between gap-3 border-b border-hairline px-4 py-3">
          <div className="min-w-0">
            <h2 id={titleId} className="truncate text-[16px] font-medium text-ink">
              {title}
            </h2>
            {subtitle ? <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="shrink-0 rounded-lg p-1 text-muted transition-colors hover:bg-elevated hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25"
          >
            <CloseCircleIcon size={20} aria-hidden />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4">{children}</div>

        {footer ? (
          <footer className="flex items-center justify-end gap-2 border-t border-hairline px-4 py-3">
            {footer}
          </footer>
        ) : null}
      </section>
    </div>
  );
}
