import type { Metadata } from "next";

import { BuyingScreen } from "@/components/buying/buying-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import { GRN_PAGE_SIZE, PO_PAGE_LIMIT } from "@/lib/procurement";
import { listPackagingMaterials } from "@/modules/masters/packaging";
import { listProducts } from "@/modules/masters/products";
import { listStorageLocations } from "@/modules/masters/locations";
import { listSuppliers } from "@/modules/masters/suppliers";
import { listGrns } from "@/modules/procurement/grns";
import { listPurchaseOrders } from "@/modules/procurement/purchase-orders";
import { getReorderQueue } from "@/modules/procurement/reorder-queue";
import type {
  ActionResult,
  GrnListItem,
  PurchaseOrderListItem,
  ReorderQueueItem,
} from "@/modules/procurement/types";
import type {
  PackagingMaterialListItem,
  ProductListItem,
  SupplierListItem,
} from "@/modules/masters/types";
import {
  poStatusSchema,
  poTypeSchema,
  type StorageLocationRow,
} from "@/types/database";

export const metadata: Metadata = {
  title: "Buying & POs",
};

const REORDER_FALLBACK = "Could not load the reorder queue.";
const ORDERS_FALLBACK = "Could not load purchase orders.";
const GRNS_FALLBACK = "Could not load goods receipt notes.";
const SUPPLIERS_FALLBACK = "Could not load manufacturers for the PO drawer.";
const PRODUCTS_FALLBACK = "Could not load products for the PO drawer.";
const PACKAGING_FALLBACK = "Could not load packaging materials for the PO drawer.";
const LOCATIONS_FALLBACK = "Could not load delivery locations for the PO drawer.";
/** Deep paging guard; the UI tells operators to narrow filters past this. */
const MAX_GRN_HISTORY_OFFSET = 5000;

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

  const grnSearch = firstValue(params.gq).trim().slice(0, 200);
  const grnTypeParsed = poTypeSchema.safeParse(firstValue(params.gtype));
  const grnType = grnTypeParsed.success ? grnTypeParsed.data : undefined;
  const rawGrnOffset = Number(firstValue(params.goffset));
  const requestedGrnOffset =
    Number.isInteger(rawGrnOffset) && rawGrnOffset >= 0 ? rawGrnOffset : 0;
  const grnOffsetCapped = requestedGrnOffset > MAX_GRN_HISTORY_OFFSET;
  const grnOffset = Math.min(requestedGrnOffset, MAX_GRN_HISTORY_OFFSET);
  const grnAtCap = grnOffset >= MAX_GRN_HISTORY_OFFSET;
  const rawView = firstValue(params.view);
  const view =
    rawView === "orders" || rawView === "grns" || rawView === "reorder"
      ? rawView
      : "reorder";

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

  // GRN history is fetched only for its own tab so PO/reorder views never wait
  // on it. The tab is URL-backed (`?view=grns`), so a direct load still works.
  const grnsResult: ActionResult<GrnListItem[]> =
    canRead && view === "grns"
      ? await listGrns({
          ...(grnSearch ? { search: grnSearch } : {}),
          ...(grnType ? { po_type: grnType } : {}),
          limit: GRN_PAGE_SIZE + 1,
          offset: grnOffset,
        }).catch(
          (): ActionResult<GrnListItem[]> => ({ data: null, error: GRNS_FALLBACK }),
        )
      : { data: [], error: null };

  const grnRows = (grnsResult.data ?? []).slice(0, GRN_PAGE_SIZE);
  const grnHasMore =
    !grnAtCap && (grnsResult.data?.length ?? 0) > GRN_PAGE_SIZE;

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
    grnsResult.error ? formatMasterError(grnsResult.error, GRNS_FALLBACK) : null,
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
      grns={grnRows}
      manufacturers={suppliersResult.data ?? []}
      products={productsResult.data ?? []}
      packagingMaterials={packagingResult.data ?? []}
      locations={locationsResult.data ?? []}
      canManage={canManage}
      canRead={canRead}
      initialError={error || null}
      initialPoSearch={search}
      initialPoStatus={status ?? ""}
      initialGrnSearch={grnSearch}
      initialGrnType={grnType ?? ""}
      initialGrnOffset={grnOffset}
      grnHasMore={grnHasMore}
      grnOffsetCapped={grnOffsetCapped}
      grnAtCap={grnAtCap}
      initialView={view}
    />
  );
}
