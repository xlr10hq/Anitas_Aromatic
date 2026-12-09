"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { chunkArray, fetchAllPages, type PageableQuery } from "@/modules/shared/pagination";
import type { ItemType, StockAdjustmentReason } from "@/types/database";

import { requireInventoryRole, type InventoryClient } from "./auth";
import {
  adjustStockManuallySchema,
  buildPostgrestIlikeOr,
  formatZodError,
  stockAdjustmentFilterSchema,
  type AdjustStockManuallyInput,
  type StockAdjustmentFilter,
} from "./schemas";
import { fetchUpTo, mergeRowsById } from "./search";
import type {
  ActionResult,
  AdjustStockManuallyResult,
  StockAdjustmentListItem,
} from "./types";

const STAFF_ROLES = ["admin", "editor"] as const;

interface StockAdjustmentRowShape {
  id: string;
  adjustment_number: string;
  location_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  reason_code: StockAdjustmentReason;
  quantity: number;
  quantity_change: number;
  stock_movement_id: string | null;
  external_reference: string | null;
  notes: string;
  adjusted_by: string;
  created_at: string;
}

const ADJUSTMENT_SELECT =
  "id,adjustment_number,location_id,item_type,item_id,batch_id,reason_code,quantity,quantity_change,stock_movement_id,external_reference,notes,adjusted_by,created_at";

async function fetchAllPagesChunked<T>(
  ids: readonly string[],
  queryFactory: (chunk: string[]) => PageableQuery<T>,
): Promise<{ data: T[]; error: unknown }> {
  const rows: T[] = [];

  for (const chunk of chunkArray(ids)) {
    const result = await fetchAllPages<T>(() => queryFactory(chunk));

    if (result.error) {
      return { data: rows, error: result.error };
    }

    rows.push(...result.data);
  }

  return { data: rows, error: null };
}

/**
 * Resolves the location / item / batch / actor display names for a set of
 * adjustment rows.
 */
async function decorateAdjustments(
  supabase: InventoryClient,
  rows: StockAdjustmentRowShape[],
): Promise<{ data: StockAdjustmentListItem[]; error: unknown }> {
  if (rows.length === 0) {
    return { data: [], error: null };
  }

  const locationIds = Array.from(new Set(rows.map((row) => row.location_id)));
  const productIds = Array.from(
    new Set(rows.filter((row) => row.item_type === "product").map((row) => row.item_id)),
  );
  const packagingIds = Array.from(
    new Set(rows.filter((row) => row.item_type === "packaging").map((row) => row.item_id)),
  );
  const batchIds = Array.from(
    new Set(rows.map((row) => row.batch_id).filter((id): id is string => id !== null)),
  );
  const userIds = Array.from(new Set(rows.map((row) => row.adjusted_by)));

  const [locationsResult, productsResult, packagingResult, batchesResult] = await Promise.all([
    fetchAllPagesChunked<{ id: string; name: string }>(locationIds, (chunk) =>
      supabase
        .from("storage_locations")
        .select("id,name")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<{ id: string; sku_code: string; name: string }>(productIds, (chunk) =>
      supabase
        .from("products")
        .select("id,sku_code,name")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<{
      id: string;
      packaging_code: string;
      name: string;
      unit_of_measure: string;
    }>(packagingIds, (chunk) =>
      supabase
        .from("packaging_materials")
        .select("id,packaging_code,name,unit_of_measure")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<{ id: string; batch_number: string; expiry_date: string }>(
      batchIds,
      (chunk) =>
        supabase
          .from("batches")
          .select("id,batch_number,expiry_date")
          .in("id", chunk)
          .order("id", { ascending: true }),
    ),
  ]);

  if (locationsResult.error) {
    return { data: [], error: locationsResult.error };
  }

  if (productsResult.error) {
    return { data: [], error: productsResult.error };
  }

  if (packagingResult.error) {
    return { data: [], error: packagingResult.error };
  }

  if (batchesResult.error) {
    return { data: [], error: batchesResult.error };
  }

  const userNameById = new Map<string, string>();

  if (userIds.length > 0) {
    const usersResult = await fetchAllPagesChunked<{ id: string; full_name: string | null }>(
      userIds,
      (chunk) =>
        supabase.from("users").select("id,full_name").in("id", chunk).order("id", { ascending: true }),
    );

    for (const user of usersResult.data) {
      if (user.full_name) {
        userNameById.set(user.id, user.full_name);
      }
    }
  }

  const locationNameById = new Map(
    locationsResult.data.map((location) => [location.id, location.name] as const),
  );
  const productById = new Map(productsResult.data.map((product) => [product.id, product] as const));
  const packagingById = new Map(
    packagingResult.data.map((material) => [material.id, material] as const),
  );
  const batchById = new Map(batchesResult.data.map((batch) => [batch.id, batch] as const));

  const items: StockAdjustmentListItem[] = rows.map((row) => {
    const product = row.item_type === "product" ? productById.get(row.item_id) : null;
    const material = row.item_type === "packaging" ? packagingById.get(row.item_id) : null;
    const batch = row.batch_id ? batchById.get(row.batch_id) : null;

    return {
      id: row.id,
      adjustment_number: row.adjustment_number,
      location_id: row.location_id,
      location_name: locationNameById.get(row.location_id) ?? null,
      item_type: row.item_type,
      item_id: row.item_id,
      item_code: product?.sku_code ?? material?.packaging_code ?? null,
      item_name: product?.name ?? material?.name ?? null,
      unit_of_measure: product ? "pcs" : (material?.unit_of_measure ?? null),
      batch_id: row.batch_id,
      batch_number: batch?.batch_number ?? null,
      expiry_date: batch?.expiry_date ?? null,
      reason_code: row.reason_code,
      quantity: row.quantity,
      quantity_change: row.quantity_change,
      stock_movement_id: row.stock_movement_id,
      external_reference: row.external_reference,
      notes: row.notes,
      adjusted_by: row.adjusted_by,
      adjusted_by_name: userNameById.get(row.adjusted_by) ?? null,
      created_at: row.created_at,
    };
  });

  return { data: items, error: null };
}

async function loadStockAdjustment(
  supabase: InventoryClient,
  adjustmentId: string,
): Promise<ActionResult<StockAdjustmentListItem>> {
  const { data, error } = await supabase
    .from("stock_adjustments")
    .select(
      "id,adjustment_number,location_id,item_type,item_id,batch_id,reason_code,quantity,quantity_change,stock_movement_id,external_reference,notes,adjusted_by,created_at",
    )
    .eq("id", adjustmentId)
    .maybeSingle();

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not load the stock adjustment."),
    };
  }

  if (!data) {
    return { data: null, error: "Stock adjustment not found." };
  }

  const decorated = await decorateAdjustments(supabase, [data as StockAdjustmentRowShape]);

  if (decorated.error) {
    return {
      data: null,
      error: toSafeActionError(decorated.error, "Could not load the stock adjustment references."),
    };
  }

  return { data: decorated.data[0] ?? null, error: null };
}

/**
 * Manual Safety Gate #3.
 *
 * Records an inspected RTO restock / rejection, damaged scrap, expired
 * write-off or physical count correction through `adjust_stock_manually()`.
 *
 * The adjustment is committed as soon as the RPC returns, so the action always
 * returns `error: null` on success: a failed follow-up detail read only
 * populates `detail_error` and callers must never retry (that would adjust the
 * stock twice).
 */
export async function adjustStockManually(
  input: AdjustStockManuallyInput,
): Promise<ActionResult<AdjustStockManuallyResult>> {
  const parsed = adjustStockManuallySchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("adjust_stock_manually", {
    p_location_id: parsed.data.location_id,
    p_item_type: parsed.data.item_type,
    p_item_id: parsed.data.item_id,
    p_batch_id: parsed.data.batch_id ?? null,
    p_reason_code: parsed.data.reason_code,
    p_quantity: parsed.data.quantity,
    p_notes: parsed.data.notes,
    p_external_reference: parsed.data.external_reference ?? null,
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not record the stock adjustment."),
    };
  }

  const created = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!created) {
    return { data: null, error: "Could not record the stock adjustment." };
  }

  const detailResult = await loadStockAdjustment(supabase, created.adjustment_id);

  return {
    data: {
      adjustment_id: created.adjustment_id,
      adjustment_number: created.adjustment_number,
      quantity_change: created.quantity_change,
      stock_movement_id: created.stock_movement_id,
      detail: detailResult.data,
      detail_error: detailResult.error,
    },
    error: null,
  };
}

/**
 * Paginated Gate 3 adjustment & RTO inspection log. Admin / editor only.
 */
export async function listStockAdjustments(
  filter: StockAdjustmentFilter = {},
): Promise<ActionResult<StockAdjustmentListItem[]>> {
  const parsed = stockAdjustmentFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { location_id, reason_code, item_type, product_id, batch_id, search, limit, offset } =
    parsed.data;
  const term = search ? search.trim() : "";
  const pageSize = limit ?? 50;
  const start = offset ?? 0;

  // Every non-search filter is preserved on each branch so the merged,
  // de-duplicated page keeps the caller's scope.
  const buildBaseQuery = () => {
    let query = supabase
      .from("stock_adjustments")
      .select(ADJUSTMENT_SELECT)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (location_id) {
      query = query.eq("location_id", location_id);
    }

    if (reason_code) {
      query = query.eq("reason_code", reason_code);
    }

    if (item_type) {
      query = query.eq("item_type", item_type);
    }

    // Pre-cap narrowing: these land in SQL before `.range(start, end)` so a
    // product/batch-scoped history panel can never miss rows behind the page.
    if (product_id) {
      query = query.eq("item_type", "product").eq("item_id", product_id);
    }

    if (batch_id) {
      query = query.eq("batch_id", batch_id);
    }

    return query;
  };

  let rows: StockAdjustmentRowShape[];

  if (!term) {
    const { data, error } = await buildBaseQuery().range(start, start + pageSize - 1);

    if (error) {
      return {
        data: null,
        error: toSafeActionError(error, "Could not load the stock adjustment log."),
      };
    }

    rows = (data ?? []) as StockAdjustmentRowShape[];
  } else {
    // Resolve 100% of the matching ids (no 50-row truncation) before building
    // bounded branches, so a deep page never silently misses matches.
    const [productsResult, packagingResult, batchesResult] = await Promise.all([
      fetchAllPages<{ id: string }>(() =>
        supabase
          .from("products")
          .select("id")
          .or(buildPostgrestIlikeOr(["name", "sku_code"], term))
          .order("id", { ascending: true }),
      ),
      fetchAllPages<{ id: string }>(() =>
        supabase
          .from("packaging_materials")
          .select("id")
          .or(buildPostgrestIlikeOr(["name", "packaging_code"], term))
          .order("id", { ascending: true }),
      ),
      fetchAllPages<{ id: string }>(() =>
        supabase
          .from("batches")
          .select("id")
          .or(buildPostgrestIlikeOr(["batch_number"], term))
          .order("id", { ascending: true }),
      ),
    ]);

    if (productsResult.error) {
      return {
        data: null,
        error: toSafeActionError(productsResult.error, "Could not search products."),
      };
    }

    if (packagingResult.error) {
      return {
        data: null,
        error: toSafeActionError(packagingResult.error, "Could not search packaging materials."),
      };
    }

    if (batchesResult.error) {
      return {
        data: null,
        error: toSafeActionError(batchesResult.error, "Could not search batches."),
      };
    }

    const productIds = productsResult.data.map((row) => row.id);
    const packagingIds = packagingResult.data.map((row) => row.id);
    const batchIds = batchesResult.data.map((row) => row.id);
    const wanted = start + pageSize;

    const branches = [
      fetchUpTo<StockAdjustmentRowShape>(
        () =>
          buildBaseQuery().or(
            buildPostgrestIlikeOr(
              ["adjustment_number", "external_reference", "notes"],
              term,
            ),
          ),
        wanted,
      ),
    ];

    for (const chunk of chunkArray(productIds)) {
      branches.push(
        fetchUpTo<StockAdjustmentRowShape>(
          () => buildBaseQuery().eq("item_type", "product").in("item_id", chunk),
          wanted,
        ),
      );
    }

    for (const chunk of chunkArray(packagingIds)) {
      branches.push(
        fetchUpTo<StockAdjustmentRowShape>(
          () => buildBaseQuery().eq("item_type", "packaging").in("item_id", chunk),
          wanted,
        ),
      );
    }

    for (const chunk of chunkArray(batchIds)) {
      branches.push(
        fetchUpTo<StockAdjustmentRowShape>(
          () => buildBaseQuery().in("batch_id", chunk),
          wanted,
        ),
      );
    }

    const branchResults = await Promise.all(branches);

    for (const branch of branchResults) {
      if (branch.error) {
        return {
          data: null,
          error: toSafeActionError(branch.error, "Could not load the stock adjustment log."),
        };
      }
    }

    rows = mergeRowsById(branchResults.flatMap((branch) => branch.data)).slice(
      start,
      start + pageSize,
    );
  }

  const decorated = await decorateAdjustments(supabase, rows);

  if (decorated.error) {
    return {
      data: null,
      error: toSafeActionError(decorated.error, "Could not load the stock adjustment references."),
    };
  }

  return { data: decorated.data, error: null };
}
