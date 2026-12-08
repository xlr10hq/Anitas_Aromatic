"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { fetchAllPages, type PageableQuery } from "@/modules/shared/pagination";
import type { ClaimStatus, DistributorClaimRow } from "@/types/database";

import {
  DISTRIBUTOR_READ_ROLES,
  DISTRIBUTOR_SETTLEMENT_ROLES,
  requireDistributorsRole,
} from "./auth";
import {
  currentIstMonthStart,
  formatZodError,
  monthKey,
  monthlyClaimsFilterSchema,
  settlementsFilterSchema,
  settleDistributorClaimSchema,
  type MonthlyClaimsFilter,
  type SettlementsFilter,
  type SettleDistributorClaimInput,
} from "./schemas";
import type {
  ActionResult,
  DistributorClaimLineItem,
  DistributorMonthlyClaimGroup,
  DistributorMonthlyStatus,
  DistributorSettlementListItem,
  DistributorSettlementResult,
  DistributorSettlementSummary,
  MonthlyDistributorClaimsResult,
} from "./types";

type ClaimStatusFilter = "all" | ClaimStatus;

const CLAIM_SELECT =
  "id,buyer_id,order_id,order_item_id,claim_month,order_date,dispatched_at,billed_quantity,unit_mrp,line_gross,base_discount_pct,final_discount_pct,variance_pct,base_discount_amount,actual_discount_amount,rupee_variance,status,settlement_id,settled_by,settled_at,payment_reference,settlement_notes,created_at,updated_at,"
  + "buyer:buyers!distributor_claims_buyer_id_fkey(id,company_name,gstin,city,base_discount_pct),"
  + "order:orders!distributor_claims_order_id_fkey(id,order_number,order_date),"
  + "order_item:order_items!distributor_claims_order_item_id_fkey(id,product_id,product:products!order_items_product_id_fkey(sku_code,name)),"
  + "settlement:distributor_claim_settlements!distributor_claims_settlement_id_fkey(id,settlement_number,claim_count,net_variance_amount,payment_reference,settled_at)";

const SETTLEMENT_SELECT =
  "id,settlement_number,buyer_id,claim_month,claim_count,net_variance_amount,payment_reference,notes,settled_by,settled_at,created_at,"
  + "buyer:buyers!distributor_claim_settlements_buyer_id_fkey(id,company_name,gstin),"
  + "actor:users!distributor_claim_settlements_settled_by_fkey(id,full_name)";

type ClaimQueryRow = DistributorClaimRow & {
  buyer: {
    id: string;
    company_name: string;
    gstin: string | null;
    city: string | null;
    base_discount_pct: number;
  } | null;
  order: { id: string; order_number: string; order_date: string } | null;
  order_item: {
    id: string;
    product_id: string;
    product: { sku_code: string; name: string } | null;
  } | null;
  settlement: {
    id: string;
    settlement_number: string;
    claim_count: number;
    net_variance_amount: number;
    payment_reference: string;
    settled_at: string;
  } | null;
};

type SettlementQueryRow = {
  id: string;
  settlement_number: string;
  buyer_id: string;
  claim_month: string;
  claim_count: number;
  net_variance_amount: number;
  payment_reference: string;
  notes: string | null;
  settled_by: string;
  settled_at: string;
  created_at: string;
  buyer: { id: string; company_name: string; gstin: string | null } | null;
  actor: { id: string; full_name: string | null } | null;
};

type GroupAccumulator = {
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
  settlements: Map<string, DistributorSettlementSummary>;
  items: DistributorClaimLineItem[];
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function safeSearchTerm(value: string | undefined): string | null {
  const term = (value ?? "").trim().toLowerCase();
  return term.length > 0 ? term : null;
}

function matchesSearch(row: ClaimQueryRow, term: string): boolean {
  const haystack = [
    row.buyer?.company_name,
    row.buyer?.gstin,
    row.buyer?.city,
    row.order?.order_number,
    row.order_item?.product?.sku_code,
    row.order_item?.product?.name,
  ];

  return haystack.some((value) => (value ?? "").toLowerCase().includes(term));
}

function toLineItem(row: ClaimQueryRow): DistributorClaimLineItem {
  return {
    id: row.id,
    order_id: row.order_id,
    order_number: row.order?.order_number ?? null,
    order_date: row.order_date,
    dispatched_at: row.dispatched_at,
    sku_code: row.order_item?.product?.sku_code ?? null,
    product_name: row.order_item?.product?.name ?? null,
    billed_quantity: row.billed_quantity,
    unit_mrp: row.unit_mrp,
    line_gross: row.line_gross,
    base_discount_pct: row.base_discount_pct,
    final_discount_pct: row.final_discount_pct,
    variance_pct: row.variance_pct,
    base_discount_amount: row.base_discount_amount,
    actual_discount_amount: row.actual_discount_amount,
    rupee_variance: row.rupee_variance,
    status: row.status,
    settlement_id: row.settlement_id,
    settlement_number: row.settlement?.settlement_number ?? null,
    payment_reference: row.payment_reference,
    settled_at: row.settled_at,
  };
}

function monthlyStatus(pending: number, settled: number): DistributorMonthlyStatus {
  if (pending > 0 && settled > 0) {
    return "partial";
  }

  if (pending > 0) {
    return "pending";
  }

  return "settled";
}

// ---------------------------------------------------------------------------
// getMonthlyDistributorClaims
// ---------------------------------------------------------------------------
export async function getMonthlyDistributorClaims(
  filter?: MonthlyClaimsFilter,
): Promise<ActionResult<MonthlyDistributorClaimsResult>> {
  const parsed = monthlyClaimsFilterSchema.safeParse(filter ?? {});
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireDistributorsRole(supabase, DISTRIBUTOR_READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const claimMonth = parsed.data.claim_month ?? currentIstMonthStart();
  const statusFilter: ClaimStatusFilter = parsed.data.status ?? "all";
  const searchTerm = safeSearchTerm(parsed.data.search);

  const result = await fetchAllPages<ClaimQueryRow>(() =>
    supabase
      .from("distributor_claims")
      .select(CLAIM_SELECT)
      .eq("claim_month", claimMonth)
      .order("id", { ascending: true }) as unknown as PageableQuery<ClaimQueryRow>,
  );

  if (result.error) {
    return {
      data: null,
      error: toSafeActionError(result.error, "Could not load the distributor claims."),
    };
  }

  const rows = result.data.filter((row) => {
    if (parsed.data.buyer_id && row.buyer_id !== parsed.data.buyer_id) {
      return false;
    }

    if (statusFilter !== "all" && row.status !== statusFilter) {
      return false;
    }

    if (searchTerm && !matchesSearch(row, searchTerm)) {
      return false;
    }

    return true;
  });

  const groups = new Map<string, GroupAccumulator>();
  const summary = {
    distributor_count: 0,
    total_pending_claims: 0,
    total_settled_claims: 0,
    pending_net_variance: 0,
    settled_net_variance: 0,
    overall_net_variance: 0,
  };

  for (const row of rows) {
    const buyerName = row.buyer?.company_name ?? "Unknown distributor";
    let group = groups.get(row.buyer_id);

    if (!group) {
      group = {
        buyer_id: row.buyer_id,
        company_name: buyerName,
        gstin: row.buyer?.gstin ?? null,
        city: row.buyer?.city ?? null,
        base_discount_pct: row.buyer?.base_discount_pct ?? 0,
        pending_count: 0,
        settled_count: 0,
        pending_variance: 0,
        settled_variance: 0,
        net_variance: 0,
        settlements: new Map(),
        items: [],
      };
      groups.set(row.buyer_id, group);
    }

    group.items.push(toLineItem(row));
    group.net_variance = round2(group.net_variance + row.rupee_variance);
    summary.overall_net_variance = round2(summary.overall_net_variance + row.rupee_variance);

    if (row.status === "settled") {
      group.settled_count += 1;
      group.settled_variance = round2(group.settled_variance + row.rupee_variance);
      summary.total_settled_claims += 1;
      summary.settled_net_variance = round2(
        summary.settled_net_variance + row.rupee_variance,
      );

      if (row.settlement_id && !group.settlements.has(row.settlement_id)) {
        // Settlement header totals are the stored distributor_claim_settlements
        // values, never recomputed from the (possibly search/status filtered)
        // claim rows in this report.
        group.settlements.set(row.settlement_id, {
          settlement_id: row.settlement_id,
          settlement_number: row.settlement?.settlement_number ?? "",
          claim_count: row.settlement?.claim_count ?? 0,
          net_variance_amount: row.settlement?.net_variance_amount ?? 0,
          payment_reference: row.payment_reference ?? row.settlement?.payment_reference ?? "",
          settled_at: row.settled_at ?? row.settlement?.settled_at ?? "",
        });
      }
    } else {
      group.pending_count += 1;
      group.pending_variance = round2(group.pending_variance + row.rupee_variance);
      summary.total_pending_claims += 1;
      summary.pending_net_variance = round2(
        summary.pending_net_variance + row.rupee_variance,
      );
    }
  }

  const distributors: DistributorMonthlyClaimGroup[] = Array.from(groups.values())
    .map((group) => ({
      buyer_id: group.buyer_id,
      company_name: group.company_name,
      gstin: group.gstin,
      city: group.city,
      base_discount_pct: group.base_discount_pct,
      pending_count: group.pending_count,
      settled_count: group.settled_count,
      pending_variance: group.pending_variance,
      settled_variance: group.settled_variance,
      net_variance: group.net_variance,
      status: monthlyStatus(group.pending_count, group.settled_count),
      settlements: Array.from(group.settlements.values()).sort((a, b) =>
        b.settled_at.localeCompare(a.settled_at),
      ),
      items: group.items.sort(
        (a, b) =>
          a.order_date.localeCompare(b.order_date)
          || (a.order_number ?? "").localeCompare(b.order_number ?? "")
          || a.id.localeCompare(b.id),
      ),
    }))
    .sort((a, b) => a.company_name.localeCompare(b.company_name));

  summary.distributor_count = distributors.length;

  return {
    data: {
      claim_month: monthKey(claimMonth),
      summary: {
        distributor_count: summary.distributor_count,
        total_pending_claims: summary.total_pending_claims,
        total_settled_claims: summary.total_settled_claims,
        pending_net_variance: summary.pending_net_variance,
        settled_net_variance: summary.settled_net_variance,
        overall_net_variance: summary.overall_net_variance,
      },
      distributors,
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// listDistributorSettlements
// ---------------------------------------------------------------------------
export async function listDistributorSettlements(
  filter?: SettlementsFilter,
): Promise<ActionResult<DistributorSettlementListItem[]>> {
  const parsed = settlementsFilterSchema.safeParse(filter ?? {});
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireDistributorsRole(supabase, DISTRIBUTOR_READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const limit = parsed.data.limit ?? 50;
  const offset = parsed.data.offset ?? 0;

  const { data, error } = await supabase
    .from("distributor_claim_settlements")
    .select(SETTLEMENT_SELECT)
    .match({
      ...(parsed.data.buyer_id ? { buyer_id: parsed.data.buyer_id } : {}),
      ...(parsed.data.claim_month ? { claim_month: parsed.data.claim_month } : {}),
    })
    .order("claim_month", { ascending: false })
    .order("settled_at", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not load the distributor settlements."),
    };
  }

  const items = ((data ?? []) as unknown as SettlementQueryRow[]).map((row) => ({
    id: row.id,
    settlement_number: row.settlement_number,
    buyer_id: row.buyer_id,
    company_name: row.buyer?.company_name ?? null,
    gstin: row.buyer?.gstin ?? null,
    claim_month: row.claim_month,
    claim_count: row.claim_count,
    net_variance_amount: row.net_variance_amount,
    payment_reference: row.payment_reference,
    notes: row.notes,
    settled_by: row.settled_by,
    settled_by_name: row.actor?.full_name ?? null,
    settled_at: row.settled_at,
    created_at: row.created_at,
  }));

  return { data: items, error: null };
}

// ---------------------------------------------------------------------------
// settleDistributorClaim
// ---------------------------------------------------------------------------
export async function settleDistributorClaim(
  input: SettleDistributorClaimInput,
): Promise<ActionResult<DistributorSettlementResult>> {
  const parsed = settleDistributorClaimSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireDistributorsRole(supabase, DISTRIBUTOR_SETTLEMENT_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("settle_distributor_claim", {
    p_buyer_id: parsed.data.buyer_id,
    p_claim_month: parsed.data.claim_month,
    p_payment_reference: parsed.data.payment_reference,
    p_notes: parsed.data.notes ?? null,
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not settle the distributor claims."),
    };
  }

  const settled = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!settled) {
    return {
      data: null,
      error:
        "The settlement may already be recorded but its details could not be read. Reload the month before retrying.",
    };
  }

  return {
    data: {
      settlement_id: settled.settlement_id,
      settlement_number: settled.settlement_number,
      settled_claim_count: settled.settled_claim_count,
      net_variance_amount: settled.net_variance_amount,
      settled_at: settled.settled_at,
    },
    error: null,
  };
}
