"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { uuidSchema, type StorageLocationRow } from "@/types/database";

import { requireAdmin } from "./auth";
import {
  createStorageLocationSchema,
  formatZodError,
  storageLocationFilterSchema,
  updateStorageLocationSchema,
  type StorageLocationFilter,
  type StorageLocationInput,
  type StorageLocationUpdateInput,
} from "./schemas";
import type { ActionResult } from "./types";

export async function listStorageLocations(
  filter: StorageLocationFilter = {},
): Promise<ActionResult<StorageLocationRow[]>> {
  const parsed = storageLocationFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  let query = supabase
    .from("storage_locations")
    .select("*")
    .order("name", { ascending: true });

  const { location_type, is_active, search } = parsed.data;

  if (location_type) {
    query = query.eq("location_type", location_type);
  }

  if (is_active !== undefined) {
    query = query.eq("is_active", is_active);
  }

  if (search) {
    query = query.ilike("name", `%${search}%`);
  }

  const { data: locations, error } = await query;

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load storage locations.") };
  }

  return { data: locations ?? [], error: null };
}

export async function createStorageLocation(
  input: StorageLocationInput,
): Promise<ActionResult<StorageLocationRow>> {
  const parsed = createStorageLocationSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data, error } = await supabase
    .from("storage_locations")
    .insert(parsed.data)
    .select("*")
    .single();

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not create storage location.") };
  }

  return { data, error: null };
}

export async function updateStorageLocation(
  id: string,
  input: StorageLocationUpdateInput,
): Promise<ActionResult<StorageLocationRow>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid storage location id." };
  }

  const parsed = updateStorageLocationSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data, error } = await supabase
    .from("storage_locations")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .select("*")
    .maybeSingle();

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not update storage location.") };
  }

  if (!data) {
    return { data: null, error: "Storage location not found." };
  }

  return { data, error: null };
}

export async function toggleStorageLocationActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult<StorageLocationRow>> {
  if (typeof isActive !== "boolean") {
    return { data: null, error: "isActive must be a boolean." };
  }

  return updateStorageLocation(id, { is_active: isActive });
}
