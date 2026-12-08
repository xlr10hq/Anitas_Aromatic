"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AddIcon, ClipboardListIcon, UsersGroupRoundedIcon } from "@solar-icons/react/linear";

import { DistributorInventoryView } from "@/components/inventory/distributor-inventory-view";
import { FinishedGoodsView } from "@/components/inventory/finished-goods-view";
import { PackagingFactoriesView } from "@/components/inventory/packaging-factories-view";
import {
  PackagingTransferDrawer,
  type PackagingTransferSaved,
} from "@/components/inventory/packaging-transfer-drawer";
import {
  TransferDistributorDrawer,
  type DistributorTransferSaved,
} from "@/components/inventory/transfer-distributor-drawer";
import {
  AssembleKitDrawer,
  type AssembleKitSaved,
} from "@/components/inventory/assemble-kit-drawer";
import {
  StockAdjustmentDrawer,
  type StockAdjustmentSaved,
} from "@/components/inventory/stock-adjustment-drawer";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { cx } from "@/lib/cx";
import type {
  DistributorInventoryItem,
  FinishedGoodsInventoryItem,
  PackagingInventoryItem,
} from "@/modules/inventory/types";
import type {
  PackagingMaterialListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

type InventoryView = "finished" | "packaging" | "consignment";

const PAGE_CAP = 500;

export interface InventoryTabErrors {
  finished: string | null;
  packaging: string | null;
  consignment: string | null;
}

export interface InventoryScreenProps {
  initialTab: InventoryView;
  finishedGoods: FinishedGoodsInventoryItem[];
  packaging: PackagingInventoryItem[];
  distributorRows: DistributorInventoryItem[];
  locations: StorageLocationRow[];
  products: ProductListItem[];
  packagingMaterials: PackagingMaterialListItem[];
  canTransfer: boolean;
  /** Load error per URL-backed tab; only the active tab's error is shown. */
  errors: InventoryTabErrors;
  /** Failure of a drawer lookup (locations/products/materials), when writable. */
  lookupError: string | null;
}

export function InventoryScreen({
  initialTab,
  finishedGoods,
  packaging,
  distributorRows,
  locations,
  products,
  packagingMaterials,
  canTransfer,
  errors,
  lookupError,
}: InventoryScreenProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [view, setView] = useState<InventoryView>(initialTab);
  const [notice, setNotice] = useState<string | null>(null);
  const [transfer, setTransfer] = useState(false);
  const [distributorTransfer, setDistributorTransfer] = useState(false);
  const [assemble, setAssemble] = useState(false);
  const [adjust, setAdjust] = useState(false);

  useEffect(() => setView(initialTab), [initialTab]);

  function changeTab(next: InventoryView): void {
    setView(next);
    const params = new URLSearchParams(window.location.search);
    params.set("tab", next);
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  }

  const kits = products.filter(
    (product) =>
      product.product_type === "combo_kit" &&
      product.kit_packing_mode === "pre_packed" &&
      product.is_active,
  );

  const tabLoading = view !== initialTab;
  // Derived from the current props every render: a tab's error can never go
  // stale or leak into a different tab, and is hidden while its fetch is in
  // flight.
  const activeError = tabLoading ? null : errors[view];
  const finishedCapped = finishedGoods.length >= PAGE_CAP;
  const packagingCapped = packaging.length >= PAGE_CAP;
  const distributorCapped = distributorRows.length >= PAGE_CAP;

  const tabs: ReadonlyArray<{ id: InventoryView; label: string }> = [
    {
      id: "finished",
      label:
        view === "finished"
          ? `Finished Goods (${finishedGoods.length}${finishedCapped ? "+" : ""})`
          : "Finished Goods",
    },
    {
      id: "packaging",
      label:
        view === "packaging"
          ? `Packaging at Factories (${packaging.length}${packagingCapped ? "+" : ""})`
          : "Packaging at Factories",
    },
    {
      id: "consignment",
      label:
        view === "consignment"
          ? `Distributor Consignment (${distributorRows.length}${distributorCapped ? "+" : ""})`
          : "Distributor Consignment",
    },
  ];

  function handlePackagingSaved(saved: PackagingTransferSaved) {
    setTransfer(false);
    setNotice(
      `Sent ${saved.quantity} × ${saved.materialLabel} to ${saved.factoryName}. Transfer ${saved.result.transfer_id.slice(0, 8)}…`,
    );
  }

  function handleDistributorSaved(saved: DistributorTransferSaved) {
    setDistributorTransfer(false);
    setNotice(
      `Transferred ${saved.quantity} × ${saved.productLabel} (batch ${saved.batchNumber}) to ${saved.destinationName}. Transfer ${saved.result.transfer_id.slice(0, 8)}…`,
    );
  }

  function handleAssembled(saved: AssembleKitSaved) {
    setAssemble(false);
    setNotice(
      `Assembled ${saved.quantity} × ${saved.kitLabel}. Assembly ${saved.result.assembly_number} is recorded.`,
    );
  }

  function handleAdjusted(saved: StockAdjustmentSaved) {
    setAdjust(false);
    setNotice(
      `Adjustment ${saved.result.adjustment_number} recorded for ${saved.itemLabel} at ${saved.locationName}.`,
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Inventory"
        description="Finished goods, factory packaging and distributor consignment balances with Gate 2 receiving, Gate 3 corrections, transfers and kit assembly."
        actions={
          canTransfer ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={UsersGroupRoundedIcon}
                onClick={() => {
                  setNotice(null);
                  setDistributorTransfer(true);
                }}
              >
                Transfer to Distributor
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={AddIcon}
                onClick={() => {
                  setNotice(null);
                  setAssemble(true);
                }}
              >
                Assemble Kits
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={ClipboardListIcon}
                onClick={() => {
                  setNotice(null);
                  setAdjust(true);
                }}
              >
                Stock Adjustment &amp; Audit
              </Button>
            </>
          ) : null
        }
      />

      {activeError ? (
        <InlineNotice tone="critical" title="Could not load inventory">
          {activeError}
        </InlineNotice>
      ) : null}

      {canTransfer && lookupError ? (
        <InlineNotice tone="warning" title="Some drawer data could not load">
          {lookupError}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      <div
        role="group"
        aria-label="Inventory views"
        className="flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-hairline bg-surface p-1"
      >
        {tabs.map((tab) => {
          const isActive = view === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => changeTab(tab.id)}
              className={cx(
                "whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                isActive
                  ? "bg-action text-action-ink"
                  : "text-muted hover:bg-elevated hover:text-ink",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {tabLoading ? (
        <div className="rounded-card border border-hairline bg-surface px-5 py-8 text-center" aria-busy="true">
          <div className="mx-auto h-3 w-40 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
          <p className="mt-2 text-[12px] text-muted">Loading inventory view…</p>
        </div>
      ) : null}

      {!tabLoading && view === "finished" ? <FinishedGoodsView rows={finishedGoods} /> : null}

      {!tabLoading && view === "packaging" ? (
        <PackagingFactoriesView
          rows={packaging}
          canTransfer={canTransfer}
          onTransfer={() => {
            setNotice(null);
            setTransfer(true);
          }}
        />
      ) : null}

      {!tabLoading && view === "consignment" ? (
        <DistributorInventoryView rows={distributorRows} />
      ) : null}

      {transfer ? (
        <PackagingTransferDrawer
          open
          locations={locations}
          packagingMaterials={packagingMaterials.filter((material) => material.is_active)}
          onClose={() => setTransfer(false)}
          onSaved={handlePackagingSaved}
        />
      ) : null}

      {distributorTransfer ? (
        <TransferDistributorDrawer
          open
          locations={locations}
          products={products}
          onClose={() => setDistributorTransfer(false)}
          onSaved={handleDistributorSaved}
        />
      ) : null}

      {assemble ? (
        <AssembleKitDrawer
          open
          kits={kits}
          onClose={() => setAssemble(false)}
          onSaved={handleAssembled}
        />
      ) : null}

      {adjust ? (
        <StockAdjustmentDrawer
          open
          locations={locations}
          products={products}
          packagingMaterials={packagingMaterials}
          onClose={() => setAdjust(false)}
          onSaved={handleAdjusted}
        />
      ) : null}
    </div>
  );
}
