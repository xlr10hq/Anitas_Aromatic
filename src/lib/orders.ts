import type { StatusTone } from "@/components/ui/status-pill";
import type {
  BuyerType,
  OrderChannel,
  OrderStatus,
} from "@/types/database";

/** Human labels for the Sprint 7 order enums. */
export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "Pending",
  dispatched: "Dispatched",
  cancelled: "Cancelled",
};

export const ORDER_STATUS_TONES: Record<OrderStatus, StatusTone> = {
  pending: "warning",
  dispatched: "healthy",
  cancelled: "critical",
};

export const ORDER_CHANNEL_LABELS: Record<OrderChannel, string> = {
  in_house: "In-house",
  rupyz: "Rupyz",
  distributor_direct: "Distributor Direct",
  shopify: "Shopify",
  amazon: "Amazon",
  flipkart: "Flipkart",
};

export const ORDER_CHANNEL_OPTIONS: ReadonlyArray<{
  value: OrderChannel;
  label: string;
}> = (
  Object.keys(ORDER_CHANNEL_LABELS) as OrderChannel[]
).map((value) => ({ value, label: ORDER_CHANNEL_LABELS[value] }));

export const MARKETPLACE_CHANNELS: ReadonlyArray<OrderChannel> = [
  "shopify",
  "amazon",
  "flipkart",
];

export function isMarketplaceChannel(channel: OrderChannel): boolean {
  return MARKETPLACE_CHANNELS.includes(channel);
}

/**
 * Buyer types accepted by a channel's create-order path. The RPC is the source
 * of truth; this only keeps the drawer from offering incompatible buyers.
 */
export function buyerTypesForChannel(
  channel: OrderChannel,
): ReadonlyArray<BuyerType> | null {
  if (channel === "distributor_direct") {
    return ["distributor"];
  }

  if (isMarketplaceChannel(channel)) {
    return ["d2c"];
  }

  return null;
}

export type OrderStatusTab = "all" | OrderStatus;

export const ORDER_STATUS_TABS: ReadonlyArray<{
  id: OrderStatusTab;
  label: string;
}> = [
  { id: "all", label: "All Orders" },
  { id: "pending", label: "Pending / Dispatch Queue" },
  { id: "dispatched", label: "Dispatched" },
  { id: "cancelled", label: "Cancelled" },
];

export function orderStatusFromTab(tab: OrderStatusTab): OrderStatus | undefined {
  return tab === "all" ? undefined : tab;
}

/** Maximum page size accepted by the orders list schema. */
export const ORDER_PAGE_LIMIT = 500;

/** Server-paged order list size (mirrors the GRN history paging pattern). */
export const ORDER_PAGE_SIZE = 50;

export interface BatchExpirySignal {
  days: number | null;
  label: string;
  tone: StatusTone;
}

function utcDayNumber(date: Date): number {
  return Math.floor(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000,
  );
}

/** FEFO batch expiry signal; the amber window matches the backend (≤60 days). */
export function batchExpirySignal(
  expiryDate: string | null | undefined,
): BatchExpirySignal {
  if (!expiryDate) {
    return { days: null, label: "No expiry", tone: "neutral" };
  }

  const match = expiryDate.match(/^(\d{4})-(\d{2})-(\d{2})/);

  if (!match) {
    return { days: null, label: expiryDate, tone: "neutral" };
  }

  const [, year, month, day] = match;
  const expiry = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  const days = utcDayNumber(expiry) - utcDayNumber(new Date());

  if (days < 0) {
    return { days, label: "Expired", tone: "critical" };
  }

  if (days <= 60) {
    return { days, label: `Expires in ${days}d`, tone: "warning" };
  }

  return { days, label: `Expires in ${days}d`, tone: "neutral" };
}

/** Days in the current UTC day, used as the create-order default. */
export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Stable uncertain-lock key for a create-order attempt. */
export function createOrderLockKey(
  buyerId: string,
  orderDate: string,
): ReadonlyArray<string> {
  return ["order_create", buyerId, orderDate];
}
