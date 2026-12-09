"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";

import {
  formatZodError,
  globalSearchInputSchema,
  type GlobalSearchInput,
} from "./schemas";
import {
  emptyGlobalSearchResult,
  type ActionResult,
  type GlobalSearchResult,
} from "./types";

/**
 * Unified `Cmd+K` search across products, packaging, locations, suppliers,
 * buyers, purchase orders, orders and GRNs.
 *
 * Matching happens entirely inside `global_search()` with a literal
 * case-insensitive `strpos` comparison, so operator SKUs such as
 * `8906127050060(1)` match exactly (no wildcards or escaping is involved).
 *
 * Empty / whitespace-only queries return a clean zero-hit result without a
 * database round trip (`role: null`, empty groups, `total_count: 0`); every
 * other invalid input returns a Zod message.
 */
export async function globalSearch(
  input: GlobalSearchInput,
): Promise<ActionResult<GlobalSearchResult>> {
  const rawQuery = typeof input?.query === "string" ? input.query : "";

  if (rawQuery.trim().length === 0) {
    return { data: emptyGlobalSearchResult(), error: null };
  }

  const parsed = globalSearchInputSchema.safeParse(input);

  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();

  const { data, error } = await supabase.rpc("global_search", {
    p_query: parsed.data.query,
    p_limit_per_group: parsed.data.limit_per_group,
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not run the global search."),
    };
  }

  if (!data) {
    return { data: null, error: "Could not run the global search." };
  }

  return { data: data as unknown as GlobalSearchResult, error: null };
}
