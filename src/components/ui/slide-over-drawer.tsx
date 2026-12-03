"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CloseIcon } from "@solar-icons/react/linear";

import { cx } from "@/lib/cx";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

export type DrawerSize = "md" | "lg";

export interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  /** Blocks Escape, backdrop and the close button while a save is in flight. */
  closeDisabled?: boolean;
  title: string;
  description?: string;
  eyebrow?: string;
  size?: DrawerSize;
  children: ReactNode;
  footer?: ReactNode;
}

const SIZES: Record<DrawerSize, string> = {
  md: "max-w-[500px]",
  lg: "max-w-[720px]",
};

/**
 * Right-anchored BoardUI slide-over: 500px (md) / 720px (lg), blurred scrim,
 * sticky header + footer, Escape close and a contained tab loop.
 */
export function SlideOverDrawer({
  open,
  onClose,
  closeDisabled = false,
  title,
  description,
  eyebrow,
  size = "md",
  children,
  footer,
}: SlideOverDrawerProps) {
  const [mounted, setMounted] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  // Callbacks/handlers that change identity on every parent render must not be
  // dependencies of the focus effect: re-running it would steal focus back to
  // the first field on every keystroke.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closeDisabledRef = useRef(closeDisabled);
  closeDisabledRef.current = closeDisabled;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const { overflow, paddingInlineEnd } = document.body.style;
    const scrollbarGap = window.innerWidth - document.documentElement.clientWidth;

    document.body.style.overflow = "hidden";
    if (scrollbarGap > 0) {
      document.body.style.paddingInlineEnd = `${scrollbarGap}px`;
    }

    const panel = panelRef.current;
    const firstFocusable = panel?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
    (firstFocusable ?? panel)?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (closeDisabledRef.current) {
          event.preventDefault();
          return;
        }
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== "Tab" || !panel) {
        return;
      }

      const focusable = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = document.activeElement;

      if (event.shiftKey && (active === first || active === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = overflow;
      document.body.style.paddingInlineEnd = paddingInlineEnd;
      previouslyFocused?.focus();
    };
    // Intentionally only `open`: initial focus/scroll-lock runs on open, not on
    // every parent render. Latest handlers are read from refs above.
  }, [open]);

  if (!mounted || !open) {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div
        aria-hidden="true"
        className="animate-overlay-in absolute inset-0 bg-scrim backdrop-blur-sm"
        onMouseDown={() => {
          if (!closeDisabled) {
            onClose();
          }
        }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={cx(
          "animate-drawer-in absolute inset-y-2 end-2 flex w-[calc(100%-1rem)] flex-col overflow-hidden rounded-2xl border border-hairline bg-surface shadow-drawer outline-none",
          SIZES[size],
        )}
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 rounded-t-2xl border-b border-hairline bg-surface/85 px-6 py-4 backdrop-blur-xl">
          <div className="min-w-0 space-y-1">
            {eyebrow ? (
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted">{eyebrow}</p>
            ) : null}
            <h2 id={titleId} className="text-base font-semibold text-ink">
              {title}
            </h2>
            {description ? (
              <p id={descriptionId} className="text-xs leading-5 text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!closeDisabled) {
                onClose();
              }
            }}
            disabled={closeDisabled}
            aria-label="Close panel"
            className="-me-2 grid size-8 shrink-0 place-items-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink disabled:pointer-events-none disabled:opacity-40"
          >
            <CloseIcon aria-hidden="true" size={16} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>

        {footer ? (
          <footer className="sticky bottom-0 z-10 flex items-center justify-end gap-2 rounded-b-2xl border-t border-hairline bg-surface/85 px-6 py-4 backdrop-blur-xl">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
