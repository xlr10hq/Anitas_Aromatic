import type { Metadata } from "next";

import { InventoryScreen } from "@/components/inventory/inventory-screen";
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

export default async function InventoryPage() {
  const access = await getMastersAccess();
  const canTransfer = access.role === "admin" || access.role === "editor";

  const [finishedResult, packagingResult, distributorResult, locationsResult] =
    await Promise.all([
      listFinishedGoodsInventory({
        location_type: "all",
        only_in_stock: false,
        limit: PAGE_LIMIT,
      }).catch(
        (): ActionResult<FinishedGoodsInventoryItem[]> => ({
          data: null,
          error: FINISHED_FALLBACK,
        }),
      ),
      listPackagingInventory({
        location_type: "manufacturer",
        only_in_stock: true,
        limit: PAGE_LIMIT,
      }).catch(
        (): ActionResult<PackagingInventoryItem[]> => ({
          data: null,
          error: PACKAGING_FALLBACK,
        }),
      ),
      listDistributorInventory({ only_in_stock: true, limit: PAGE_LIMIT }).catch(
        (): ActionResult<DistributorInventoryItem[]> => ({
          data: null,
          error: DISTRIBUTOR_FALLBACK,
        }),
      ),
      listStorageLocations({ is_active: true }).catch(
        (): ActionResult<StorageLocationRow[]> => ({ data: null, error: LOCATIONS_FALLBACK }),
      ),
    ]);

  const [productsResult, materialsResult] = await Promise.all([
    listProducts().catch(
      (): ActionResult<ProductListItem[]> => ({ data: null, error: PRODUCTS_FALLBACK }),
    ),
    listPackagingMaterials().catch(
      (): ActionResult<PackagingMaterialListItem[]> => ({
        data: null,
        error: MATERIALS_FALLBACK,
      }),
    ),
  ]);

  const finishedRows = finishedResult.data ?? [];
  const finishedGoods = finishedRows.filter(
    (row) =>
      row.location_type === "main_office" && (row.on_hand > 0 || row.available > 0),
  );

  const error = [
    finishedResult.error ? formatMasterError(finishedResult.error, FINISHED_FALLBACK) : null,
    packagingResult.error ? formatMasterError(packagingResult.error, PACKAGING_FALLBACK) : null,
    distributorResult.error
      ? formatMasterError(distributorResult.error, DISTRIBUTOR_FALLBACK)
      : null,
    locationsResult.error ? formatMasterError(locationsResult.error, LOCATIONS_FALLBACK) : null,
    productsResult.error ? formatMasterError(productsResult.error, PRODUCTS_FALLBACK) : null,
    materialsResult.error ? formatMasterError(materialsResult.error, MATERIALS_FALLBACK) : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <InventoryScreen
      finishedGoods={finishedGoods}
      packaging={packagingResult.data ?? []}
      distributorRows={distributorResult.data ?? []}
      batchRows={finishedRows}
      locations={locationsResult.data ?? []}
      products={productsResult.data ?? []}
      packagingMaterials={materialsResult.data ?? []}
      canTransfer={canTransfer}
      initialError={error || null}
    />
  );
}
