import type { Metadata } from "next";

import { OrdersScreen } from "@/components/orders/orders-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import {
  ORDER_PAGE_SIZE,
  ORDER_STATUS_TABS,
  orderStatusFromTab,
  type OrderStatusTab,
} from "@/lib/orders";
import { listBuyers } from "@/modules/masters/buyers";
import { listStorageLocations } from "@/modules/masters/locations";
import { listProducts } from "@/modules/masters/products";
import { listOrders } from "@/modules/orders/orders";
import type { OrderListItem } from "@/modules/orders/types";
import type { BuyerListItem, ProductListItem } from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

export const metadata: Metadata = {
  title: "Orders & Sales",
};

const ORDERS_FALLBACK = "Could not load orders.";
const PRODUCTS_FALLBACK = "Could not load salable products for the order drawer.";
const BUYERS_FALLBACK = "Could not load buyers for the order drawer.";
const LOCATIONS_FALLBACK = "Could not load fulfilment locations for the order drawer.";

interface OrdersPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function OrdersPage({ searchParams }: OrdersPageProps) {
  const params = await searchParams;

  const rawTab = firstValue(params.tab);
  const tab: OrderStatusTab = ORDER_STATUS_TABS.some((item) => item.id === rawTab)
    ? (rawTab as OrderStatusTab)
    : "all";
  const status = orderStatusFromTab(tab);

  const search = firstValue(params.q).trim().slice(0, 200);
  const rawOffset = Number(firstValue(params.offset));
  const offset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  const createRequested = firstValue(params.create) === "1";
  const createBuyerId = createRequested
    ? firstValue(params.buyerId).trim().slice(0, 64)
    : "";

  const access = await getMastersAccess();
  const canRead = access.role === "admin" || access.role === "editor";
  const canWrite = access.role === "admin" || access.role === "editor";

  const ordersResult = canRead
    ? await listOrders({
        ...(status ? { status } : {}),
        ...(search ? { search } : {}),
        limit: ORDER_PAGE_SIZE + 1,
        offset,
      }).catch(
        (): { data: null; error: string } => ({ data: null, error: ORDERS_FALLBACK }),
      )
    : { data: [] as OrderListItem[], error: null };

  const rows = (ordersResult.data ?? []).slice(0, ORDER_PAGE_SIZE);
  const hasMore = (ordersResult.data?.length ?? 0) > ORDER_PAGE_SIZE;

  // Drawer lookups are only fetched for roles that may create orders.
  const [productsResult, buyersResult, locationsResult] = await Promise.all([
    canWrite
      ? listProducts({
          is_active: true,
          is_sold_separately: true,
        }).catch(
          (): { data: null; error: string } => ({ data: null, error: PRODUCTS_FALLBACK }),
        )
      : Promise.resolve({ data: [] as ProductListItem[], error: null }),
    canWrite
      ? listBuyers({ is_active: true }).catch(
          (): { data: null; error: string } => ({ data: null, error: BUYERS_FALLBACK }),
        )
      : Promise.resolve({ data: [] as BuyerListItem[], error: null }),
    canWrite
      ? listStorageLocations({ is_active: true }).catch(
          (): { data: null; error: string } => ({ data: null, error: LOCATIONS_FALLBACK }),
        )
      : Promise.resolve({ data: [] as StorageLocationRow[], error: null }),
  ]);

  const initialError = ordersResult.error
    ? formatMasterError(ordersResult.error, ORDERS_FALLBACK)
    : null;
  const lookupError =
    [
      productsResult.error
        ? formatMasterError(productsResult.error, PRODUCTS_FALLBACK)
        : null,
      buyersResult.error ? formatMasterError(buyersResult.error, BUYERS_FALLBACK) : null,
      locationsResult.error
        ? formatMasterError(locationsResult.error, LOCATIONS_FALLBACK)
        : null,
    ]
      .filter(Boolean)
      .join(" ") || null;

  return (
    <OrdersScreen
      orders={rows}
      products={productsResult.data ?? []}
      buyers={buyersResult.data ?? []}
      locations={locationsResult.data ?? []}
      canRead={canRead}
      canWrite={canWrite}
      initialError={initialError}
      lookupError={lookupError}
      initialTab={tab}
      initialSearch={search}
      initialOffset={offset}
      hasMore={hasMore}
      initialCreateRequested={createRequested}
      initialCreateBuyerId={createBuyerId}
    />
  );
}
