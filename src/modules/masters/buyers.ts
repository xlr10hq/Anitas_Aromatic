"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError, type SafeErrorLike } from "@/modules/shared/errors";
import { uuidSchema, type BuyerType } from "@/types/database";

import { requireAdmin, type MastersClient } from "./auth";
import {
  buyerFilterSchema,
  createBuyerSchema,
  formatZodError,
  updateBuyerSchema,
  type BuyerFilter,
  type BuyerInput,
  type BuyerUpdateInput,
} from "./schemas";
import type { ActionResult, BuyerListItem } from "./types";

/** Embedded consignment location is a LEFT JOIN (no `!inner`). */
const BUYER_SELECT =
  "id,rupyz_customer_id,company_name,buyer_type,gstin,base_discount_pct,payment_terms,area_beat,city,state,contact_person,phone,email,linked_location_id,last_order_date,next_reorder_due_date,is_active,created_at,updated_at,linked_location:storage_locations!buyers_linked_location_id_fkey(id,name)";

type BuyerQueryRow = {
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
  last_order_date: string | null;
  next_reorder_due_date: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  linked_location: { id: string; name: string } | null;
};

function toBuyerListItem(row: BuyerQueryRow): BuyerListItem {
  return {
    id: row.id,
    rupyz_customer_id: row.rupyz_customer_id,
    company_name: row.company_name,
    buyer_type: row.buyer_type,
    gstin: row.gstin,
    base_discount_pct: row.base_discount_pct,
    payment_terms: row.payment_terms,
    area_beat: row.area_beat,
    city: row.city,
    state: row.state,
    contact_person: row.contact_person,
    phone: row.phone,
    email: row.email,
    linked_location_id: row.linked_location_id,
    linked_location_name: row.linked_location?.name ?? null,
    last_order_date: row.last_order_date,
    next_reorder_due_date: row.next_reorder_due_date,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapBuyerWriteError(message: string): string | null {
  if (message.includes("linked_location_id is database-managed")) {
    return "The linked consignment location is managed automatically and cannot be set or changed.";
  }

  if (message.includes("Cannot downgrade a distributor")) {
    return "This distributor owns a consignment location and cannot be changed to another buyer type.";
  }

  if (message.includes("buyers_d2c_reorder_check")) {
    return "D2C buyers cannot have a reorder due date.";
  }

  if (message.includes("buyers_location_requires_distributor")) {
    return "Only distributors can have a linked consignment location.";
  }

  if (message.includes("buyers_base_discount_range")) {
    return "Base discount must be between 0 and 100.";
  }

  return null;
}

function buyerWriteError(error: SafeErrorLike, fallback: string): string {
  const mapped = mapBuyerWriteError(
    typeof error.message === "string" ? error.message : "",
  );

  return mapped ?? toSafeActionError(error, fallback);
}

function sanitizeSearch(value: string): string {
  return value.replace(/[%_(),]/g, " ").trim();
}

async function fetchBuyerById(
  supabase: MastersClient,
  id: string,
): Promise<ActionResult<BuyerListItem>> {
  const { data, error } = await supabase
    .from("buyers")
    .select(BUYER_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load the buyer.") };
  }

  if (!data) {
    return { data: null, error: "Buyer not found." };
  }

  return { data: toBuyerListItem(data), error: null };
}

export async function listBuyers(
  filter: BuyerFilter = {},
): Promise<ActionResult<BuyerListItem[]>> {
  const parsed = buyerFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  let query = supabase
    .from("buyers")
    .select(BUYER_SELECT)
    .order("company_name", { ascending: true });

  const { buyer_type, is_active, area_beat, search } = parsed.data;

  if (buyer_type) {
    query = query.eq("buyer_type", buyer_type);
  }

  if (is_active !== undefined) {
    query = query.eq("is_active", is_active);
  }

  if (area_beat) {
    query = query.eq("area_beat", area_beat);
  }

  if (search) {
    const term = sanitizeSearch(search);

    if (term) {
      query = query.ilike("company_name", `%${term}%`);
    }
  }

  const { data, error } = await query;

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load buyers.") };
  }

  return { data: (data ?? []).map(toBuyerListItem), error: null };
}

export async function getBuyerDetail(id: string): Promise<ActionResult<BuyerListItem>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid buyer id." };
  }

  const supabase = await createClient();
  return fetchBuyerById(supabase, idParsed.data);
}

export async function createBuyer(
  input: BuyerInput,
): Promise<ActionResult<BuyerListItem>> {
  const parsed = createBuyerSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data: created, error } = await supabase
    .from("buyers")
    .insert(parsed.data)
    .select("id")
    .single();

  if (error || !created) {
    return {
      data: null,
      error: error ? buyerWriteError(error, "Could not create buyer.") : "Could not create buyer.",
    };
  }

  return fetchBuyerById(supabase, created.id);
}

export async function updateBuyer(
  id: string,
  input: BuyerUpdateInput,
): Promise<ActionResult<BuyerListItem>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid buyer id." };
  }

  const parsed = updateBuyerSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data: updated, error } = await supabase
    .from("buyers")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .select("id")
    .maybeSingle();

  if (error) {
    return { data: null, error: buyerWriteError(error, "Could not update buyer.") };
  }

  if (!updated) {
    return { data: null, error: "Buyer not found." };
  }

  return fetchBuyerById(supabase, updated.id);
}

export async function toggleBuyerActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult<BuyerListItem>> {
  if (typeof isActive !== "boolean") {
    return { data: null, error: "isActive must be a boolean." };
  }

  return updateBuyer(id, { is_active: isActive });
}
