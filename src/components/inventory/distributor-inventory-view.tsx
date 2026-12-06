"use client";

import { UsersGroupRoundedIcon } from "@solar-icons/react/bold-duotone";
import { MagnifierSlashIcon } from "@solar-icons/react/linear";

import { MasterBadge } from "@/components/masters/badges";
import { DataTable, type DataTableColumn, type DataTableTab } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { formatDateOnly } from "@/lib/masters";
import { EXPIRY_STATUS_LABELS, EXPIRY_STATUS_TONES } from "@/lib/inventory";
import type { DistributorInventoryItem } from "@/modules/inventory/types";

const PAGE_CAP = 500;

function searchText(row: DistributorInventoryItem): string {
  return [row.buyer_name, row.location_name, row.sku_code, row.name, row.batch_number]
    .filter(Boolean)
    .join(" ");
}

export interface DistributorInventoryViewProps {
  rows: DistributorInventoryItem[];
}

export function DistributorInventoryView({ rows }: DistributorInventoryViewProps) {
  const locations = Array.from(
    new Map(rows.map((row) => [row.location_id, row.location_name])).entries(),
  );

  const tabs: DataTableTab<DistributorInventoryItem>[] = [
    { id: "all", label: `All consignments (${rows.length})` },
    ...locations.map(([locationId, locationName]) => ({
      id: locationId,
      label: `${locationName} (${rows.filter((row) => row.location_id === locationId).length})`,
      predicate: (row: DistributorInventoryItem) => row.location_id === locationId,
    })),
  ];

  const columns: DataTableColumn<DistributorInventoryItem>[] = [
    {
      id: "distributor",
      header: "Distributor",
      cell: (row) => (
        <div className="max-w-[200px]">
          <p className="truncate text-[13px] font-medium text-ink">
            {row.buyer_name ?? row.location_name}
          </p>
          <p className="truncate text-[11px] text-muted">{row.location_name}</p>
        </div>
      ),
    },
    {
      id: "item",
      header: "Product",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="tnum w-fit rounded-md border border-hairline bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-ink">
            {row.sku_code}
          </span>
          <span className="block max-w-[220px] truncate text-[13px] text-ink">{row.name}</span>
        </div>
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
      id: "type",
      header: "Held At",
      cell: () => <MasterBadge>Distributor Consignment</MasterBadge>,
    },
  ];

  return (
    <div className="space-y-3">
      {rows.length >= PAGE_CAP ? (
        <InlineNotice tone="warning" title={`Showing the first ${PAGE_CAP} consignment rows`}>
          Narrow the distributor tab or search before acting on a very large consignment list.
        </InlineNotice>
      ) : null}

      <DataTable
        label="Distributor consignment inventory"
        columns={columns}
        rows={rows}
        getRowId={(row) => `${row.location_id}-${row.batch_id}`}
        getSearchText={searchText}
        searchPlaceholder="Search distributor, SKU, product or batch"
        tabs={tabs}
        defaultTabId="all"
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
        ]}
        emptyState={
          rows.length === 0 ? (
            <EmptyState
              icon={UsersGroupRoundedIcon}
              title="No distributor consignment stock"
              description="Transfer finished-goods batches to a distributor to see their consignment balances here."
            />
          ) : (
            <EmptyState
              icon={MagnifierSlashIcon}
              title="No consignment rows match"
              description="Try another distributor, product or expiry filter."
            />
          )
        }
      />
    </div>
  );
}
