"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ClipboardAddIcon, MagnifierSlashIcon } from "@solar-icons/react/linear";

import { GrnDetailDrawer } from "@/components/buying/grn-detail-drawer";
import { MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { TextInput } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatDateOnly } from "@/lib/masters";
import { GRN_PAGE_SIZE, PO_TYPE_LABELS } from "@/lib/procurement";
import type { GrnListItem } from "@/modules/procurement/types";
import type { PoType } from "@/types/database";

export interface GrnHistoryPanelProps {
  grns: GrnListItem[];
  initialSearch: string;
  initialType: PoType | "";
  initialOffset: number;
  hasMore: boolean;
  offsetCapped: boolean;
  atCap: boolean;
  canReceive: boolean;
  error: string | null;
  onLogGrn: () => void;
}

function buildGrnQuery(search: string, type: PoType | "", offset: number): string {
  const params = new URLSearchParams();
  const trimmed = search.trim();

  if (trimmed) {
    params.set("gq", trimmed);
  }

  if (type) {
    params.set("gtype", type);
  }

  if (offset > 0) {
    params.set("goffset", String(offset));
  }

  return params.toString();
}

export function GrnHistoryPanel({
  grns,
  initialSearch,
  initialType,
  initialOffset,
  hasMore,
  offsetCapped,
  atCap,
  canReceive,
  error,
  onLogGrn,
}: GrnHistoryPanelProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [search, setSearch] = useState(initialSearch);
  const [type, setType] = useState<PoType | "">(initialType);
  const [detailId, setDetailId] = useState<string | null>(null);
  const lastPushedSearchRef = useRef(initialSearch);
  const lastPushedTypeRef = useRef<PoType | "">(initialType);

  useEffect(() => {
    if (
      initialSearch === lastPushedSearchRef.current &&
      initialType === lastPushedTypeRef.current
    ) {
      return;
    }

    setSearch(initialSearch);
    setType(initialType);
    lastPushedSearchRef.current = initialSearch;
    lastPushedTypeRef.current = initialType;
  }, [initialSearch, initialType]);

  // Preserve the PO filters (`q`, `status`) while changing GRN filters.
  function navigate(nextSearch: string, nextType: PoType | "", nextOffset: number): void {
    const params = new URLSearchParams(window.location.search);
    params.delete("gq");
    params.delete("gtype");
    params.delete("goffset");

    const next = new URLSearchParams(buildGrnQuery(nextSearch, nextType, nextOffset));

    for (const [key, value] of next.entries()) {
      params.set(key, value);
    }

    const query = params.toString();
    lastPushedSearchRef.current = nextSearch.trim();
    lastPushedTypeRef.current = nextType;
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  useEffect(() => {
    const next = buildGrnQuery(search, type, 0);
    const applied = buildGrnQuery(initialSearch, initialType, 0);

    if (next === applied) {
      return;
    }

    const timer = window.setTimeout(() => {
      navigate(search, type, 0);
    }, 350);

    return () => window.clearTimeout(timer);
    // `navigate` is intentionally excluded: it only reads router/pathname.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, type, initialSearch, initialType]);

  const columns: DataTableColumn<GrnListItem>[] = [
    {
      id: "grn",
      header: "GRN Number",
      cell: (row) => (
        <span className="tnum rounded-md border border-hairline bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-ink">
          {row.grn_number}
        </span>
      ),
    },
    {
      id: "received",
      header: "Receipt Date",
      cell: (row) => (
        <span className="tnum text-[13px] text-ink">{formatDateOnly(row.received_date)}</span>
      ),
    },
    {
      id: "po",
      header: "Purchase Order",
      cell: (row) => (
        <div className="max-w-[200px]">
          <p className="tnum truncate text-[13px] text-ink">{row.po_number ?? "—"}</p>
          {row.po_type ? <MasterBadge>{PO_TYPE_LABELS[row.po_type]}</MasterBadge> : null}
        </div>
      ),
    },
    {
      id: "supplier",
      header: "Manufacturer",
      cell: (row) => (
        <span className="block max-w-[200px] truncate text-[13px] text-muted">
          {row.supplier_name ?? "—"}
        </span>
      ),
    },
    {
      id: "received_qty",
      header: "Received",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-ink">{row.received_qty_total}</span>,
    },
    {
      id: "damaged",
      header: "Damaged + Wastage",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] text-muted">
          {row.damaged_qty_total + row.packaging_wastage_qty_total}
        </span>
      ),
    },
    {
      id: "items",
      header: "Lines",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-muted">{row.item_count}</span>,
    },
    {
      id: "status",
      header: "Status",
      cell: () => <StatusPill tone="healthy" label="Posted" />,
    },
    {
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <button
          type="button"
          onClick={() => setDetailId(row.id)}
          className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
        >
          Audit
        </button>
      ),
    },
  ];

  const hasFilters = Boolean(search.trim() || type);
  const rangeStart = grns.length === 0 ? 0 : initialOffset + 1;
  const rangeEnd = initialOffset + grns.length;

  return (
    <div className="space-y-3">
      <section
        aria-label="GRN filters"
        className="space-y-2 rounded-card border border-hairline bg-surface px-4 py-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <TextInput
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search GRN, invoice, PO or manufacturer"
            aria-label="Search goods receipt notes"
            maxLength={200}
            className="h-9 min-w-[240px] flex-1"
          />

          <div
            role="group"
            aria-label="GRN type"
            className="flex w-fit items-center gap-1 rounded-full border border-hairline bg-canvas p-1"
          >
            {[
              { id: "" as const, label: "All" },
              { id: "finished_goods" as const, label: "Finished Goods" },
              { id: "packaging" as const, label: "Packaging" },
            ].map((tab) => {
              const isActive = type === tab.id;

              return (
                <button
                  key={tab.id || "all"}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setType(tab.id)}
                  className={cx(
                    "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                    isActive
                      ? "bg-elevated text-ink shadow-sm"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {hasFilters ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearch("");
                setType("");
              }}
            >
              Clear filters
            </Button>
          ) : null}

          {canReceive ? (
            <Button
              size="sm"
              leadingIcon={ClipboardAddIcon}
              onClick={onLogGrn}
              className="ms-auto"
            >
              Log GRN
            </Button>
          ) : null}
        </div>

        <p className="text-[11px] leading-5 text-muted">
          Search and type filter the server list. Batch numbers, expiry dates and packaging
          deductions are in the audit drawer.
        </p>
      </section>

      {offsetCapped ? (
        <InlineNotice tone="warning" title="Deep paging is limited to 5,000 GRNs">
          Narrow the results with search, the type filter or a linked purchase order rather than
          paging further.
        </InlineNotice>
      ) : null}

      {/* Filters are server-backed above, so DataTable's empty toolbar is hidden. */}
      <div className="[&>section>div:first-child]:hidden">
        <DataTable
          key={`${initialSearch}:${initialType}:${initialOffset}`}
          label="Goods receipt notes"
          columns={columns}
          rows={grns}
          getRowId={(row) => row.id}
          pageSize={GRN_PAGE_SIZE}
          emptyState={
            error && grns.length === 0 ? (
              <EmptyState
                icon={MagnifierSlashIcon}
                title="Could not load goods receipt notes"
                description={error}
                action={
                  <Button variant="secondary" size="sm" onClick={() => router.refresh()}>
                    Try again
                  </Button>
                }
              />
            ) : hasFilters ? (
              <EmptyState
                icon={MagnifierSlashIcon}
                title="No GRNs match these filters"
                description="Try another GRN number, invoice, PO or manufacturer."
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearch("");
                      setType("");
                    }}
                  >
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState
                icon={ClipboardAddIcon}
                title="No goods receipts yet"
                description="Post a GRN from a sent purchase order or the Quick Receive action."
                action={
                  canReceive ? (
                    <Button leadingIcon={ClipboardAddIcon} onClick={onLogGrn}>
                      Log GRN
                    </Button>
                  ) : undefined
                }
              />
            )
          }
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-hairline bg-surface px-4 py-2.5">
        <p className="tnum text-[11px] text-muted">
          {grns.length === 0
            ? "No rows on this page"
            : `Showing ${rangeStart}–${rangeEnd}${hasMore ? "+" : ""}`}
        </p>
        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            disabled={initialOffset === 0}
            onClick={() => navigate(search, type, Math.max(0, initialOffset - GRN_PAGE_SIZE))}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!hasMore || atCap}
            onClick={() => navigate(search, type, initialOffset + GRN_PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      </div>

      {detailId ? (
        <GrnDetailDrawer open grnId={detailId} onClose={() => setDetailId(null)} />
      ) : null}
    </div>
  );
}
