import type {
  BuyerType,
  ItemType,
  KitPackingMode,
  PackagingCategory,
  ProductType,
  SupplierType,
} from "@/types/database";

export type BulkRowStatus = "valid" | "duplicate" | "error" | "imported";

export type BulkRowResult = {
  rowNumber: number;
  status: BulkRowStatus;
  message: string;
};

export type BulkImportSummary = {
  total: number;
  valid: number;
  duplicate: number;
  error: number;
  imported: number;
};

export type BulkImportResult = {
  rows: BulkRowResult[];
  summary: BulkImportSummary;
};

export type BulkImportInput<T> = {
  rows: T[];
  dryRun?: boolean;
};

export type SupplierImportRow = {
  name: string;
  supplier_type: SupplierType;
  gstin?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  phone?: string | null;
  lead_time_days?: number | null;
  is_active?: boolean;
};

export type PackagingImportRow = {
  packaging_code: string;
  name: string;
  category: PackagingCategory;
  unit_of_measure?: string;
  reorder_point?: number | null;
  default_supplier_name?: string | null;
  is_active?: boolean;
};

export type ProductImportRow = {
  sku_code: string;
  name: string;
  product_type?: ProductType;
  is_sold_separately?: boolean;
  kit_packing_mode?: KitPackingMode | null;
  default_mrp: number;
  reorder_point?: number | null;
  default_manufacturer_name?: string | null;
  rupyz_product_id?: string | null;
  is_active?: boolean;
};

export type BuyerImportRow = {
  rupyz_customer_id?: string | null;
  company_name: string;
  buyer_type: BuyerType;
  gstin?: string | null;
  base_discount_pct?: number | null;
  payment_terms?: string | null;
  area_beat?: string | null;
  city?: string | null;
  state?: string | null;
  contact_person?: string | null;
  phone?: string | null;
  email?: string | null;
  is_active?: boolean;
};

export type OpeningStockImportRow = {
  location_name: string;
  item_type: ItemType;
  sku_code?: string | null;
  packaging_code?: string | null;
  quantity: number;
  batch_number?: string | null;
  manufacture_date?: string | null;
  expiry_date?: string | null;
  batch_mrp?: number | null;
  notes?: string | null;
};

export type InitializeOpeningStockInput = {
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

export type InitializeOpeningStockResult = {
  stock_movement_id: string;
  batch_id: string | null;
};

/**
 * One recently initialized opening-balance slot, joined with its location,
 * item code/name and (for products) batch details.
 */
export type RecentBatchItem = {
  stock_movement_id: string;
  location_id: string;
  location_name: string | null;
  item_type: ItemType;
  item_id: string;
  item_code: string | null;
  item_name: string | null;
  unit_of_measure: string | null;
  batch_id: string | null;
  batch_number: string | null;
  mfg_date: string | null;
  expiry_date: string | null;
  batch_mrp: number | null;
  quantity: number;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
};
