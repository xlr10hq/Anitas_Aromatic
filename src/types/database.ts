/**
 * Database contract for Sprint 0–8.
 *
 * Hand-written to mirror `supabase/migrations/0001` – `0018`. Regenerate with
 * `supabase gen types typescript` once the CLI is wired to the testing project,
 * then keep the exported aliases below in sync.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Enums (mirror the Postgres enum types)
// ---------------------------------------------------------------------------
export const USER_ROLES = ["admin", "editor", "viewer"] as const;
export const LOCATION_TYPES = ["main_office", "manufacturer", "distributor"] as const;
export const ITEM_TYPES = ["product", "packaging"] as const;
export const MOVEMENT_TYPES = [
  "opening_balance",
  "stock_in",
  "transfer_out",
  "transfer_in",
  "reserve",
  "dispatch",
  "packaging_used",
  "wastage",
  "damage",
  "adjustment",
] as const;
export const SUPPLIER_TYPES = ["manufacturer", "packaging_supplier"] as const;
export const PACKAGING_CATEGORIES = [
  "bottle",
  "cap",
  "dropper",
  "label",
  "box",
  "pouch",
  "other",
] as const;
export const PRODUCT_TYPES = ["single_product", "kit_only_item", "combo_kit"] as const;
export const KIT_PACKING_MODES = ["pre_packed", "pack_on_order"] as const;
export const BUYER_TYPES = ["distributor", "wholesale_retailer", "salon", "d2c"] as const;
export const OFFER_TYPES = ["buy_x_get_y", "extra_discount"] as const;
export const PO_TYPES = ["finished_goods", "packaging"] as const;
export const PO_STATUSES = [
  "draft",
  "approved",
  "sent",
  "partially_received",
  "closed",
  "cancelled",
] as const;
export const STOCK_ADJUSTMENT_REASONS = [
  "marketplace_rto_restock",
  "marketplace_rto_damaged",
  "damaged_scrap",
  "expired_write_off",
  "physical_count_shortage",
  "physical_count_surplus",
] as const;
export const ORDER_CHANNELS = [
  "in_house",
  "rupyz",
  "distributor_direct",
  "shopify",
  "amazon",
  "flipkart",
] as const;
export const ORDER_STATUSES = ["pending", "dispatched", "cancelled"] as const;
export const CLAIM_STATUSES = ["pending", "settled"] as const;

export type UserRole = (typeof USER_ROLES)[number];
export type LocationType = (typeof LOCATION_TYPES)[number];
export type ItemType = (typeof ITEM_TYPES)[number];
export type MovementType = (typeof MOVEMENT_TYPES)[number];
export type SupplierType = (typeof SUPPLIER_TYPES)[number];
export type PackagingCategory = (typeof PACKAGING_CATEGORIES)[number];
export type ProductType = (typeof PRODUCT_TYPES)[number];
export type KitPackingMode = (typeof KIT_PACKING_MODES)[number];
export type BuyerType = (typeof BUYER_TYPES)[number];
export type OfferType = (typeof OFFER_TYPES)[number];
export type PoType = (typeof PO_TYPES)[number];
export type PoStatus = (typeof PO_STATUSES)[number];
export type StockAdjustmentReason = (typeof STOCK_ADJUSTMENT_REASONS)[number];
export type OrderChannel = (typeof ORDER_CHANNELS)[number];
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

// ---------------------------------------------------------------------------
// Row / Insert / Update types
// ---------------------------------------------------------------------------
export type UserRow = {
  id: string;
  full_name: string | null;
  job_title: string | null;
  mobile: string | null;
  email: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
};

export type UserInsert = {
  id: string;
  full_name?: string | null;
  job_title?: string | null;
  mobile?: string | null;
  email: string;
  role?: UserRole;
  is_active?: boolean;
  created_at?: string;
};

export type UserUpdate = Partial<UserInsert>;

export type StorageLocationRow = {
  id: string;
  name: string;
  location_type: LocationType;
  city: string | null;
  address: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string | null;
};

export type StorageLocationInsert = {
  id?: string;
  name: string;
  location_type: LocationType;
  city?: string | null;
  address?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type StorageLocationUpdate = Partial<StorageLocationInsert>;

export type SupplierRow = {
  id: string;
  name: string;
  supplier_type: SupplierType;
  gstin: string | null;
  contact_name: string | null;
  contact_email: string | null;
  phone: string | null;
  lead_time_days: number | null;
  linked_location_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type SupplierInsert = {
  id?: string;
  name: string;
  supplier_type: SupplierType;
  gstin?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  lead_time_days?: number | null;
  linked_location_id?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type SupplierUpdate = Partial<SupplierInsert>;

export type PackagingMaterialRow = {
  id: string;
  packaging_code: string;
  name: string;
  category: PackagingCategory;
  unit_of_measure: string;
  reorder_point: number;
  default_supplier_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type PackagingMaterialInsert = {
  id?: string;
  packaging_code: string;
  name: string;
  category: PackagingCategory;
  unit_of_measure?: string;
  reorder_point?: number;
  default_supplier_id?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type PackagingMaterialUpdate = Partial<PackagingMaterialInsert>;

export type ProductRow = {
  id: string;
  sku_code: string;
  rupyz_product_id: string | null;
  name: string;
  product_type: ProductType;
  is_sold_separately: boolean;
  kit_packing_mode: KitPackingMode | null;
  default_mrp: number;
  reorder_point: number;
  default_manufacturer_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ProductInsert = {
  id?: string;
  sku_code: string;
  rupyz_product_id?: string | null;
  name: string;
  product_type?: ProductType;
  is_sold_separately?: boolean;
  kit_packing_mode?: KitPackingMode | null;
  default_mrp: number;
  reorder_point?: number;
  default_manufacturer_id?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type ProductUpdate = Partial<ProductInsert>;

export type ProductPackagingLinkRow = {
  id: string;
  product_id: string;
  packaging_material_id: string;
  qty_per_unit: number;
  created_at: string;
};

export type ProductPackagingLinkInsert = {
  id?: string;
  product_id: string;
  packaging_material_id: string;
  qty_per_unit: number;
  created_at?: string;
};

export type ProductPackagingLinkUpdate = Partial<ProductPackagingLinkInsert>;

export type KitComponentRow = {
  id: string;
  kit_product_id: string;
  component_product_id: string;
  qty_per_kit: number;
  created_at: string;
};

export type KitComponentInsert = {
  id?: string;
  kit_product_id: string;
  component_product_id: string;
  qty_per_kit: number;
  created_at?: string;
};

export type KitComponentUpdate = Partial<KitComponentInsert>;

export type BuyerRow = {
  id: string;
  rupyz_customer_id: string | null;
  company_name: string;
  buyer_type: BuyerType;
  /** Stable house D2C channel binding; NULL for every non-house buyer. */
  house_channel: OrderChannel | null;
  gstin: string | null;
  base_discount_pct: number;
  payment_terms: string | null;
  area_beat: string | null;
  city: string | null;
  state: string | null;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  linked_location_id: string | null;
  last_order_date: string | null;
  next_reorder_due_date: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type BuyerInsert = {
  id?: string;
  rupyz_customer_id?: string | null;
  company_name: string;
  buyer_type: BuyerType;
  house_channel?: OrderChannel | null;
  gstin?: string | null;
  base_discount_pct?: number;
  payment_terms?: string | null;
  area_beat?: string | null;
  city?: string | null;
  state?: string | null;
  contact_person?: string | null;
  phone?: string | null;
  email?: string | null;
  linked_location_id?: string | null;
  last_order_date?: string | null;
  next_reorder_due_date?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type BuyerUpdate = Partial<BuyerInsert>;

export type OfferRow = {
  id: string;
  title: string;
  offer_type: OfferType;
  applicable_product_id: string | null;
  applicable_buyer_type: BuyerType | null;
  buy_quantity: number | null;
  get_free_quantity: number;
  extra_discount_pct: number;
  valid_from: string | null;
  valid_to: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type OfferInsert = {
  id?: string;
  title: string;
  offer_type: OfferType;
  applicable_product_id?: string | null;
  applicable_buyer_type?: BuyerType | null;
  buy_quantity?: number | null;
  get_free_quantity?: number;
  extra_discount_pct?: number;
  valid_from?: string | null;
  valid_to?: string | null;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type OfferUpdate = Partial<OfferInsert>;

// ---------------------------------------------------------------------------
// Purchase orders (Sprint 4)
// ---------------------------------------------------------------------------
export type PurchaseOrderRow = {
  id: string;
  po_number: string;
  po_type: PoType;
  supplier_id: string;
  delivery_location_id: string;
  status: PoStatus;
  order_date: string;
  expected_delivery_date: string | null;
  notes: string | null;
  subtotal_amount: number;
  tax_amount: number;
  round_off_amount: number;
  total_amount: number;
  created_by: string;
  approved_by: string | null;
  approved_at: string | null;
  sent_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type PurchaseOrderInsert = {
  id?: string;
  po_number?: string;
  po_type: PoType;
  supplier_id: string;
  delivery_location_id: string;
  status?: PoStatus;
  order_date?: string;
  expected_delivery_date?: string | null;
  notes?: string | null;
  subtotal_amount?: number;
  tax_amount?: number;
  round_off_amount?: number;
  total_amount?: number;
  created_by: string;
  approved_by?: string | null;
  approved_at?: string | null;
  sent_at?: string | null;
  cancelled_by?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PurchaseOrderUpdate = Partial<PurchaseOrderInsert>;

export type PurchaseOrderItemRow = {
  id: string;
  purchase_order_id: string;
  item_type: ItemType;
  item_id: string;
  ordered_qty: number;
  received_qty: number;
  unit_price: number;
  gst_pct: number;
  hsn_code: string | null;
  line_subtotal: number;
  line_tax: number;
  line_total: number;
  created_at: string;
  updated_at: string;
};

/** `line_subtotal` / `line_tax` / `line_total` are generated and read-only. */
export type PurchaseOrderItemInsert = {
  id?: string;
  purchase_order_id: string;
  item_type: ItemType;
  item_id: string;
  ordered_qty: number;
  received_qty?: number;
  unit_price: number;
  gst_pct?: number;
  hsn_code?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type PurchaseOrderItemUpdate = Partial<PurchaseOrderItemInsert>;

// ---------------------------------------------------------------------------
// Goods receipt notes (Sprint 5 — Manual Safety Gate #2)
// GRN tables are append-only: there is no Update type on purpose.
// ---------------------------------------------------------------------------
export type GoodsReceiptNoteRow = {
  id: string;
  grn_number: string;
  purchase_order_id: string;
  supplier_id: string;
  delivery_location_id: string;
  received_date: string;
  supplier_invoice_number: string | null;
  notes: string | null;
  received_by: string;
  created_at: string;
};

export type GoodsReceiptNoteInsert = {
  id?: string;
  grn_number?: string;
  purchase_order_id: string;
  supplier_id: string;
  delivery_location_id: string;
  received_date?: string;
  supplier_invoice_number?: string | null;
  notes?: string | null;
  received_by: string;
  created_at?: string;
};

export type GrnItemRow = {
  id: string;
  grn_id: string;
  purchase_order_item_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  received_qty: number;
  damaged_qty: number;
  packaging_wastage_qty: number;
  unit_cost: number;
  created_at: string;
};

export type GrnItemInsert = {
  id?: string;
  grn_id: string;
  purchase_order_item_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id?: string | null;
  received_qty: number;
  damaged_qty?: number;
  packaging_wastage_qty?: number;
  unit_cost: number;
  created_at?: string;
};

export type GrnPackagingDeductionRow = {
  id: string;
  grn_id: string;
  factory_location_id: string;
  packaging_material_id: string;
  used_qty: number;
  wastage_qty: number;
  /** Generated (`used_qty + wastage_qty`) — read-only. */
  total_deducted_qty: number;
  used_movement_id: string | null;
  wastage_movement_id: string | null;
  created_at: string;
};

export type GrnPackagingDeductionInsert = {
  id?: string;
  grn_id: string;
  factory_location_id: string;
  packaging_material_id: string;
  used_qty?: number;
  wastage_qty?: number;
  used_movement_id?: string | null;
  wastage_movement_id?: string | null;
  created_at?: string;
};

// ---------------------------------------------------------------------------
// Inventory assemblies & adjustments (Sprint 6 — Manual Safety Gate #3)
// These audit tables are append-only: no Update type is exposed on purpose.
// ---------------------------------------------------------------------------
export type KitAssemblyRow = {
  id: string;
  assembly_number: string;
  kit_product_id: string;
  kit_batch_id: string;
  location_id: string;
  quantity_assembled: number;
  kit_in_movement_id: string;
  notes: string | null;
  assembled_by: string;
  created_at: string;
};

export type KitAssemblyInsert = {
  id?: string;
  assembly_number?: string;
  kit_product_id: string;
  kit_batch_id: string;
  location_id: string;
  quantity_assembled: number;
  kit_in_movement_id: string;
  notes?: string | null;
  assembled_by: string;
  created_at?: string;
};

export type KitAssemblyConsumptionRow = {
  id: string;
  kit_assembly_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  quantity_consumed: number;
  stock_movement_id: string;
  created_at: string;
};

export type KitAssemblyConsumptionInsert = {
  id?: string;
  kit_assembly_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id?: string | null;
  quantity_consumed: number;
  stock_movement_id: string;
  created_at?: string;
};

export type StockAdjustmentRow = {
  id: string;
  adjustment_number: string;
  location_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  reason_code: StockAdjustmentReason;
  quantity: number;
  quantity_change: number;
  stock_movement_id: string | null;
  external_reference: string | null;
  notes: string;
  adjusted_by: string;
  created_at: string;
};

export type StockAdjustmentInsert = {
  id?: string;
  adjustment_number?: string;
  location_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id?: string | null;
  reason_code: StockAdjustmentReason;
  quantity: number;
  quantity_change: number;
  stock_movement_id?: string | null;
  external_reference?: string | null;
  notes: string;
  adjusted_by: string;
  created_at?: string;
};

// ---------------------------------------------------------------------------
// Orders & channel SKU mappings (Sprint 7)
// Orders / order_items / order_dispatch_allocations are RPC-written only.
// ---------------------------------------------------------------------------
export type ChannelSkuMappingRow = {
  id: string;
  channel: OrderChannel;
  external_sku: string;
  external_listing_id: string | null;
  product_id: string;
  pack_multiplier: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ChannelSkuMappingInsert = {
  id?: string;
  channel: OrderChannel;
  external_sku: string;
  external_listing_id?: string | null;
  product_id: string;
  pack_multiplier?: number;
  is_active?: boolean;
  created_at?: string;
  updated_at?: string;
};

export type ChannelSkuMappingUpdate = Partial<ChannelSkuMappingInsert>;

export type OrderRow = {
  id: string;
  order_number: string;
  channel: OrderChannel;
  external_order_id: string | null;
  external_shipment_id: string | null;
  buyer_id: string;
  fulfilled_from_location_id: string;
  order_date: string;
  status: OrderStatus;
  buyer_discount_pct: number;
  customer_name: string | null;
  shipping_city: string | null;
  awb_number: string | null;
  notes: string | null;
  gross_amount: number;
  discount_amount: number;
  net_amount: number;
  created_by: string;
  dispatched_by: string | null;
  dispatched_at: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  created_at: string;
  updated_at: string;
};

export type OrderInsert = {
  id?: string;
  order_number?: string;
  channel?: OrderChannel;
  external_order_id?: string | null;
  external_shipment_id?: string | null;
  buyer_id: string;
  fulfilled_from_location_id: string;
  order_date?: string;
  status?: OrderStatus;
  buyer_discount_pct?: number;
  customer_name?: string | null;
  shipping_city?: string | null;
  awb_number?: string | null;
  notes?: string | null;
  gross_amount?: number;
  discount_amount?: number;
  net_amount?: number;
  created_by: string;
  dispatched_by?: string | null;
  dispatched_at?: string | null;
  cancelled_by?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;
  created_at?: string;
  updated_at?: string;
};

export type OrderUpdate = Partial<OrderInsert>;

export type OrderItemRow = {
  id: string;
  order_id: string;
  product_id: string;
  applied_offer_id: string | null;
  billed_quantity: number;
  free_quantity: number;
  /** Generated (`billed_quantity + free_quantity`) — read-only. */
  total_quantity: number;
  unit_mrp: number;
  base_discount_pct: number;
  extra_discount_pct: number;
  final_discount_pct: number;
  /** Generated — read-only. */
  line_gross: number;
  line_discount: number;
  line_net: number;
  created_at: string;
  updated_at: string;
};

/** Generated columns (`total_quantity`, line amounts) are intentionally absent. */
export type OrderItemInsert = {
  id?: string;
  order_id: string;
  product_id: string;
  applied_offer_id?: string | null;
  billed_quantity: number;
  free_quantity?: number;
  unit_mrp: number;
  base_discount_pct?: number;
  extra_discount_pct?: number;
  final_discount_pct?: number;
  created_at?: string;
  updated_at?: string;
};

export type OrderItemUpdate = Partial<OrderItemInsert>;

export type OrderDispatchAllocationRow = {
  id: string;
  order_id: string;
  order_item_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  batch_mrp: number | null;
  quantity_dispatched: number;
  stock_movement_id: string;
  created_at: string;
};

export type OrderDispatchAllocationInsert = {
  id?: string;
  order_id: string;
  order_item_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id?: string | null;
  batch_mrp?: number | null;
  quantity_dispatched: number;
  stock_movement_id: string;
  created_at?: string;
};

/** Append-only: no Update type is exposed on purpose. */

// ---------------------------------------------------------------------------
// Distributor monthly claims (Sprint 8)
// Written only by dispatch_order(); settled only by settle_distributor_claim().
// ---------------------------------------------------------------------------
export type DistributorClaimRow = {
  id: string;
  buyer_id: string;
  order_id: string;
  order_item_id: string;
  /** First day of the month the order was dispatched in (IST). */
  claim_month: string;
  order_date: string;
  dispatched_at: string;
  billed_quantity: number;
  unit_mrp: number;
  line_gross: number;
  base_discount_pct: number;
  final_discount_pct: number;
  /** Signed `final_discount_pct - base_discount_pct`. */
  variance_pct: number;
  base_discount_amount: number;
  actual_discount_amount: number;
  /** Signed `actual_discount_amount - base_discount_amount`; never zero. */
  rupee_variance: number;
  status: ClaimStatus;
  settlement_id: string | null;
  settled_by: string | null;
  settled_at: string | null;
  payment_reference: string | null;
  settlement_notes: string | null;
  created_at: string;
  updated_at: string;
};

export type DistributorClaimInsert = {
  id?: string;
  buyer_id: string;
  order_id: string;
  order_item_id: string;
  claim_month: string;
  order_date: string;
  dispatched_at: string;
  billed_quantity: number;
  unit_mrp: number;
  line_gross: number;
  base_discount_pct: number;
  final_discount_pct: number;
  variance_pct: number;
  base_discount_amount: number;
  actual_discount_amount: number;
  rupee_variance: number;
  status?: ClaimStatus;
  settlement_id?: string | null;
  settled_by?: string | null;
  settled_at?: string | null;
  payment_reference?: string | null;
  settlement_notes?: string | null;
  created_at?: string;
  updated_at?: string;
};

/** RPC-only writes: no direct Update type is exposed on purpose. */

export type DistributorClaimSettlementRow = {
  id: string;
  settlement_number: string;
  buyer_id: string;
  claim_month: string;
  claim_count: number;
  /** Signed net variance: positive = credit owed to the distributor. */
  net_variance_amount: number;
  payment_reference: string;
  notes: string | null;
  settled_by: string;
  settled_at: string;
  created_at: string;
};

export type DistributorClaimSettlementInsert = {
  id?: string;
  settlement_number?: string;
  buyer_id: string;
  claim_month: string;
  claim_count: number;
  net_variance_amount: number;
  payment_reference: string;
  notes?: string | null;
  settled_by: string;
  settled_at?: string;
  created_at?: string;
};

/** Append-only: no Update type is exposed on purpose. */


export type BatchRow = {
  id: string;
  product_id: string;
  batch_number: string;
  mfg_date: string | null;
  expiry_date: string;
  batch_mrp: number;
  cost_price: number | null;
  created_at: string;
};

export type BatchInsert = {
  id?: string;
  product_id: string;
  batch_number: string;
  mfg_date?: string | null;
  expiry_date: string;
  batch_mrp: number;
  cost_price?: number | null;
  created_at?: string;
};

export type BatchUpdate = Partial<BatchInsert>;

export type StockMovementRow = {
  id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  location_id: string;
  movement_type: MovementType;
  quantity_change: number;
  reference_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
};

export type StockMovementInsert = {
  id?: string;
  item_type: ItemType;
  item_id: string;
  batch_id?: string | null;
  location_id: string;
  movement_type: MovementType;
  quantity_change: number;
  reference_id?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at?: string;
};

/** The ledger is append-only: no Update type is exposed on purpose. */

export type StockBalanceRow = {
  id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  location_id: string;
  on_hand: number;
  reserved: number;
  available: number;
  updated_at: string;
};

export type StockBalanceInsert = {
  id?: string;
  item_type: ItemType;
  item_id: string;
  batch_id?: string | null;
  location_id: string;
  on_hand?: number;
  reserved?: number;
  updated_at?: string;
};

export type StockBalanceUpdate = {
  on_hand?: number;
  reserved?: number;
  updated_at?: string;
};

// ---------------------------------------------------------------------------
// RPC argument types
// ---------------------------------------------------------------------------
export type ExecStockMovementArgs = {
  p_item_type: ItemType;
  p_item_id: string;
  p_batch_id: string | null;
  p_location_id: string;
  p_movement_type: MovementType;
  p_quantity_change: number;
  p_reference_id?: string | null;
  p_notes?: string | null;
  p_user_id?: string | null;
};

export type TransferPackagingToFactoryArgs = {
  p_packaging_material_id: string;
  p_from_location_id: string;
  p_to_location_id: string;
  p_quantity: number;
  p_notes?: string | null;
};

export type TransferPackagingToFactoryResult = {
  transfer_id: string;
  out_movement_id: string;
  in_movement_id: string;
};

export type CreatePurchaseOrderArgs = {
  p_po_type: PoType;
  p_supplier_id: string;
  p_delivery_location_id: string;
  p_order_date: string;
  p_expected_delivery_date: string | null;
  p_notes: string | null;
  p_items: Array<Record<string, unknown>>;
};

export type CreatePurchaseOrderResult = {
  purchase_order_id: string;
  po_number: string;
};

export type ReplacePurchaseOrderItemsArgs = {
  p_po_id: string;
  p_items: Array<Record<string, unknown>>;
};

export type PurchaseOrderTotals = {
  subtotal_amount: number;
  tax_amount: number;
  round_off_amount: number;
  total_amount: number;
};

export type SubmitGrnItemInput = {
  purchase_order_item_id: string;
  received_qty: number;
  damaged_qty?: number;
  packaging_wastage_qty?: number;
  batch_number?: string | null;
  mfg_date?: string | null;
  expiry_date?: string | null;
  batch_mrp?: number | null;
};

export type SubmitGrnArgs = {
  p_purchase_order_id: string;
  p_received_date: string;
  p_supplier_invoice_number?: string | null;
  p_notes?: string | null;
  p_items: SubmitGrnItemInput[];
};

export type SubmitGrnResult = {
  grn_id: string;
  grn_number: string;
  po_status: PoStatus;
};

// ---------------------------------------------------------------------------
// Sprint 6 RPC argument types
// ---------------------------------------------------------------------------
export type TransferDistributorStockArgs = {
  p_product_id: string;
  p_batch_id: string;
  p_from_location_id: string;
  p_to_location_id: string;
  p_quantity: number;
  p_notes?: string | null;
};

export type TransferDistributorStockResult = {
  transfer_id: string;
  out_movement_id: string;
  in_movement_id: string;
};

export type KitComponentBatchInput = {
  component_product_id: string;
  batch_id: string;
  quantity: number;
};

export type AssemblePrepackedKitsArgs = {
  p_kit_product_id: string;
  p_location_id: string;
  p_quantity: number;
  p_kit_batch_number: string;
  p_mfg_date?: string | null;
  p_batch_mrp?: string | null;
  p_component_batches?: KitComponentBatchInput[];
  p_notes?: string | null;
};

export type AssemblePrepackedKitsResult = {
  kit_assembly_id: string;
  assembly_number: string;
  kit_batch_id: string;
  expiry_date: string;
  kit_in_movement_id: string;
};

export type AdjustStockManuallyArgs = {
  p_location_id: string;
  p_item_type: ItemType;
  p_item_id: string;
  p_batch_id: string | null;
  p_reason_code: StockAdjustmentReason;
  p_quantity: number;
  p_notes: string;
  p_external_reference?: string | null;
};

export type AdjustStockManuallyResult = {
  adjustment_id: string;
  adjustment_number: string;
  quantity_change: number;
  stock_movement_id: string | null;
};

// ---------------------------------------------------------------------------
// Sprint 7 RPC argument types
// ---------------------------------------------------------------------------
export type CreateOrderItemInput = {
  product_id: string;
  billed_quantity: number;
  /** Omit or send `null` to derive the offer's free units server-side. */
  free_quantity?: number | null;
  unit_mrp?: number | null;
  applied_offer_id?: string | null;
  /** Omit or send `null` to derive the offer's extra discount server-side. */
  extra_discount_pct?: number | null;
  final_discount_pct?: number | null;
};

export type CreateOrderWithItemsArgs = {
  p_channel: OrderChannel;
  p_buyer_id: string;
  p_fulfilled_from_location_id: string;
  p_order_date?: string;
  p_external_order_id?: string | null;
  p_external_shipment_id?: string | null;
  p_customer_name?: string | null;
  p_shipping_city?: string | null;
  p_awb_number?: string | null;
  p_notes?: string | null;
  p_items?: CreateOrderItemInput[];
};

export type CreateOrderWithItemsResult = {
  order_id: string;
  order_number: string;
};

export type CancelOrderArgs = {
  p_order_id: string;
  p_reason: string;
};

export type GetFefoSuggestedBatchesArgs = {
  p_order_id: string;
};

export type DispatchOrderBatchInput = {
  order_item_id: string;
  product_id: string;
  batch_id: string;
  quantity: number;
};

export type DispatchOrderArgs = {
  p_order_id: string;
  p_allocations?: DispatchOrderBatchInput[] | null;
  p_awb_number?: string | null;
  p_notes?: string | null;
};

export type DispatchOrderResult = {
  order_id: string;
  order_number: string;
  dispatched_at: string;
};

// ---------------------------------------------------------------------------
// Sprint 8 RPC argument types
// ---------------------------------------------------------------------------
export type SettleDistributorClaimArgs = {
  p_buyer_id: string;
  p_claim_month: string;
  p_payment_reference: string;
  p_notes?: string | null;
};

export type SettleDistributorClaimResult = {
  settlement_id: string;
  settlement_number: string;
  settled_claim_count: number;
  net_variance_amount: number;
  settled_at: string;
};

// ---------------------------------------------------------------------------
// Sprint 9 RPC argument types
// ---------------------------------------------------------------------------
export type GetDashboardSummaryArgs = {
  /** Trend window in days (1–365); omit for the 30-day default. */
  p_days?: number;
};

export type GlobalSearchArgs = {
  /** Literal search term, 1–120 characters after trimming. */
  p_query: string;
  /** Max hits per group (1–20); omit for the 5 default. */
  p_limit_per_group?: number;
};



// ---------------------------------------------------------------------------
// Supabase `Database` generic
// ---------------------------------------------------------------------------
export type Database = {
  public: {
    Tables: {
      users: {
        Row: UserRow;
        Insert: UserInsert;
        Update: UserUpdate;
        Relationships: [];
      };
      storage_locations: {
        Row: StorageLocationRow;
        Insert: StorageLocationInsert;
        Update: StorageLocationUpdate;
        Relationships: [];
      };
      suppliers: {
        Row: SupplierRow;
        Insert: SupplierInsert;
        Update: SupplierUpdate;
        Relationships: [
          {
            foreignKeyName: "suppliers_linked_location_id_fkey";
            columns: ["linked_location_id"];
            isOneToOne: true;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
        ];
      };
      packaging_materials: {
        Row: PackagingMaterialRow;
        Insert: PackagingMaterialInsert;
        Update: PackagingMaterialUpdate;
        Relationships: [
          {
            foreignKeyName: "packaging_materials_default_supplier_id_fkey";
            columns: ["default_supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      products: {
        Row: ProductRow;
        Insert: ProductInsert;
        Update: ProductUpdate;
        Relationships: [
          {
            foreignKeyName: "products_default_manufacturer_id_fkey";
            columns: ["default_manufacturer_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      product_packaging_links: {
        Row: ProductPackagingLinkRow;
        Insert: ProductPackagingLinkInsert;
        Update: ProductPackagingLinkUpdate;
        Relationships: [
          {
            foreignKeyName: "product_packaging_links_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "product_packaging_links_packaging_material_id_fkey";
            columns: ["packaging_material_id"];
            isOneToOne: false;
            referencedRelation: "packaging_materials";
            referencedColumns: ["id"];
          },
        ];
      };
      kit_components: {
        Row: KitComponentRow;
        Insert: KitComponentInsert;
        Update: KitComponentUpdate;
        Relationships: [
          {
            foreignKeyName: "kit_components_kit_product_id_fkey";
            columns: ["kit_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kit_components_component_product_id_fkey";
            columns: ["component_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      buyers: {
        Row: BuyerRow;
        Insert: BuyerInsert;
        Update: BuyerUpdate;
        Relationships: [
          {
            foreignKeyName: "buyers_linked_location_id_fkey";
            columns: ["linked_location_id"];
            isOneToOne: true;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
        ];
      };
      offers: {
        Row: OfferRow;
        Insert: OfferInsert;
        Update: OfferUpdate;
        Relationships: [
          {
            foreignKeyName: "offers_applicable_product_id_fkey";
            columns: ["applicable_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      batches: {
        Row: BatchRow;
        Insert: BatchInsert;
        Update: BatchUpdate;
        Relationships: [
          {
            foreignKeyName: "batches_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_movements: {
        Row: StockMovementRow;
        Insert: StockMovementInsert;
        Update: never;
        Relationships: [];
      };
      stock_balances: {
        Row: StockBalanceRow;
        Insert: StockBalanceInsert;
        Update: StockBalanceUpdate;
        Relationships: [];
      };
      purchase_orders: {
        Row: PurchaseOrderRow;
        Insert: PurchaseOrderInsert;
        Update: PurchaseOrderUpdate;
        Relationships: [
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_delivery_location_id_fkey";
            columns: ["delivery_location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_order_items: {
        Row: PurchaseOrderItemRow;
        Insert: PurchaseOrderItemInsert;
        Update: PurchaseOrderItemUpdate;
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_purchase_order_id_fkey";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
        ];
      };
      goods_receipt_notes: {
        Row: GoodsReceiptNoteRow;
        Insert: GoodsReceiptNoteInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "goods_receipt_notes_purchase_order_id_fkey";
            columns: ["purchase_order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "goods_receipt_notes_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "goods_receipt_notes_delivery_location_id_fkey";
            columns: ["delivery_location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "goods_receipt_notes_received_by_fkey";
            columns: ["received_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      grn_items: {
        Row: GrnItemRow;
        Insert: GrnItemInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "grn_items_grn_id_fkey";
            columns: ["grn_id"];
            isOneToOne: false;
            referencedRelation: "goods_receipt_notes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "grn_items_purchase_order_item_id_fkey";
            columns: ["purchase_order_item_id"];
            isOneToOne: false;
            referencedRelation: "purchase_order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "grn_items_batch_id_fkey";
            columns: ["batch_id"];
            isOneToOne: false;
            referencedRelation: "batches";
            referencedColumns: ["id"];
          },
        ];
      };
      grn_packaging_deductions: {
        Row: GrnPackagingDeductionRow;
        Insert: GrnPackagingDeductionInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "grn_packaging_deductions_grn_id_fkey";
            columns: ["grn_id"];
            isOneToOne: false;
            referencedRelation: "goods_receipt_notes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "grn_packaging_deductions_factory_location_id_fkey";
            columns: ["factory_location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "grn_packaging_deductions_packaging_material_id_fkey";
            columns: ["packaging_material_id"];
            isOneToOne: false;
            referencedRelation: "packaging_materials";
            referencedColumns: ["id"];
          },
        ];
      };
      kit_assemblies: {
        Row: KitAssemblyRow;
        Insert: KitAssemblyInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "kit_assemblies_kit_product_id_fkey";
            columns: ["kit_product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kit_assemblies_kit_batch_id_fkey";
            columns: ["kit_batch_id"];
            isOneToOne: false;
            referencedRelation: "batches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kit_assemblies_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
        ];
      };
      kit_assembly_consumptions: {
        Row: KitAssemblyConsumptionRow;
        Insert: KitAssemblyConsumptionInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "kit_assembly_consumptions_kit_assembly_id_fkey";
            columns: ["kit_assembly_id"];
            isOneToOne: false;
            referencedRelation: "kit_assemblies";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kit_assembly_consumptions_batch_id_fkey";
            columns: ["batch_id"];
            isOneToOne: false;
            referencedRelation: "batches";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_adjustments: {
        Row: StockAdjustmentRow;
        Insert: StockAdjustmentInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "stock_adjustments_location_id_fkey";
            columns: ["location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_adjustments_batch_id_fkey";
            columns: ["batch_id"];
            isOneToOne: false;
            referencedRelation: "batches";
            referencedColumns: ["id"];
          },
        ];
      };
      channel_sku_mappings: {
        Row: ChannelSkuMappingRow;
        Insert: ChannelSkuMappingInsert;
        Update: ChannelSkuMappingUpdate;
        Relationships: [
          {
            foreignKeyName: "channel_sku_mappings_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
      orders: {
        Row: OrderRow;
        Insert: OrderInsert;
        Update: OrderUpdate;
        Relationships: [
          {
            foreignKeyName: "orders_buyer_id_fkey";
            columns: ["buyer_id"];
            isOneToOne: false;
            referencedRelation: "buyers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_fulfilled_from_location_id_fkey";
            columns: ["fulfilled_from_location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "orders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      order_items: {
        Row: OrderItemRow;
        Insert: OrderItemInsert;
        Update: OrderItemUpdate;
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_items_applied_offer_id_fkey";
            columns: ["applied_offer_id"];
            isOneToOne: false;
            referencedRelation: "offers";
            referencedColumns: ["id"];
          },
        ];
      };
      order_dispatch_allocations: {
        Row: OrderDispatchAllocationRow;
        Insert: OrderDispatchAllocationInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "order_dispatch_allocations_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_dispatch_allocations_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_dispatch_allocations_batch_id_fkey";
            columns: ["batch_id"];
            isOneToOne: false;
            referencedRelation: "batches";
            referencedColumns: ["id"];
          },
        ];
      };
      distributor_claims: {
        Row: DistributorClaimRow;
        Insert: DistributorClaimInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "distributor_claims_buyer_id_fkey";
            columns: ["buyer_id"];
            isOneToOne: false;
            referencedRelation: "buyers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "distributor_claims_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "distributor_claims_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: true;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "distributor_claims_settlement_id_fkey";
            columns: ["settlement_id"];
            isOneToOne: false;
            referencedRelation: "distributor_claim_settlements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "distributor_claims_settled_by_fkey";
            columns: ["settled_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
      distributor_claim_settlements: {
        Row: DistributorClaimSettlementRow;
        Insert: DistributorClaimSettlementInsert;
        Update: never;
        Relationships: [
          {
            foreignKeyName: "distributor_claim_settlements_buyer_id_fkey";
            columns: ["buyer_id"];
            isOneToOne: false;
            referencedRelation: "buyers";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "distributor_claim_settlements_settled_by_fkey";
            columns: ["settled_by"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      exec_stock_movement: {
        Args: ExecStockMovementArgs;
        Returns: StockBalanceRow;
      };
      get_my_role: {
        Args: Record<string, never>;
        Returns: UserRole | null;
      };
      replace_product_packaging_links: {
        Args: {
          p_product_id: string;
          p_links: Array<{ packaging_material_id: string; qty_per_unit: number }>;
        };
        Returns: number;
      };
      replace_kit_components: {
        Args: {
          p_kit_product_id: string;
          p_components: Array<{ component_product_id: string; qty_per_kit: number }>;
        };
        Returns: number;
      };
      create_product_with_links: {
        Args: {
          p_sku_code: string;
          p_name: string;
          p_default_mrp: number;
          p_product_type?: ProductType;
          p_is_sold_separately?: boolean;
          p_kit_packing_mode?: KitPackingMode | null;
          p_reorder_point?: number;
          p_default_manufacturer_id?: string | null;
          p_rupyz_product_id?: string | null;
          p_is_active?: boolean;
          p_packaging_links?: Array<{ packaging_material_id: string; qty_per_unit: number }>;
          p_kit_components?: Array<{ component_product_id: string; qty_per_kit: number }>;
        };
        Returns: ProductRow;
      };
      initialize_opening_stock: {
        Args: {
          p_location_id: string;
          p_item_type: ItemType;
          p_item_id: string;
          p_quantity: number;
          p_batch_number?: string | null;
          p_manufacture_date?: string | null;
          p_expiry_date?: string | null;
          p_batch_mrp?: number | null;
          p_notes?: string | null;
        };
        Returns: { stock_movement_id: string; batch_id: string | null };
      };
      transfer_packaging_to_factory: {
        Args: TransferPackagingToFactoryArgs;
        Returns: TransferPackagingToFactoryResult[];
      };
      create_purchase_order_with_items: {
        Args: CreatePurchaseOrderArgs;
        Returns: CreatePurchaseOrderResult[];
      };
      replace_purchase_order_items: {
        Args: ReplacePurchaseOrderItemsArgs;
        Returns: PurchaseOrderTotals[];
      };
      approve_purchase_order: {
        Args: { p_po_id: string };
        Returns: PurchaseOrderRow;
      };
      mark_purchase_order_sent: {
        Args: { p_po_id: string };
        Returns: PurchaseOrderRow;
      };
      cancel_purchase_order: {
        Args: { p_po_id: string; p_reason: string };
        Returns: PurchaseOrderRow;
      };
      submit_grn: {
        Args: SubmitGrnArgs;
        Returns: SubmitGrnResult[];
      };
      transfer_distributor_stock: {
        Args: TransferDistributorStockArgs;
        Returns: TransferDistributorStockResult[];
      };
      assemble_prepacked_kits: {
        Args: AssemblePrepackedKitsArgs;
        Returns: AssemblePrepackedKitsResult[];
      };
      adjust_stock_manually: {
        Args: AdjustStockManuallyArgs;
        Returns: AdjustStockManuallyResult[];
      };
      create_order_with_items: {
        Args: CreateOrderWithItemsArgs;
        Returns: CreateOrderWithItemsResult[];
      };
      cancel_order: {
        Args: CancelOrderArgs;
        Returns: OrderRow;
      };
      get_fefo_suggested_batches: {
        Args: GetFefoSuggestedBatchesArgs;
        Returns: Record<string, unknown>;
      };
      dispatch_order: {
        Args: DispatchOrderArgs;
        Returns: DispatchOrderResult[];
      };
      settle_distributor_claim: {
        Args: SettleDistributorClaimArgs;
        Returns: SettleDistributorClaimResult[];
      };
      get_dashboard_summary: {
        Args: GetDashboardSummaryArgs;
        Returns: Record<string, unknown>;
      };
      global_search: {
        Args: GlobalSearchArgs;
        Returns: Record<string, unknown>;
      };
    };
    Enums: {
      user_role: UserRole;
      location_type: LocationType;
      item_type: ItemType;
      movement_type: MovementType;
      supplier_type: SupplierType;
      packaging_category: PackagingCategory;
      product_type: ProductType;
      kit_packing_mode: KitPackingMode;
      buyer_type: BuyerType;
      offer_type: OfferType;
      po_type: PoType;
      po_status: PoStatus;
      stock_adjustment_reason: StockAdjustmentReason;
      order_channel: OrderChannel;
      order_status: OrderStatus;
      claim_status: ClaimStatus;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

// Convenience aliases used by server actions.
export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

// ---------------------------------------------------------------------------
// Zod validation (server actions / route handlers)
// ---------------------------------------------------------------------------
export const userRoleSchema = z.enum(USER_ROLES);
export const locationTypeSchema = z.enum(LOCATION_TYPES);
export const itemTypeSchema = z.enum(ITEM_TYPES);
export const movementTypeSchema = z.enum(MOVEMENT_TYPES);
export const supplierTypeSchema = z.enum(SUPPLIER_TYPES);
export const packagingCategorySchema = z.enum(PACKAGING_CATEGORIES);
export const productTypeSchema = z.enum(PRODUCT_TYPES);
export const kitPackingModeSchema = z.enum(KIT_PACKING_MODES);
export const buyerTypeSchema = z.enum(BUYER_TYPES);
export const offerTypeSchema = z.enum(OFFER_TYPES);
export const poTypeSchema = z.enum(PO_TYPES);
export const poStatusSchema = z.enum(PO_STATUSES);
export const stockAdjustmentReasonSchema = z.enum(STOCK_ADJUSTMENT_REASONS);
export const orderChannelSchema = z.enum(ORDER_CHANNELS);
export const orderStatusSchema = z.enum(ORDER_STATUSES);
export const claimStatusSchema = z.enum(CLAIM_STATUSES);

export const uuidSchema = z.uuid("Must be a valid UUID");

/**
 * Validates the payload sent to `supabase.rpc("exec_stock_movement", payload)`.
 * `p_quantity_change` is signed: positive for stock in, negative for stock out.
 */
export const execStockMovementSchema = z.object({
  p_item_type: itemTypeSchema,
  p_item_id: uuidSchema,
  p_batch_id: uuidSchema.nullable(),
  p_location_id: uuidSchema,
  p_movement_type: movementTypeSchema,
  p_quantity_change: z
    .number()
    .int("Quantity must be a whole number")
    .refine((value) => value !== 0, "Quantity change must not be zero"),
  p_reference_id: uuidSchema.nullable().optional(),
  p_notes: z.string().trim().max(2000, "Notes must be 2000 characters or fewer").nullable().optional(),
  p_user_id: uuidSchema.nullable().optional(),
});

export type ExecStockMovementInput = z.infer<typeof execStockMovementSchema>;
