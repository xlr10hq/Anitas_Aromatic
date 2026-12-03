"use client";

import { BoxMinimalisticIcon } from "@solar-icons/react/linear";

import { PageHeader } from "@/components/layout/page-header";
import {
  DataTable,
  type DataTableColumn,
  type DataTableFilter,
  type DataTableTab,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";

const EXPIRING_WINDOW_DAYS = 60;
const LOW_STOCK_THRESHOLD = 10;

interface StockRow {
  id: string;
  item: string;
  sku: string;
  location: string;
  batch: string;
  expiryDate: string;
  onHand: number;
}

const rows: readonly StockRow[] = [];

const columns: readonly DataTableColumn<StockRow>[] = [
  {
    id: "item",
    header: "Item",
    cell: (row) => (
      <span className="block">
        <span className="block font-medium text-ink">{row.item}</span>
        <span className="block text-[11px] text-muted">{row.sku}</span>
      </span>
    ),
  },
  { id: "location", header: "Location", cell: (row) => row.location },
  { id: "batch", header: "Batch", cell: (row) => row.batch },
  { id: "expiry", header: "Expiry", cell: (row) => row.expiryDate },
  {
    id: "onHand",
    header: "On hand",
    align: "end",
    cell: (row) => <span className="tnum">{row.onHand}</span>,
  },
];

const tabs: readonly DataTableTab<StockRow>[] = [
  { id: "all", label: "All locations" },
  { id: "main-office", label: "Main Office", predicate: (row) => row.location === "Main Office" },
  {
    id: "factory",
    label: "Factory Warehouse",
    predicate: (row) => row.location === "Factory Warehouse",
  },
];

const filters: readonly DataTableFilter<StockRow>[] = [
  {
    id: "low",
    label: "Low stock",
    predicate: (row) => row.onHand > 0 && row.onHand <= LOW_STOCK_THRESHOLD,
  },
  {
    id: "expiring",
    label: "Expiring ≤ 60 days",
    predicate: (row) => {
      const remaining = new Date(row.expiryDate).getTime() - Date.now();
      return remaining > 0 && remaining <= EXPIRING_WINDOW_DAYS * 86_400_000;
    },
  },
  { id: "out", label: "Out of stock", predicate: (row) => row.onHand === 0 },
];

export default function InventoryPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory"
        description="Location-wise stock balances with batch and expiry detail. Quantities are tabular so columns stay aligned."
      />

      <DataTable
        label="Stock balances"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getSearchText={(row) => `${row.item} ${row.sku} ${row.location} ${row.batch}`}
        searchPlaceholder="Search item, SKU, location or batch"
        tabs={tabs}
        filters={filters}
        emptyState={
          <EmptyState
            icon={BoxMinimalisticIcon}
            title="No stock balances yet"
            description="Balances appear only after a GRN is posted through Gate 2. Sprint 0 ships no seeded or demo rows."
          />
        }
      />
    </div>
  );
}
