"use client";

import { MagnifierIcon } from "@solar-icons/react/linear";
import { useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";

export type DataTableColumn<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Right-aligns the column and applies `tabular-nums`. */
  numeric?: boolean;
  headerClassName?: string;
  cellClassName?: string;
};

export type DataTableFilter<T> = {
  key: string;
  label: string;
  matches: (row: T) => boolean;
};

export type DataTableSearch<T> = {
  placeholder?: string;
  getText: (row: T) => string;
};

export type DataTableProps<T> = {
  columns: readonly DataTableColumn<T>[];
  rows: readonly T[];
  getRowKey: (row: T) => string;
  filters?: readonly DataTableFilter<T>[];
  search?: DataTableSearch<T>;
  emptyState?: ReactNode;
  isLoading?: boolean;
  onRowClick?: (row: T) => void;
  ariaLabel?: string;
};

const ALL_FILTER_KEY = "all";
const LOADING_ROW_COUNT = 5;

/**
 * DESIGN.md §6 — the only table wrapper allowed in the app: `rounded-2xl`
 * outer surface, `rounded-md` segmented filters, `rounded-lg` search input
 * and rows, sticky header, `tabular-nums` alignment, empty/loading states.
 */
export function DataTable<T>({
  columns,
  rows,
  getRowKey,
  filters,
  search,
  emptyState,
  isLoading = false,
  onRowClick,
  ariaLabel,
}: DataTableProps<T>) {
  const [activeFilter, setActiveFilter] = useState<string>(ALL_FILTER_KEY);
  const [query, setQuery] = useState("");

  const visibleRows = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const activeFilterConfig = filters?.find((filter) => filter.key === activeFilter);

    return rows.filter((row) => {
      if (activeFilterConfig && !activeFilterConfig.matches(row)) {
        return false;
      }

      if (!search || normalizedQuery.length === 0) {
        return true;
      }

      return search.getText(row).toLowerCase().includes(normalizedQuery);
    });
  }, [activeFilter, filters, query, rows, search]);

  const hasToolbar = Boolean(filters?.length) || Boolean(search);
  const columnCount = columns.length;

  return (
    <div className="rounded-2xl border border-hairline bg-surface">
      {hasToolbar ? (
        <div className="flex flex-col gap-3 border-b border-hairline p-3 sm:flex-row sm:items-center sm:justify-between">
          {filters?.length ? (
            <div className="flex flex-wrap items-center gap-1 rounded-md bg-canvas p-1">
              {[{ key: ALL_FILTER_KEY, label: "All" }, ...filters].map((filter) => {
                const isActive = activeFilter === filter.key;

                return (
                  <button
                    key={filter.key}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveFilter(filter.key)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25",
                      isActive
                        ? "bg-surface text-ink"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {filter.label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {search ? (
            <div className="relative sm:w-[240px]">
              <MagnifierIcon
                size={16}
                aria-hidden
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={search.placeholder ?? "Search"}
                aria-label={search.placeholder ?? "Search table"}
                className="w-full rounded-lg border border-hairline bg-canvas py-2 pl-8 pr-3 text-[13px] text-ink placeholder:text-muted focus:border-action focus:outline-none"
              />
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left" aria-label={ariaLabel}>
          <thead className="sticky top-0 z-10 bg-surface">
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    "whitespace-nowrap border-b border-hairline px-3 py-2.5 text-[11px] font-medium uppercase tracking-wider text-muted",
                    column.numeric && "text-right",
                    column.headerClassName,
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading
              ? Array.from({ length: LOADING_ROW_COUNT }, (_, rowIndex) => (
                  <tr key={`loading-${rowIndex}`} aria-hidden>
                    {columns.map((column) => (
                      <td key={column.key} className="border-b border-hairline px-3 py-3">
                        <div className="h-3 w-full max-w-[120px] animate-pulse rounded-md bg-canvas" />
                      </td>
                    ))}
                  </tr>
                ))
              : visibleRows.map((row) => (
                  <tr
                    key={getRowKey(row)}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={cn(
                      "border-b border-hairline last:border-b-0",
                      onRowClick && "cursor-pointer rounded-lg hover:bg-elevated",
                    )}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          "px-3 py-2.5 text-[13px] text-ink",
                          column.numeric && "text-right tabular-nums",
                          column.cellClassName,
                        )}
                      >
                        {column.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}

            {!isLoading && visibleRows.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="px-3 py-10 text-center">
                  {emptyState ?? (
                    <p className="text-[13px] text-muted">No records match the current filters.</p>
                  )}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
