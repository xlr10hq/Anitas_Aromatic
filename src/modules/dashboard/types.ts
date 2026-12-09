/**
 * Shared result + payload shapes for the Sprint 9 dashboard server actions.
 *
 * Keeping these here (instead of inside the `"use server"` modules) means the
 * frontend can import the types without pulling server-only code into a Client
 * Component bundle.
 */
import type { LocationType, OrderChannel, UserRole } from "@/types/database";

export type ActionResult<T> = {
  data: T | null;
  error: string | null;
};

/** Expiry bucket used by the dashboard "batches to clear" list. */
export type DashboardExpiryBucket = "expired" | "expiring_60d" | "expiring_90d";

/**
 * One soonest-expiring in-stock product batch.
 *
 * Never contains a supplier or buyer name, so it is safe to show to `viewer`.
 */
export type DashboardExpiringBatch = {
  batch_id: string;
  batch_number: string;
  product_id: string;
  sku_code: string;
  product_name: string;
  location_id: string;
  location_name: string;
  location_type: LocationType;
  /** `YYYY-MM-DD` in the IST calendar. */
  expiry_date: string;
  /** `expiry_date - as_of_date`; negative when already expired. */
  days_to_expiry: number;
  expiry_bucket: DashboardExpiryBucket;
  available: number;
};

/** Inventory KPIs returned to admin, editor **and** viewer. */
export type DashboardInventoryKpis = {
  low_stock_products_count: number;
  low_stock_packaging_count: number;
  out_of_stock_products_count: number;
  expiring_60d_count: number;
  expiring_90d_count: number;
  expired_in_stock_count: number;
  expiring_batches: DashboardExpiringBatch[];
};

/** Purchasing KPIs — `admin` / `editor` only. */
export type DashboardProcurementKpis = {
  /** `draft` POs awaiting Gate 1 approval. */
  draft_pos_count: number;
  /** `approved` + `sent` + `partially_received`. */
  open_pos_count: number;
  /** `sent` + `partially_received` POs awaiting Gate 2 GRN. */
  receivable_pos_count: number;
  open_po_value: number;
};

/** One channel's dispatched-order slice for the selected trend window. */
export type DashboardChannelBreakdown = {
  channel: OrderChannel;
  order_count: number;
  net_revenue: number;
};

/** One calendar day of the continuous trend series (quiet days emit `0`). */
export type DashboardDailyTrendPoint = {
  /** `YYYY-MM-DD` in the IST calendar. */
  date: string;
  dispatched_orders: number;
  net_revenue: number;
  /** `in_house` + `rupyz` + `distributor_direct`. */
  b2b_revenue: number;
  /** `shopify` + `amazon` + `flipkart`. */
  marketplace_revenue: number;
};

/** Order KPIs — `admin` / `editor` only. */
export type DashboardOrderKpis = {
  pending_dispatch_count: number;
  dispatched_today_count: number;
  dispatched_period_count: number;
  dispatched_period_net_revenue: number;
  dispatched_period_units: number;
  by_channel: DashboardChannelBreakdown[];
  daily_trend: DashboardDailyTrendPoint[];
};

/** B2B reorder + distributor claim KPIs — `admin` / `editor` only. */
export type DashboardB2bAndClaimsKpis = {
  b2b_overdue_count: number;
  b2b_due_soon_count: number;
  /** `YYYY-MM` of the current IST month. */
  current_claim_month: string;
  pending_claims_count: number;
  /** Signed: positive = credit owed **to** the distributor. */
  pending_claims_net_variance: number;
  /** Pending claims across every month, so earlier months stay visible. */
  all_open_claims_count: number;
  all_open_claims_net_variance: number;
};

/**
 * Single snapshot-consistent dashboard payload.
 *
 * `procurement`, `orders` and `b2b_and_claims` are `null` for `viewer`.
 */
export type DashboardSummary = {
  /** `YYYY-MM-DD` IST date the summary was computed for. */
  as_of_date: string;
  trend_days: number;
  role: UserRole;
  inventory: DashboardInventoryKpis;
  procurement: DashboardProcurementKpis | null;
  orders: DashboardOrderKpis | null;
  b2b_and_claims: DashboardB2bAndClaimsKpis | null;
};
