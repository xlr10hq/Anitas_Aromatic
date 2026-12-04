/**
 * PostgREST caps a single response at 1,000 rows unless the project raises
 * `db-max-rows`. Any query used for aggregation (stock sums, incoming PO
 * quantities, availability checks) must therefore page explicitly — otherwise
 * the totals silently go wrong once the ledger grows past that cap.
 */
import type { PostgrestError } from "@supabase/supabase-js";

export const POSTGREST_PAGE_SIZE = 1000;

/**
 * The minimal slice of a PostgREST builder this helper needs: a `range()`
 * transform that resolves to `{ data, error }`.
 *
 * Callers must give the query a deterministic `.order()` **including a unique
 * tie-breaker** (e.g. `id`), so pages never overlap or skip rows.
 */
export type PageableQuery<T> = {
  range: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>;
};

export type FetchAllPagesResult<T> = {
  /** Rows read so far; on error this holds the pages that already succeeded. */
  data: T[];
  error: PostgrestError | null;
};

/**
 * Reads every page of a query in `pageSize` chunks, stopping at the first
 * short page (or on the first query error, which is returned to the caller).
 */
export async function fetchAllPages<T>(
  queryFactory: () => PageableQuery<T>,
  pageSize: number = POSTGREST_PAGE_SIZE,
): Promise<FetchAllPagesResult<T>> {
  const rows: T[] = [];
  let offset = 0;

  for (;;) {
    const { data, error } = await queryFactory().range(offset, offset + pageSize - 1);

    if (error) {
      return { data: rows, error };
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length < pageSize) {
      return { data: rows, error: null };
    }

    offset += pageSize;
  }
}
