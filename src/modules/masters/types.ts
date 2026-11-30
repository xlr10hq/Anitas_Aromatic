/**
 * Shared result + list-item shapes for the masters server actions.
 *
 * Keeping these here (instead of inside the `"use server"` modules) means the
 * frontend can import the types without pulling server-only code into a
 * Client Component bundle.
 */
import type {
  PackagingCategory,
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
  is_active: boolean;
  created_at: string;
  updated_at: string;
};
