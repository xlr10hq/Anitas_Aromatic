"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { uuidSchema } from "@/types/database";

import { requireOrdersRole } from "./auth";
import { getOrderDetail } from "./orders";
import {
  dispatchOrderSchema,
  formatZodError,
  type DispatchOrderInput,
} from "./schemas";
import type { ActionResult, DispatchOrderResult, OrderFefoSuggestion } from "./types";

/**
 * Read-only FEFO / pack-on-order preview for a pending order.
 * Returns the exact batches the auto-dispatcher would consume and any shortage.
 */
export async function getOrderFefoSuggestions(
  orderId: string,
): Promise<ActionResult<OrderFefoSuggestion>> {
  const idParsed = uuidSchema.safeParse(orderId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid order id." };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("get_fefo_suggested_batches", {
    p_order_id: idParsed.data,
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not build the FEFO suggestion."),
    };
  }

  if (!data) {
    return { data: null, error: "Could not build the FEFO suggestion." };
  }

  // The RPC payload is already typed metadata + arrays; the cast is safe and
  // each `product_allocations[]` entry carries `available_qty` since 0019.
  return { data: data as unknown as OrderFefoSuggestion, error: null };
}

/**
 * Dispatches a pending order through `dispatch_order()`.
 *
 * The order is committed as soon as the RPC returns, so the action always
 * returns `error: null` on success: a failed follow-up detail read only
 * populates `detail_error` and callers must never retry (that would deduct the
 * stock twice).
 */
export async function dispatchOrder(
  input: DispatchOrderInput,
): Promise<ActionResult<DispatchOrderResult>> {
  const parsed = dispatchOrderSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("dispatch_order", {
    p_order_id: parsed.data.order_id,
    p_allocations: parsed.data.allocations ?? null,
    p_awb_number: parsed.data.awb_number ?? null,
    p_notes: parsed.data.notes ?? null,
  });

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not dispatch the order.") };
  }

  const dispatched = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!dispatched) {
    return { data: null, error: "Could not dispatch the order." };
  }

  const detailResult = await getOrderDetail(dispatched.order_id);

  return {
    data: {
      order_id: dispatched.order_id,
      order_number: dispatched.order_number,
      dispatched_at: dispatched.dispatched_at,
      detail: detailResult.data,
      detail_error: detailResult.error,
    },
    error: null,
  };
}
