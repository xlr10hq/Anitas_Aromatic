"use server";

import type { PostgrestError } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { fetchAllPages } from "@/modules/shared/pagination";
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

function toPackagingMaterialListItem(
  row: PackagingQueryRow,
  onHand: number,
): PackagingMaterialListItem {
  return {
    id: row.id,
    packaging_code: row.packaging_code,
    name: row.name,
    category: row.category,
    unit_of_measure: row.unit_of_measure,
    reorder_point: row.reorder_point,
    default_supplier_id: row.default_supplier_id,
    default_supplier_name: row.default_supplier?.name ?? null,
    on_hand: onHand,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Sums `stock_balances.on_hand` for packaging across every location.
 *
 * `stock_balances` is readable by admin, editor and viewer, so this works for
 * every role. Materials without a balance row simply report `0`. The query is
 * paged past the PostgREST 1,000-row cap, and any failure is returned instead
 * of silently reporting zero stock.
 */
async function sumPackagingOnHand(
  supabase: MastersClient,
  materialIds: string[],
): Promise<{ data: Map<string, number>; error: PostgrestError | null }> {
  const totals = new Map<string, number>();

  if (materialIds.length === 0) {
    return { data: totals, error: null };
  }

  const { data, error } = await fetchAllPages<{ item_id: string; on_hand: number }>(() =>
    supabase
      .from("stock_balances")
      .select("item_id,on_hand")
      .eq("item_type", "packaging")
      .in("item_id", materialIds)
      .order("id", { ascending: true }),
  );

  if (error) {
    return { data: totals, error };
  }

  for (const row of data) {
    const current = totals.get(row.item_id) ?? 0;
    totals.set(row.item_id, current + (row.on_hand ?? 0));
  }

  return { data: totals, error: null };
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
    return { data: null, error: toSafeActionError(error, "Could not load the packaging material.") };
  }

  if (!data) {
    return { data: null, error: "Packaging material not found." };
  }

  const onHandResult = await sumPackagingOnHand(supabase, [data.id]);

  if (onHandResult.error) {
    return {
      data: null,
      error: toSafeActionError(onHandResult.error, "Could not load packaging stock balances."),
    };
  }

  return {
    data: toPackagingMaterialListItem(data, onHandResult.data.get(data.id) ?? 0),
    error: null,
  };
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
    return { data: null, error: toSafeActionError(error, "Could not load packaging materials.") };
  }

  const materials = data ?? [];
  const onHandResult = await sumPackagingOnHand(
    supabase,
    materials.map((row) => row.id),
  );

  if (onHandResult.error) {
    return {
      data: null,
      error: toSafeActionError(onHandResult.error, "Could not load packaging stock balances."),
    };
  }

  return {
    data: materials.map((row) =>
      toPackagingMaterialListItem(row, onHandResult.data.get(row.id) ?? 0),
    ),
    error: null,
  };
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
    return {
      data: null,
      error: error
        ? toSafeActionError(error, "Could not create packaging material.")
        : "Could not create packaging material.",
    };
  }

  return fetchPackagingMaterialById(supabase, created.id);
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
    return { data: null, error: toSafeActionError(error, "Could not update packaging material.") };
  }

  if (!updated) {
    return { data: null, error: "Packaging material not found." };
  }

  return fetchPackagingMaterialById(supabase, updated.id);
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
