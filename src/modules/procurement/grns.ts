"use server";

import type { PostgrestError } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { fetchAllPages } from "@/modules/shared/pagination";
import {
  uuidSchema,
  type GrnItemRow,
  type GrnPackagingDeductionRow,
  type ItemType,
  type PoStatus,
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
  GrnDetail,
  GrnDetailLine,
  GrnListItem,
  GrnPackagingDeductionDetail,
  GrnPackagingDeductionPreview,
  GrnPreviewResult,
  GrnProjectedStockDelta,
  ReceivablePurchaseOrder,
  ReceivablePurchaseOrderLine,
} from "./types";

const STAFF_ROLES = ["admin", "editor"] as const;

/** Only released orders can be received (Gate 1 already happened). */
const RECEIVABLE_STATUSES: PoStatus[] = ["sent", "partially_received"];

// ---------------------------------------------------------------------------
// Shared lookups
// ---------------------------------------------------------------------------
type NameRow = { id: string; name: string };

function mapNames(rows: NameRow[] | null | undefined): Map<string, string> {
  return new Map((rows ?? []).map((row) => [row.id, row.name] as const));
}

async function loadSupplierNames(
  supabase: ProcurementClient,
  ids: string[],
): Promise<{ data: Map<string, string>; error: PostgrestError | null }> {
  if (ids.length === 0) {
    return { data: new Map(), error: null };
  }

  const { data, error } = await supabase.from("suppliers").select("id,name").in("id", ids);

  return { data: mapNames(data), error };
}

async function loadLocationNames(
  supabase: ProcurementClient,
  ids: string[],
): Promise<{ data: Map<string, string>; error: PostgrestError | null }> {
  if (ids.length === 0) {
    return { data: new Map(), error: null };
  }

  const { data, error } = await supabase
    .from("storage_locations")
    .select("id,name")
    .in("id", ids);

  return { data: mapNames(data), error };
}

async function loadUserNames(
  supabase: ProcurementClient,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map();
  }

  const { data } = await supabase.from("users").select("id,full_name").in("id", ids);
  const names = new Map<string, string>();

  for (const user of data ?? []) {
    if (user.full_name) {
      names.set(user.id, user.full_name);
    }
  }

  return names;
}

type CatalogEntry = { code: string; name: string; unit_of_measure: string };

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
    const { data, error } = await supabase
      .from("products")
      .select("id,sku_code,name")
      .in("id", productIds);

    if (error) {
      return { data: { products, packaging }, error };
    }

    for (const product of data ?? []) {
      products.set(product.id, {
        code: product.sku_code,
        name: product.name,
        unit_of_measure: "pcs",
      });
    }
  }

  if (packagingIds.length > 0) {
    const { data, error } = await supabase
      .from("packaging_materials")
      .select("id,packaging_code,name,unit_of_measure")
      .in("id", packagingIds);

    if (error) {
      return { data: { products, packaging }, error };
    }

    for (const material of data ?? []) {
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

  const itemsResult = await fetchAllPages<PurchaseOrderItemRow>(() =>
    supabase
      .from("purchase_order_items")
      .select("*")
      .in("purchase_order_id", orderIds)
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
  const balanceRows = await fetchAllPages<{ item_id: string; on_hand: number }>(() =>
    supabase
      .from("stock_balances")
      .select("item_id,on_hand")
      .eq("location_id", order.delivery_location_id)
      .in(
        "item_type",
        Array.from(new Set(itemsResult.data.map((item) => item.item_type))),
      )
      .in(
        "item_id",
        Array.from(new Set(itemsResult.data.map((item) => item.item_id))),
      )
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
      const linksResult = await fetchAllPages<{
        product_id: string;
        packaging_material_id: string;
        qty_per_unit: number;
      }>(() =>
        supabase
          .from("product_packaging_links")
          .select("product_id,packaging_material_id,qty_per_unit")
          .in("product_id", productIds)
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
      const [{ data: materials, error: materialsError }, factoryBalances] = await Promise.all([
        supabase
          .from("packaging_materials")
          .select("id,packaging_code,name,unit_of_measure")
          .in("id", materialIds),
        fetchAllPages<{ item_id: string; on_hand: number; reserved: number }>(() =>
          supabase
            .from("stock_balances")
            .select("item_id,on_hand,reserved")
            .eq("item_type", "packaging")
            .eq("location_id", linkedFactoryLocationId)
            .in("item_id", materialIds)
            .order("id", { ascending: true }),
        ),
      ]);

      if (materialsError) {
        return {
          data: null,
          error: toSafeActionError(
            materialsError,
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
export async function submitGrn(input: SubmitGrnInput): Promise<ActionResult<GrnDetail>> {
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

  return getGrnDetail(created.grn_id);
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
      supabase.from("purchase_orders").select("id").ilike("po_number", `%${term}%`).limit(200),
      supabase.from("suppliers").select("id").ilike("name", `%${term}%`).limit(200),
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

  const start = offset ?? 0;

  let query = supabase
    .from("goods_receipt_notes")
    .select("*")
    .order("received_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(start, start + (limit ?? 50) - 1);

  if (purchase_order_id) {
    query = query.eq("purchase_order_id", purchase_order_id);
  }

  if (supplier_id) {
    query = query.eq("supplier_id", supplier_id);
  }

  if (poTypeIds) {
    query = query.in("purchase_order_id", poTypeIds);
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

  const { data: grns, error } = await query;

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load the GRN history.") };
  }

  if (!grns || grns.length === 0) {
    return { data: [], error: null };
  }

  const grnIds = grns.map((grn) => grn.id);
  const poIds = Array.from(new Set(grns.map((grn) => grn.purchase_order_id)));

  const [itemsResult, purchaseOrdersResult, supplierNames, locationNames] = await Promise.all([
    fetchAllPages<GrnItemRow>(() =>
      supabase
        .from("grn_items")
        .select("*")
        .in("grn_id", grnIds)
        .order("id", { ascending: true }),
    ),
    supabase.from("purchase_orders").select("id,po_number,po_type").in("id", poIds),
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

  const poById = new Map(
    (purchaseOrdersResult.data ?? []).map((order) => [order.id, order] as const),
  );

  const rows: GrnListItem[] = grns.map((grn) => {
    const lines = itemsResult.data.filter((item) => item.grn_id === grn.id);
    const order = poById.get(grn.purchase_order_id);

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
    const { data: batches, error: batchesError } = await supabase
      .from("batches")
      .select("id,batch_number,mfg_date,expiry_date,batch_mrp")
      .in("id", batchIds);

    if (batchesError) {
      return {
        data: null,
        error: toSafeActionError(batchesError, "Could not load the GRN batches."),
      };
    }

    for (const batch of batches ?? []) {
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
      ? supabase
          .from("packaging_materials")
          .select("id,packaging_code,name,unit_of_measure")
          .in("id", materialIds)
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
      created_at: grn.created_at,
      items: lines,
      packaging_deductions: deductions,
    },
    error: null,
  };
}
