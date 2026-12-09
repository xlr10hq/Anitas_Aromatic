"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";

import {
  dashboardSummaryFilterSchema,
  formatZodError,
  type DashboardSummaryFilter,
} from "./schemas";
import type { ActionResult, DashboardSummary } from "./types";

/**
 * Reads the single-round-trip executive dashboard summary.
 *
 * The RPC enforces the role split itself: `inventory` is returned to
 * admin/editor/viewer, while `procurement`, `orders` and `b2b_and_claims` are
 * JSON `null` for viewers and an inactive session is rejected with `42501`.
 * The action therefore needs no separate role pre-check — it only validates
 * the filter and maps PostgREST errors through `toSafeActionError()`.
 */
export async function getDashboardSummary(
  filter: DashboardSummaryFilter = {},
): Promise<ActionResult<DashboardSummary>> {
  const parsed = dashboardSummaryFilterSchema.safeParse(filter ?? {});

  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();

  const { data, error } = await supabase.rpc("get_dashboard_summary", {
    p_days: parsed.data.trend_days,
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not load the dashboard summary."),
    };
  }

  if (!data) {
    return { data: null, error: "Could not load the dashboard summary." };
  }

  return { data: data as unknown as DashboardSummary, error: null };
}
