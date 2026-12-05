"use server";

import type { PostgrestError } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { fetchAllPages } from "@/modules/shared/pagination";
import {
  poTypeSchema,
  uuidSchema,
  type ItemType,
  type PoType,
  type PurchaseOrderItemRow,
  type PurchaseOrderRow,
  type PurchaseOrderUpdate,
} from "@/types/database";

import { requireProcurementRole, type ProcurementClient } from "./auth";
import {
  createPurchaseOrderSchema,
  factoryPackagingSufficiencyInputSchema,
  formatZodError,
  purchaseOrderFilterSchema,
  sanitizeSearch,
  updateDraftPurchaseOrderSchema,
  type CreatePurchaseOrderInput,
  type FactoryPackagingSufficiencyInput,
  type PurchaseOrderFilter,
  type PurchaseOrderItemInput,
  type UpdateDraftPurchaseOrderInput,
} from "./schemas";
import type {
  ActionResult,
  FactoryPackagingSufficiency,
  FactoryPackagingSufficiencyLine,
  PurchaseOrderDetail,
  PurchaseOrderLineItem,
  PurchaseOrderListItem,
  PurchaseOrderPrintData,
} from "./types";

const READ_ROLES = ["admin", "editor"] as const;
const ADMIN_ONLY = ["admin"] as const;

// ---------------------------------------------------------------------------
// Lookup helpers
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
  items: PurchaseOrderItemRow[],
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

async function loadItems(
  supabase: ProcurementClient,
  orderIds: string[],
): Promise<{ data: PurchaseOrderItemRow[]; error: PostgrestError | null }> {
  if (orderIds.length === 0) {
    return { data: [], error: null };
  }

  return fetchAllPages<PurchaseOrderItemRow>(() =>
    supabase
      .from("purchase_order_items")
      .select("*")
      .in("purchase_order_id", orderIds)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  );
}

function toLineItem(
  item: PurchaseOrderItemRow,
  catalog: CatalogMaps,
): PurchaseOrderLineItem {
  const entry =
    item.item_type === "product"
      ? catalog.products.get(item.item_id)
      : catalog.packaging.get(item.item_id);

  return {
    id: item.id,
    item_type: item.item_type,
    item_id: item.item_id,
    item_code: entry?.code ?? null,
    item_name: entry?.name ?? null,
    unit_of_measure: entry?.unit_of_measure ?? null,
    hsn_code: item.hsn_code,
    ordered_qty: item.ordered_qty,
    received_qty: item.received_qty,
    unit_price: item.unit_price,
    gst_pct: item.gst_pct,
    line_subtotal: item.line_subtotal,
    line_tax: item.line_tax,
    line_total: item.line_total,
  };
}

function toListItem(
  order: PurchaseOrderRow,
  items: PurchaseOrderItemRow[],
  supplierNames: Map<string, string>,
  locationNames: Map<string, string>,
): PurchaseOrderListItem {
  const orderItems = items.filter((item) => item.purchase_order_id === order.id);

  return {
    id: order.id,
    po_number: order.po_number,
    po_type: order.po_type,
    status: order.status,
    supplier_id: order.supplier_id,
    supplier_name: supplierNames.get(order.supplier_id) ?? null,
    delivery_location_id: order.delivery_location_id,
    delivery_location_name: locationNames.get(order.delivery_location_id) ?? null,
    order_date: order.order_date,
    expected_delivery_date: order.expected_delivery_date,
    notes: order.notes,
    subtotal_amount: order.subtotal_amount,
    tax_amount: order.tax_amount,
    round_off_amount: order.round_off_amount,
    total_amount: order.total_amount,
    item_count: orderItems.length,
    ordered_qty_total: orderItems.reduce((total, item) => total + item.ordered_qty, 0),
    received_qty_total: orderItems.reduce((total, item) => total + item.received_qty, 0),
    approved_at: order.approved_at,
    sent_at: order.sent_at,
    created_at: order.created_at,
    updated_at: order.updated_at,
  };
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------
async function buildDetail(
  supabase: ProcurementClient,
  poId: string,
): Promise<ActionResult<PurchaseOrderDetail>> {
  const { data: order, error } = await supabase
    .from("purchase_orders")
    .select("*")
    .eq("id", poId)
    .maybeSingle();

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load the purchase order.") };
  }

  if (!order) {
    return { data: null, error: "Purchase order not found." };
  }

  const [itemsResult, supplierNames, locationNames] = await Promise.all([
    loadItems(supabase, [order.id]),
    loadSupplierNames(supabase, [order.supplier_id]),
    loadLocationNames(supabase, [order.delivery_location_id]),
  ]);

  if (itemsResult.error) {
    return {
      data: null,
      error: toSafeActionError(itemsResult.error, "Could not load the purchase order lines."),
    };
  }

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

  const userNames = await loadUserNames(
    supabase,
    [order.created_by, order.approved_by, order.cancelled_by].filter(
      (value): value is string => typeof value === "string",
    ),
  );

  const summary = toListItem(order, itemsResult.data, supplierNames.data, locationNames.data);

  return {
    data: {
      ...summary,
      created_by: order.created_by,
      created_by_name: userNames.get(order.created_by) ?? null,
      approved_by: order.approved_by,
      approved_by_name: order.approved_by
        ? (userNames.get(order.approved_by) ?? null)
        : null,
      cancelled_by: order.cancelled_by,
      cancelled_at: order.cancelled_at,
      cancellation_reason: order.cancellation_reason,
      items: itemsResult.data.map((item) => toLineItem(item, catalogResult.data)),
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------
export async function listPurchaseOrders(
  filter: PurchaseOrderFilter = {},
): Promise<ActionResult<PurchaseOrderListItem[]>> {
  const parsed = purchaseOrderFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { status, po_type, supplier_id, delivery_location_id, search, limit, offset } =
    parsed.data;

  const pageSize = limit ?? 100;
  const start = offset ?? 0;

  let query = supabase
    .from("purchase_orders")
    .select("*")
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range(start, start + pageSize - 1);

  if (status) {
    query = query.eq("status", status);
  }

  if (po_type) {
    query = query.eq("po_type", po_type);
  }

  if (supplier_id) {
    query = query.eq("supplier_id", supplier_id);
  }

  if (delivery_location_id) {
    query = query.eq("delivery_location_id", delivery_location_id);
  }

  if (search) {
    const term = sanitizeSearch(search);

    if (term) {
      // `supplier_name` is not a column on purchase_orders, so resolve the
      // matching supplier ids first and OR them into the PO-level search.
      const { data: supplierMatches, error: supplierSearchError } = await supabase
        .from("suppliers")
        .select("id")
        .ilike("name", `%${term}%`)
        .limit(200);

      if (supplierSearchError) {
        return {
          data: null,
          error: toSafeActionError(
            supplierSearchError,
            "Could not search purchase orders by supplier.",
          ),
        };
      }

      const orParts = [`po_number.ilike.%${term}%`, `notes.ilike.%${term}%`];
      const supplierIds = (supplierMatches ?? []).map((row) => row.id);

      if (supplierIds.length > 0) {
        orParts.push(`supplier_id.in.(${supplierIds.join(",")})`);
      }

      query = query.or(orParts.join(","));
    }
  }

  const { data: orders, error } = await query;

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load purchase orders.") };
  }

  const orderIds = (orders ?? []).map((order) => order.id);
  const itemsResult = await loadItems(supabase, orderIds);

  if (itemsResult.error) {
    return {
      data: null,
      error: toSafeActionError(itemsResult.error, "Could not load the purchase order lines."),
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

  return {
    data: (orders ?? []).map((order) =>
      toListItem(order, itemsResult.data, supplierNames.data, locationNames.data),
    ),
    error: null,
  };
}

export async function getPurchaseOrderDetail(
  poId: string,
): Promise<ActionResult<PurchaseOrderDetail>> {
  const idParsed = uuidSchema.safeParse(poId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid purchase order id." };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  return buildDetail(supabase, idParsed.data);
}

/**
 * Complete payload for client-side PDF rendering.
 *
 * No PDF library is ever imported on the server: the Worker only assembles this
 * structure and the browser draws the document.
 */
export async function getPurchaseOrderPrintData(
  poId: string,
): Promise<ActionResult<PurchaseOrderPrintData>> {
  const idParsed = uuidSchema.safeParse(poId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid purchase order id." };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const detail = await buildDetail(supabase, idParsed.data);

  if (!detail.data) {
    return { data: null, error: detail.error };
  }

  const order = detail.data;

  const [{ data: supplier, error: supplierError }, { data: location, error: locationError }] =
    await Promise.all([
      supabase
        .from("suppliers")
        .select("id,name,gstin,contact_name,contact_email,phone,lead_time_days")
        .eq("id", order.supplier_id)
        .maybeSingle(),
      supabase
        .from("storage_locations")
        .select("id,name,city,address")
        .eq("id", order.delivery_location_id)
        .maybeSingle(),
    ]);

  if (supplierError) {
    return {
      data: null,
      error: toSafeActionError(supplierError, "Could not load the purchase order supplier."),
    };
  }

  if (!supplier) {
    return { data: null, error: "Supplier not found." };
  }

  if (locationError) {
    return {
      data: null,
      error: toSafeActionError(
        locationError,
        "Could not load the purchase order delivery address.",
      ),
    };
  }

  if (!location) {
    return { data: null, error: "Storage location not found." };
  }

  return {
    data: {
      id: order.id,
      po_number: order.po_number,
      po_type: order.po_type,
      status: order.status,
      order_date: order.order_date,
      expected_delivery_date: order.expected_delivery_date,
      notes: order.notes,
      supplier: {
        id: supplier.id,
        name: supplier.name,
        gstin: supplier.gstin,
        contact_name: supplier.contact_name,
        contact_email: supplier.contact_email,
        phone: supplier.phone,
        lead_time_days: supplier.lead_time_days,
      },
      delivery_location: {
        id: location.id,
        name: location.name,
        city: location.city,
        address: location.address,
      },
      items: order.items.map((item, index) => ({
        line_number: index + 1,
        item_type: item.item_type,
        item_id: item.item_id,
        item_code: item.item_code ?? "",
        item_name: item.item_name ?? "",
        hsn_code: item.hsn_code,
        unit_of_measure: item.unit_of_measure ?? "pcs",
        ordered_qty: item.ordered_qty,
        unit_price: item.unit_price,
        gst_pct: item.gst_pct,
        line_subtotal: item.line_subtotal,
        line_tax: item.line_tax,
        line_total: item.line_total,
      })),
      subtotal_amount: order.subtotal_amount,
      tax_amount: order.tax_amount,
      round_off_amount: order.round_off_amount,
      total_amount: order.total_amount,
      approved_by_name: order.approved_by_name,
      approved_at: order.approved_at,
      sent_at: order.sent_at,
      generated_at: new Date().toISOString(),
    },
    error: null,
  };
}

// ---------------------------------------------------------------------------
// Writes (admin only)
// ---------------------------------------------------------------------------
export async function createPurchaseOrder(
  input: CreatePurchaseOrderInput,
): Promise<ActionResult<PurchaseOrderDetail>> {
  const parsed = createPurchaseOrderSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ADMIN_ONLY);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("create_purchase_order_with_items", {
    p_po_type: parsed.data.po_type,
    p_supplier_id: parsed.data.supplier_id,
    p_delivery_location_id: parsed.data.delivery_location_id,
    p_order_date: parsed.data.order_date,
    p_expected_delivery_date: parsed.data.expected_delivery_date ?? null,
    p_notes: parsed.data.notes ?? null,
    p_items: parsed.data.items.map(toRpcItem),
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not create the purchase order."),
    };
  }

  const created = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!created) {
    return { data: null, error: "Could not create the purchase order." };
  }

  return buildDetail(supabase, created.purchase_order_id);
}

function toRpcItem(item: PurchaseOrderItemInput): Record<string, unknown> {
  return {
    item_id: item.item_id,
    ordered_qty: item.ordered_qty,
    unit_price: item.unit_price,
    gst_pct: item.gst_pct ?? 18,
    hsn_code: item.hsn_code ?? null,
  };
}

export async function updateDraftPurchaseOrder(
  poId: string,
  input: UpdateDraftPurchaseOrderInput,
): Promise<ActionResult<PurchaseOrderDetail>> {
  const idParsed = uuidSchema.safeParse(poId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid purchase order id." };
  }

  const parsed = updateDraftPurchaseOrderSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  if (Object.keys(parsed.data).length === 0) {
    return { data: null, error: "Provide at least one field to update." };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ADMIN_ONLY);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data: existing, error: readError } = await supabase
    .from("purchase_orders")
    .select("id,status,order_date,expected_delivery_date")
    .eq("id", idParsed.data)
    .maybeSingle();

  if (readError) {
    return {
      data: null,
      error: toSafeActionError(readError, "Could not load the purchase order."),
    };
  }

  if (!existing) {
    return { data: null, error: "Purchase order not found." };
  }

  if (existing.status !== "draft") {
    return { data: null, error: "Only draft purchase orders can be edited." };
  }

  const nextOrderDate = parsed.data.order_date ?? existing.order_date;
  const nextDeliveryDate =
    parsed.data.expected_delivery_date === undefined
      ? existing.expected_delivery_date
      : parsed.data.expected_delivery_date;

  if (nextDeliveryDate && nextDeliveryDate < nextOrderDate) {
    return {
      data: null,
      error: "Expected delivery date must be on or after the order date.",
    };
  }

  const payload: PurchaseOrderUpdate = {};

  if (parsed.data.order_date !== undefined) {
    payload.order_date = parsed.data.order_date;
  }

  if (parsed.data.expected_delivery_date !== undefined) {
    payload.expected_delivery_date = parsed.data.expected_delivery_date ?? null;
  }

  if (parsed.data.delivery_location_id !== undefined) {
    payload.delivery_location_id = parsed.data.delivery_location_id;
  }

  if (parsed.data.notes !== undefined) {
    payload.notes = parsed.data.notes ?? null;
  }

  const { data: updated, error } = await supabase
    .from("purchase_orders")
    .update(payload)
    .eq("id", idParsed.data)
    .select("id")
    .maybeSingle();

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not update the purchase order."),
    };
  }

  if (!updated) {
    return { data: null, error: "Purchase order not found." };
  }

  return buildDetail(supabase, idParsed.data);
}

export async function replaceDraftPurchaseOrderItems(
  poId: string,
  items: PurchaseOrderItemInput[],
): Promise<ActionResult<PurchaseOrderDetail>> {
  const idParsed = uuidSchema.safeParse(poId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid purchase order id." };
  }

  const parsed = createPurchaseOrderSchema.shape.items.safeParse(items);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ADMIN_ONLY);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { error } = await supabase.rpc("replace_purchase_order_items", {
    p_po_id: idParsed.data,
    p_items: parsed.data.map(toRpcItem),
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not replace the purchase order items."),
    };
  }

  return buildDetail(supabase, idParsed.data);
}

/** Manual Safety Gate #1 — only an admin may release a draft to `approved`. */
export async function approvePurchaseOrder(
  poId: string,
): Promise<ActionResult<PurchaseOrderDetail>> {
  return runOrderTransition(poId, "approve_purchase_order", "Could not approve the purchase order.");
}

export async function markPurchaseOrderSent(
  poId: string,
): Promise<ActionResult<PurchaseOrderDetail>> {
  return runOrderTransition(
    poId,
    "mark_purchase_order_sent",
    "Could not release the purchase order.",
  );
}

async function runOrderTransition(
  poId: string,
  operation: "approve_purchase_order" | "mark_purchase_order_sent",
  fallback: string,
): Promise<ActionResult<PurchaseOrderDetail>> {
  const idParsed = uuidSchema.safeParse(poId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid purchase order id." };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ADMIN_ONLY);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { error } =
    operation === "approve_purchase_order"
      ? await supabase.rpc("approve_purchase_order", { p_po_id: idParsed.data })
      : await supabase.rpc("mark_purchase_order_sent", { p_po_id: idParsed.data });

  if (error) {
    return { data: null, error: toSafeActionError(error, fallback) };
  }

  return buildDetail(supabase, idParsed.data);
}

export async function cancelPurchaseOrder(
  poId: string,
  reason: string,
): Promise<ActionResult<PurchaseOrderDetail>> {
  const idParsed = uuidSchema.safeParse(poId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid purchase order id." };
  }

  if (typeof reason !== "string" || reason.trim().length === 0) {
    return { data: null, error: "A cancellation reason is required." };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ADMIN_ONLY);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { error } = await supabase.rpc("cancel_purchase_order", {
    p_po_id: idParsed.data,
    p_reason: reason.trim(),
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not cancel the purchase order."),
    };
  }

  return buildDetail(supabase, idParsed.data);
}

export async function deleteDraftPurchaseOrder(
  poId: string,
): Promise<ActionResult<{ id: string }>> {
  const idParsed = uuidSchema.safeParse(poId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid purchase order id." };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ADMIN_ONLY);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase
    .from("purchase_orders")
    .delete()
    .eq("id", idParsed.data)
    .select("id")
    .maybeSingle();

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not delete the purchase order."),
    };
  }

  if (!data) {
    return { data: null, error: "Purchase order not found." };
  }

  return { data: { id: data.id }, error: null };
}

// ---------------------------------------------------------------------------
// Factory packaging sufficiency
// ---------------------------------------------------------------------------
type RequirementInput = {
  itemType: ItemType;
  itemId: string;
  orderedQty: number;
};

/** Sums one integer key across a Map. */
function addTo(map: Map<string, number>, key: string, value: number): void {
  map.set(key, (map.get(key) ?? 0) + value);
}

export async function checkFactoryPackagingSufficiency(
  input: FactoryPackagingSufficiencyInput,
): Promise<ActionResult<FactoryPackagingSufficiency>> {
  const parsed = factoryPackagingSufficiencyInputSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  let supplierId: string;
  let requirements: RequirementInput[] = [];
  let poType: PoType = "finished_goods";

  if ("purchase_order_id" in parsed.data) {
    const { data: order, error } = await supabase
      .from("purchase_orders")
      .select("id,supplier_id,po_type")
      .eq("id", parsed.data.purchase_order_id)
      .maybeSingle();

    if (error) {
      return {
        data: null,
        error: toSafeActionError(error, "Could not load the purchase order."),
      };
    }

    if (!order) {
      return { data: null, error: "Purchase order not found." };
    }

    const itemsResult = await loadItems(supabase, [order.id]);

    if (itemsResult.error) {
      return {
        data: null,
        error: toSafeActionError(itemsResult.error, "Could not load the purchase order lines."),
      };
    }

    supplierId = order.supplier_id;
    poType = poTypeSchema.parse(order.po_type);
    requirements = itemsResult.data.map((item) => ({
      itemType: item.item_type,
      itemId: item.item_id,
      orderedQty: item.ordered_qty,
    }));
  } else {
    supplierId = parsed.data.supplier_id;
    poType = "finished_goods";
    requirements = parsed.data.items.map((item) => ({
      itemType: "product" as ItemType,
      itemId: item.product_id,
      orderedQty: item.ordered_qty,
    }));
  }

  const { data: supplier, error: supplierError } = await supabase
    .from("suppliers")
    .select("id,name,linked_location_id")
    .eq("id", supplierId)
    .maybeSingle();

  if (supplierError) {
    return {
      data: null,
      error: toSafeActionError(supplierError, "Could not load the supplier."),
    };
  }

  if (!supplier) {
    return { data: null, error: "Supplier not found." };
  }

  if (!supplier.linked_location_id) {
    return {
      data: null,
      error: "Supplier does not have a linked factory location.",
    };
  }

  const factoryLocationId = supplier.linked_location_id;

  // Expand each product through its packaging BOM; a packaging PO already
  // names the materials directly.
  const requiredByMaterial = new Map<string, number>();

  if (poType === "packaging") {
    for (const requirement of requirements) {
      addTo(requiredByMaterial, requirement.itemId, requirement.orderedQty);
    }
  } else {
    const productIds = Array.from(
      new Set(
        requirements
          .filter((requirement) => requirement.itemType === "product")
          .map((requirement) => requirement.itemId),
      ),
    );

    const quantityByProduct = new Map<string, number>();

    for (const requirement of requirements) {
      addTo(quantityByProduct, requirement.itemId, requirement.orderedQty);
    }

    if (productIds.length > 0) {
      const { data: links, error: linksError } = await supabase
        .from("product_packaging_links")
        .select("product_id,packaging_material_id,qty_per_unit")
        .in("product_id", productIds);

      if (linksError) {
        return {
          data: null,
          error: toSafeActionError(linksError, "Could not load the product packaging BOM."),
        };
      }

      for (const link of links ?? []) {
        const orderedQty = quantityByProduct.get(link.product_id) ?? 0;
        addTo(
          requiredByMaterial,
          link.packaging_material_id,
          link.qty_per_unit * orderedQty,
        );
      }
    }
  }

  const materialIds = Array.from(requiredByMaterial.keys());

  if (materialIds.length === 0) {
    return {
      data: {
        supplier_id: supplier.id,
        supplier_name: supplier.name,
        factory_location_id: factoryLocationId,
        factory_location_name: null,
        lines: [],
        has_shortage: false,
      },
      error: null,
    };
  }

  const [materialsResult, mainOfficeResult] = await Promise.all([
    supabase
      .from("packaging_materials")
      .select("id,packaging_code,name,unit_of_measure")
      .in("id", materialIds),
    supabase
      .from("storage_locations")
      .select("id,name")
      .eq("location_type", "main_office")
      .order("name", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  if (materialsResult.error) {
    return {
      data: null,
      error: toSafeActionError(materialsResult.error, "Could not load the packaging materials."),
    };
  }

  if (mainOfficeResult.error) {
    return {
      data: null,
      error: toSafeActionError(mainOfficeResult.error, "Could not load the Main Office location."),
    };
  }

  const materials = materialsResult.data;
  const mainOffice = mainOfficeResult.data;

  type BalanceRow = { item_id: string; on_hand: number; reserved: number };

  const [factoryBalancesResult, mainBalancesResult, factoryLocationResult] = await Promise.all([
    fetchAllPages<BalanceRow>(() =>
      supabase
        .from("stock_balances")
        .select("item_id,on_hand,reserved")
        .eq("item_type", "packaging")
        .eq("location_id", factoryLocationId)
        .in("item_id", materialIds)
        .order("id", { ascending: true }),
    ),
    mainOffice
      ? fetchAllPages<BalanceRow>(() =>
          supabase
            .from("stock_balances")
            .select("item_id,on_hand,reserved")
            .eq("item_type", "packaging")
            .eq("location_id", mainOffice.id)
            .in("item_id", materialIds)
            .order("id", { ascending: true }),
        )
      : Promise.resolve({ data: [] as BalanceRow[], error: null }),
    supabase
      .from("storage_locations")
      .select("id,name")
      .eq("id", factoryLocationId)
      .maybeSingle(),
  ]);

  if (factoryBalancesResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        factoryBalancesResult.error,
        "Could not load factory packaging balances.",
      ),
    };
  }

  if (mainBalancesResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        mainBalancesResult.error,
        "Could not load Main Office packaging balances.",
      ),
    };
  }

  if (factoryLocationResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        factoryLocationResult.error,
        "Could not load the factory location.",
      ),
    };
  }

  const factoryLocation = factoryLocationResult.data;

  const availableByItem = (rows: BalanceRow[]): Map<string, number> => {
    const totals = new Map<string, number>();

    for (const row of rows) {
      addTo(totals, row.item_id, row.on_hand - row.reserved);
    }

    return totals;
  };

  const factoryAvailable = availableByItem(factoryBalancesResult.data);
  const mainAvailable = availableByItem(mainBalancesResult.data);
  const materialById = new Map((materials ?? []).map((material) => [material.id, material] as const));

  const lines: FactoryPackagingSufficiencyLine[] = materialIds.map((materialId) => {
    const requiredQty = requiredByMaterial.get(materialId) ?? 0;
    const factoryAvailableQty = factoryAvailable.get(materialId) ?? 0;
    const material = materialById.get(materialId);
    const shortageQty = Math.max(0, requiredQty - factoryAvailableQty);

    return {
      packaging_material_id: materialId,
      packaging_code: material?.packaging_code ?? null,
      name: material?.name ?? null,
      required_qty: requiredQty,
      factory_available_qty: factoryAvailableQty,
      main_office_available_qty: mainAvailable.get(materialId) ?? 0,
      shortage_qty: shortageQty,
      sufficient: shortageQty === 0,
    };
  });

  lines.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));

  return {
    data: {
      supplier_id: supplier.id,
      supplier_name: supplier.name,
      factory_location_id: factoryLocationId,
      factory_location_name: factoryLocation?.name ?? null,
      lines,
      has_shortage: lines.some((line) => line.shortage_qty > 0),
    },
    error: null,
  };
}
