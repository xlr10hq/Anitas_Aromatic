"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError, type SafeErrorLike } from "@/modules/shared/errors";
import { uuidSchema, type BuyerType, type OfferType, type OfferUpdate } from "@/types/database";

import { requireAdmin, type MastersClient } from "./auth";
import {
  createOfferSchema,
  formatZodError,
  offerFilterSchema,
  updateOfferSchema,
  type OfferFilter,
  type OfferInput,
  type OfferUpdateInput,
} from "./schemas";
import type { ActionResult, OfferListItem } from "./types";

/** Embedded product is a LEFT JOIN (no `!inner`). */
const OFFER_SELECT =
  "id,title,offer_type,applicable_product_id,applicable_buyer_type,buy_quantity,get_free_quantity,extra_discount_pct,valid_from,valid_to,is_active,created_at,updated_at,applicable_product:products!offers_applicable_product_id_fkey(id,name,sku_code)";

type OfferQueryRow = {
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
  applicable_product: { id: string; name: string; sku_code: string } | null;
};

function toOfferListItem(row: OfferQueryRow): OfferListItem {
  return {
    id: row.id,
    title: row.title,
    offer_type: row.offer_type,
    applicable_product_id: row.applicable_product_id,
    applicable_product_name: row.applicable_product?.name ?? null,
    applicable_product_sku: row.applicable_product?.sku_code ?? null,
    applicable_buyer_type: row.applicable_buyer_type,
    buy_quantity: row.buy_quantity,
    get_free_quantity: row.get_free_quantity,
    extra_discount_pct: row.extra_discount_pct,
    valid_from: row.valid_from,
    valid_to: row.valid_to,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapOfferWriteError(message: string): string | null {
  if (message.includes("offers_offer_type_check")) {
    return "Invalid offer configuration for the selected offer type.";
  }

  if (message.includes("offers_valid_date_check")) {
    return "valid_to must be on or after valid_from.";
  }

  return null;
}

function offerWriteError(error: SafeErrorLike, fallback: string): string {
  const mapped = mapOfferWriteError(
    typeof error.message === "string" ? error.message : "",
  );

  return mapped ?? toSafeActionError(error, fallback);
}

function sanitizeSearch(value: string): string {
  return value.replace(/[%_(),]/g, " ").trim();
}

async function fetchOfferById(
  supabase: MastersClient,
  id: string,
): Promise<ActionResult<OfferListItem>> {
  const { data, error } = await supabase
    .from("offers")
    .select(OFFER_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load the offer.") };
  }

  if (!data) {
    return { data: null, error: "Offer not found." };
  }

  return { data: toOfferListItem(data), error: null };
}

export async function listOffers(
  filter: OfferFilter = {},
): Promise<ActionResult<OfferListItem[]>> {
  const parsed = offerFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  let query = supabase
    .from("offers")
    .select(OFFER_SELECT)
    .order("created_at", { ascending: false });

  const { offer_type, is_active, applicable_product_id, applicable_buyer_type, search } =
    parsed.data;

  if (offer_type) {
    query = query.eq("offer_type", offer_type);
  }

  if (is_active !== undefined) {
    query = query.eq("is_active", is_active);
  }

  if (applicable_product_id) {
    query = query.eq("applicable_product_id", applicable_product_id);
  }

  if (applicable_buyer_type) {
    query = query.eq("applicable_buyer_type", applicable_buyer_type);
  }

  if (search) {
    const term = sanitizeSearch(search);

    if (term) {
      query = query.ilike("title", `%${term}%`);
    }
  }

  const { data, error } = await query;

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load offers.") };
  }

  return { data: (data ?? []).map(toOfferListItem), error: null };
}

export async function createOffer(
  input: OfferInput,
): Promise<ActionResult<OfferListItem>> {
  const parsed = createOfferSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data: created, error } = await supabase
    .from("offers")
    .insert(parsed.data)
    .select("id")
    .single();

  if (error || !created) {
    return {
      data: null,
      error: error ? offerWriteError(error, "Could not create offer.") : "Could not create offer.",
    };
  }

  return fetchOfferById(supabase, created.id);
}

export async function updateOffer(
  id: string,
  input: OfferUpdateInput,
): Promise<ActionResult<OfferListItem>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid offer id." };
  }

  const parsed = updateOfferSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  // Send only what the caller supplied, plus the mutually exclusive fields that
  // must be cleared when offer_type is explicitly provided. Never read-then-
  // write the stored row.
  const payload: OfferUpdate = { ...parsed.data };

  if (parsed.data.offer_type === "buy_x_get_y") {
    payload.extra_discount_pct = 0;
  } else if (parsed.data.offer_type === "extra_discount") {
    payload.buy_quantity = null;
    payload.get_free_quantity = 0;
  }

  const { data: updated, error } = await supabase
    .from("offers")
    .update(payload)
    .eq("id", idParsed.data)
    .select("id")
    .maybeSingle();

  if (error) {
    return { data: null, error: offerWriteError(error, "Could not update offer.") };
  }

  if (!updated) {
    return { data: null, error: "Offer not found." };
  }

  return fetchOfferById(supabase, updated.id);
}

export async function toggleOfferActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult<OfferListItem>> {
  if (typeof isActive !== "boolean") {
    return { data: null, error: "isActive must be a boolean." };
  }

  return updateOffer(id, { is_active: isActive });
}
