"use client";

import { useMemo, useState } from "react";
import { BoxMinimalisticIcon } from "@solar-icons/react/bold-duotone";
import { AddIcon, MagnifierSlashIcon, PenIcon } from "@solar-icons/react/linear";

import { ActiveIndicator, MasterBadge } from "@/components/masters/badges";
import { ProductDrawer } from "@/components/masters/product-drawer";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn, type DataTableTab } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { formatMasterError } from "@/lib/format-master-error";
import {
  formatInr,
  KIT_PACKING_MODE_LABELS,
  PRODUCT_TYPE_LABELS,
} from "@/lib/masters";
import { toggleProductActive } from "@/modules/masters/products";
import type {
  PackagingMaterialListItem,
  ProductDetail,
  ProductListItem,
  SupplierListItem,
} from "@/modules/masters/types";

function getSearchText(row: ProductListItem): string {
  return [
    row.sku_code,
    row.name,
    PRODUCT_TYPE_LABELS[row.product_type],
    row.kit_packing_mode ? KIT_PACKING_MODE_LABELS[row.kit_packing_mode] : null,
    row.is_sold_separately ? "Sold separately" : "Kit only",
    row.default_manufacturer_name,
    String(row.default_mrp),
    String(row.reorder_point),
  ]
    .filter(Boolean)
    .join(" ");
}

export interface ProductsScreenProps {
  initialRows: ProductListItem[];
  initialError: string | null;
  packagingMaterials: PackagingMaterialListItem[];
  packagingError: string | null;
  manufacturers: SupplierListItem[];
  manufacturerError: string | null;
  canManage: boolean;
}

type DrawerState = { mode: "create" } | { mode: "edit"; row: ProductListItem } | null;

export function ProductsScreen({
  initialRows,
  initialError,
  packagingMaterials,
  packagingError,
  manufacturers,
  manufacturerError,
  canManage,
}: ProductsScreenProps) {
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [pendingToggleId, setPendingToggleId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const tabs = useMemo<readonly DataTableTab<ProductListItem>[]>(() => {
    const singleCount = rows.filter((row) => row.product_type === "single_product").length;
    const kitOnlyCount = rows.filter((row) => row.product_type === "kit_only_item").length;
    const comboCount = rows.filter((row) => row.product_type === "combo_kit").length;

    return [
      { id: "all", label: `All Products (${rows.length})` },
      {
        id: "single_product",
        label: `Single Items (${singleCount})`,
        predicate: (row) => row.product_type === "single_product",
      },
      {
        id: "kit_only_item",
        label: `Kit Components (${kitOnlyCount})`,
        predicate: (row) => row.product_type === "kit_only_item",
      },
      {
        id: "combo_kit",
        label: `Combo Kits (${comboCount})`,
        predicate: (row) => row.product_type === "combo_kit",
      },
    ];
  }, [rows]);

  const filters = useMemo(
    () => [
      {
        id: "active",
        label: "Active only",
        predicate: (row: ProductListItem) => row.is_active,
      },
    ],
    [],
  );

  const columns: DataTableColumn<ProductListItem>[] = [
    {
      id: "sku",
      header: "SKU",
      cell: (row) => (
        <span className="tnum rounded-md border border-hairline bg-canvas px-1.5 py-0.5 text-[11px] font-medium tracking-wide text-ink">
          {row.sku_code}
        </span>
      ),
    },
    {
      id: "name",
      header: "Product Name",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="block max-w-[240px] truncate text-[13px] font-medium text-ink">
            {row.name}
          </span>
          {row.product_type === "combo_kit" && row.kit_packing_mode ? (
            <MasterBadge className="w-fit">
              {KIT_PACKING_MODE_LABELS[row.kit_packing_mode]}
            </MasterBadge>
          ) : null}
        </div>
      ),
    },
    {
      id: "type",
      header: "Type",
      cell: (row) => <MasterBadge>{PRODUCT_TYPE_LABELS[row.product_type]}</MasterBadge>,
    },
    {
      id: "salable",
      header: "Salable",
      cell: (row) => (
        <MasterBadge>{row.is_sold_separately ? "Sold separately" : "Kit only"}</MasterBadge>
      ),
    },
    {
      id: "mrp",
      header: "MRP (₹)",
      align: "end",
      cell: (row) => <span className="tnum text-[13px] text-ink">{formatInr(row.default_mrp)}</span>,
    },
    {
      id: "reorder",
      header: "Reorder Point",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] text-muted">{row.reorder_point}</span>
      ),
    },
    {
      id: "manufacturer",
      header: "Primary Manufacturer",
      cell: (row) => (
        <span className="block max-w-[200px] truncate text-[13px] text-muted">
          {row.default_manufacturer_name ?? "—"}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => <ActiveIndicator active={row.is_active} />,
    },
  ];

  if (canManage) {
    columns.push({
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setActionError(null);
              setDrawer({ mode: "edit", row });
            }}
            aria-label={`Edit ${row.name}`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
          >
            <PenIcon aria-hidden="true" size={14} />
            Edit
          </button>
          <button
            type="button"
            onClick={() => handleToggle(row)}
            disabled={pendingToggleId === row.id}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink disabled:opacity-50"
          >
            {pendingToggleId === row.id ? "Saving…" : row.is_active ? "Deactivate" : "Activate"}
          </button>
        </div>
      ),
    });
  }

  function openCreate() {
    setNotice(null);
    setActionError(null);
    setDrawer({ mode: "create" });
  }

  function handleSaved(saved: ProductDetail, mode: "create" | "edit") {
    setRows((current) => {
      const next =
        mode === "create"
          ? [...current, saved]
          : current.map((row) => (row.id === saved.id ? saved : row));

      return next.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
      );
    });
    setDrawer(null);
    setError(null);
    setNotice(mode === "create" ? "Product created." : "Product updated.");
  }

  async function handleToggle(row: ProductListItem) {
    setPendingToggleId(row.id);
    setNotice(null);
    setActionError(null);

    try {
      const result = await toggleProductActive(row.id, !row.is_active);

      if (result.error || !result.data) {
        setActionError(
          formatMasterError(
            result.error,
            "Could not change the product status. Please try again.",
          ),
        );
        return;
      }

      const saved = result.data;
      setRows((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      setNotice(saved.is_active ? "Product activated." : "Product deactivated.");
    } catch (cause) {
      setActionError(
        formatMasterError(
          cause,
          "Could not change the product status. Please try again.",
        ),
      );
    } finally {
      setPendingToggleId(null);
    }
  }

  const emptyState =
    rows.length === 0 ? (
      <EmptyState
        icon={BoxMinimalisticIcon}
        title="No products yet"
        description="Add a single product, a kit-only item or a combo kit to start building the catalogue."
        action={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Product
            </Button>
          ) : undefined
        }
      />
    ) : (
      <EmptyState
        icon={MagnifierSlashIcon}
        title="No products match"
        description="Try a different segment, clear the search, or include inactive products."
      />
    );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Products"
        description="Single products, kit-only items and combo kits, each with its packaging BOM and bundled components."
        actions={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Product
            </Button>
          ) : null
        }
      />

      {error ? (
        <InlineNotice tone="critical" title="Could not load products">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      {actionError ? (
        <InlineNotice tone="critical" title="Could not update the product">
          {actionError}
        </InlineNotice>
      ) : null}

      <DataTable
        label="Products"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getSearchText={getSearchText}
        searchPlaceholder="Search by SKU or product name"
        tabs={tabs}
        defaultTabId="all"
        tabVariant="segmented"
        filters={filters}
        emptyState={emptyState}
      />

      {drawer ? (
        <ProductDrawer
          key={drawer.mode === "edit" ? drawer.row.id : "new"}
          open
          productId={drawer.mode === "edit" ? drawer.row.id : null}
          packagingMaterials={packagingMaterials}
          packagingError={packagingError}
          manufacturers={manufacturers}
          manufacturerError={manufacturerError}
          setOptions={rows}
          onClose={() => setDrawer(null)}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}
