"use server";

import type { PostgrestError } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import {
  chunkArray,
  fetchAllPages,
  POSTGREST_PAGE_SIZE,
  type FetchAllPagesResult,
  type PageableQuery,
} from "@/modules/shared/pagination";
import {
  uuidSchema,
  type GoodsReceiptNoteRow,
  type GrnItemRow,
  type GrnPackagingDeductionRow,
  type ItemType,
  type KitPackingMode,
  type PoStatus,
  type PoType,
  type ProductType,
  type PurchaseOrderItemRow,
  type SubmitGrnItemInput,
} from "@/types/database";

import { requireProcurementRole, type ProcurementClient } from "./auth";
import {
  formatZodError,
  grnFilterSchema,
  grnPreviewInputSchema,
  purchaseOrderFilterSchema,
  sanitizeSearch,
  submitGrnInputSchema,
  type GrnFilter,
  type GrnLineInput,
  type GrnPreviewInput,
  type PurchaseOrderFilter,
  type SubmitGrnInput,
} from "./schemas";
import type {
  ActionResult,
  GrnBatchSummary,
  GrnDetail,
  GrnDetailLine,
  GrnListItem,
  GrnPackagingDeductionDetail,
  GrnPackagingDeductionPreview,
  GrnPreviewResult,
  GrnProjectedStockDelta,
  ReceivablePurchaseOrder,
  ReceivablePurchaseOrderLine,
  SubmitGrnResult,
} from "./types";

const STAFF_ROLES = ["admin", "editor"] as const;

/** Free-text lookups are capped so the generated `.or(...)` stays short. */
const SEARCH_ID_LIMIT = 50;

/** Only released orders can be received (Gate 1 already happened). */
const RECEIVABLE_STATUSES: PoStatus[] = ["sent", "partially_received"];

// ---------------------------------------------------------------------------
// Shared lookups
// ---------------------------------------------------------------------------
type NameRow = { id: string; name: string };

/**
 * Runs one `.in(...)` query per id chunk and merges the pages. Keeps every
 * PostgREST request URL comfortably under Supabase's 16 KB limit.
 */
async function fetchAllPagesChunked<T>(
  ids: readonly string[],
  queryFactory: (chunk: string[]) => PageableQuery<T>,
): Promise<FetchAllPagesResult<T>> {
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

/**
 * Reads at most `wanted` rows across 1,000-row pages. Used when a single
 * `.in(...)` filter has to be split into several bounded-id requests: each
 * chunk only needs its own top `wanted` rows to build a correct global page.
 */
async function fetchUpTo<T>(
  queryFactory: () => PageableQuery<T>,
  wanted: number,
): Promise<FetchAllPagesResult<T>> {
  const rows: T[] = [];
  let offset = 0;

  while (rows.length < wanted) {
    const to = Math.min(offset + POSTGREST_PAGE_SIZE - 1, wanted - 1);
    const { data, error } = await queryFactory().range(offset, to);

    if (error) {
      return { data: rows, error };
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length === 0) {
      break;
    }

    offset += page.length;
  }

  return { data: rows, error: null };
}

function mapNames(rows: NameRow[] | null | undefined): Map<string, string> {
  return new Map((rows ?? []).map((row) => [row.id, row.name] as const));
}

/** Matches the SQL ordering: received_date desc, created_at desc, id asc. */
function compareGrnOrder(a: GoodsReceiptNoteRow, b: GoodsReceiptNoteRow): number {
  if (a.received_date !== b.received_date) {
    return a.received_date < b.received_date ? 1 : -1;
  }

  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? 1 : -1;
  }

  if (a.id === b.id) {
    return 0;
  }

  return a.id < b.id ? -1 : 1;
}

async function loadSupplierNames(
  supabase: ProcurementClient,
  ids: string[],
): Promise<{ data: Map<string, string>; error: PostgrestError | null }> {
  if (ids.length === 0) {
    return { data: new Map(), error: null };
  }

  const result = await fetchAllPagesChunked<NameRow>(ids, (chunk) =>
    supabase.from("suppliers").select("id,name").in("id", chunk).order("id", { ascending: true }),
  );

  return { data: mapNames(result.data), error: result.error };
}

async function loadLocationNames(
  supabase: ProcurementClient,
  ids: string[],
): Promise<{ data: Map<string, string>; error: PostgrestError | null }> {
  if (ids.length === 0) {
    return { data: new Map(), error: null };
  }

  const result = await fetchAllPagesChunked<NameRow>(ids, (chunk) =>
    supabase
      .from("storage_locations")
      .select("id,name")
      .in("id", chunk)
      .order("id", { ascending: true }),
  );

  return { data: mapNames(result.data), error: result.error };
}

async function loadUserNames(
  supabase: ProcurementClient,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map();
  }

  const result = await fetchAllPagesChunked<{ id: string; full_name: string | null }>(ids, (chunk) =>
    supabase.from("users").select("id,full_name").in("id", chunk).order("id", { ascending: true }),
  );
  const names = new Map<string, string>();

  for (const user of result.data) {
    if (user.full_name) {
      names.set(user.id, user.full_name);
    }
  }

  return names;
}

type CatalogEntry = {
  code: string;
  name: string;
  unit_of_measure: string;
  product_type?: ProductType;
  kit_packing_mode?: KitPackingMode | null;
};

type CatalogMaps = {
  products: Map<string, CatalogEntry>;
  packaging: Map<string, CatalogEntry>;
};

async function loadCatalog(
  supabase: ProcurementClient,
  items: Array<{ item_type: ItemType; item_id: string }>,
): Promise<{ data: CatalogMaps; error: PostgrestError | null }> {
  const productIds = Array.from(
    new Set(items.filter((item) => item.item_type === "product").map((item) => item.item_id)),
  );
  const packagingIds = Array.from(
    new Set(items.filter((item) => item.item_type === "packaging").map((item) => item.item_id)),
  );

  const products = new Map<string, CatalogEntry>();
  const packaging = new Map<string, CatalogEntry>();

  if (productIds.length > 0) {
    const productRows = await fetchAllPagesChunked<{
      id: string;
      sku_code: string;
      name: string;
      product_type: ProductType;
      kit_packing_mode: KitPackingMode | null;
    }>(productIds, (chunk) =>
      supabase
        .from("products")
        .select("id,sku_code,name,product_type,kit_packing_mode")
        .in("id", chunk)
        .order("id", { ascending: true }),
    );

    if (productRows.error) {
      return { data: { products, packaging }, error: productRows.error };
    }

    for (const product of productRows.data) {
      products.set(product.id, {
        code: product.sku_code,
        name: product.name,
        unit_of_measure: "pcs",
        product_type: product.product_type,
        kit_packing_mode: product.kit_packing_mode,
      });
    }
  }

  if (packagingIds.length > 0) {
    const packagingRows = await fetchAllPagesChunked<{
      id: string;
      packaging_code: string;
      name: string;
      unit_of_measure: string;
    }>(packagingIds, (chunk) =>
      supabase
        .from("packaging_materials")
        .select("id,packaging_code,name,unit_of_measure")
        .in("id", chunk)
        .order("id", { ascending: true }),
    );

    if (packagingRows.error) {
      return { data: { products, packaging }, error: packagingRows.error };
    }

    for (const material of packagingRows.data) {
      packaging.set(material.id, {
        code: material.packaging_code,
        name: material.name,
        unit_of_measure: material.unit_of_measure,
      });
    }
  }

  return { data: { products, packaging }, error: null };
}

function catalogEntry(catalog: CatalogMaps, itemType: ItemType, itemId: string) {
  return itemType === "product" ? catalog.products.get(itemId) : catalog.packaging.get(itemId);
}

/** Pack-on-order kits are assembled at dispatch time, never purchased. */
function isPackOnOrderKit(entry: CatalogEntry | undefined): boolean {
  return entry?.product_type === "combo_kit" && entry.kit_packing_mode === "pack_on_order";
}

async function loadPurchaseOrderItems(
  supabase: ProcurementClient,
  purchaseOrderId: string,
): Promise<{ data: PurchaseOrderItemRow[]; error: PostgrestError | null }> {
  return fetchAllPages<PurchaseOrderItemRow>(() =>
    supabase
      .from("purchase_order_items")
      .select("*")
      .eq("purchase_order_id", purchaseOrderId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  );
}

function toRpcItem(item: GrnLineInput): SubmitGrnItemInput {
  return {
    purchase_order_item_id: item.purchase_order_item_id,
    received_qty: item.received_qty,
    damaged_qty: item.damaged_qty ?? 0,
    packaging_wastage_qty: item.packaging_wastage_qty ?? 0,
    batch_number: item.batch_number ?? null,
    mfg_date: item.mfg_date ?? null,
    expiry_date: item.expiry_date ?? null,
    batch_mrp: item.batch_mrp ?? null,
  };
}

// ---------------------------------------------------------------------------
// Quick Receive: orders that are ready for a GRN
// ---------------------------------------------------------------------------
export async function listReceivablePurchaseOrders(
  filter: PurchaseOrderFilter = {},
): Promise<ActionResult<ReceivablePurchaseOrder[]>> {
  const parsed = purchaseOrderFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  // `status` is intentionally ignored: this list is always the receivable set.
  const { po_type, supplier_id, search, limit } = parsed.data;

  let query = supabase
    .from("purchase_orders")
    .select("*")
    .in("status", RECEIVABLE_STATUSES)
    .order("order_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(limit ?? 100);

  if (po_type) {
    query = query.eq("po_type", po_type);
  }

  if (supplier_id) {
    query = query.eq("supplier_id", supplier_id);
  }

  const term = search ? sanitizeSearch(search) : "";

  if (term) {
    query = query.or(`po_number.ilike.%${term}%,notes.ilike.%${term}%`);
  }

  const { data: orders, error } = await query;

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not load the purchase orders awaiting receipt."),
    };
  }

  const orderIds = (orders ?? []).map((order) => order.id);

  if (orderIds.length === 0) {
    return { data: [], error: null };
  }

  const itemsResult = await fetchAllPagesChunked<PurchaseOrderItemRow>(orderIds, (chunk) =>
    supabase
      .from("purchase_order_items")
      .select("*")
      .in("purchase_order_id", chunk)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  );

  if (itemsResult.error) {
    return {
      data: null,
      error: toSafeActionError(itemsResult.error, "Could not load the purchase order lines."),
    };
  }

  const catalogResult = await loadCatalog(supabase, itemsResult.data);

  if (catalogResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        catalogResult.error,
        "Could not load the purchase order item details.",
      ),
    };
  }

  const supplierNames = await loadSupplierNames(
    supabase,
    Array.from(new Set((orders ?? []).map((order) => order.supplier_id))),
  );

  if (supplierNames.error) {
    return {
      data: null,
      error: toSafeActionError(supplierNames.error, "Could not load purchase order suppliers."),
    };
  }

  const locationNames = await loadLocationNames(
    supabase,
    Array.from(new Set((orders ?? []).map((order) => order.delivery_location_id))),
  );

  if (locationNames.error) {
    return {
      data: null,
      error: toSafeActionError(
        locationNames.error,
        "Could not load purchase order delivery locations.",
      ),
    };
  }

  const result: ReceivablePurchaseOrder[] = [];

  for (const order of orders ?? []) {
    const lines: ReceivablePurchaseOrderLine[] = [];

    for (const item of itemsResult.data) {
      if (item.purchase_order_id !== order.id) {
        continue;
      }

      const remaining = Math.max(0, item.ordered_qty - item.received_qty);

      if (remaining === 0) {
        continue;
      }

      const entry = catalogEntry(catalogResult.data, item.item_type, item.item_id);

      // Pack-on-order kits are never purchased as finished goods: they are
      // assembled at dispatch, so they must not appear in Quick Receive.
      if (isPackOnOrderKit(entry)) {
        continue;
      }

      lines.push({
        purchase_order_item_id: item.id,
        item_type: item.item_type,
        item_id: item.item_id,
        item_code: entry?.code ?? null,
        item_name: entry?.name ?? null,
        unit_of_measure: entry?.unit_of_measure ?? null,
        ordered_qty: item.ordered_qty,
        received_qty: item.received_qty,
        remaining_qty: remaining,
        unit_price: item.unit_price,
        requires_batch: item.item_type === "product",
      });
    }

    if (lines.length === 0) {
      continue;
    }

    result.push({
      id: order.id,
      po_number: order.po_number,
      po_type: order.po_type,
      status: order.status,
      supplier_id: order.supplier_id,
      supplier_name: supplierNames.data.get(order.supplier_id) ?? null,
      delivery_location_id: order.delivery_location_id,
      delivery_location_name: locationNames.data.get(order.delivery_location_id) ?? null,
      order_date: order.order_date,
      expected_delivery_date: order.expected_delivery_date,
      notes: order.notes,
      item_count: lines.length,
      remaining_qty_total: lines.reduce((total, line) => total + line.remaining_qty, 0),
      items: lines,
    });
  }

  return { data: result, error: null };
}

// ---------------------------------------------------------------------------
// Read-only impact preview (before Gate 2 submission)
// ---------------------------------------------------------------------------
export async function previewGrnImpact(
  input: GrnPreviewInput,
): Promise<ActionResult<GrnPreviewResult>> {
  const parsed = grnPreviewInputSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data: order, error } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", parsed.data.purchase_order_id)
    .maybeSingle();

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load the purchase order.") };
  }

  if (!order) {
    return { data: null, error: "Purchase order not found." };
  }

  if (!RECEIVABLE_STATUSES.includes(order.status)) {
    return {
      data: null,
      error: "Only sent or partially received purchase orders can be received via GRN.",
    };
  }

  const itemsResult = await loadPurchaseOrderItems(supabase, order.id);

  if (itemsResult.error) {
    return {
      data: null,
      error: toSafeActionError(itemsResult.error, "Could not load the purchase order lines."),
    };
  }

  const byId = new Map(itemsResult.data.map((item) => [item.id, item] as const));
  const seen = new Set<string>();
  const increments = new Map<string, number>();

  for (const line of parsed.data.items) {
    const poItem = byId.get(line.purchase_order_item_id);

    if (!poItem) {
      return {
        data: null,
        error: "Purchase order line does not belong to this purchase order.",
      };
    }

    if (seen.has(line.purchase_order_item_id)) {
      return {
        data: null,
        error: "Each purchase order line may only appear once on a GRN.",
      };
    }

    seen.add(line.purchase_order_item_id);

    if (poItem.received_qty + line.received_qty > poItem.ordered_qty) {
      return {
        data: null,
        error: `Received quantity exceeds remaining ordered quantity for line ${poItem.id}.`,
      };
    }

    if (line.received_qty + line.damaged_qty > 0) {
      increments.set(line.purchase_order_item_id, line.received_qty);
    }
  }

  const catalogResult = await loadCatalog(supabase, itemsResult.data);

  if (catalogResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        catalogResult.error,
        "Could not load the purchase order item details.",
      ),
    };
  }

  const supplierNames = await loadSupplierNames(supabase, [order.supplier_id]);
  const locationNames = await loadLocationNames(supabase, [order.delivery_location_id]);

  if (supplierNames.error) {
    return {
      data: null,
      error: toSafeActionError(supplierNames.error, "Could not load the purchase order supplier."),
    };
  }

  if (locationNames.error) {
    return {
      data: null,
      error: toSafeActionError(
        locationNames.error,
        "Could not load the purchase order delivery location.",
      ),
    };
  }

  // Projected destination stock per item (sums every batch at that location).
  const destinationItemIds = Array.from(
    new Set(itemsResult.data.map((item) => item.item_id)),
  );

  const balanceRows = await fetchAllPagesChunked<{ item_id: string; on_hand: number }>(
    destinationItemIds,
    (chunk) =>
      supabase
        .from("stock_balances")
        .select("item_id,on_hand")
        .eq("location_id", order.delivery_location_id)
        .in(
          "item_type",
          Array.from(new Set(itemsResult.data.map((item) => item.item_type))),
        )
        .in("item_id", chunk)
        .order("id", { ascending: true }),
  );

  if (balanceRows.error) {
    return {
      data: null,
      error: toSafeActionError(
        balanceRows.error,
        "Could not load the destination stock balances.",
      ),
    };
  }

  const currentOnHand = new Map<string, number>();

  for (const row of balanceRows.data) {
    currentOnHand.set(row.item_id, (currentOnHand.get(row.item_id) ?? 0) + row.on_hand);
  }

  const projectedItems: GrnProjectedStockDelta[] = [];

  for (const line of parsed.data.items) {
    const poItem = byId.get(line.purchase_order_item_id);

    if (!poItem) {
      continue;
    }

    const entry = catalogEntry(catalogResult.data, poItem.item_type, poItem.item_id);
    const current = currentOnHand.get(poItem.item_id) ?? 0;

    projectedItems.push({
      purchase_order_item_id: poItem.id,
      item_type: poItem.item_type,
      item_id: poItem.item_id,
      item_code: entry?.code ?? null,
      item_name: entry?.name ?? null,
      destination_location_id: order.delivery_location_id,
      destination_location_name: locationNames.data.get(order.delivery_location_id) ?? null,
      current_on_hand: current,
      received_qty: line.received_qty,
      projected_on_hand: current + line.received_qty,
    });
  }

  // Projected PO status follows exactly the same rule as submit_grn().
  let fullyReceived = itemsResult.data.length > 0;
  let anyReceived = false;

  for (const item of itemsResult.data) {
    const received = item.received_qty + (increments.get(item.id) ?? 0);

    if (received < item.ordered_qty) {
      fullyReceived = false;
    }

    if (received > 0) {
      anyReceived = true;
    }
  }

  const nextStatus: PoStatus = fullyReceived
    ? "closed"
    : anyReceived
      ? "partially_received"
      : order.status;

  // Factory packaging pre-computation (finished goods only).
  let factoryLocationId: string | null = null;
  let factoryLocationName: string | null = null;
  let packagingDeductions: GrnPackagingDeductionPreview[] = [];

  if (order.po_type === "finished_goods") {
    const { data: supplier, error: supplierError } = await supabase
      .from("suppliers")
      .select("id,linked_location_id")
      .eq("id", order.supplier_id)
      .maybeSingle();

    if (supplierError) {
      return {
        data: null,
        error: toSafeActionError(supplierError, "Could not load the purchase order supplier."),
      };
    }

    if (!supplier?.linked_location_id) {
      return { data: null, error: "Supplier does not have a linked factory location." };
    }

    const linkedFactoryLocationId: string = supplier.linked_location_id;
    factoryLocationId = linkedFactoryLocationId;

    const factoryLocation = await loadLocationNames(supabase, [linkedFactoryLocationId]);
    factoryLocationName = factoryLocation.data.get(linkedFactoryLocationId) ?? null;

    const productIds = Array.from(
      new Set(
        itemsResult.data
          .filter((item) => item.item_type === "product")
          .map((item) => item.item_id),
      ),
    );

    const usedByMaterial = new Map<string, { used: number; wastage: number }>();

    if (productIds.length > 0) {
      const linksResult = await fetchAllPagesChunked<{
        product_id: string;
        packaging_material_id: string;
        qty_per_unit: number;
      }>(productIds, (chunk) =>
        supabase
          .from("product_packaging_links")
          .select("product_id,packaging_material_id,qty_per_unit")
          .in("product_id", chunk)
          .order("id", { ascending: true }),
      );

      if (linksResult.error) {
        return {
          data: null,
          error: toSafeActionError(linksResult.error, "Could not load the product packaging BOM."),
        };
      }

      const links = linksResult.data;
      const linesByPoItem = new Map(
        parsed.data.items.map((line) => [line.purchase_order_item_id, line] as const),
      );

      for (const item of itemsResult.data) {
        const line = linesByPoItem.get(item.id);

        if (!line) {
          continue;
        }

        for (const link of links) {
          if (link.product_id !== item.item_id) {
            continue;
          }

          const current = usedByMaterial.get(link.packaging_material_id) ?? {
            used: 0,
            wastage: 0,
          };

          current.used += (line.received_qty + line.damaged_qty) * link.qty_per_unit;
          current.wastage += line.packaging_wastage_qty * link.qty_per_unit;
          usedByMaterial.set(link.packaging_material_id, current);
        }
      }
    }

    const materialIds = Array.from(usedByMaterial.keys()).filter((materialId) => {
      const entry = usedByMaterial.get(materialId);
      return entry ? entry.used + entry.wastage > 0 : false;
    });

    if (materialIds.length > 0) {
      const [materialsResult, factoryBalances] = await Promise.all([
        fetchAllPagesChunked<{
          id: string;
          packaging_code: string;
          name: string;
          unit_of_measure: string;
        }>(materialIds, (chunk) =>
          supabase
            .from("packaging_materials")
            .select("id,packaging_code,name,unit_of_measure")
            .in("id", chunk)
            .order("id", { ascending: true }),
        ),
        fetchAllPagesChunked<{ item_id: string; on_hand: number; reserved: number }>(
          materialIds,
          (chunk) =>
            supabase
              .from("stock_balances")
              .select("item_id,on_hand,reserved")
              .eq("item_type", "packaging")
              .eq("location_id", linkedFactoryLocationId)
              .in("item_id", chunk)
              .order("id", { ascending: true }),
        ),
      ]);

      if (materialsResult.error) {
        return {
          data: null,
          error: toSafeActionError(
            materialsResult.error,
            "Could not load the factory packaging materials.",
          ),
        };
      }

      if (factoryBalances.error) {
        return {
          data: null,
          error: toSafeActionError(
            factoryBalances.error,
            "Could not load the factory packaging balances.",
          ),
        };
      }

      const materials = materialsResult.data;

      const availableByMaterial = new Map<string, number>();

      for (const row of factoryBalances.data) {
        availableByMaterial.set(
          row.item_id,
          (availableByMaterial.get(row.item_id) ?? 0) + (row.on_hand - row.reserved),
        );
      }

      const materialById = new Map(
        (materials ?? []).map((material) => [material.id, material] as const),
      );

      packagingDeductions = materialIds.map((materialId) => {
        const totals = usedByMaterial.get(materialId) ?? { used: 0, wastage: 0 };
        const material = materialById.get(materialId);
        const current = availableByMaterial.get(materialId) ?? 0;
        const total = totals.used + totals.wastage;
        const shortage = Math.max(0, total - current);

        return {
          packaging_material_id: materialId,
          packaging_code: material?.packaging_code ?? null,
          name: material?.name ?? null,
          unit_of_measure: material?.unit_of_measure ?? null,
          current_available: current,
          used_qty: totals.used,
          wastage_qty: totals.wastage,
          total_deduction: total,
          projected_remaining: current - total,
          shortage_qty: shortage,
          sufficient: shortage === 0,
        };
      });

      packagingDeductions.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
    }
  }

  return {
    data: {
      purchase_order_id: order.id,
      po_number: order.po_number,
      po_type: order.po_type,
      po_status: order.status,
      supplier_id: order.supplier_id,
      supplier_name: supplierNames.data.get(order.supplier_id) ?? null,
      delivery_location_id: order.delivery_location_id,
      delivery_location_name: locationNames.data.get(order.delivery_location_id) ?? null,
      factory_location_id: factoryLocationId,
      factory_location_name: factoryLocationName,
      next_status: nextStatus,
      items: projectedItems,
      packaging_deductions: packagingDeductions,
      has_shortage: packagingDeductions.some((line) => !line.sufficient),
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// Gate 2 submission
// ---------------------------------------------------------------------------
export async function submitGrn(input: SubmitGrnInput): Promise<ActionResult<SubmitGrnResult>> {
  const parsed = submitGrnInputSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("submit_grn", {
    p_purchase_order_id: parsed.data.purchase_order_id,
    p_received_date: parsed.data.received_date,
    p_supplier_invoice_number: parsed.data.supplier_invoice_number ?? null,
    p_notes: parsed.data.notes ?? null,
    p_items: parsed.data.items.map(toRpcItem),
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not submit the goods receipt note."),
    };
  }

  const created = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!created) {
    return { data: null, error: "Could not submit the goods receipt note." };
  }

  // The GRN is committed at this point. A failed detail read must never be
  // reported as a failed submission — that would invite a double-booking.
  const detailResult = await getGrnDetail(created.grn_id);

  return {
    data: {
      grn_id: created.grn_id,
      grn_number: created.grn_number,
      po_status: created.po_status,
      detail: detailResult.data,
      detail_error: detailResult.error,
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// Buying -> GRN History
// ---------------------------------------------------------------------------
export async function listGrns(filter: GrnFilter = {}): Promise<ActionResult<GrnListItem[]>> {
  const parsed = grnFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { purchase_order_id, supplier_id, po_type, search, limit, offset } = parsed.data;
  const term = search ? sanitizeSearch(search) : "";

  // `po_type` lives on the purchase order, so resolve the matching ids first.
  let poTypeIds: string[] | null = null;

  if (po_type) {
    const poResult = await fetchAllPages<{ id: string }>(() =>
      supabase
        .from("purchase_orders")
        .select("id")
        .eq("po_type", po_type)
        .order("id", { ascending: true }),
    );

    if (poResult.error) {
      return {
        data: null,
        error: toSafeActionError(poResult.error, "Could not load purchase orders for this filter."),
      };
    }

    poTypeIds = poResult.data.map((row) => row.id);

    if (poTypeIds.length === 0) {
      return { data: [], error: null };
    }
  }

  // Free-text search spans GRN, PO and supplier fields; resolve the id sets
  // outside goods_receipt_notes and OR them with the local column matches.
  let searchPoIds: string[] = [];
  let searchSupplierIds: string[] = [];

  if (term) {
    const [poMatches, supplierMatches] = await Promise.all([
      supabase
        .from("purchase_orders")
        .select("id")
        .ilike("po_number", `%${term}%`)
        .limit(SEARCH_ID_LIMIT),
      supabase
        .from("suppliers")
        .select("id")
        .ilike("name", `%${term}%`)
        .limit(SEARCH_ID_LIMIT),
    ]);

    if (poMatches.error) {
      return {
        data: null,
        error: toSafeActionError(poMatches.error, "Could not search purchase orders."),
      };
    }

    if (supplierMatches.error) {
      return {
        data: null,
        error: toSafeActionError(supplierMatches.error, "Could not search suppliers."),
      };
    }

    searchPoIds = (poMatches.data ?? []).map((row) => row.id);
    searchSupplierIds = (supplierMatches.data ?? []).map((row) => row.id);
  }

  const pageSize = limit ?? 50;
  const start = offset ?? 0;
  const wanted = start + pageSize;

  // `po_type` lives on the purchase order, so a filter can expand to every PO
  // id of that type. Each id chunk gets its own query (keeping the URL bounded)
  // and `fetchUpTo` returns that chunk's top `wanted` rows; the merged, sorted
  // union is then sliced to the requested page.
  const buildQuery = (poIdChunk: string[] | null) => {
    let query = supabase
      .from("goods_receipt_notes")
      .select("*")
      .order("received_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true });

    if (purchase_order_id) {
      query = query.eq("purchase_order_id", purchase_order_id);
    }

    if (supplier_id) {
      query = query.eq("supplier_id", supplier_id);
    }

    if (poIdChunk) {
      query = query.in("purchase_order_id", poIdChunk);
    }

    if (term) {
      const orParts = [
        `grn_number.ilike.%${term}%`,
        `supplier_invoice_number.ilike.%${term}%`,
      ];

      if (searchSupplierIds.length > 0) {
        orParts.push(`supplier_id.in.(${searchSupplierIds.join(",")})`);
      }

      if (searchPoIds.length > 0) {
        orParts.push(`purchase_order_id.in.(${searchPoIds.join(",")})`);
      }

      query = query.or(orParts.join(","));
    }

    return query;
  };

  const poIdChunks: Array<string[] | null> = poTypeIds ? chunkArray(poTypeIds) : [null];
  const collected: GoodsReceiptNoteRow[] = [];

  for (const poIdChunk of poIdChunks) {
    const result = await fetchUpTo<GoodsReceiptNoteRow>(() => buildQuery(poIdChunk), wanted);

    if (result.error) {
      return {
        data: null,
        error: toSafeActionError(result.error, "Could not load the GRN history."),
      };
    }

    collected.push(...result.data);
  }

  const grns = collected.sort(compareGrnOrder).slice(start, start + pageSize);

  if (grns.length === 0) {
    return { data: [], error: null };
  }

  const grnIds = grns.map((grn) => grn.id);
  const poIds = Array.from(new Set(grns.map((grn) => grn.purchase_order_id)));

  const [itemsResult, purchaseOrdersResult, supplierNames, locationNames] = await Promise.all([
    fetchAllPagesChunked<GrnItemRow>(grnIds, (chunk) =>
      supabase
        .from("grn_items")
        .select("*")
        .in("grn_id", chunk)
        .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<{ id: string; po_number: string; po_type: PoType }>(poIds, (chunk) =>
      supabase
        .from("purchase_orders")
        .select("id,po_number,po_type")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
    loadSupplierNames(
      supabase,
      Array.from(new Set(grns.map((grn) => grn.supplier_id))),
    ),
    loadLocationNames(
      supabase,
      Array.from(new Set(grns.map((grn) => grn.delivery_location_id))),
    ),
  ]);

  if (itemsResult.error) {
    return {
      data: null,
      error: toSafeActionError(itemsResult.error, "Could not load the GRN lines."),
    };
  }

  if (purchaseOrdersResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        purchaseOrdersResult.error,
        "Could not load the GRN purchase orders.",
      ),
    };
  }

  if (supplierNames.error) {
    return {
      data: null,
      error: toSafeActionError(supplierNames.error, "Could not load the GRN suppliers."),
    };
  }

  if (locationNames.error) {
    return {
      data: null,
      error: toSafeActionError(locationNames.error, "Could not load the GRN delivery locations."),
    };
  }

  const userNameById = await loadUserNames(
    supabase,
    Array.from(new Set(grns.map((grn) => grn.received_by))),
  );

  // One chunked read for every batch referenced by this page's GRN lines, so
  // the history table can render `batch_summary` with zero N+1 queries.
  const grnBatchIds = Array.from(
    new Set(
      itemsResult.data
        .map((item) => item.batch_id)
        .filter((value): value is string => typeof value === "string"),
    ),
  );

  const grnBatchesResult = await fetchAllPagesChunked<{
    id: string;
    batch_number: string;
    expiry_date: string;
  }>(grnBatchIds, (chunk) =>
    supabase
      .from("batches")
      .select("id,batch_number,expiry_date")
      .in("id", chunk)
      .order("id", { ascending: true }),
  );

  if (grnBatchesResult.error) {
    return {
      data: null,
      error: toSafeActionError(grnBatchesResult.error, "Could not load the GRN batches."),
    };
  }

  const grnBatchById = new Map(
    grnBatchesResult.data.map((batch) => [batch.id, batch] as const),
  );

  const poById = new Map(
    (purchaseOrdersResult.data ?? []).map((order) => [order.id, order] as const),
  );

  const rows: GrnListItem[] = grns.map((grn) => {
    const lines = itemsResult.data.filter((item) => item.grn_id === grn.id);
    const order = poById.get(grn.purchase_order_id);

    const seenBatchIds = new Set<string>();
    const batchSummary: GrnBatchSummary[] = [];

    for (const line of lines) {
      if (!line.batch_id || seenBatchIds.has(line.batch_id)) {
        continue;
      }

      const batch = grnBatchById.get(line.batch_id);

      if (!batch) {
        continue;
      }

      seenBatchIds.add(line.batch_id);
      batchSummary.push({
        batch_id: batch.id,
        batch_number: batch.batch_number,
        expiry_date: batch.expiry_date,
      });
    }

    batchSummary.sort(
      (a, b) =>
        (a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : 0)
        || a.batch_number.localeCompare(b.batch_number),
    );

    return {
      id: grn.id,
      grn_number: grn.grn_number,
      purchase_order_id: grn.purchase_order_id,
      po_number: order?.po_number ?? null,
      po_type: order?.po_type ?? null,
      supplier_id: grn.supplier_id,
      supplier_name: supplierNames.data.get(grn.supplier_id) ?? null,
      delivery_location_id: grn.delivery_location_id,
      delivery_location_name: locationNames.data.get(grn.delivery_location_id) ?? null,
      received_date: grn.received_date,
      supplier_invoice_number: grn.supplier_invoice_number,
      notes: grn.notes,
      received_by: grn.received_by,
      received_by_name: userNameById.get(grn.received_by) ?? null,
      item_count: lines.length,
      received_qty_total: lines.reduce((total, line) => total + line.received_qty, 0),
      damaged_qty_total: lines.reduce((total, line) => total + line.damaged_qty, 0),
      packaging_wastage_qty_total: lines.reduce(
        (total, line) => total + line.packaging_wastage_qty,
        0,
      ),
      batch_summary: batchSummary,
      created_at: grn.created_at,
    };
  });

  return { data: rows, error: null };
}

// ---------------------------------------------------------------------------
// GRN detail (header + lines + packaging snapshot)
// ---------------------------------------------------------------------------
export async function getGrnDetail(grnId: string): Promise<ActionResult<GrnDetail>> {
  const idParsed = uuidSchema.safeParse(grnId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid goods receipt note id." };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data: grn, error } = await supabase
    .from("goods_receipt_notes")
    .select("*")
    .eq("id", idParsed.data)
    .maybeSingle();

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not load the goods receipt note."),
    };
  }

  if (!grn) {
    return { data: null, error: "Goods receipt note not found." };
  }

  const [itemsResult, deductionsResult, poItemsResult, poResult, supplierNames, locationNames] =
    await Promise.all([
      fetchAllPages<GrnItemRow>(() =>
        supabase
          .from("grn_items")
          .select("*")
          .eq("grn_id", grn.id)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true }),
      ),
      fetchAllPages<GrnPackagingDeductionRow>(() =>
        supabase
          .from("grn_packaging_deductions")
          .select("*")
          .eq("grn_id", grn.id)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true }),
      ),
      fetchAllPages<PurchaseOrderItemRow>(() =>
        supabase
          .from("purchase_order_items")
          .select("*")
          .eq("purchase_order_id", grn.purchase_order_id)
          .order("id", { ascending: true }),
      ),
      supabase
        .from("purchase_orders")
        .select("id,po_number,po_type")
        .eq("id", grn.purchase_order_id)
        .maybeSingle(),
      loadSupplierNames(supabase, [grn.supplier_id]),
      loadLocationNames(supabase, [grn.delivery_location_id]),
    ]);

  if (itemsResult.error) {
    return { data: null, error: toSafeActionError(itemsResult.error, "Could not load the GRN lines.") };
  }

  if (deductionsResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        deductionsResult.error,
        "Could not load the GRN packaging deductions.",
      ),
    };
  }

  if (poItemsResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        poItemsResult.error,
        "Could not load the purchase order lines for this GRN.",
      ),
    };
  }

  if (poResult.error) {
    return {
      data: null,
      error: toSafeActionError(poResult.error, "Could not load the GRN purchase order."),
    };
  }

  const catalogResult = await loadCatalog(supabase, itemsResult.data);

  if (catalogResult.error) {
    return {
      data: null,
      error: toSafeActionError(catalogResult.error, "Could not load the GRN item details."),
    };
  }

  const batchIds = Array.from(
    new Set(
      itemsResult.data
        .map((item) => item.batch_id)
        .filter((value): value is string => typeof value === "string"),
    ),
  );

  const batchById = new Map<
    string,
    { id: string; batch_number: string; mfg_date: string | null; expiry_date: string; batch_mrp: number }
  >();

  if (batchIds.length > 0) {
    const batchesResult = await fetchAllPagesChunked<{
      id: string;
      batch_number: string;
      mfg_date: string | null;
      expiry_date: string;
      batch_mrp: number;
    }>(batchIds, (chunk) =>
      supabase
        .from("batches")
        .select("id,batch_number,mfg_date,expiry_date,batch_mrp")
        .in("id", chunk)
        .order("id", { ascending: true }),
    );

    if (batchesResult.error) {
      return {
        data: null,
        error: toSafeActionError(batchesResult.error, "Could not load the GRN batches."),
      };
    }

    for (const batch of batchesResult.data) {
      batchById.set(batch.id, batch);
    }
  }

  const materialIds = Array.from(
    new Set(deductionsResult.data.map((deduction) => deduction.packaging_material_id)),
  );
  const factoryLocationIds = Array.from(
    new Set(deductionsResult.data.map((deduction) => deduction.factory_location_id)),
  );

  const emptyMaterials: Array<{
    id: string;
    packaging_code: string;
    name: string;
    unit_of_measure: string;
  }> = [];

  const [materialsResult, factoryNames, userNameById] = await Promise.all([
    materialIds.length > 0
      ? fetchAllPagesChunked<{
          id: string;
          packaging_code: string;
          name: string;
          unit_of_measure: string;
        }>(materialIds, (chunk) =>
          supabase
            .from("packaging_materials")
            .select("id,packaging_code,name,unit_of_measure")
            .in("id", chunk)
            .order("id", { ascending: true }),
        )
      : Promise.resolve({ data: emptyMaterials, error: null }),
    loadLocationNames(supabase, factoryLocationIds),
    loadUserNames(supabase, [grn.received_by]),
  ]);

  if (materialsResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        materialsResult.error,
        "Could not load the GRN packaging materials.",
      ),
    };
  }

  if (factoryNames.error) {
    return {
      data: null,
      error: toSafeActionError(factoryNames.error, "Could not load the GRN factory locations."),
    };
  }

  const materialById = new Map(
    (materialsResult.data ?? []).map((material) => [material.id, material] as const),
  );
  const poItemById = new Map(poItemsResult.data.map((item) => [item.id, item] as const));

  const lines: GrnDetailLine[] = itemsResult.data.map((item) => {
    const entry = catalogEntry(catalogResult.data, item.item_type, item.item_id);
    const batch = item.batch_id ? batchById.get(item.batch_id) : null;
    const poItem = poItemById.get(item.purchase_order_item_id);

    return {
      id: item.id,
      purchase_order_item_id: item.purchase_order_item_id,
      item_type: item.item_type,
      item_id: item.item_id,
      item_code: entry?.code ?? null,
      item_name: entry?.name ?? null,
      unit_of_measure: entry?.unit_of_measure ?? null,
      batch_id: item.batch_id,
      batch_number: batch?.batch_number ?? null,
      mfg_date: batch?.mfg_date ?? null,
      expiry_date: batch?.expiry_date ?? null,
      batch_mrp: batch?.batch_mrp ?? null,
      ordered_qty: poItem?.ordered_qty ?? 0,
      po_received_qty: poItem?.received_qty ?? 0,
      received_qty: item.received_qty,
      damaged_qty: item.damaged_qty,
      packaging_wastage_qty: item.packaging_wastage_qty,
      unit_cost: item.unit_cost,
      created_at: item.created_at,
    };
  });

  const deductions: GrnPackagingDeductionDetail[] = deductionsResult.data.map((deduction) => {
    const material = materialById.get(deduction.packaging_material_id);

    return {
      id: deduction.id,
      grn_id: deduction.grn_id,
      factory_location_id: deduction.factory_location_id,
      factory_location_name: factoryNames.data.get(deduction.factory_location_id) ?? null,
      packaging_material_id: deduction.packaging_material_id,
      packaging_code: material?.packaging_code ?? null,
      name: material?.name ?? null,
      unit_of_measure: material?.unit_of_measure ?? null,
      used_qty: deduction.used_qty,
      wastage_qty: deduction.wastage_qty,
      total_deducted_qty: deduction.total_deducted_qty,
      used_movement_id: deduction.used_movement_id,
      wastage_movement_id: deduction.wastage_movement_id,
      created_at: deduction.created_at,
    };
  });

  const seenBatchIds = new Set<string>();
  const batchSummary: GrnBatchSummary[] = [];

  for (const line of lines) {
    if (!line.batch_id || seenBatchIds.has(line.batch_id)) {
      continue;
    }

    const batch = batchById.get(line.batch_id);

    if (!batch) {
      continue;
    }

    seenBatchIds.add(line.batch_id);
    batchSummary.push({
      batch_id: batch.id,
      batch_number: batch.batch_number,
      expiry_date: batch.expiry_date,
    });
  }

  batchSummary.sort(
    (a, b) =>
      (a.expiry_date < b.expiry_date ? -1 : a.expiry_date > b.expiry_date ? 1 : 0)
      || a.batch_number.localeCompare(b.batch_number),
  );

  return {
    data: {
      id: grn.id,
      grn_number: grn.grn_number,
      purchase_order_id: grn.purchase_order_id,
      po_number: poResult.data?.po_number ?? null,
      po_type: poResult.data?.po_type ?? null,
      supplier_id: grn.supplier_id,
      supplier_name: supplierNames.data.get(grn.supplier_id) ?? null,
      delivery_location_id: grn.delivery_location_id,
      delivery_location_name: locationNames.data.get(grn.delivery_location_id) ?? null,
      received_date: grn.received_date,
      supplier_invoice_number: grn.supplier_invoice_number,
      notes: grn.notes,
      received_by: grn.received_by,
      received_by_name: userNameById.get(grn.received_by) ?? null,
      item_count: lines.length,
      received_qty_total: lines.reduce((total, line) => total + line.received_qty, 0),
      damaged_qty_total: lines.reduce((total, line) => total + line.damaged_qty, 0),
      packaging_wastage_qty_total: lines.reduce(
        (total, line) => total + line.packaging_wastage_qty,
        0,
      ),
      batch_summary: batchSummary,
      created_at: grn.created_at,
      items: lines,
      packaging_deductions: deductions,
    },
    error: null,
  };
}
