"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { Icon } from "@solar-icons/react/lib/types";
import {
  ArrowRightIcon,
  BagIcon,
  BoxIcon,
  BoxMinimalisticIcon,
  ClipboardCheckIcon,
  ClipboardListIcon,
  MagnifierIcon,
  MapPointIcon,
  UsersGroupRoundedIcon,
  WidgetIcon,
} from "@solar-icons/react/linear";

import { StatusPill, type StatusTone } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import { PRIMARY_NAV } from "@/lib/navigation";
import { globalSearch } from "@/modules/search/global-search";
import type {
  GlobalSearchGroupKey,
  GlobalSearchResult,
} from "@/modules/search/types";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface PaletteItem {
  key: string;
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
  isActive?: boolean;
  icon?: Icon;
}

interface PaletteSection {
  key: string;
  label: string;
  icon: Icon;
  items: PaletteItem[];
}

const GROUP_META: ReadonlyArray<{
  key: GlobalSearchGroupKey;
  label: string;
  icon: Icon;
}> = [
  { key: "products", label: "Products / SKUs", icon: BoxIcon },
  { key: "packaging", label: "Packaging", icon: BoxMinimalisticIcon },
  { key: "locations", label: "Locations", icon: MapPointIcon },
  { key: "suppliers", label: "Suppliers", icon: ClipboardListIcon },
  { key: "buyers", label: "Buyers", icon: UsersGroupRoundedIcon },
  { key: "purchase_orders", label: "Purchase Orders", icon: ClipboardListIcon },
  { key: "orders", label: "Sales Orders", icon: BagIcon },
  { key: "grns", label: "Goods Receipt Notes", icon: ClipboardCheckIcon },
];

function humanizeBadge(value: string): string {
  return value
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function badgeTone(value: string): StatusTone {
  if (["cancelled", "expired", "out_of_stock"].includes(value)) {
    return "critical";
  }

  if (["draft", "pending", "partially_received", "due_soon"].includes(value)) {
    return "warning";
  }

  if (["approved", "sent", "closed", "dispatched", "healthy", "settled"].includes(value)) {
    return "healthy";
  }

  return "neutral";
}

/**
 * Global command bar summoned with `/` or Cmd/Ctrl+K. Debounced server search
 * with a monotonic request id so slow earlier keystrokes cannot overwrite the
 * newest result set.
 */
export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<GlobalSearchResult | null>(null);
  const [resultTerm, setResultTerm] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const requestIdRef = useRef(0);
  const itemRefs = useRef(new Map<string, HTMLButtonElement>());
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    setQuery("");
    setResult(null);
    setResultTerm("");
    setError(null);
    setLoading(false);
    setActiveIndex(0);
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    }

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = overflow;
      requestIdRef.current += 1;
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      requestIdRef.current += 1;
      return;
    }

    const term = query.trim();

    if (!term) {
      requestIdRef.current += 1;
      setResult(null);
      setResultTerm("");
      setError(null);
      setLoading(false);
      return;
    }

    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    const timer = window.setTimeout(() => {
      globalSearch({ query: term, limit_per_group: 5 })
        .then((response) => {
          if (requestId !== requestIdRef.current) {
            return;
          }

          if (response.error || !response.data) {
            setResult(null);
            setResultTerm("");
            setError(formatMasterError(response.error, "Global search failed."));
            return;
          }

          setResult(response.data);
          setResultTerm(term);
          setActiveIndex(0);
        })
        .catch((cause) => {
          if (requestId === requestIdRef.current) {
            setResult(null);
            setResultTerm("");
            setError(formatMasterError(cause, "Global search failed."));
          }
        })
        .finally(() => {
          if (requestId === requestIdRef.current) {
            setLoading(false);
          }
        });
    }, 280);

    return () => window.clearTimeout(timer);
  }, [open, query]);

  const sections = useMemo<PaletteSection[]>(() => {
    if (!query.trim()) {
      return [
        {
          key: "navigation",
          label: "Quick navigation",
          icon: WidgetIcon,
          items: PRIMARY_NAV.map((entry) => ({
            key: `nav-${entry.href}`,
            title: entry.label,
            subtitle: entry.description,
            href: entry.href,
            isActive: true,
            icon: entry.icon,
          })),
        },
      ];
    }

    if (!result || resultTerm !== query.trim()) {
      return [];
    }

    return GROUP_META.map((meta) => ({
      key: meta.key,
      label: meta.label,
      icon: meta.icon,
      items: result.groups[meta.key].map((item) => ({
        key: `${meta.key}-${item.id}`,
        title: item.title,
        subtitle: item.subtitle,
        href: item.href,
        badge: item.badge,
        isActive: item.is_active,
      })),
    })).filter((section) => section.items.length > 0);
  }, [query, result, resultTerm]);

  const flatItems = useMemo(
    () => sections.flatMap((section) => section.items),
    [sections],
  );

  const flatIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    flatItems.forEach((item, index) => map.set(item.key, index));
    return map;
  }, [flatItems]);

  useEffect(() => {
    setActiveIndex((current) =>
      flatItems.length === 0 ? 0 : Math.min(current, flatItems.length - 1),
    );
  }, [flatItems.length]);

  useEffect(() => {
    const item = flatItems[activeIndex];

    if (item) {
      itemRefs.current.get(item.key)?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex, flatItems]);

  function selectResult(href: string) {
    onClose();
    router.push(href);
  }

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((current) =>
        flatItems.length === 0 ? 0 : Math.min(flatItems.length - 1, current + 1),
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((current) => Math.max(0, current - 1));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = flatItems[activeIndex];

      if (item) {
        selectResult(item.href);
      }
    }
  }

  if (!mounted || !open) {
    return null;
  }

  const hasQuery = query.trim() !== "";
  const visibleResult =
    result && resultTerm === query.trim() ? result : null;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[10vh]">
      <div
        aria-hidden="true"
        className="animate-overlay-in absolute inset-0 bg-scrim backdrop-blur-sm"
        onMouseDown={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global search"
        className="animate-pop-in relative w-full max-w-2xl overflow-hidden rounded-card border border-hairline bg-surface shadow-drawer"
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
            onKeyDown={handleInputKeyDown}
            placeholder="Search SKUs, POs, orders, suppliers, buyers…"
            aria-label="Search records"
            maxLength={120}
            autoComplete="off"
            spellCheck={false}
            className="h-12 flex-1 bg-transparent text-sm text-ink placeholder:text-muted focus-visible:outline-none"
          />
          {loading ? (
            <span className="text-[10px] uppercase tracking-wider text-muted" aria-live="polite">
              Searching
            </span>
          ) : null}
          <kbd className="hidden rounded border border-hairline px-1.5 py-0.5 text-[10px] text-muted sm:block">
            Esc
          </kbd>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-1.5">
          {error ? (
            <div className="rounded-control border border-status-critical-line bg-status-critical-soft/40 px-3 py-3 text-[12px] text-status-critical">
              {error}
            </div>
          ) : null}

          {!error && sections.length === 0 && hasQuery && !loading ? (
            <p className="px-3 py-8 text-center text-xs text-muted">
              No products, POs, orders, suppliers or buyers match “{query.trim()}”.
            </p>
          ) : null}

          {!error && !hasQuery ? (
            <p className="px-3 pt-2 text-[11px] text-muted">
              Type to search products, packaging, locations, POs, orders, suppliers,
              buyers and GRNs.
            </p>
          ) : null}

          {sections.map((section) => {
            const SectionIcon = section.icon;

            return (
              <section key={section.key} aria-label={section.label} className="py-1">
                <div className="flex items-center gap-1.5 px-2.5 py-1 text-[10px] uppercase tracking-wider text-muted">
                  <SectionIcon aria-hidden="true" size={12} />
                  {section.label}
                  <span className="tnum ms-auto">{section.items.length}</span>
                </div>
                <ul role="listbox" aria-label={`${section.label} results`}>
                  {section.items.map((item) => {
                    const index = flatIndexByKey.get(item.key) ?? 0;
                    const isActive = index === activeIndex;
                    const ItemIcon = item.icon ?? SectionIcon;

                    return (
                      <li key={item.key} role="option" aria-selected={isActive}>
                        <button
                          type="button"
                          ref={(element) => {
                            if (element) {
                              itemRefs.current.set(item.key, element);
                            } else {
                              itemRefs.current.delete(item.key);
                            }
                          }}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => selectResult(item.href)}
                          className={cx(
                            "flex w-full items-center gap-3 rounded-control px-2.5 py-2 text-start transition-colors",
                            isActive ? "bg-elevated" : "hover:bg-elevated",
                          )}
                        >
                          <ItemIcon
                            aria-hidden="true"
                            size={15}
                            className="shrink-0 text-muted"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-xs font-medium text-ink">
                              {item.title}
                            </span>
                            <span className="block truncate text-[11px] text-muted">
                              {item.subtitle}
                            </span>
                          </span>
                          {item.badge ? (
                            <StatusPill
                              tone={badgeTone(item.badge)}
                              label={humanizeBadge(item.badge)}
                              className="tnum"
                            />
                          ) : null}
                          {item.isActive === false ? (
                            <StatusPill tone="neutral" label="Inactive" />
                          ) : null}
                          {isActive ? (
                            <ArrowRightIcon
                              aria-hidden="true"
                              size={14}
                              className="shrink-0 text-muted"
                            />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-2 text-[10px] text-muted">
          <span>
            {hasQuery
              ? visibleResult
                ? `${visibleResult.total_count} result${visibleResult.total_count === 1 ? "" : "s"}`
                : loading
                  ? "Searching…"
                  : "No results"
              : "Quick navigation"}
          </span>
          <span className="flex items-center gap-3">
            <span>↑↓ navigate</span>
            <span>↵ open</span>
            <span>esc close</span>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
