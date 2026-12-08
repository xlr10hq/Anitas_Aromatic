"use client";

import { FactoryIcon } from "@solar-icons/react/bold-duotone";
import { MagnifierSlashIcon, UploadSquareIcon } from "@solar-icons/react/linear";

import { MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn, type DataTableTab } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { PACKAGING_CATEGORY_LABELS } from "@/lib/masters";
import { inventoryStockStatus } from "@/lib/inventory";
import type { PackagingInventoryItem } from "@/modules/inventory/types";

const PAGE_CAP = 500;

function searchText(row: PackagingInventoryItem): string {
  return [
    row.packaging_code,
    row.name,
    row.location_name,
    row.supplier_name,
    PACKAGING_CATEGORY_LABELS[row.category],
  ]
    .filter(Boolean)
    .join(" ");
}

export interface PackagingFactoriesViewProps {
  rows: PackagingInventoryItem[];
  canTransfer: boolean;
  onTransfer: () => void;
}

export function PackagingFactoriesView({
  rows,
  canTransfer,
  onTransfer,
}: PackagingFactoriesViewProps) {
  const locations = Array.from(
    new Map(rows.map((row) => [row.location_id, row.location_name])).entries(),
  );

  const tabs: DataTableTab<PackagingInventoryItem>[] = [
    { id: "all", label: `All factories (${rows.length})` },
    ...locations.map(([locationId, locationName]) => ({
      id: locationId,
      label: `${locationName} (${rows.filter((row) => row.location_id === locationId).length})`,
      predicate: (row: PackagingInventoryItem) => row.location_id === locationId,
    })),
  ];

  const columns: DataTableColumn<PackagingInventoryItem>[] = [
    {
      id: "factory",
      header: "Factory Warehouse",
      cell: (row) => (
        <div className="max-w-[200px]">
          <p className="truncate text-[13px] font-medium text-ink">{row.location_name}</p>
          {row.supplier_name ? (
            <p className="truncate text-[11px] text-muted">{row.supplier_name}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: "material",
      header: "Packaging Material",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="tnum w-fit rounded-md border border-hairline bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-ink">
            {row.packaging_code}
          </span>
          <span className="block max-w-[220px] truncate text-[13px] text-ink">{row.name}</span>
        </div>
      ),
    },
    {
      id: "category",
      header: "Category",
      cell: (row) => <MasterBadge>{PACKAGING_CATEGORY_LABELS[row.category]}</MasterBadge>,
    },
    {
      id: "on_hand",
      header: "On Hand",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-ink">{row.on_hand}</span>,
    },
    {
      id: "reserved",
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
      id: "reorder",
      header: "Reorder Point",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-muted">{row.reorder_point}</span>,
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => {
        const status = inventoryStockStatus(row.available, row.available, row.low_stock);

        return <StatusPill tone={status.tone} label={status.label} />;
      },
    },
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] leading-5 text-muted">
          Packaging held at manufacturer factories. Send stock from the Main Office before a GRN
          or assembly needs it.
        </p>
        {canTransfer ? (
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={UploadSquareIcon}
            onClick={onTransfer}
          >
            Send Packaging to Factory
          </Button>
        ) : null}
      </div>

      {rows.length >= PAGE_CAP ? (
        <InlineNotice tone="warning" title={`Showing the first ${PAGE_CAP} packaging rows`}>
          Narrow the factory/material search before acting on a very large packaging catalogue.
        </InlineNotice>
      ) : null}

      <DataTable
        label="Packaging at factories"
        columns={columns}
        rows={rows}
        getRowId={(row) => `${row.location_id}-${row.packaging_material_id}`}
        getSearchText={searchText}
        searchPlaceholder="Search factory, material or code"
        tabs={tabs}
        defaultTabId="all"
        filters={[
          {
            id: "shortage",
            label: "Shortages only",
            predicate: (row) => row.available <= 0,
          },
          {
            id: "below-reorder",
            label: "Below reorder point",
            predicate: (row) => row.low_stock,
          },
        ]}
        emptyState={
          rows.length === 0 ? (
            <EmptyState
              icon={FactoryIcon}
              title="No factory packaging yet"
              description="Send bottles, caps, labels and boxes to a manufacturer factory to see their balances here."
              action={
                canTransfer ? (
                  <Button leadingIcon={UploadSquareIcon} onClick={onTransfer}>
                    Send Packaging to Factory
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <EmptyState
              icon={MagnifierSlashIcon}
              title="No packaging matches"
              description="Try another factory, clear the search, or remove the shortage filters."
            />
          )
        }
      />
    </div>
  );
}
