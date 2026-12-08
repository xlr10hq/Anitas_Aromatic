import type { Metadata } from "next";

import { InventoryScreen, type InventoryTabErrors } from "@/components/inventory/inventory-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import {
  listDistributorInventory,
  listFinishedGoodsInventory,
  listPackagingInventory,
} from "@/modules/inventory/balances";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listProducts } from "@/modules/masters/products";
import { listStorageLocations } from "@/modules/masters/locations";
import type {
  ActionResult,
  DistributorInventoryItem,
  FinishedGoodsInventoryItem,
  PackagingInventoryItem,
} from "@/modules/inventory/types";
import type {
  PackagingMaterialListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

export const metadata: Metadata = {
  title: "Inventory",
};

const FINISHED_FALLBACK = "Could not load finished-goods balances.";
const PACKAGING_FALLBACK = "Could not load packaging balances.";
const DISTRIBUTOR_FALLBACK = "Could not load distributor consignment balances.";
const LOCATIONS_FALLBACK = "Could not load storage locations for the inventory drawers.";
const PRODUCTS_FALLBACK = "Could not load products for the inventory drawers.";
const MATERIALS_FALLBACK = "Could not load packaging materials for the inventory drawers.";
const PAGE_LIMIT = 500;

type InventoryTab = "finished" | "packaging" | "consignment";

interface InventoryPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function InventoryPage({ searchParams }: InventoryPageProps) {
  const params = await searchParams;
  const rawTab = firstValue(params.tab);
  const tab: InventoryTab =
    rawTab === "packaging" || rawTab === "consignment" ? rawTab : "finished";

  const access = await getMastersAccess();
  const canWrite = access.role === "admin" || access.role === "editor";

  const [finishedResult, packagingResult, distributorResult] = await Promise.all([
    tab === "finished"
      ? listFinishedGoodsInventory({
          location_type: "main_office",
          only_in_stock: true,
          limit: PAGE_LIMIT,
        }).catch(
          (): ActionResult<FinishedGoodsInventoryItem[]> => ({
            data: null,
            error: FINISHED_FALLBACK,
          }),
        )
      : Promise.resolve<ActionResult<FinishedGoodsInventoryItem[]>>({
          data: [],
          error: null,
        }),
    tab === "packaging"
      ? listPackagingInventory({
          location_type: "manufacturer",
          only_in_stock: true,
          limit: PAGE_LIMIT,
        }).catch(
          (): ActionResult<PackagingInventoryItem[]> => ({
            data: null,
            error: PACKAGING_FALLBACK,
          }),
        )
      : Promise.resolve<ActionResult<PackagingInventoryItem[]>>({
          data: [],
          error: null,
        }),
    tab === "consignment"
      ? listDistributorInventory({ only_in_stock: true, limit: PAGE_LIMIT }).catch(
          (): ActionResult<DistributorInventoryItem[]> => ({
            data: null,
            error: DISTRIBUTOR_FALLBACK,
          }),
        )
      : Promise.resolve<ActionResult<DistributorInventoryItem[]>>({
          data: [],
          error: null,
        }),
  ]);

  // Buyer/product/material lookups only power the write drawers; viewers never
  // receive them and never see the action buttons.
  const [locationsResult, productsResult, materialsResult] = await Promise.all([
    canWrite
      ? listStorageLocations({ is_active: true }).catch(
          (): ActionResult<StorageLocationRow[]> => ({
            data: null,
            error: LOCATIONS_FALLBACK,
          }),
        )
      : Promise.resolve<ActionResult<StorageLocationRow[]>>({ data: [], error: null }),
    canWrite
      ? listProducts().catch(
          (): ActionResult<ProductListItem[]> => ({ data: null, error: PRODUCTS_FALLBACK }),
        )
      : Promise.resolve<ActionResult<ProductListItem[]>>({ data: [], error: null }),
    canWrite
      ? listPackagingMaterials().catch(
          (): ActionResult<PackagingMaterialListItem[]> => ({
            data: null,
            error: MATERIALS_FALLBACK,
          }),
        )
      : Promise.resolve<ActionResult<PackagingMaterialListItem[]>>({ data: [], error: null }),
  ]);

  const errors: InventoryTabErrors = {
    finished: finishedResult.error
      ? formatMasterError(finishedResult.error, FINISHED_FALLBACK)
      : null,
    packaging: packagingResult.error
      ? formatMasterError(packagingResult.error, PACKAGING_FALLBACK)
      : null,
    consignment: distributorResult.error
      ? formatMasterError(distributorResult.error, DISTRIBUTOR_FALLBACK)
      : null,
  };

  // Lookup failures only matter to the write drawers, so they are surfaced
  // separately from the active tab's inventory load error.
  const lookupError =
    [
      locationsResult.error
        ? formatMasterError(locationsResult.error, LOCATIONS_FALLBACK)
        : null,
      productsResult.error ? formatMasterError(productsResult.error, PRODUCTS_FALLBACK) : null,
      materialsResult.error
        ? formatMasterError(materialsResult.error, MATERIALS_FALLBACK)
        : null,
    ]
      .filter(Boolean)
      .join(" ") || null;

  return (
    <InventoryScreen
      initialTab={tab}
      finishedGoods={finishedResult.data ?? []}
      packaging={packagingResult.data ?? []}
      distributorRows={distributorResult.data ?? []}
      locations={locationsResult.data ?? []}
      products={productsResult.data ?? []}
      packagingMaterials={materialsResult.data ?? []}
      canTransfer={canWrite}
      errors={errors}
      lookupError={lookupError}
    />
  );
}
