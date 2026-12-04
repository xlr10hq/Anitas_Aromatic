"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { fetchAllPages } from "@/modules/shared/pagination";
import type { ItemType, PoStatus, PoType } from "@/types/database";

import { requireProcurementRole } from "./auth";
import {
  formatZodError,
  reorderQueueFilterSchema,
  sanitizeSearch,
  type ReorderQueueFilter,
} from "./schemas";
import type { ActionResult, ReorderQueueItem } from "./types";

/**
 * Only released purchase orders count as incoming stock. Drafts are unapproved
 * and cancelled/closed orders will never arrive, so both are ignored.
 */
const INCOMING_PO_STATUSES: PoStatus[] = ["approved", "sent", "partially_received"];

type BalanceRow = { item_id: string; on_hand: number; reserved: number };

type BalanceTotals = {
  on_hand: number;
  reserved: number;
  available: number;
};

function emptyTotals(): BalanceTotals {
  return { on_hand: 0, reserved: 0, available: 0 };
}

function addBalance(
  totals: Map<string, BalanceTotals>,
  itemId: string,
  onHand: number,
  reserved: number,
): void {
  const current = totals.get(itemId) ?? emptyTotals();

  current.on_hand += onHand;
  current.reserved += reserved;
  current.available += onHand - reserved;

  totals.set(itemId, current);
}

/**
 * Items at the main office that are at or below their reorder point, with the
 * quantity already on the way from released purchase orders.
 *
 * Admin / editor only — viewers never see purchasing data.
 */
export async function getReorderQueue(
  filter: ReorderQueueFilter = {},
): Promise<ActionResult<ReorderQueueItem[]>> {
  const parsed = reorderQueueFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ["admin", "editor"]);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { item_type, search, limit } = parsed.data;

  const { data: mainOffice, error: locationError } = await supabase
    .from("storage_locations")
    .select("id,name")
    .eq("location_type", "main_office")
    .order("name", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (locationError) {
    return {
      data: null,
      error: toSafeActionError(locationError, "Could not load the Main Office location."),
    };
  }

  if (!mainOffice) {
    return { data: null, error: "The Main Office storage location is missing." };
  }

  const includeProducts = item_type === undefined || item_type === "product";
  const includePackaging = item_type === undefined || item_type === "packaging";

  const { data: products, error: productsError } = includeProducts
    ? await supabase
        .from("products")
        .select("id,sku_code,name,reorder_point,default_manufacturer_id")
        .eq("is_active", true)
        .gt("reorder_point", 0)
        .order("name", { ascending: true })
    : { data: [], error: null };

  if (productsError) {
    return { data: null, error: toSafeActionError(productsError, "Could not load products.") };
  }

  const { data: materials, error: materialsError } = includePackaging
    ? await supabase
        .from("packaging_materials")
        .select("id,packaging_code,name,unit_of_measure,reorder_point,default_supplier_id")
        .eq("is_active", true)
        .gt("reorder_point", 0)
        .order("name", { ascending: true })
    : { data: [], error: null };

  if (materialsError) {
    return {
      data: null,
      error: toSafeActionError(materialsError, "Could not load packaging materials."),
    };
  }

  const [{ data: productBalances, error: productBalancesError }, { data: packagingBalances, error: packagingBalancesError }] =
    await Promise.all([
      includeProducts
        ? fetchAllPages<BalanceRow>(() =>
            supabase
              .from("stock_balances")
              .select("item_id,on_hand,reserved")
              .eq("item_type", "product")
              .eq("location_id", mainOffice.id)
              .order("id", { ascending: true }),
          )
        : Promise.resolve({ data: [] as BalanceRow[], error: null }),
      includePackaging
        ? fetchAllPages<BalanceRow>(() =>
            supabase
              .from("stock_balances")
              .select("item_id,on_hand,reserved")
              .eq("item_type", "packaging")
              .eq("location_id", mainOffice.id)
              .order("id", { ascending: true }),
          )
        : Promise.resolve({ data: [] as BalanceRow[], error: null }),
    ]);

  if (productBalancesError) {
    return {
      data: null,
      error: toSafeActionError(productBalancesError, "Could not load product balances."),
    };
  }

  if (packagingBalancesError) {
    return {
      data: null,
      error: toSafeActionError(
        packagingBalancesError,
        "Could not load packaging balances.",
      ),
    };
  }

  // Open purchase orders: only released statuses count towards incoming stock,
  // and only orders delivering into Main Office can relieve a Main Office
  // shortage (factory-delivered packaging POs must never hide one).
  const { data: openOrders, error: ordersError } = await fetchAllPages<{
    id: string;
    po_type: PoType;
  }>(() =>
    supabase
      .from("purchase_orders")
      .select("id,po_type")
      .in("status", INCOMING_PO_STATUSES)
      .eq("delivery_location_id", mainOffice.id)
      .order("id", { ascending: true }),
  );

  if (ordersError) {
    return {
      data: null,
      error: toSafeActionError(ordersError, "Could not load open purchase orders."),
    };
  }

  const productOrderIds = openOrders
    .filter((order) => order.po_type === "finished_goods")
    .map((order) => order.id);
  const packagingOrderIds = openOrders
    .filter((order) => order.po_type === "packaging")
    .map((order) => order.id);

  const incomingByItem = new Map<string, number>();

  const loadIncoming = async (orderIds: string[], type: ItemType) => {
    if (orderIds.length === 0) {
      return {
        data: [] as Array<{ item_id: string; ordered_qty: number; received_qty: number }>,
        error: null,
      };
    }

    return fetchAllPages<{ item_id: string; ordered_qty: number; received_qty: number }>(() =>
      supabase
        .from("purchase_order_items")
        .select("item_id,ordered_qty,received_qty")
        .eq("item_type", type)
        .in("purchase_order_id", orderIds)
        .order("id", { ascending: true }),
    );
  };

  const [{ data: productIncoming, error: productIncomingError }, { data: packagingIncoming, error: packagingIncomingError }] =
    await Promise.all([
      loadIncoming(productOrderIds, "product"),
      loadIncoming(packagingOrderIds, "packaging"),
    ]);

  if (productIncomingError) {
    return {
      data: null,
      error: toSafeActionError(productIncomingError, "Could not load incoming product quantities."),
    };
  }

  if (packagingIncomingError) {
    return {
      data: null,
      error: toSafeActionError(
        packagingIncomingError,
        "Could not load incoming packaging quantities.",
      ),
    };
  }

  for (const item of [...(productIncoming ?? []), ...(packagingIncoming ?? [])]) {
    const outstanding = Math.max(0, item.ordered_qty - item.received_qty);
    incomingByItem.set(item.item_id, (incomingByItem.get(item.item_id) ?? 0) + outstanding);
  }

  const productTotals = new Map<string, BalanceTotals>();
  const packagingTotals = new Map<string, BalanceTotals>();

  for (const balance of productBalances ?? []) {
    addBalance(productTotals, balance.item_id, balance.on_hand, balance.reserved);
  }

  for (const balance of packagingBalances ?? []) {
    addBalance(packagingTotals, balance.item_id, balance.on_hand, balance.reserved);
  }

  const supplierIds = Array.from(
    new Set(
      [
        ...(products ?? []).map((product) => product.default_manufacturer_id),
        ...(materials ?? []).map((material) => material.default_supplier_id),
      ].filter((value): value is string => typeof value === "string"),
    ),
  );

  const supplierNames = new Map<string, string>();

  if (supplierIds.length > 0) {
    const { data: suppliers } = await supabase
      .from("suppliers")
      .select("id,name")
      .in("id", supplierIds);

    for (const supplier of suppliers ?? []) {
      supplierNames.set(supplier.id, supplier.name);
    }
  }

  const term = search ? sanitizeSearch(search).toLowerCase() : "";
  const queue: Array<{ item: ReorderQueueItem; headroom: number }> = [];

  for (const product of products ?? []) {
    const totals = productTotals.get(product.id) ?? emptyTotals();
    const incoming = incomingByItem.get(product.id) ?? 0;

    if (totals.available + incoming > product.reorder_point) {
      continue;
    }

    if (
      term &&
      !product.name.toLowerCase().includes(term) &&
      !product.sku_code.toLowerCase().includes(term)
    ) {
      continue;
    }

    queue.push({
      item: {
        item_type: "product",
        item_id: product.id,
        code: product.sku_code,
        name: product.name,
        unit_of_measure: "pcs",
        location_id: mainOffice.id,
        location_name: mainOffice.name,
        on_hand: totals.on_hand,
        reserved: totals.reserved,
        available_qty: totals.available,
        incoming_po_qty: incoming,
        reorder_point: product.reorder_point,
        suggested_order_qty: Math.max(
          0,
          product.reorder_point - (totals.available + incoming),
        ),
        default_supplier_id: product.default_manufacturer_id,
        default_supplier_name: product.default_manufacturer_id
          ? (supplierNames.get(product.default_manufacturer_id) ?? null)
          : null,
      },
      headroom: totals.available + incoming - product.reorder_point,
    });
  }

  for (const material of materials ?? []) {
    const totals = packagingTotals.get(material.id) ?? emptyTotals();
    const incoming = incomingByItem.get(material.id) ?? 0;

    if (totals.available + incoming > material.reorder_point) {
      continue;
    }

    if (
      term &&
      !material.name.toLowerCase().includes(term) &&
      !material.packaging_code.toLowerCase().includes(term)
    ) {
      continue;
    }

    queue.push({
      item: {
        item_type: "packaging",
        item_id: material.id,
        code: material.packaging_code,
        name: material.name,
        unit_of_measure: material.unit_of_measure,
        location_id: mainOffice.id,
        location_name: mainOffice.name,
        on_hand: totals.on_hand,
        reserved: totals.reserved,
        available_qty: totals.available,
        incoming_po_qty: incoming,
        reorder_point: material.reorder_point,
        suggested_order_qty: Math.max(
          0,
          material.reorder_point - (totals.available + incoming),
        ),
        default_supplier_id: material.default_supplier_id,
        default_supplier_name: material.default_supplier_id
          ? (supplierNames.get(material.default_supplier_id) ?? null)
          : null,
      },
      headroom: totals.available + incoming - material.reorder_point,
    });
  }

  queue.sort((a, b) => {
    if (a.headroom !== b.headroom) {
      return a.headroom - b.headroom;
    }

    return a.item.name.localeCompare(b.item.name);
  });

  return {
    data: queue.slice(0, limit ?? 100).map((entry) => entry.item),
    error: null,
  };
}
