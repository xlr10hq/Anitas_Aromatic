"use server";

import type { PostgrestError } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import {
  chunkArray,
  fetchAllPages,
  type PageableQuery,
} from "@/modules/shared/pagination";
import {
  uuidSchema,
  type BuyerType,
  type KitPackingMode,
  type OrderRow,
  type ProductType,
} from "@/types/database";

import { requireOrdersRole, type OrdersClient } from "./auth";
import {
  buildPostgrestIlikeOr,
  cancelOrderSchema,
  createOrderSchema,
  formatZodError,
  orderFilterSchema,
  previewOrderPricingSchema,
  type CreateOrderInput,
  type OrderFilter,
  type PreviewOrderPricingInput,
} from "./schemas";
import { compareOrders, fetchUpTo, mergeById } from "./search";
import type {
  ActionResult,
  CreateOrderResult,
  OrderBuyerSummary,
  OrderDetail,
  OrderDetailLine,
  OrderDispatchAllocationItem,
  OrderEligibleOffer,
  OrderListItem,
  OrderLocationSummary,
  OrderPricingLinePreview,
  OrderPricingPreview,
} from "./types";

const ORDER_SELECT =
  "id,order_number,channel,external_order_id,external_shipment_id,buyer_id,fulfilled_from_location_id,order_date,status,buyer_discount_pct,customer_name,shipping_city,awb_number,notes,gross_amount,discount_amount,net_amount,created_by,dispatched_by,dispatched_at,cancelled_by,cancelled_at,cancellation_reason,created_at,updated_at,buyer:buyers!orders_buyer_id_fkey(id,company_name,buyer_type),location:storage_locations!orders_fulfilled_from_location_id_fkey(id,name)";

const ORDER_DETAIL_SELECT =
  "id,order_number,channel,external_order_id,external_shipment_id,buyer_id,fulfilled_from_location_id,order_date,status,buyer_discount_pct,customer_name,shipping_city,awb_number,notes,gross_amount,discount_amount,net_amount,created_by,dispatched_by,dispatched_at,cancelled_by,cancelled_at,cancellation_reason,created_at,updated_at,buyer:buyers!orders_buyer_id_fkey(id,company_name,buyer_type,base_discount_pct,payment_terms,gstin,city,state,contact_person,phone,email,linked_location_id),location:storage_locations!orders_fulfilled_from_location_id_fkey(id,name,location_type)";

const ORDER_ITEM_SELECT =
  "id,order_id,product_id,applied_offer_id,billed_quantity,free_quantity,total_quantity,unit_mrp,base_discount_pct,extra_discount_pct,final_discount_pct,line_gross,line_discount,line_net,created_at,product:products!order_items_product_id_fkey(sku_code,name,product_type,kit_packing_mode),offer:offers!order_items_applied_offer_id_fkey(title)";

type OrderBuyerEmbed = {
  id: string;
  company_name: string;
  buyer_type: BuyerType;
};

type OrderLocationEmbed = {
  id: string;
  name: string;
};

type OrderQueryRow = OrderRow & {
  buyer: OrderBuyerEmbed | null;
  location: OrderLocationEmbed | null;
};

type OrderDetailBuyerEmbed = OrderBuyerEmbed & {
  base_discount_pct: number;
  payment_terms: string | null;
  gstin: string | null;
  city: string | null;
  state: string | null;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  linked_location_id: string | null;
};

type OrderDetailLocationEmbed = OrderLocationEmbed & {
  location_type: OrderLocationSummary["location_type"];
};

type OrderDetailQueryRow = OrderRow & {
  buyer: OrderDetailBuyerEmbed | null;
  location: OrderDetailLocationEmbed | null;
};

type OrderItemQueryRow = {
  id: string;
  order_id: string;
  product_id: string;
  applied_offer_id: string | null;
  billed_quantity: number;
  free_quantity: number;
  total_quantity: number;
  unit_mrp: number;
  base_discount_pct: number;
  extra_discount_pct: number;
  final_discount_pct: number;
  line_gross: number;
  line_discount: number;
  line_net: number;
  created_at: string;
  product: {
    sku_code: string;
    name: string;
    product_type: ProductType;
    kit_packing_mode: KitPackingMode | null;
  } | null;
  offer: { title: string } | null;
};

type OrderStats = {
  item_count: number;
  billed_quantity_total: number;
  free_quantity_total: number;
  total_quantity: number;
};

async function fetchAllPagesChunked<T>(
  ids: readonly string[],
  queryFactory: (chunk: string[]) => PageableQuery<T>,
): Promise<{ data: T[]; error: unknown }> {
  const rows: T[] = [];

  for (const chunk of chunkArray(ids)) {
    const result = await fetchAllPages<T>(() => queryFactory(chunk));

    if (result.error) {
      return { data: rows, error: result.error };
    }

    rows.push(...result.data);
  }

  return { data: rows, error: null };
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function nextUtcDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return next.toISOString().slice(0, 10);
}

/**
 * Exact decimal arithmetic for the pricing preview.
 *
 * PostgreSQL bills with `numeric` and rounds half away from zero to 2dp. JS
 * floats cannot reproduce that (`0.1 + 0.2`, `4.26 * 3`), so every 2-dp input is
 * converted to an exact scaled `BigInt` and all multiplication happens on
 * integers. `toHundredths()` is exact because the Zod schemas already reject
 * values with more than 2 decimals.
 */
const BIGINT_ZERO = BigInt(0);
const BIGINT_TWO = BigInt(2);

/** 2-dp value `9.99` -> `999n` (hundredths of a rupee / percent). */
function toHundredths(value: number): bigint {
  return BigInt(Math.round(value * 100));
}

/** `numerator / denominator` rounded half away from zero (PostgreSQL `round`). */
function divideRoundHalfAway(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < BIGINT_ZERO;
  const absolute = negative ? -numerator : numerator;
  const quotient = absolute / denominator;
  const remainder = absolute % denominator;
  const rounded = remainder * BIGINT_TWO >= denominator ? quotient + BigInt(1) : quotient;

  return negative ? -rounded : rounded;
}

/** Exact `billed_quantity * unit_mrp`, in hundredths. */
function lineGrossHundredths(billedQuantity: number, unitMrp: number): bigint {
  return BigInt(billedQuantity) * toHundredths(unitMrp);
}

/**
 * Exact `round(billed_quantity * unit_mrp * final_discount_pct / 100, 2)`,
 * in hundredths: `(B * M * P) / 10_000` where all three are scaled by 100.
 */
function lineDiscountHundredths(
  billedQuantity: number,
  unitMrp: number,
  finalDiscountPct: number,
): bigint {
  const numerator = BigInt(billedQuantity) * toHundredths(unitMrp) * toHundredths(finalDiscountPct);

  return divideRoundHalfAway(numerator, BigInt(10_000));
}

/** `999n` -> `9.99` (the exact double nearest to the 2-dp decimal). */
function hundredthsToNumber(value: bigint): number {
  return Number(value) / 100;
}

async function loadOrderStats(
  supabase: OrdersClient,
  orderIds: string[],
): Promise<{ data: Map<string, OrderStats>; error: PostgrestError | null }> {
  const stats = new Map<string, OrderStats>();

  if (orderIds.length === 0) {
    return { data: stats, error: null };
  }

  const rows: Array<{
    order_id: string;
    billed_quantity: number;
    free_quantity: number;
    total_quantity: number;
  }> = [];

  for (const chunk of chunkArray(orderIds)) {
    const result = await fetchAllPages<{
      order_id: string;
      billed_quantity: number;
      free_quantity: number;
      total_quantity: number;
    }>(() =>
      supabase
        .from("order_items")
        .select("order_id,billed_quantity,free_quantity,total_quantity")
        .in("order_id", chunk)
        .order("id", { ascending: true }),
    );

    if (result.error) {
      return { data: stats, error: result.error };
    }

    rows.push(...result.data);
  }

  for (const row of rows) {
    const current = stats.get(row.order_id) ?? {
      item_count: 0,
      billed_quantity_total: 0,
      free_quantity_total: 0,
      total_quantity: 0,
    };
    current.item_count += 1;
    current.billed_quantity_total += row.billed_quantity;
    current.free_quantity_total += row.free_quantity;
    current.total_quantity += row.total_quantity;
    stats.set(row.order_id, current);
  }

  return { data: stats, error: null };
}

async function loadUserNames(
  supabase: OrdersClient,
  ids: string[],
): Promise<Map<string, string>> {
  const names = new Map<string, string>();

  if (ids.length === 0) {
    return names;
  }

  for (const chunk of chunkArray(ids)) {
    const result = await fetchAllPages<{ id: string; full_name: string | null }>(() =>
      supabase
        .from("users")
        .select("id,full_name")
        .in("id", chunk)
        .order("id", { ascending: true }),
    );

    for (const user of result.data) {
      if (user.full_name) {
        names.set(user.id, user.full_name);
      }
    }
  }

  return names;
}

function toOrderListItem(
  row: OrderQueryRow,
  stats: OrderStats | undefined,
  userNameById: Map<string, string>,
): OrderListItem {
  return {
    id: row.id,
    order_number: row.order_number,
    channel: row.channel,
    external_order_id: row.external_order_id,
    external_shipment_id: row.external_shipment_id,
    buyer_id: row.buyer_id,
    buyer_name: row.buyer?.company_name ?? null,
    buyer_type: row.buyer?.buyer_type ?? null,
    fulfilled_from_location_id: row.fulfilled_from_location_id,
    location_name: row.location?.name ?? null,
    order_date: row.order_date,
    status: row.status,
    buyer_discount_pct: row.buyer_discount_pct,
    customer_name: row.customer_name,
    shipping_city: row.shipping_city,
    awb_number: row.awb_number,
    notes: row.notes,
    gross_amount: row.gross_amount,
    discount_amount: row.discount_amount,
    net_amount: row.net_amount,
    item_count: stats?.item_count ?? 0,
    billed_quantity_total: stats?.billed_quantity_total ?? 0,
    free_quantity_total: stats?.free_quantity_total ?? 0,
    total_quantity: stats?.total_quantity ?? 0,
    created_by: row.created_by,
    created_by_name: userNameById.get(row.created_by) ?? null,
    dispatched_at: row.dispatched_at,
    cancelled_at: row.cancelled_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// ---------------------------------------------------------------------------
// listOrders
// ---------------------------------------------------------------------------
export async function listOrders(
  filter: OrderFilter = {},
): Promise<ActionResult<OrderListItem[]>> {
  const parsed = orderFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const {
    channel,
    status,
    buyer_id,
    fulfilled_from_location_id,
    date_from,
    date_to,
    search,
    limit,
    offset,
  } = parsed.data;

  const term = search ? search.trim() : "";
  const pageSize = limit ?? 50;
  const start = offset ?? 0;

  const buildBaseQuery = () => {
    let query = supabase
      .from("orders")
      .select(ORDER_SELECT)
      .order("order_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (channel) {
      query = query.eq("channel", channel);
    }

    if (status) {
      query = query.eq("status", status);
    }

    if (buyer_id) {
      query = query.eq("buyer_id", buyer_id);
    }

    if (fulfilled_from_location_id) {
      query = query.eq("fulfilled_from_location_id", fulfilled_from_location_id);
    }

    if (date_from) {
      query = query.gte("order_date", date_from);
    }

    if (date_to) {
      // Exclusive next-UTC-day upper bound so the whole calendar day is included.
      query = query.lt("order_date", nextUtcDay(date_to));
    }

    return query;
  };

  let rows: OrderQueryRow[];

  if (!term) {
    const { data, error } = await buildBaseQuery().range(start, start + pageSize - 1);

    if (error) {
      return { data: null, error: toSafeActionError(error, "Could not load orders.") };
    }

    rows = (data ?? []) as unknown as OrderQueryRow[];
  } else {
    // Resolve 100% of matching buyers (no arbitrary truncation) then merge
    // bounded branches; the caller's filters stay on every branch.
    const buyersResult = await fetchAllPages<{ id: string }>(() =>
      supabase
        .from("buyers")
        .select("id")
        .or(buildPostgrestIlikeOr(["company_name"], term))
        .order("id", { ascending: true }),
    );

    if (buyersResult.error) {
      return { data: null, error: toSafeActionError(buyersResult.error, "Could not search buyers.") };
    }

    const matchingBuyerIds = buyersResult.data.map((buyer) => buyer.id);
    const wanted = start + pageSize;

    const branches = [
      fetchUpTo<OrderQueryRow>(
        () =>
          buildBaseQuery().or(
            buildPostgrestIlikeOr(
              [
                "order_number",
                "external_order_id",
                "external_shipment_id",
                "customer_name",
                "awb_number",
              ],
              term,
            ),
          ) as unknown as PageableQuery<OrderQueryRow>,
        wanted,
      ),
    ];

    for (const chunk of chunkArray(matchingBuyerIds)) {
      branches.push(
        fetchUpTo<OrderQueryRow>(
          () => buildBaseQuery().in("buyer_id", chunk) as unknown as PageableQuery<OrderQueryRow>,
          wanted,
        ),
      );
    }

    const branchResults = await Promise.all(branches);

    for (const branch of branchResults) {
      if (branch.error) {
        return {
          data: null,
          error: toSafeActionError(branch.error, "Could not load orders."),
        };
      }
    }

    rows = mergeById(branchResults.flatMap((branch) => branch.data))
      .sort(compareOrders)
      .slice(start, start + pageSize);
  }

  if (rows.length === 0) {
    return { data: [], error: null };
  }

  const orderIds = rows.map((row) => row.id);
  const userIds = Array.from(new Set(rows.map((row) => row.created_by)));

  const [statsResult, userNameById] = await Promise.all([
    loadOrderStats(supabase, orderIds),
    loadUserNames(supabase, userIds),
  ]);

  if (statsResult.error) {
    return {
      data: null,
      error: toSafeActionError(statsResult.error, "Could not load order line totals."),
    };
  }

  return {
    data: rows.map((row) => toOrderListItem(row, statsResult.data.get(row.id), userNameById)),
    error: null,
  };
}

// ---------------------------------------------------------------------------
// getOrderDetail
// ---------------------------------------------------------------------------
async function loadOrderDetail(
  supabase: OrdersClient,
  orderId: string,
): Promise<ActionResult<OrderDetail>> {
  const { data: order, error: orderError } = await supabase
    .from("orders")
    .select(ORDER_DETAIL_SELECT)
    .eq("id", orderId)
    .maybeSingle();

  if (orderError) {
    return { data: null, error: toSafeActionError(orderError, "Could not load the order.") };
  }

  if (!order) {
    return { data: null, error: "Order not found." };
  }

  const orderRow = order as unknown as OrderDetailQueryRow;

  const [itemsResult, allocationsResult] = await Promise.all([
    fetchAllPages<OrderItemQueryRow>(
      () =>
        supabase
          .from("order_items")
          .select(ORDER_ITEM_SELECT)
          .eq("order_id", orderId)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true }) as unknown as PageableQuery<OrderItemQueryRow>,
    ),
    fetchAllPages<{
      id: string;
      order_item_id: string;
      item_type: "product" | "packaging";
      item_id: string;
      batch_id: string | null;
      batch_mrp: number | null;
      quantity_dispatched: number;
      stock_movement_id: string;
      created_at: string;
    }>(
      () =>
        supabase
          .from("order_dispatch_allocations")
          .select(
            "id,order_item_id,item_type,item_id,batch_id,batch_mrp,quantity_dispatched,stock_movement_id,created_at",
          )
          .eq("order_id", orderId)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true }) as unknown as PageableQuery<{
          id: string;
          order_item_id: string;
          item_type: "product" | "packaging";
          item_id: string;
          batch_id: string | null;
          batch_mrp: number | null;
          quantity_dispatched: number;
          stock_movement_id: string;
          created_at: string;
        }>,
    ),
  ]);

  if (itemsResult.error) {
    return { data: null, error: toSafeActionError(itemsResult.error, "Could not load the order lines.") };
  }

  if (allocationsResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        allocationsResult.error,
        "Could not load the dispatch allocations.",
      ),
    };
  }

  const itemRows = itemsResult.data as unknown as OrderItemQueryRow[];
  const allocationRows = allocationsResult.data;
  const lines: OrderDetailLine[] = itemRows.map((item) => ({
    id: item.id,
    product_id: item.product_id,
    sku_code: item.product?.sku_code ?? null,
    product_name: item.product?.name ?? null,
    product_type: item.product?.product_type ?? null,
    kit_packing_mode: item.product?.kit_packing_mode ?? null,
    applied_offer_id: item.applied_offer_id,
    applied_offer_title: item.offer?.title ?? null,
    billed_quantity: item.billed_quantity,
    free_quantity: item.free_quantity,
    total_quantity: item.total_quantity,
    unit_mrp: item.unit_mrp,
    base_discount_pct: item.base_discount_pct,
    extra_discount_pct: item.extra_discount_pct,
    final_discount_pct: item.final_discount_pct,
    line_gross: item.line_gross,
    line_discount: item.line_discount,
    line_net: item.line_net,
    created_at: item.created_at,
  }));

  const productIds = Array.from(
    new Set(allocationRows.filter((row) => row.item_type === "product").map((row) => row.item_id)),
  );
  const packagingIds = Array.from(
    new Set(
      allocationRows.filter((row) => row.item_type === "packaging").map((row) => row.item_id),
    ),
  );
  const batchIds = Array.from(
    new Set(
      allocationRows
        .map((row) => row.batch_id)
        .filter((id): id is string => id !== null && id.length > 0),
    ),
  );

  const [productsResult, packagingResult, batchesResult] = await Promise.all([
    fetchAllPagesChunked<{ id: string; sku_code: string; name: string }>(productIds, (chunk) =>
      supabase
        .from("products")
        .select("id,sku_code,name")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<{ id: string; packaging_code: string; name: string }>(
      packagingIds,
      (chunk) =>
        supabase
          .from("packaging_materials")
          .select("id,packaging_code,name")
          .in("id", chunk)
          .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<{ id: string; batch_number: string; expiry_date: string }>(
      batchIds,
      (chunk) =>
        supabase
          .from("batches")
          .select("id,batch_number,expiry_date")
          .in("id", chunk)
          .order("id", { ascending: true }),
    ),
  ]);

  if (productsResult.error || packagingResult.error || batchesResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        productsResult.error ?? packagingResult.error ?? batchesResult.error,
        "Could not load the dispatch allocation references.",
      ),
    };
  }

  const productById = new Map(productsResult.data.map((row) => [row.id, row] as const));
  const packagingById = new Map(packagingResult.data.map((row) => [row.id, row] as const));
  const batchById = new Map(batchesResult.data.map((row) => [row.id, row] as const));

  const dispatchAllocations: OrderDispatchAllocationItem[] = allocationRows.map((row) => {
    const product = row.item_type === "product" ? productById.get(row.item_id) : null;
    const material = row.item_type === "packaging" ? packagingById.get(row.item_id) : null;
    const batch = row.batch_id ? batchById.get(row.batch_id) : null;

    return {
      id: row.id,
      order_item_id: row.order_item_id,
      item_type: row.item_type,
      item_id: row.item_id,
      item_code: product?.sku_code ?? material?.packaging_code ?? null,
      item_name: product?.name ?? material?.name ?? null,
      batch_id: row.batch_id,
      batch_number: batch?.batch_number ?? null,
      expiry_date: batch?.expiry_date ?? null,
      batch_mrp: row.batch_mrp,
      quantity_dispatched: row.quantity_dispatched,
      stock_movement_id: row.stock_movement_id,
      created_at: row.created_at,
    };
  });

  const userIds = Array.from(
    new Set(
      [orderRow.created_by, orderRow.dispatched_by, orderRow.cancelled_by].filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      ),
    ),
  );
  const userNameById = await loadUserNames(supabase, userIds);

  const stats: OrderStats = {
    item_count: lines.length,
    billed_quantity_total: lines.reduce((total, line) => total + line.billed_quantity, 0),
    free_quantity_total: lines.reduce((total, line) => total + line.free_quantity, 0),
    total_quantity: lines.reduce((total, line) => total + line.total_quantity, 0),
  };

  const listItem = toOrderListItem(
    {
      ...orderRow,
      buyer: orderRow.buyer
        ? {
            id: orderRow.buyer.id,
            company_name: orderRow.buyer.company_name,
            buyer_type: orderRow.buyer.buyer_type,
          }
        : null,
      location: orderRow.location
        ? { id: orderRow.location.id, name: orderRow.location.name }
        : null,
    },
    stats,
    userNameById,
  );

  const buyer: OrderBuyerSummary | null = orderRow.buyer
    ? {
        id: orderRow.buyer.id,
        company_name: orderRow.buyer.company_name,
        buyer_type: orderRow.buyer.buyer_type,
        base_discount_pct: orderRow.buyer.base_discount_pct,
        payment_terms: orderRow.buyer.payment_terms,
        gstin: orderRow.buyer.gstin,
        city: orderRow.buyer.city,
        state: orderRow.buyer.state,
        contact_person: orderRow.buyer.contact_person,
        phone: orderRow.buyer.phone,
        email: orderRow.buyer.email,
        linked_location_id: orderRow.buyer.linked_location_id,
      }
    : null;

  const location: OrderLocationSummary | null = orderRow.location
    ? {
        id: orderRow.location.id,
        name: orderRow.location.name,
        location_type: orderRow.location.location_type,
      }
    : null;

  return {
    data: {
      ...listItem,
      buyer,
      location,
      dispatched_by: orderRow.dispatched_by,
      dispatched_by_name: orderRow.dispatched_by
        ? (userNameById.get(orderRow.dispatched_by) ?? null)
        : null,
      cancelled_by: orderRow.cancelled_by,
      cancelled_by_name: orderRow.cancelled_by
        ? (userNameById.get(orderRow.cancelled_by) ?? null)
        : null,
      cancellation_reason: orderRow.cancellation_reason,
      lines,
      dispatch_allocations: dispatchAllocations,
    },
    error: null,
  };
}

export async function getOrderDetail(orderId: string): Promise<ActionResult<OrderDetail>> {
  const idParsed = uuidSchema.safeParse(orderId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid order id." };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  return loadOrderDetail(supabase, idParsed.data);
}

// ---------------------------------------------------------------------------
// previewOrderPricing
// ---------------------------------------------------------------------------
type OfferQueryRow = {
  id: string;
  title: string;
  offer_type: OrderEligibleOffer["offer_type"];
  applicable_product_id: string | null;
  applicable_buyer_type: BuyerType | null;
  buy_quantity: number | null;
  get_free_quantity: number;
  extra_discount_pct: number;
  valid_from: string | null;
  valid_to: string | null;
};

async function loadEligibleOffers(
  supabase: OrdersClient,
): Promise<{ data: OfferQueryRow[]; error: PostgrestError | null }> {
  return fetchAllPages<OfferQueryRow>(() =>
    supabase
      .from("offers")
      .select(
        "id,title,offer_type,applicable_product_id,applicable_buyer_type,buy_quantity,get_free_quantity,extra_discount_pct,valid_from,valid_to",
      )
      .eq("is_active", true)
      .order("id", { ascending: true }),
  );
}

function offerValidOn(offer: OfferQueryRow, orderDate: string): boolean {
  if (offer.valid_from && offer.valid_from > orderDate) {
    return false;
  }

  if (offer.valid_to && offer.valid_to < orderDate) {
    return false;
  }

  return true;
}

function toEligibleOffer(offer: OfferQueryRow): OrderEligibleOffer {
  return {
    id: offer.id,
    title: offer.title,
    offer_type: offer.offer_type,
    applicable_product_id: offer.applicable_product_id,
    applicable_buyer_type: offer.applicable_buyer_type,
    buy_quantity: offer.buy_quantity,
    get_free_quantity: offer.get_free_quantity,
    extra_discount_pct: offer.extra_discount_pct,
    valid_from: offer.valid_from,
    valid_to: offer.valid_to,
  };
}

function freeQuantityForOffer(offer: OfferQueryRow, billedQuantity: number): number {
  if (offer.offer_type !== "buy_x_get_y") {
    return 0;
  }

  const buyQuantity = offer.buy_quantity ?? 0;

  if (buyQuantity <= 0 || offer.get_free_quantity <= 0) {
    return 0;
  }

  return Math.floor(billedQuantity / buyQuantity) * offer.get_free_quantity;
}

export async function previewOrderPricing(
  input: PreviewOrderPricingInput,
): Promise<ActionResult<OrderPricingPreview>> {
  const parsed = previewOrderPricingSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data: buyer, error: buyerError } = await supabase
    .from("buyers")
    .select("id,company_name,buyer_type,base_discount_pct,is_active")
    .eq("id", parsed.data.buyer_id)
    .maybeSingle();

  if (buyerError) {
    return { data: null, error: toSafeActionError(buyerError, "Could not load the buyer.") };
  }

  if (!buyer) {
    return { data: null, error: "Buyer not found." };
  }

  if (buyer.is_active !== true) {
    return { data: null, error: `Buyer ${buyer.company_name} is inactive` };
  }

  const orderDate = parsed.data.order_date ?? todayIso();

  const offersResult = await loadEligibleOffers(supabase);
  if (offersResult.error) {
    return {
      data: null,
      error: toSafeActionError(offersResult.error, "Could not load the offers."),
    };
  }

  const matchesBuyer = (offer: OfferQueryRow) =>
    offer.applicable_buyer_type === null || offer.applicable_buyer_type === buyer.buyer_type;

  const lines: OrderPricingLinePreview[] = [];
  const totals = {
    billed_quantity: 0,
    free_quantity: 0,
    gross_amount: 0,
    discount_amount: 0,
    net_amount: 0,
  };

  // Exact integer accumulators (hundredths) so the preview never drifts a
  // paisa away from the PostgreSQL generated columns.
  let grossAmountHundredths = BIGINT_ZERO;
  let discountAmountHundredths = BIGINT_ZERO;
  let netAmountHundredths = BIGINT_ZERO;

  for (const item of parsed.data.items) {
    const { data: product, error: productError } = await supabase
      .from("products")
      .select(
        "id,sku_code,name,product_type,kit_packing_mode,is_sold_separately,is_active,default_mrp",
      )
      .eq("id", item.product_id)
      .maybeSingle();

    if (productError) {
      return {
        data: null,
        error: toSafeActionError(productError, "Could not load the product."),
      };
    }

    if (!product) {
      return { data: null, error: "Product not found." };
    }

    if (product.is_active !== true) {
      return { data: null, error: `Product ${product.sku_code} is inactive` };
    }

    if (product.is_sold_separately !== true) {
      return {
        data: null,
        error: `Kit-only or non-sellable item ${product.sku_code} cannot be added to a sales order`,
      };
    }

    const eligibleOffers = offersResult.data
      .filter(
        (offer) =>
          offerValidOn(offer, orderDate)
          && matchesBuyer(offer)
          && (offer.applicable_product_id === null || offer.applicable_product_id === product.id),
      )
      .map(toEligibleOffer);

    let selectedOffer: OfferQueryRow | null = null;

    if (item.applied_offer_id) {
      selectedOffer =
        offersResult.data.find((offer) => offer.id === item.applied_offer_id) ?? null;

      if (!selectedOffer) {
        return {
          data: null,
          error: "The selected offer is not active or not valid on the order date.",
        };
      }

      const compatible =
        offerValidOn(selectedOffer, orderDate)
        && matchesBuyer(selectedOffer)
        && (selectedOffer.applicable_product_id === null
          || selectedOffer.applicable_product_id === product.id);

      if (!compatible) {
        return {
          data: null,
          error: `Offer ${selectedOffer.title} does not apply to this product or buyer.`,
        };
      }
    }

    const buyXOffers = eligibleOffers
      .filter((offer) => offer.offer_type === "buy_x_get_y")
      .sort((a, b) => {
        const ratioA =
          (a.get_free_quantity || 0) / Math.max(a.buy_quantity ?? 0, 1);
        const ratioB =
          (b.get_free_quantity || 0) / Math.max(b.buy_quantity ?? 0, 1);
        return ratioB - ratioA || (a.id < b.id ? -1 : 1);
      });

    const extraOffers = eligibleOffers
      .filter((offer) => offer.offer_type === "extra_discount")
      .sort((a, b) => b.extra_discount_pct - a.extra_discount_pct || (a.id < b.id ? -1 : 1));

    const autoBuyX = buyXOffers[0] ?? null;
    const autoExtra = extraOffers[0] ?? null;

    let freeQuantity: number;
    let extraDiscount: number;

    if (selectedOffer && selectedOffer.offer_type === "buy_x_get_y") {
      freeQuantity = item.free_quantity ?? freeQuantityForOffer(selectedOffer, item.billed_quantity);
      extraDiscount = item.extra_discount_pct ?? 0;
    } else if (selectedOffer && selectedOffer.offer_type === "extra_discount") {
      freeQuantity = item.free_quantity ?? 0;
      extraDiscount = item.extra_discount_pct ?? selectedOffer.extra_discount_pct;
    } else {
      freeQuantity =
        item.free_quantity ?? (autoBuyX ? freeQuantityForOffer(autoBuyX, item.billed_quantity) : 0);
      extraDiscount = item.extra_discount_pct ?? (autoExtra ? autoExtra.extra_discount_pct : 0);
    }

    const finalDiscount = item.final_discount_pct
      ?? Math.min(100, buyer.base_discount_pct + extraDiscount);

    let appliedOfferId: string | null = null;

    if (item.applied_offer_id) {
      appliedOfferId = item.applied_offer_id;
    } else if (freeQuantity > 0 && autoBuyX) {
      appliedOfferId = autoBuyX.id;
    } else if (extraDiscount > 0 && autoExtra) {
      appliedOfferId = autoExtra.id;
    }

    const appliedOfferTitle =
      (appliedOfferId
        ? offersResult.data.find((offer) => offer.id === appliedOfferId)?.title
        : null) ?? null;

    const unitMrp = item.unit_mrp ?? product.default_mrp;
    const totalQuantity = item.billed_quantity + freeQuantity;

    // Exact integer maths: identical to PostgreSQL `round(numeric, 2)` on the
    // `order_items` generated columns (half away from zero, no float drift).
    const lineGrossH = lineGrossHundredths(item.billed_quantity, unitMrp);
    const lineDiscountH = lineDiscountHundredths(
      item.billed_quantity,
      unitMrp,
      finalDiscount,
    );
    const lineNetH = lineGrossH - lineDiscountH;

    const lineGross = hundredthsToNumber(lineGrossH);
    const lineDiscount = hundredthsToNumber(lineDiscountH);
    const lineNet = hundredthsToNumber(lineNetH);

    lines.push({
      product_id: product.id,
      sku_code: product.sku_code,
      product_name: product.name,
      product_type: product.product_type,
      is_sold_separately: product.is_sold_separately,
      billed_quantity: item.billed_quantity,
      free_quantity: freeQuantity,
      total_quantity: totalQuantity,
      unit_mrp: unitMrp,
      applied_offer_id: appliedOfferId,
      applied_offer_title: appliedOfferTitle,
      base_discount_pct: buyer.base_discount_pct,
      extra_discount_pct: extraDiscount,
      final_discount_pct: finalDiscount,
      line_gross: lineGross,
      line_discount: lineDiscount,
      line_net: lineNet,
      eligible_offers: eligibleOffers,
    });

    totals.billed_quantity += item.billed_quantity;
    totals.free_quantity += freeQuantity;
    grossAmountHundredths += lineGrossH;
    discountAmountHundredths += lineDiscountH;
    netAmountHundredths += lineNetH;
  }

  totals.gross_amount = hundredthsToNumber(grossAmountHundredths);
  totals.discount_amount = hundredthsToNumber(discountAmountHundredths);
  totals.net_amount = hundredthsToNumber(netAmountHundredths);

  return {
    data: {
      buyer_id: buyer.id,
      buyer_name: buyer.company_name,
      buyer_type: buyer.buyer_type,
      base_discount_pct: buyer.base_discount_pct,
      order_date: orderDate,
      lines,
      totals,
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// createOrder
// ---------------------------------------------------------------------------
export async function createOrder(
  input: CreateOrderInput,
): Promise<ActionResult<CreateOrderResult>> {
  const parsed = createOrderSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("create_order_with_items", {
    p_channel: parsed.data.channel,
    p_buyer_id: parsed.data.buyer_id,
    p_fulfilled_from_location_id: parsed.data.fulfilled_from_location_id,
    p_order_date: parsed.data.order_date ?? todayIso(),
    p_external_order_id: parsed.data.external_order_id ?? null,
    p_external_shipment_id: parsed.data.external_shipment_id ?? null,
    p_customer_name: parsed.data.customer_name ?? null,
    p_shipping_city: parsed.data.shipping_city ?? null,
    p_awb_number: parsed.data.awb_number ?? null,
    p_notes: parsed.data.notes ?? null,
    p_items: parsed.data.items.map((item) => ({
      product_id: item.product_id,
      billed_quantity: item.billed_quantity,
      // Omitted benefits are derived by the RPC from the applied offer so
      // booking matches previewOrderPricing(); an explicit 0 stays an override.
      free_quantity: item.free_quantity ?? null,
      unit_mrp: item.unit_mrp ?? null,
      applied_offer_id: item.applied_offer_id ?? null,
      extra_discount_pct: item.extra_discount_pct ?? null,
      final_discount_pct: item.final_discount_pct ?? null,
    })),
  });

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not create the order.") };
  }

  const created = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!created) {
    return { data: null, error: "Could not create the order." };
  }

  const detailResult = await loadOrderDetail(supabase, created.order_id);

  return {
    data: {
      order_id: created.order_id,
      order_number: created.order_number,
      detail: detailResult.data,
      detail_error: detailResult.error,
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// cancelOrder
// ---------------------------------------------------------------------------
export async function cancelOrder(
  orderId: string,
  reason: string,
): Promise<ActionResult<OrderDetail>> {
  const parsed = cancelOrderSchema.safeParse({ order_id: orderId, reason });
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { error } = await supabase.rpc("cancel_order", {
    p_order_id: parsed.data.order_id,
    p_reason: parsed.data.reason,
  });

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not cancel the order.") };
  }

  return loadOrderDetail(supabase, parsed.data.order_id);
}
