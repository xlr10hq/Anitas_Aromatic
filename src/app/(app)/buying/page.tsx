import type { Metadata } from "next";

import { BuyingScreen } from "@/components/buying/buying-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { PO_PAGE_LIMIT } from "@/lib/procurement";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listProducts } from "@/modules/masters/products";
import { listStorageLocations } from "@/modules/masters/locations";
import { listSuppliers } from "@/modules/masters/suppliers";
import { listPurchaseOrders } from "@/modules/procurement/purchase-orders";
import { getReorderQueue } from "@/modules/procurement/reorder-queue";
import type {
  ActionResult,
  PurchaseOrderListItem,
  ReorderQueueItem,
} from "@/modules/procurement/types";
import type {
  PackagingMaterialListItem,
  ProductListItem,
  SupplierListItem,
} from "@/modules/masters/types";
import { poStatusSchema, type StorageLocationRow } from "@/types/database";

export const metadata: Metadata = {
  title: "Buying & POs",
};

const REORDER_FALLBACK = "Could not load the reorder queue.";
const ORDERS_FALLBACK = "Could not load purchase orders.";
const SUPPLIERS_FALLBACK = "Could not load manufacturers for the PO drawer.";
const PRODUCTS_FALLBACK = "Could not load products for the PO drawer.";
const PACKAGING_FALLBACK = "Could not load packaging materials for the PO drawer.";
const LOCATIONS_FALLBACK = "Could not load delivery locations for the PO drawer.";

interface BuyingPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function BuyingPage({ searchParams }: BuyingPageProps) {
  const params = await searchParams;
  const search = firstValue(params.q).trim().slice(0, 200);
  const statusParsed = poStatusSchema.safeParse(firstValue(params.status));
  const status = statusParsed.success ? statusParsed.data : undefined;

  const access = await getMastersAccess();
  const canRead = access.role === "admin" || access.role === "editor";
  const canManage = access.canManage;

  const [reorderResult, ordersResult] = await Promise.all([
    canRead
      ? getReorderQueue({ item_type: "product", limit: PO_PAGE_LIMIT }).catch(
          (): ActionResult<ReorderQueueItem[]> => ({ data: null, error: REORDER_FALLBACK }),
        )
      : Promise.resolve<ActionResult<ReorderQueueItem[]>>({ data: [], error: null }),
    canRead
      ? listPurchaseOrders({
          ...(search ? { search } : {}),
          ...(status ? { status } : {}),
          limit: PO_PAGE_LIMIT,
        }).catch(
          (): ActionResult<PurchaseOrderListItem[]> => ({ data: null, error: ORDERS_FALLBACK }),
        )
      : Promise.resolve<ActionResult<PurchaseOrderListItem[]>>({ data: [], error: null }),
  ]);

  const [suppliersResult, productsResult, packagingResult, locationsResult] =
    await Promise.all([
      canManage
        ? listSuppliers({ supplier_type: "manufacturer", is_active: true }).catch(
            (): ActionResult<SupplierListItem[]> => ({ data: null, error: SUPPLIERS_FALLBACK }),
          )
        : Promise.resolve<ActionResult<SupplierListItem[]>>({ data: [], error: null }),
      canManage
        ? listProducts({ is_active: true }).catch(
            (): ActionResult<ProductListItem[]> => ({ data: null, error: PRODUCTS_FALLBACK }),
          )
        : Promise.resolve<ActionResult<ProductListItem[]>>({ data: [], error: null }),
      canManage
        ? listPackagingMaterials({ is_active: true }).catch(
            (): ActionResult<PackagingMaterialListItem[]> => ({
              data: null,
              error: PACKAGING_FALLBACK,
            }),
          )
        : Promise.resolve<ActionResult<PackagingMaterialListItem[]>>({ data: [], error: null }),
      canManage
        ? listStorageLocations({ location_type: "main_office", is_active: true }).catch(
            (): ActionResult<StorageLocationRow[]> => ({ data: null, error: LOCATIONS_FALLBACK }),
          )
        : Promise.resolve<ActionResult<StorageLocationRow[]>>({ data: [], error: null }),
    ]);

  const error = [
    reorderResult.error ? formatMasterError(reorderResult.error, REORDER_FALLBACK) : null,
    ordersResult.error ? formatMasterError(ordersResult.error, ORDERS_FALLBACK) : null,
    suppliersResult.error ? formatMasterError(suppliersResult.error, SUPPLIERS_FALLBACK) : null,
    productsResult.error ? formatMasterError(productsResult.error, PRODUCTS_FALLBACK) : null,
    packagingResult.error ? formatMasterError(packagingResult.error, PACKAGING_FALLBACK) : null,
    locationsResult.error ? formatMasterError(locationsResult.error, LOCATIONS_FALLBACK) : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <BuyingScreen
      reorderQueue={reorderResult.data ?? []}
      purchaseOrders={ordersResult.data ?? []}
      manufacturers={suppliersResult.data ?? []}
      products={productsResult.data ?? []}
      packagingMaterials={packagingResult.data ?? []}
      locations={locationsResult.data ?? []}
      canManage={canManage}
      canRead={canRead}
      initialError={error || null}
      initialPoSearch={search}
      initialPoStatus={status ?? ""}
    />
  );
}
