/**
 * Shared result + list-item shapes for the masters server actions.
 *
 * Keeping these here (instead of inside the `"use server"` modules) means the
 * frontend can import the types without pulling server-only code into a
 * Client Component bundle.
 */
import type {
  BuyerType,
  KitPackingMode,
  OfferType,
  PackagingCategory,
  ProductType,
  SupplierType,
} from "@/types/database";

export type ActionResult<T> = {
  data: T | null;
  error: string | null;
};

export type SupplierListItem = {
  id: string;
  name: string;
  supplier_type: SupplierType;
  gstin: string | null;
  contact_name: string | null;
  contact_email: string | null;
  phone: string | null;
  lead_time_days: number | null;
  linked_location_id: string | null;
  linked_location_name: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type PackagingMaterialListItem = {
  id: string;
  packaging_code: string;
  name: string;
  category: PackagingCategory;
  unit_of_measure: string;
  reorder_point: number;
  default_supplier_id: string | null;
  default_supplier_name: string | null;
  /** Live on-hand across every location (`0` when no balance row exists). */
  on_hand: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ProductListItem = {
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
  default_manufacturer_name: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ProductPackagingLinkItem = {
  id: string;
  packaging_material_id: string;
  qty_per_unit: number;
  packaging_material_name: string | null;
  packaging_material_code: string | null;
  category: PackagingCategory | null;
};

export type ProductKitComponentItem = {
  id: string;
  component_product_id: string;
  qty_per_kit: number;
  component_name: string | null;
  component_sku_code: string | null;
  component_type: ProductType | null;
};

export type ProductDetail = ProductListItem & {
  packaging_links: ProductPackagingLinkItem[];
  kit_components: ProductKitComponentItem[];
};

export type BuyerListItem = {
  id: string;
  rupyz_customer_id: string | null;
  company_name: string;
  buyer_type: BuyerType;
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
  linked_location_name: string | null;
  last_order_date: string | null;
  next_reorder_due_date: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type OfferListItem = {
  id: string;
  title: string;
  offer_type: OfferType;
  applicable_product_id: string | null;
  applicable_product_name: string | null;
  applicable_product_sku: string | null;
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
