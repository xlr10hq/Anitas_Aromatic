/**
 * Shared result + payload shapes for the procurement server actions.
 *
 * Keeping these here (instead of inside the `"use server"` modules) means the
 * frontend can import the types without pulling server-only code into a Client
 * Component bundle.
 */
import type { ItemType, PackagingCategory, PoStatus, PoType } from "@/types/database";

export type ActionResult<T> = {
  data: T | null;
  error: string | null;
};

// ---------------------------------------------------------------------------
// Purchase orders
// ---------------------------------------------------------------------------
export type PurchaseOrderListItem = {
  id: string;
  po_number: string;
  po_type: PoType;
  status: PoStatus;
  supplier_id: string;
  supplier_name: string | null;
  delivery_location_id: string;
  delivery_location_name: string | null;
  order_date: string;
  expected_delivery_date: string | null;
  notes: string | null;
  subtotal_amount: number;
  tax_amount: number;
  round_off_amount: number;
  total_amount: number;
  item_count: number;
  ordered_qty_total: number;
  received_qty_total: number;
  approved_at: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
};

export type PurchaseOrderLineItem = {
  id: string;
  item_type: ItemType;
  item_id: string;
  item_code: string | null;
  item_name: string | null;
  unit_of_measure: string | null;
  hsn_code: string | null;
  ordered_qty: number;
  received_qty: number;
  unit_price: number;
  gst_pct: number;
  line_subtotal: number;
  line_tax: number;
  line_total: number;
};

export type PurchaseOrderDetail = PurchaseOrderListItem & {
  created_by: string;
  created_by_name: string | null;
  approved_by: string | null;
  approved_by_name: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  items: PurchaseOrderLineItem[];
};

export type PurchaseOrderPrintSupplier = {
  id: string;
  name: string;
  gstin: string | null;
  contact_name: string | null;
  contact_email: string | null;
  phone: string | null;
  lead_time_days: number | null;
};

export type PurchaseOrderPrintDeliveryLocation = {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
};

export type PurchaseOrderPrintLine = {
  line_number: number;
  item_type: ItemType;
  item_id: string;
  item_code: string;
  item_name: string;
  hsn_code: string | null;
  unit_of_measure: string;
  ordered_qty: number;
  unit_price: number;
  gst_pct: number;
  line_subtotal: number;
  line_tax: number;
  line_total: number;
};

/**
 * Everything a client-side PDF renderer needs. No PDF library ever runs on the
 * Worker: the browser receives this payload and draws the document itself.
 */
export type PurchaseOrderPrintData = {
  id: string;
  po_number: string;
  po_type: PoType;
  status: PoStatus;
  order_date: string;
  expected_delivery_date: string | null;
  notes: string | null;
  supplier: PurchaseOrderPrintSupplier;
  delivery_location: PurchaseOrderPrintDeliveryLocation;
  items: PurchaseOrderPrintLine[];
  subtotal_amount: number;
  tax_amount: number;
  round_off_amount: number;
  total_amount: number;
  approved_by_name: string | null;
  approved_at: string | null;
  sent_at: string | null;
  generated_at: string;
};

// ---------------------------------------------------------------------------
// Packaging transfers
// ---------------------------------------------------------------------------
export type PackagingTransferResult = {
  transfer_id: string;
  out_movement_id: string;
  in_movement_id: string;
};

export type FactoryPackagingBalanceItem = {
  packaging_material_id: string;
  packaging_code: string;
  name: string;
  category: PackagingCategory;
  unit_of_measure: string;
  reorder_point: number;
  on_hand: number;
  reserved: number;
  available: number;
};

export type FactoryPackagingBalanceGroup = {
  location_id: string;
  location_name: string;
  /** `null` for viewers: suppliers are admin/editor-readable only. */
  supplier_id: string | null;
  supplier_name: string | null;
  items: FactoryPackagingBalanceItem[];
};

export type PackagingTransferHistoryItem = {
  transfer_id: string;
  packaging_material_id: string;
  packaging_code: string | null;
  item_name: string | null;
  quantity: number;
  from_location_id: string | null;
  from_location_name: string | null;
  to_location_id: string | null;
  to_location_name: string | null;
  notes: string | null;
  transferred_by: string | null;
  transferred_by_name: string | null;
  created_at: string;
};

// ---------------------------------------------------------------------------
// Factory packaging sufficiency
// ---------------------------------------------------------------------------
export type FactoryPackagingSufficiencyLine = {
  packaging_material_id: string;
  packaging_code: string | null;
  name: string | null;
  required_qty: number;
  factory_available_qty: number;
  main_office_available_qty: number;
  shortage_qty: number;
  sufficient: boolean;
};

export type FactoryPackagingSufficiency = {
  supplier_id: string;
  supplier_name: string | null;
  factory_location_id: string | null;
  factory_location_name: string | null;
  lines: FactoryPackagingSufficiencyLine[];
  has_shortage: boolean;
};

// ---------------------------------------------------------------------------
// Reorder queue
// ---------------------------------------------------------------------------
export type ReorderQueueItem = {
  item_type: ItemType;
  item_id: string;
  code: string;
  name: string;
  unit_of_measure: string;
  location_id: string | null;
  location_name: string | null;
  on_hand: number;
  reserved: number;
  available_qty: number;
  incoming_po_qty: number;
  reorder_point: number;
  suggested_order_qty: number;
  default_supplier_id: string | null;
  default_supplier_name: string | null;
};
