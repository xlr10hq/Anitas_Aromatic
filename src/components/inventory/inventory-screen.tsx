"use client";

import { useMemo, useState } from "react";
import { FactoryIcon } from "@solar-icons/react/bold-duotone";
import { MagnifierSlashIcon, UploadSquareIcon } from "@solar-icons/react/linear";

import { MasterBadge } from "@/components/masters/badges";
import {
  PackagingTransferDrawer,
  type PackagingTransferSaved,
} from "@/components/inventory/packaging-transfer-drawer";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn, type DataTableTab } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { PACKAGING_CATEGORY_LABELS } from "@/lib/masters";
import { packagingStockStatus } from "@/lib/procurement";
import type {
  FactoryPackagingBalanceGroup,
  FactoryPackagingBalanceItem,
} from "@/modules/procurement/types";
import type { PackagingMaterialListItem } from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

interface FactoryPackagingRow extends FactoryPackagingBalanceItem {
  location_id: string;
  location_name: string;
  supplier_name: string | null;
}

function toRows(groups: readonly FactoryPackagingBalanceGroup[]): FactoryPackagingRow[] {
  return groups.flatMap((group) =>
    group.items.map((item) => ({
      ...item,
      location_id: group.location_id,
      location_name: group.location_name,
      supplier_name: group.supplier_name,
    })),
  );
}

function getSearchText(row: FactoryPackagingRow): string {
  return [
    row.location_name,
    row.supplier_name,
    row.packaging_code,
    row.name,
    PACKAGING_CATEGORY_LABELS[row.category],
    String(row.reorder_point),
  ]
    .filter(Boolean)
    .join(" ");
}

export interface InventoryScreenProps {
  groups: FactoryPackagingBalanceGroup[];
  locations: StorageLocationRow[];
  packagingMaterials: PackagingMaterialListItem[];
  canTransfer: boolean;
  initialError: string | null;
}

export function InventoryScreen({
  groups,
  locations,
  packagingMaterials,
  canTransfer,
  initialError,
}: InventoryScreenProps) {
  const [error] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const rows = useMemo(() => toRows(groups), [groups]);

  const tabs = useMemo<readonly DataTableTab<FactoryPackagingRow>[]>(() => {
    const factoryTabs: DataTableTab<FactoryPackagingRow>[] = [
      { id: "all", label: `All factories (${rows.length})` },
    ];

    for (const group of groups) {
      factoryTabs.push({
        id: group.location_id,
        label: `${group.location_name} (${group.items.length})`,
        predicate: (row) => row.location_id === group.location_id,
      });
    }

    return factoryTabs;
  }, [groups, rows.length]);

  const filters = [
    {
      id: "shortage",
      label: "Shortages only",
      predicate: (row: FactoryPackagingRow) => row.available <= 0,
    },
    {
      id: "below-reorder",
      label: "Below reorder point",
      predicate: (row: FactoryPackagingRow) =>
        row.reorder_point > 0 && row.available < row.reorder_point,
    },
  ];

  const columns: DataTableColumn<FactoryPackagingRow>[] = [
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
      header: "Reserved",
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
        const status = packagingStockStatus(row.available, row.reorder_point);

        return <StatusPill tone={status.tone} label={status.label} />;
      },
    },
  ];

  function handleSaved(saved: PackagingTransferSaved) {
    setDrawerOpen(false);
    setNotice(
      `Sent ${saved.quantity} × ${saved.materialLabel} to ${saved.factoryName}. Transfer ${saved.result.transfer_id.slice(0, 8)}…`,
    );
  }

  const emptyState =
    rows.length === 0 ? (
      <EmptyState
        icon={FactoryIcon}
        title="No factory packaging yet"
        description="Send bottles, caps, labels and boxes to a manufacturer factory to see their balances here."
        action={
          canTransfer ? (
            <Button leadingIcon={UploadSquareIcon} onClick={() => setDrawerOpen(true)}>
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
    );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory"
        description="Packaging stock held at each manufacturer factory, with reorder thresholds and shortage signals."
        actions={
          canTransfer ? (
            <Button leadingIcon={UploadSquareIcon} onClick={() => setDrawerOpen(true)}>
              Send Packaging to Factory
            </Button>
          ) : null
        }
      />

      {error ? (
        <InlineNotice tone="critical" title="Could not load factory packaging">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      <DataTable
        label="Packaging at factories"
        columns={columns}
        rows={rows}
        getRowId={(row) => `${row.location_id}-${row.packaging_material_id}`}
        getSearchText={getSearchText}
        searchPlaceholder="Search factory, material or code"
        tabs={tabs}
        defaultTabId="all"
        tabVariant="segmented"
        filters={filters}
        emptyState={emptyState}
      />

      {drawerOpen ? (
        <PackagingTransferDrawer
          open
          locations={locations}
          packagingMaterials={packagingMaterials}
          onClose={() => setDrawerOpen(false)}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}
