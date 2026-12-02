"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/types/database";

import { requireAdmin, type MastersClient } from "./auth";
import {
  createSupplierSchema,
  formatZodError,
  supplierFilterSchema,
  updateSupplierSchema,
  type SupplierFilter,
  type SupplierInput,
  type SupplierUpdateInput,
} from "./schemas";
import type { ActionResult, SupplierListItem } from "./types";

/** Embedded location needs the FK hint so PostgREST resolves the right join. */
const SUPPLIER_SELECT =
  "id,name,supplier_type,gstin,contact_name,contact_email,phone,lead_time_days,linked_location_id,is_active,created_at,updated_at,linked_location:storage_locations!suppliers_linked_location_id_fkey(id,name)";

type SupplierQueryRow = {
  id: string;
  name: string;
  supplier_type: SupplierListItem["supplier_type"];
  gstin: string | null;
  contact_name: string | null;
  contact_email: string | null;
  phone: string | null;
  lead_time_days: number | null;
  linked_location_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  linked_location: { id: string; name: string } | null;
};

function toSupplierListItem(row: SupplierQueryRow): SupplierListItem {
  return {
    id: row.id,
    name: row.name,
    supplier_type: row.supplier_type,
    gstin: row.gstin,
    contact_name: row.contact_name,
    contact_email: row.contact_email,
    phone: row.phone,
    lead_time_days: row.lead_time_days,
    linked_location_id: row.linked_location_id,
    linked_location_name: row.linked_location?.name ?? null,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * The supplier trigger owns `linked_location_id` and the manufacturer ->
 * packaging_supplier rule. Translate its exceptions into UI-friendly copy,
 * while passing every other Postgres message through unchanged.
 */
function mapSupplierWriteError(message: string): string {
  if (message.includes("Cannot change a manufacturer to a packaging_supplier")) {
    return "This supplier owns a factory location and cannot be changed to a packaging supplier.";
  }

  if (message.includes("linked_location_id is database-managed")) {
    return "The linked factory location is managed automatically and cannot be set or changed.";
  }

  return message;
}

async function fetchSupplierById(
  supabase: MastersClient,
  id: string,
): Promise<ActionResult<SupplierListItem>> {
  const { data, error } = await supabase
    .from("suppliers")
    .select(SUPPLIER_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return { data: null, error: error.message };
  }

  if (!data) {
    return { data: null, error: "Supplier not found." };
  }

  return { data: toSupplierListItem(data), error: null };
}

export async function listSuppliers(
  filter: SupplierFilter = {},
): Promise<ActionResult<SupplierListItem[]>> {
  const parsed = supplierFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  let query = supabase
    .from("suppliers")
    .select(SUPPLIER_SELECT)
    .order("name", { ascending: true });

  const { supplier_type, is_active, search } = parsed.data;

  if (supplier_type) {
    query = query.eq("supplier_type", supplier_type);
  }

  if (is_active !== undefined) {
    query = query.eq("is_active", is_active);
  }

  if (search) {
    query = query.ilike("name", `%${search}%`);
  }

  const { data, error } = await query;

  if (error) {
    return { data: null, error: error.message };
  }

  return { data: (data ?? []).map(toSupplierListItem), error: null };
}

export async function createSupplier(
  input: SupplierInput,
): Promise<ActionResult<SupplierListItem>> {
  const parsed = createSupplierSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data: created, error } = await supabase
    .from("suppliers")
    .insert(parsed.data)
    .select("id")
    .single();

  if (error || !created) {
    return {
      data: null,
      error: error ? mapSupplierWriteError(error.message) : "Could not create supplier.",
    };
  }

  // Re-read so the auto-created location (trigger) is included.
  const result = await fetchSupplierById(supabase, created.id);

  if (!result.error) {
    // A manufacturer insert provisions a storage location; refresh both
    // master routes so the new Factory Warehouse is visible immediately.
    revalidatePath("/masters/locations");
    revalidatePath("/masters/suppliers");
    revalidatePath("/masters/packaging");
  }

  return result;
}

export async function updateSupplier(
  id: string,
  input: SupplierUpdateInput,
): Promise<ActionResult<SupplierListItem>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid supplier id." };
  }

  const parsed = updateSupplierSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data: updated, error } = await supabase
    .from("suppliers")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .select("id")
    .maybeSingle();

  if (error) {
    return { data: null, error: mapSupplierWriteError(error.message) };
  }

  if (!updated) {
    return { data: null, error: "Supplier not found." };
  }

  const result = await fetchSupplierById(supabase, updated.id);

  if (!result.error) {
    revalidatePath("/masters/locations");
    revalidatePath("/masters/suppliers");
    revalidatePath("/masters/packaging");
  }

  return result;
}

export async function toggleSupplierActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult<SupplierListItem>> {
  if (typeof isActive !== "boolean") {
    return { data: null, error: "isActive must be a boolean." };
  }

  return updateSupplier(id, { is_active: isActive });
}
