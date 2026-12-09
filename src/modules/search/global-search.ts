"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";

import {
  formatZodError,
  globalSearchInputSchema,
  normalizeGlobalSearchQuery,
  type GlobalSearchInput,
} from "./schemas";
import {
  emptyGlobalSearchResult,
  type ActionResult,
  type GlobalSearchResult,
} from "./types";

/**
 * True only when `input` is a non-null object whose `query` is a real string
 * that normalizes to nothing (empty, whitespace-only or control chars only).
 *
 * Missing / non-string queries (e.g. `{ query: 42 }`) deliberately return
 * `false` so Zod produces a validation error instead.
 */
function hasBlankQuery(input: unknown): boolean {
  if (typeof input !== "object" || input === null) {
    return false;
  }

  const query = (input as { query?: unknown }).query;

  return typeof query === "string" && normalizeGlobalSearchQuery(query).length === 0;
}

/**
 * Unified `Cmd+K` search across products, packaging, locations, suppliers,
 * buyers, purchase orders, orders and GRNs.
 *
 * Matching happens entirely inside `global_search()` with a literal
 * case-insensitive `strpos` comparison, so operator SKUs such as
 * `8906127050060(1)` match exactly (no wildcards or escaping is involved).
 *
 * Empty / whitespace-only / control-char-only string queries return a clean
 * zero-hit result without a database round trip (`role: null`, empty groups,
 * `total_count: 0`), but an invalid `limit_per_group` is still rejected. Missing
 * or non-string `query` values go through Zod and return a validation message.
 */
export async function globalSearch(
  input: GlobalSearchInput,
): Promise<ActionResult<GlobalSearchResult>> {
  const parsed = globalSearchInputSchema.safeParse(input);

  if (hasBlankQuery(input)) {
    // Only the empty-query issue may be ignored here; anything else (notably an
    // out-of-range limit_per_group) is a real validation error.
    if (
      !parsed.success &&
      parsed.error.issues.some((issue) => issue.path[0] !== "query")
    ) {
      return { data: null, error: formatZodError(parsed.error) };
    }

    return { data: emptyGlobalSearchResult(), error: null };
  }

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
