"use client";

import { useState } from "react";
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

type InventoryView = "finished" | "packaging" | "distributor";

export interface InventoryScreenProps {
  finishedGoods: FinishedGoodsInventoryItem[];
  packaging: PackagingInventoryItem[];
  distributorRows: DistributorInventoryItem[];
  /** All finished-goods batches (Main Office + consignment) for adjustments. */
  batchRows: FinishedGoodsInventoryItem[];
  locations: StorageLocationRow[];
  products: ProductListItem[];
  packagingMaterials: PackagingMaterialListItem[];
  canTransfer: boolean;
  initialError: string | null;
}

export function InventoryScreen({
  finishedGoods,
  packaging,
  distributorRows,
  batchRows,
  locations,
  products,
  packagingMaterials,
  canTransfer,
  initialError,
}: InventoryScreenProps) {
  const [view, setView] = useState<InventoryView>("finished");
  const [error] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [transfer, setTransfer] = useState(false);
  const [distributorTransfer, setDistributorTransfer] = useState(false);
  const [assemble, setAssemble] = useState(false);
  const [adjust, setAdjust] = useState(false);

  const mainOfficeBatches = batchRows.filter(
    (row) =>
      row.location_type === "main_office" &&
      row.available > 0 &&
      row.expiry_status !== "expired",
  );
  const kits = products.filter(
    (product) =>
      product.product_type === "combo_kit" &&
      product.kit_packing_mode === "pre_packed" &&
      product.is_active,
  );

  const tabs: ReadonlyArray<{ id: InventoryView; label: string }> = [
    { id: "finished", label: `Finished Goods (${finishedGoods.length})` },
    { id: "packaging", label: `Packaging at Factories (${packaging.length})` },
    { id: "distributor", label: `Distributor Consignment (${distributorRows.length})` },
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

      {error ? (
        <InlineNotice tone="critical" title="Could not load inventory">
          {error}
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
              onClick={() => setView(tab.id)}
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

      {view === "finished" ? <FinishedGoodsView rows={finishedGoods} /> : null}

      {view === "packaging" ? (
        <PackagingFactoriesView
          rows={packaging}
          canTransfer={canTransfer}
          onTransfer={() => {
            setNotice(null);
            setTransfer(true);
          }}
        />
      ) : null}

      {view === "distributor" ? (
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
          batches={mainOfficeBatches}
          locations={locations}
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
          batches={batchRows}
          onClose={() => setAdjust(false)}
          onSaved={handleAdjusted}
        />
      ) : null}
    </div>
  );
}
