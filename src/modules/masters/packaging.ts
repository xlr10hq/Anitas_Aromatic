"use server";

import { revalidatePath } from "next/cache";

import { createClient } from "@/lib/supabase/server";
import { uuidSchema } from "@/types/database";

import { requireAdmin, type MastersClient } from "./auth";
import {
  createPackagingMaterialSchema,
  formatZodError,
  packagingMaterialFilterSchema,
  updatePackagingMaterialSchema,
  type PackagingMaterialFilter,
  type PackagingMaterialInput,
  type PackagingMaterialUpdateInput,
} from "./schemas";
import type { ActionResult, PackagingMaterialListItem } from "./types";

/**
 * Embedded supplier is a LEFT JOIN: no `!inner` hint. Viewers can read
 * packaging materials but not suppliers, so an inner join would hide every
 * row. With a left join they still get the packaging row with
 * `default_supplier: null`.
 */
const PACKAGING_SELECT =
  "id,packaging_code,name,category,unit_of_measure,reorder_point,default_supplier_id,is_active,created_at,updated_at,default_supplier:suppliers!packaging_materials_default_supplier_id_fkey(id,name)";

type PackagingQueryRow = {
  id: string;
  packaging_code: string;
  name: string;
  category: PackagingMaterialListItem["category"];
  unit_of_measure: string;
  reorder_point: number;
  default_supplier_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  default_supplier: { id: string; name: string } | null;
};

function toPackagingMaterialListItem(row: PackagingQueryRow): PackagingMaterialListItem {
  return {
    id: row.id,
    packaging_code: row.packaging_code,
    name: row.name,
    category: row.category,
    unit_of_measure: row.unit_of_measure,
    reorder_point: row.reorder_point,
    default_supplier_id: row.default_supplier_id,
    default_supplier_name: row.default_supplier?.name ?? null,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/** Commas/parentheses would break PostgREST's `or=()` filter syntax. */
function sanitizeSearch(value: string): string {
  return value.replace(/[(),]/g, " ").trim();
}

async function fetchPackagingMaterialById(
  supabase: MastersClient,
  id: string,
): Promise<ActionResult<PackagingMaterialListItem>> {
  const { data, error } = await supabase
    .from("packaging_materials")
    .select(PACKAGING_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return { data: null, error: error.message };
  }

  if (!data) {
    return { data: null, error: "Packaging material not found." };
  }

  return { data: toPackagingMaterialListItem(data), error: null };
}

export async function listPackagingMaterials(
  filter: PackagingMaterialFilter = {},
): Promise<ActionResult<PackagingMaterialListItem[]>> {
  const parsed = packagingMaterialFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  let query = supabase
    .from("packaging_materials")
    .select(PACKAGING_SELECT)
    .order("name", { ascending: true });

  const { category, is_active, default_supplier_id, search } = parsed.data;

  if (category) {
    query = query.eq("category", category);
  }

  if (is_active !== undefined) {
    query = query.eq("is_active", is_active);
  }

  if (default_supplier_id) {
    query = query.eq("default_supplier_id", default_supplier_id);
  }

  if (search) {
    const term = sanitizeSearch(search);

    if (term) {
      query = query.or(`name.ilike.%${term}%,packaging_code.ilike.%${term}%`);
    }
  }

  const { data, error } = await query;

  if (error) {
    return { data: null, error: error.message };
  }

  return { data: (data ?? []).map(toPackagingMaterialListItem), error: null };
}

export async function createPackagingMaterial(
  input: PackagingMaterialInput,
): Promise<ActionResult<PackagingMaterialListItem>> {
  const parsed = createPackagingMaterialSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data: created, error } = await supabase
    .from("packaging_materials")
    .insert(parsed.data)
    .select("id")
    .single();

  if (error || !created) {
    return { data: null, error: error?.message ?? "Could not create packaging material." };
  }

  const result = await fetchPackagingMaterialById(supabase, created.id);

  if (!result.error) {
    revalidatePath("/masters/packaging");
  }

  return result;
}

export async function updatePackagingMaterial(
  id: string,
  input: PackagingMaterialUpdateInput,
): Promise<ActionResult<PackagingMaterialListItem>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid packaging material id." };
  }

  const parsed = updatePackagingMaterialSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data: updated, error } = await supabase
    .from("packaging_materials")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .select("id")
    .maybeSingle();

  if (error) {
    return { data: null, error: error.message };
  }

  if (!updated) {
    return { data: null, error: "Packaging material not found." };
  }

  const result = await fetchPackagingMaterialById(supabase, updated.id);

  if (!result.error) {
    revalidatePath("/masters/packaging");
  }

  return result;
}

export async function togglePackagingMaterialActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult<PackagingMaterialListItem>> {
  if (typeof isActive !== "boolean") {
    return { data: null, error: "isActive must be a boolean." };
  }

  return updatePackagingMaterial(id, { is_active: isActive });
}
