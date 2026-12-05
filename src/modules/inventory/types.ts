/**
 * Shared result + payload shapes for the inventory server actions.
 *
 * Keeping these here (instead of inside the `"use server"` modules) means the
 * frontend can import the types without pulling server-only code into a Client
 * Component bundle.
 */
import type {
  ItemType,
  KitPackingMode,
  LocationType,
  MovementType,
  PackagingCategory,
  ProductType,
  StockAdjustmentReason,
} from "@/types/database";

export type ActionResult<T> = {
  data: T | null;
  error: string | null;
};

/** Batch expiry health used by every `/inventory` segmented tab. */
export type ExpiryStatus = "expired" | "expiring_soon" | "healthy";

export type ExpiryWindow = "all" | "expiring_60d" | "expired";

export type InventoryLocationScope = "main_office" | "distributor" | "all";

export type PackagingLocationScope = "all" | "main_office" | "manufacturer";

// ---------------------------------------------------------------------------
// Finished goods (Main Office + Distributor consignments), batch-wise
// ---------------------------------------------------------------------------
export type FinishedGoodsInventoryItem = {
  product_id: string;
  sku_code: string;
  name: string;
  product_type: ProductType;
  is_active: boolean;
  batch_id: string;
  batch_number: string;
  mfg_date: string | null;
  expiry_date: string;
  batch_mrp: number;
  location_id: string;
  location_name: string;
  location_type: LocationType;
  days_to_expiry: number;
  expiry_status: ExpiryStatus;
  on_hand: number;
  reserved: number;
  available: number;
  reorder_point: number;
  /** Product availability summed across every batch at this location. */
  sku_total_available: number;
  low_stock: boolean;
};

// ---------------------------------------------------------------------------
// Packaging (Main Office + manufacturer factories)
// ---------------------------------------------------------------------------
export type PackagingInventoryItem = {
  packaging_material_id: string;
  packaging_code: string;
  name: string;
  category: PackagingCategory;
  unit_of_measure: string;
  location_id: string;
  location_name: string;
  location_type: LocationType;
  /** `null` for viewers: suppliers are admin/editor-readable only. */
  supplier_id: string | null;
  supplier_name: string | null;
  reorder_point: number;
  on_hand: number;
  reserved: number;
  available: number;
  low_stock: boolean;
};

// ---------------------------------------------------------------------------
// Distributor consignment stock
// ---------------------------------------------------------------------------
export type DistributorInventoryItem = {
  location_id: string;
  location_name: string;
  /** `null` for viewers: buyers are admin/editor-readable only. */
  buyer_id: string | null;
  buyer_name: string | null;
  product_id: string;
  sku_code: string;
  name: string;
  batch_id: string;
  batch_number: string;
  mfg_date: string | null;
  expiry_date: string;
  batch_mrp: number;
  days_to_expiry: number;
  expiry_status: ExpiryStatus;
  on_hand: number;
  reserved: number;
  available: number;
  sku_total_available: number;
};

// ---------------------------------------------------------------------------
// Stock movement ledger
// ---------------------------------------------------------------------------
export type StockMovementListItem = {
  id: string;
  item_type: ItemType;
  item_id: string;
  item_code: string | null;
  item_name: string | null;
  unit_of_measure: string | null;
  batch_id: string | null;
  batch_number: string | null;
  expiry_date: string | null;
  location_id: string;
  location_name: string | null;
  movement_type: MovementType;
  quantity_change: number;
  reference_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
};

// ---------------------------------------------------------------------------
// Distributor transfers
// ---------------------------------------------------------------------------
export type DistributorTransferResult = {
  transfer_id: string;
  out_movement_id: string;
  in_movement_id: string;
};

export type DistributorTransferHistoryItem = {
  transfer_id: string;
  product_id: string;
  sku_code: string | null;
  item_name: string | null;
  batch_id: string | null;
  batch_number: string | null;
  expiry_date: string | null;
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
// Pre-packed kit assembly
// ---------------------------------------------------------------------------
export type KitBatchAllocationPreview = {
  batch_id: string;
  batch_number: string;
  mfg_date: string | null;
  expiry_date: string;
  available: number;
  suggested_qty: number;
};

export type KitComponentPreview = {
  component_product_id: string;
  sku_code: string;
  name: string;
  is_active: boolean;
  qty_per_kit: number;
  required_qty: number;
  available_qty: number;
  /** Main Office batches ordered FEFO (`expiry_date asc`), non-expired only. */
  batches: KitBatchAllocationPreview[];
  can_allocate: boolean;
};

export type KitPackagingPreview = {
  packaging_material_id: string;
  packaging_code: string;
  name: string;
  unit_of_measure: string;
  is_active: boolean;
  qty_per_unit: number;
  required_qty: number;
  available_qty: number;
  sufficient: boolean;
};

export type KitAssemblyPreview = {
  kit_product_id: string;
  sku_code: string;
  kit_name: string;
  product_type: ProductType;
  kit_packing_mode: KitPackingMode | null;
  quantity: number;
  location_id: string;
  location_name: string;
  components: KitComponentPreview[];
  packaging: KitPackagingPreview[];
  /** Earliest expiry across the suggested allocations; `null` when none. */
  projected_earliest_expiry: string | null;
  can_assemble: boolean;
};

export type KitAssemblyConsumptionItem = {
  id: string;
  item_type: ItemType;
  item_id: string;
  item_code: string | null;
  item_name: string | null;
  unit_of_measure: string | null;
  batch_id: string | null;
  batch_number: string | null;
  expiry_date: string | null;
  quantity_consumed: number;
  stock_movement_id: string;
};

export type KitAssemblyListItem = {
  id: string;
  assembly_number: string;
  kit_product_id: string;
  sku_code: string | null;
  kit_name: string | null;
  kit_batch_id: string;
  batch_number: string | null;
  mfg_date: string | null;
  expiry_date: string | null;
  location_id: string;
  location_name: string | null;
  quantity_assembled: number;
  notes: string | null;
  assembled_by: string;
  assembled_by_name: string | null;
  created_at: string;
  consumptions: KitAssemblyConsumptionItem[];
};

/**
 * Result of an assembly. The kit is committed as soon as the RPC returns, so
 * the identity fields are always present on success. A failed follow-up detail
 * read is reported through `detail_error` instead of turning the whole
 * assembly into an error (which could make the UI assemble twice).
 */
export type AssemblePrepackedKitsResult = {
  kit_assembly_id: string;
  assembly_number: string;
  kit_batch_id: string;
  expiry_date: string;
  kit_in_movement_id: string;
  detail: KitAssemblyListItem | null;
  detail_error: string | null;
};

// ---------------------------------------------------------------------------
// Manual Safety Gate #3 — stock adjustments / RTO inspection
// ---------------------------------------------------------------------------
export type StockAdjustmentListItem = {
  id: string;
  adjustment_number: string;
  location_id: string;
  location_name: string | null;
  item_type: ItemType;
  item_id: string;
  item_code: string | null;
  item_name: string | null;
  unit_of_measure: string | null;
  batch_id: string | null;
  batch_number: string | null;
  expiry_date: string | null;
  reason_code: StockAdjustmentReason;
  quantity: number;
  quantity_change: number;
  stock_movement_id: string | null;
  external_reference: string | null;
  notes: string;
  adjusted_by: string;
  adjusted_by_name: string | null;
  created_at: string;
};

export type AdjustStockManuallyResult = {
  adjustment_id: string;
  adjustment_number: string;
  quantity_change: number;
  stock_movement_id: string | null;
  detail: StockAdjustmentListItem | null;
  detail_error: string | null;
};
