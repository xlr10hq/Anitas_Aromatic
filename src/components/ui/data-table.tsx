"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  AltArrowLeftIcon,
  AltArrowRightIcon,
  CloseCircleIcon,
  MagnifierIcon,
} from "@solar-icons/react/linear";

import { cx } from "@/lib/cx";

export type DataTableAlign = "start" | "end";

export interface DataTableColumn<T> {
  id: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** `end` right-aligns and applies tabular numerals (quantities, ₹ values). */
  align?: DataTableAlign;
  /** Keeps the column pinned to the start edge during horizontal scroll. */
  sticky?: boolean;
  className?: string;
}

export interface DataTableTab<T> {
  id: string;
  label: string;
  /** Optional row predicate so tabs actually segment the data set. */
  predicate?: (row: T) => boolean;
}

export interface DataTableFilter<T> {
  id: string;
  label: string;
  predicate: (row: T) => boolean;
}

export type DataTableTabVariant = "segmented" | "pills";

export interface DataTableProps<T> {
  /** Screen-reader caption for the table. */
  label: string;
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T) => string;
  /** Enables the search field; return every searchable value for a row. */
  getSearchText?: (row: T) => string;
  searchPlaceholder?: string;
  tabs?: readonly DataTableTab<T>[];
  defaultTabId?: string;
  /** `segmented` for grouped views, `pills` for single-select quick filters. */
  tabVariant?: DataTableTabVariant;
  filters?: readonly DataTableFilter<T>[];
  /** Makes every body row clickable and keyboard-activatable. */
  onRowClick?: (row: T) => void;
  emptyState: ReactNode;
  pageSize?: number;
  maxHeightClassName?: string;
}

const DEFAULT_PAGE_SIZE = 10;

/**
 * BoardUI segment table: tabs, chips, search, sticky header, pagination and an
 * empty-state slot. Filtering is local so any screen can stay a Server
 * Component and hand over plain rows.
 */
export function DataTable<T>({
  label,
  columns,
  rows,
  getRowId,
  getSearchText,
  searchPlaceholder = "Search",
  tabs,
  defaultTabId,
  tabVariant = "segmented",
  filters,
  onRowClick,
  emptyState,
  pageSize = DEFAULT_PAGE_SIZE,
  maxHeightClassName = "max-h-[65vh]",
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [activeTabId, setActiveTabId] = useState(defaultTabId ?? tabs?.[0]?.id ?? "");
  const [activeFilterIds, setActiveFilterIds] = useState<readonly string[]>([]);
  const [page, setPage] = useState(1);

  const activeTab = tabs?.find((tab) => tab.id === activeTabId);
  const activeFilters = useMemo(
    () => (filters ?? []).filter((filter) => activeFilterIds.includes(filter.id)),
    [filters, activeFilterIds],
  );
  const normalizedQuery = query.trim().toLowerCase();

  const filteredRows = useMemo(() => {
    return rows.filter((row) => {
      if (activeTab?.predicate && !activeTab.predicate(row)) {
        return false;
      }
      if (!activeFilters.every((filter) => filter.predicate(row))) {
        return false;
      }
      if (normalizedQuery && getSearchText) {
        return getSearchText(row).toLowerCase().includes(normalizedQuery);
      }
      return true;
    });
  }, [rows, activeTab, activeFilters, normalizedQuery, getSearchText]);

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageStart = (currentPage - 1) * pageSize;
  const visibleRows = filteredRows.slice(pageStart, pageStart + pageSize);

  function selectTab(tabId: string) {
    setActiveTabId(tabId);
    setPage(1);
  }

  function toggleFilter(filterId: string) {
    setActiveFilterIds((current) =>
      current.includes(filterId) ? current.filter((id) => id !== filterId) : [...current, filterId],
    );
    setPage(1);
  }

  function updateQuery(value: string) {
    setQuery(value);
    setPage(1);
  }

  return (
    <section
      aria-label={label}
      className="overflow-hidden rounded-card border border-hairline bg-surface"
    >
      <div className="flex flex-col gap-3 border-b border-hairline px-4 py-3">
        {tabs && tabs.length > 0 ? (
          <div
            role="group"
            aria-label={`${label} segments`}
            className={cx(
              "flex w-fit max-w-full flex-wrap items-center gap-1.5",
              tabVariant === "segmented" &&
                "rounded-full border border-hairline bg-canvas p-1",
            )}
          >
            {tabs.map((tab) => {
              const isActive = tab.id === activeTab?.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => selectTab(tab.id)}
                  className={cx(
                    "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                    tabVariant === "pills"
                      ? cx(
                          "border",
                          isActive
                            ? "border-ink/20 bg-elevated text-ink shadow-sm"
                            : "border-hairline bg-surface text-muted hover:text-ink",
                        )
                      : cx(
                          isActive
                            ? "bg-elevated text-ink shadow-sm"
                            : "text-muted hover:text-ink",
                        ),
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {getSearchText ? (
            <div className="relative min-w-[220px] flex-1">
              <MagnifierIcon
                aria-hidden="true"
                size={16}
                className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => updateQuery(event.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="h-9 w-full rounded-control border border-hairline bg-canvas ps-9 pe-8 text-[13px] text-ink placeholder:text-muted focus:border-ink/30 focus-visible:outline-none"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => updateQuery("")}
                  aria-label="Clear search"
                  className="absolute end-2 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full text-muted hover:bg-elevated hover:text-ink"
                >
                  <CloseCircleIcon aria-hidden="true" size={14} />
                </button>
              ) : null}
            </div>
          ) : null}

          {filters && filters.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {filters.map((filter) => {
                const isActive = activeFilterIds.includes(filter.id);
                return (
                  <button
                    key={filter.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => toggleFilter(filter.id)}
                    className={cx(
                      "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                      isActive
                        ? "border-ink/20 bg-elevated text-ink"
                        : "border-hairline bg-surface text-muted hover:text-ink",
                    )}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      <div className={cx("overflow-auto", maxHeightClassName)}>
        <table className="w-full min-w-[760px] border-collapse text-[13px]">
          <caption className="sr-only">{label}</caption>
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-hairline">
              {columns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  className={cx(
                    "whitespace-nowrap px-4 py-2.5 text-start text-[11px] font-medium uppercase tracking-wider text-muted",
                    column.align === "end" && "text-end",
                    column.sticky && "sticky start-0 z-20 bg-surface",
                    column.className,
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="p-0">
                  {emptyState}
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => (
                <tr
                  key={getRowId(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  tabIndex={onRowClick ? 0 : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.target !== event.currentTarget) {
                            return;
                          }

                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onRowClick(row);
                          }
                        }
                      : undefined
                  }
                  className={cx(
                    "border-b border-hairline/70 transition-colors last:border-b-0",
                    onRowClick &&
                      "cursor-pointer hover:bg-canvas focus-visible:bg-canvas focus-visible:outline-none",
                  )}
                >
                  {columns.map((column) => (
                    <td
                      key={column.id}
                      className={cx(
                        "whitespace-nowrap px-4 py-3 text-[13px] text-ink",
                        column.align === "end" && "tnum text-end",
                        column.sticky && "sticky start-0 z-[1] bg-surface",
                        column.className,
                      )}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline px-4 py-2.5">
        <p className="tnum text-[11px] text-muted">
          {filteredRows.length} of {rows.length} records
        </p>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={currentPage <= 1}
            aria-label="Previous page"
            className="grid size-7 place-items-center rounded-control border border-hairline text-muted transition-colors hover:text-ink disabled:opacity-40"
          >
            <AltArrowLeftIcon aria-hidden="true" size={14} />
          </button>
          <span className="tnum px-1 text-[11px] text-muted">
            Page {currentPage} of {pageCount}
          </span>
          <button
            type="button"
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            disabled={currentPage >= pageCount}
            aria-label="Next page"
            className="grid size-7 place-items-center rounded-control border border-hairline text-muted transition-colors hover:text-ink disabled:opacity-40"
          >
            <AltArrowRightIcon aria-hidden="true" size={14} />
          </button>
        </div>
      </div>
    </section>
  );
}
