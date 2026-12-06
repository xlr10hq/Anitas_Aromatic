"use client";

import { BoxMinimalisticIcon } from "@solar-icons/react/bold-duotone";
import { MagnifierSlashIcon } from "@solar-icons/react/linear";

import { MasterBadge } from "@/components/masters/badges";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { formatDateOnly } from "@/lib/masters";
import {
  EXPIRY_STATUS_LABELS,
  EXPIRY_STATUS_TONES,
  inventoryStockStatus,
} from "@/lib/inventory";
import type { FinishedGoodsInventoryItem } from "@/modules/inventory/types";

const PAGE_CAP = 500;

function searchText(row: FinishedGoodsInventoryItem): string {
  return [row.sku_code, row.name, row.batch_number, row.location_name]
    .filter(Boolean)
    .join(" ");
}

export interface FinishedGoodsViewProps {
  rows: FinishedGoodsInventoryItem[];
}

export function FinishedGoodsView({ rows }: FinishedGoodsViewProps) {
  const columns: DataTableColumn<FinishedGoodsInventoryItem>[] = [
    {
      id: "item",
      header: "Product",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="tnum w-fit rounded-md border border-hairline bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-ink">
            {row.sku_code}
          </span>
          <span className="block max-w-[220px] truncate text-[13px] text-ink">{row.name}</span>
          <MasterBadge className="w-fit">
            {row.product_type === "combo_kit"
              ? "Combo Kit"
              : row.product_type === "kit_only_item"
                ? "Kit Component"
                : "Single Product"}
          </MasterBadge>
        </div>
      ),
    },
    {
      id: "location",
      header: "Location",
      cell: (row) => (
        <span className="block max-w-[180px] truncate text-[13px] text-muted">
          {row.location_name}
        </span>
      ),
    },
    {
      id: "batch",
      header: "Batch",
      cell: (row) => (
        <div>
          <p className="tnum text-[13px] text-ink">{row.batch_number}</p>
          {row.mfg_date ? (
            <p className="tnum text-[11px] text-muted">Mfg {formatDateOnly(row.mfg_date)}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "expiry",
      header: "Expiry",
      cell: (row) => (
        <div className="space-y-1">
          <p className="tnum text-[13px] text-ink">{formatDateOnly(row.expiry_date)}</p>
          {row.expiry_status !== "healthy" ? (
            <StatusPill
              tone={EXPIRY_STATUS_TONES[row.expiry_status]}
              label={EXPIRY_STATUS_LABELS[row.expiry_status]}
            />
          ) : null}
        </div>
      ),
    },
    {
      id: "on_hand",
      header: "Total",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-ink">{row.on_hand}</span>,
    },
    {
      id: "allocated",
      header: "Allocated",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-muted">{row.reserved}</span>,
    },
    {
      id: "available",
      header: "Available",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] font-medium text-ink">{row.available}</span>
      ),
    },
    {
      id: "sku_available",
      header: "SKU Available",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] text-muted">{row.sku_total_available}</span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => {
        const status = inventoryStockStatus(row.available, row.sku_total_available, row.low_stock);

        return <StatusPill tone={status.tone} label={status.label} />;
      },
    },
  ];

  return (
    <div className="space-y-3">
      {rows.length >= PAGE_CAP ? (
        <InlineNotice tone="warning" title={`Showing the first ${PAGE_CAP} batch rows`}>
          The Main Office batch list is capped. Narrow it with the search or expiry/low-stock
          filters before acting on a very large catalogue.
        </InlineNotice>
      ) : null}

      <DataTable
        label="Finished goods inventory"
        columns={columns}
        rows={rows}
        getRowId={(row) => `${row.location_id}-${row.batch_id}`}
        getSearchText={searchText}
        searchPlaceholder="Search SKU, product or batch"
        filters={[
          {
            id: "expiring",
            label: "Expiring ≤ 60 days",
            predicate: (row) => row.expiry_status === "expiring_soon",
          },
          {
            id: "expired",
            label: "Expired",
            predicate: (row) => row.expiry_status === "expired",
          },
          {
            id: "low",
            label: "Low stock",
            predicate: (row) => row.low_stock,
          },
        ]}
        emptyState={
          rows.length === 0 ? (
            <EmptyState
              icon={BoxMinimalisticIcon}
              title="No finished goods at the Main Office"
              description="Receive a purchase order through Gate 2 to create batch balances here."
            />
          ) : (
            <EmptyState
              icon={MagnifierSlashIcon}
              title="No batches match"
              description="Try another SKU, batch, expiry window or clear the low-stock filter."
            />
          )
        }
      />
    </div>
  );
}
