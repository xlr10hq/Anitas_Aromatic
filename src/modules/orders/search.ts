import {
  POSTGREST_PAGE_SIZE,
  type FetchAllPagesResult,
  type PageableQuery,
} from "@/modules/shared/pagination";

/**
 * Reads at most `wanted` rows across 1,000-row pages.
 *
 * A search expands into several bounded id chunks; each chunk only needs its
 * own top `wanted` rows to build a correct global page, so this stops as soon
 * as that many rows are collected instead of paging the whole match set.
 */
export async function fetchUpTo<T>(
  queryFactory: () => PageableQuery<T>,
  wanted: number,
): Promise<FetchAllPagesResult<T>> {
  const rows: T[] = [];
  let offset = 0;

  while (rows.length < wanted) {
    const to = Math.min(offset + POSTGREST_PAGE_SIZE - 1, wanted - 1);
    const { data, error } = await queryFactory().range(offset, to);

    if (error) {
      return { data: rows, error };
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length === 0) {
      break;
    }

    offset += page.length;
  }

  return { data: rows, error: null };
}

export function mergeById<T extends { id: string }>(rows: readonly T[]): T[] {
  const byId = new Map<string, T>();

  for (const row of rows) {
    if (!byId.has(row.id)) {
      byId.set(row.id, row);
    }
  }

  return Array.from(byId.values());
}

/** Newest order first: order_date desc, created_at desc, id desc. */
export function compareOrders(
  a: { order_date: string; created_at: string; id: string },
  b: { order_date: string; created_at: string; id: string },
): number {
  if (a.order_date !== b.order_date) {
    return a.order_date < b.order_date ? 1 : -1;
  }

  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? 1 : -1;
  }

  if (a.id === b.id) {
    return 0;
  }

  return a.id < b.id ? 1 : -1;
}
