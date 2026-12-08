/**
 * Shared result + payload shapes for the distributors / B2B server actions.
 *
 * These live outside the `"use server"` modules so the frontend can import the
 * types without pulling server-only code into a Client Component bundle.
 */
import type { BuyerType, ClaimStatus } from "@/types/database";

export type ActionResult<T> = {
  data: T | null;
  error: string | null;
};

// ---------------------------------------------------------------------------
// Distributor monthly claims
// ---------------------------------------------------------------------------
export type DistributorClaimStatusFilter = "all" | ClaimStatus;

export type DistributorClaimLineItem = {
  id: string;
  order_id: string;
  order_number: string | null;
  order_date: string;
  dispatched_at: string;
  sku_code: string | null;
  product_name: string | null;
  billed_quantity: number;
  unit_mrp: number;
  line_gross: number;
  base_discount_pct: number;
  final_discount_pct: number;
  variance_pct: number;
  base_discount_amount: number;
  actual_discount_amount: number;
  /** Signed: positive = credit owed to the distributor. */
  rupee_variance: number;
  status: ClaimStatus;
  settlement_id: string | null;
  settlement_number: string | null;
  payment_reference: string | null;
  settled_at: string | null;
};

export type DistributorSettlementSummary = {
  settlement_id: string;
  settlement_number: string;
  claim_count: number;
  net_variance_amount: number;
  payment_reference: string;
  settled_at: string;
};

/** `partial` = at least one pending and at least one settled claim this month. */
export type DistributorMonthlyStatus = "pending" | "settled" | "partial";

export type DistributorMonthlyClaimGroup = {
  buyer_id: string;
  company_name: string;
  gstin: string | null;
  city: string | null;
  base_discount_pct: number;
  pending_count: number;
  settled_count: number;
  pending_variance: number;
  settled_variance: number;
  net_variance: number;
  status: DistributorMonthlyStatus;
  settlements: DistributorSettlementSummary[];
  items: DistributorClaimLineItem[];
};

export type MonthlyDistributorClaimsSummary = {
  distributor_count: number;
  total_pending_claims: number;
  total_settled_claims: number;
  pending_net_variance: number;
  settled_net_variance: number;
  overall_net_variance: number;
};

export type MonthlyDistributorClaimsResult = {
  /** Normalized `YYYY-MM`. */
  claim_month: string;
  summary: MonthlyDistributorClaimsSummary;
  distributors: DistributorMonthlyClaimGroup[];
};

export type DistributorSettlementListItem = {
  id: string;
  settlement_number: string;
  buyer_id: string;
  company_name: string | null;
  gstin: string | null;
  claim_month: string;
  claim_count: number;
  net_variance_amount: number;
  payment_reference: string;
  notes: string | null;
  settled_by: string;
  settled_by_name: string | null;
  settled_at: string;
  created_at: string;
};

export type DistributorSettlementResult = {
  settlement_id: string;
  settlement_number: string;
  settled_claim_count: number;
  net_variance_amount: number;
  settled_at: string;
};

// ---------------------------------------------------------------------------
// B2B 30-day reorder tracker
// ---------------------------------------------------------------------------
export type B2bReorderBuyerType = Exclude<BuyerType, "d2c">;

export type B2bReorderBucket = "overdue" | "due_soon" | "on_track" | "never_ordered";

export type B2bReorderTrackerBuyer = {
  buyer_id: string;
  company_name: string;
  buyer_type: B2bReorderBuyerType;
  area_beat: string | null;
  city: string | null;
  state: string | null;
  contact_person: string | null;
  phone: string | null;
  base_discount_pct: number;
  last_order_date: string | null;
  next_reorder_due_date: string | null;
  /** `null` when the buyer has never ordered. */
  days_since_last_order: number | null;
  /** Negative when the reorder is overdue; `null` for never-ordered buyers. */
  days_until_due: number | null;
  bucket: B2bReorderBucket;
  last_order_id: string | null;
  last_order_number: string | null;
  last_order_net_amount: number | null;
};

export type B2bReorderTrackerCounts = {
  overdue: number;
  due_soon: number;
  on_track: number;
  never_ordered: number;
  total: number;
};

export type B2bReorderTrackerResult = {
  /** Current IST calendar date (`YYYY-MM-DD`). */
  as_of_date: string;
  counts: B2bReorderTrackerCounts;
  buyers: B2bReorderTrackerBuyer[];
};
