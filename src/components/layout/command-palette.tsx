"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import {
  ArrowRightIcon,
  MagnifierIcon,
} from "@solar-icons/react/linear";

import { cx } from "@/lib/cx";
import { PRIMARY_NAV } from "@/lib/navigation";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Global command bar summoned with `/`. Results are the real primary routes —
 * no placeholder rows — and selecting one navigates with the App Router.
 */
export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const results = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return PRIMARY_NAV;
    }
    return PRIMARY_NAV.filter((item) =>
      `${item.label} ${item.description}`.toLowerCase().includes(normalized),
    );
  }, [query]);

  useEffect(() => {
    if (!open) {
      return;
    }

    setQuery("");
    setActiveIndex(0);
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = overflow;
    };
  }, [open, onClose]);

  function selectResult(href: string) {
    onClose();
    router.push(href);
  }

  if (!mounted || !open) {
    return null;
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]">
      <div
        aria-hidden="true"
        className="animate-overlay-in absolute inset-0 bg-scrim backdrop-blur-sm"
        onMouseDown={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global search"
        className="animate-pop-in relative w-full max-w-xl overflow-hidden rounded-card border border-hairline bg-surface shadow-drawer"
      >
        <div className="flex items-center gap-2.5 border-b border-hairline px-4">
          <MagnifierIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActiveIndex((current) => Math.min(results.length - 1, current + 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActiveIndex((current) => Math.max(0, current - 1));
              } else if (event.key === "Enter") {
                event.preventDefault();
                const result = results[activeIndex];
                if (result) {
                  selectResult(result.href);
                }
              }
            }}
            placeholder="Search modules and records…"
            aria-label="Search modules"
            className="h-12 flex-1 bg-transparent text-sm text-ink placeholder:text-muted focus-visible:outline-none"
          />
          <kbd className="hidden rounded border border-hairline px-1.5 py-0.5 text-[10px] text-muted sm:block">
            Esc
          </kbd>
        </div>

        <ul role="listbox" aria-label="Results" className="max-h-80 overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <li className="px-3 py-6 text-center text-xs text-muted">
              No module matches “{query.trim()}”.
            </li>
          ) : (
            results.map((item, index) => {
              const isActive = index === activeIndex;
              return (
                <li key={item.href} role="option" aria-selected={isActive}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => selectResult(item.href)}
                    className={cx(
                      "flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-start transition-colors",
                      isActive ? "bg-elevated" : "hover:bg-elevated",
                    )}
                  >
                    <item.icon aria-hidden="true" size={16} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium text-ink">{item.label}</span>
                      <span className="block truncate text-[11px] text-muted">{item.description}</span>
                    </span>
                    {isActive ? (
                      <ArrowRightIcon aria-hidden="true" size={14} className="shrink-0 text-muted" />
                    ) : null}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
