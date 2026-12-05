"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { chunkArray, fetchAllPages } from "@/modules/shared/pagination";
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

    const rows: Array<{ item_id: string; ordered_qty: number; received_qty: number }> = [];

    // Chunk the `.in()` filter so a long open-PO list cannot exceed Supabase's
    // 16 KB request-URL limit.
    for (const chunk of chunkArray(orderIds)) {
      const result = await fetchAllPages<{
        item_id: string;
        ordered_qty: number;
        received_qty: number;
      }>(() =>
        supabase
          .from("purchase_order_items")
          .select("item_id,ordered_qty,received_qty")
          .eq("item_type", type)
          .in("purchase_order_id", chunk)
          .order("id", { ascending: true }),
      );

      if (result.error) {
        return { data: rows, error: result.error };
      }

      rows.push(...result.data);
    }

    return { data: rows, error: null };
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
    for (const chunk of chunkArray(supplierIds)) {
      const { data: suppliers } = await supabase
        .from("suppliers")
        .select("id,name")
        .in("id", chunk);

      for (const supplier of suppliers ?? []) {
        supplierNames.set(supplier.id, supplier.name);
      }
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
        last_purchase_rate: null,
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
        last_purchase_rate: null,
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

  // `last_purchase_rate` is display metadata only (never used for filtering or
  // ordering), so apply the search/sort/limit window first and resolve prices
  // for just the rows that are returned.
  const selected = queue.slice(0, limit ?? 100);

  // -------------------------------------------------------------------------
  // Last purchase rate: newest non-cancelled PO line per (item_type, item_id)
  // -------------------------------------------------------------------------
  const queuedItemIds = Array.from(new Set(selected.map((entry) => entry.item.item_id)));

  if (queuedItemIds.length > 0) {
    const pricedOrdersResult = await fetchAllPages<{
      id: string;
      order_date: string;
      created_at: string;
    }>(() =>
      supabase
        .from("purchase_orders")
        .select("id,order_date,created_at")
        .neq("status", "cancelled")
        .order("id", { ascending: true }),
    );

    if (pricedOrdersResult.error) {
      return {
        data: null,
        error: toSafeActionError(
          pricedOrdersResult.error,
          "Could not load the purchase order history for pricing.",
        ),
      };
    }

    const poMetaById = new Map(
      pricedOrdersResult.data.map((order) => [order.id, order] as const),
    );

    if (poMetaById.size > 0) {
      // Filter by item only: a `.in()` on every non-cancelled PO id would blow
      // past the URL length limit on a long PO history. Cancelled orders are
      // dropped below through the PO meta map. Item ids are chunked so even a
      // 500-row page stays well under the 16 KB limit.
      type PricedItem = {
        id: string;
        purchase_order_id: string;
        item_type: ItemType;
        item_id: string;
        unit_price: number;
      };

      const pricedItems: PricedItem[] = [];

      for (const chunk of chunkArray(queuedItemIds)) {
        const pricedItemsResult = await fetchAllPages<PricedItem>(() =>
          supabase
            .from("purchase_order_items")
            .select("id,purchase_order_id,item_type,item_id,unit_price")
            .in("item_id", chunk)
            .order("id", { ascending: true }),
        );

        if (pricedItemsResult.error) {
          return {
            data: null,
            error: toSafeActionError(
              pricedItemsResult.error,
              "Could not load the last purchase rates.",
            ),
          };
        }

        pricedItems.push(...pricedItemsResult.data);
      }

      type PricedCandidate = {
        key: string;
        unit_price: number;
        order_date: string;
        po_created_at: string;
        po_id: string;
      };

      const candidates: PricedCandidate[] = [];

      // Merge across every chunk before sorting so the newest PO still wins.
      for (const item of pricedItems) {
        const order = poMetaById.get(item.purchase_order_id);

        if (!order) {
          continue;
        }

        candidates.push({
          key: `${item.item_type}:${item.item_id}`,
          unit_price: item.unit_price,
          order_date: order.order_date,
          po_created_at: order.created_at,
          po_id: order.id,
        });
      }

      // Newest purchase order first; the first hit per item wins.
      candidates.sort((a, b) => {
        if (a.order_date !== b.order_date) {
          return a.order_date < b.order_date ? 1 : -1;
        }

        if (a.po_created_at !== b.po_created_at) {
          return a.po_created_at < b.po_created_at ? 1 : -1;
        }

        return a.po_id < b.po_id ? 1 : -1;
      });

      const lastRateByKey = new Map<string, number>();

      for (const candidate of candidates) {
        if (!lastRateByKey.has(candidate.key)) {
          lastRateByKey.set(candidate.key, candidate.unit_price);
        }
      }

      for (const entry of selected) {
        entry.item.last_purchase_rate =
          lastRateByKey.get(`${entry.item.item_type}:${entry.item.item_id}`) ?? null;
      }
    }
  }

  return {
    data: selected.map((entry) => entry.item),
    error: null,
  };
}
