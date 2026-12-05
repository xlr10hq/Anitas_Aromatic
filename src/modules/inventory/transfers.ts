"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import {
  chunkArray,
  fetchAllPages,
  type FetchAllPagesResult,
  type PageableQuery,
} from "@/modules/shared/pagination";
import type { MovementType } from "@/types/database";

import { INVENTORY_WRITE_ROLES, requireInventoryRole, type InventoryClient } from "./auth";
import {
  distributorTransferHistoryFilterSchema,
  distributorTransferSchema,
  formatZodError,
  type DistributorTransferHistoryFilter,
  type DistributorTransferInput,
} from "./schemas";
import type {
  ActionResult,
  DistributorTransferHistoryItem,
  DistributorTransferResult,
} from "./types";

async function fetchAllPagesChunked<T>(
  ids: readonly string[],
  queryFactory: (chunk: string[]) => PageableQuery<T>,
): Promise<FetchAllPagesResult<T>> {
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
 * Moves one product batch from the Main Office to a distributor consignment
 * location.
 *
 * The RPC writes both ledger legs atomically and shares one `transfer_id`
 * between them. Admin / editor only.
 */
export async function transferDistributorStock(
  input: DistributorTransferInput,
): Promise<ActionResult<DistributorTransferResult>> {
  const parsed = distributorTransferSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, INVENTORY_WRITE_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("transfer_distributor_stock", {
    p_product_id: parsed.data.product_id,
    p_batch_id: parsed.data.batch_id,
    p_from_location_id: parsed.data.from_location_id,
    p_to_location_id: parsed.data.to_location_id,
    p_quantity: parsed.data.quantity,
    p_notes: parsed.data.notes ?? null,
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not transfer the distributor stock."),
    };
  }

  const row = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!row) {
    return { data: null, error: "Could not transfer the distributor stock." };
  }

  return { data: row, error: null };
}

/**
 * Pairs `transfer_out` / `transfer_in` ledger rows by their shared
 * `reference_id`. Admin / editor only.
 */
export async function listDistributorTransferHistory(
  filter: DistributorTransferHistoryFilter = {},
): Promise<ActionResult<DistributorTransferHistoryItem[]>> {
  const parsed = distributorTransferHistoryFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, ["admin", "editor"] as const);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const limit = parsed.data.limit ?? 50;
  const { location_id, product_id } = parsed.data;

  // 1. Pick the matching transfer references FIRST, so the display limit can
  // never split a pair at the boundary.
  let referenceQuery = supabase
    .from("stock_movements")
    .select("reference_id")
    .eq("item_type", "product")
    .not("reference_id", "is", null);

  if (location_id) {
    referenceQuery = referenceQuery
      .eq("location_id", location_id)
      .in("movement_type", ["transfer_out", "transfer_in"]);
  } else {
    // Count each transfer once via its outbound leg.
    referenceQuery = referenceQuery.eq("movement_type", "transfer_out");
  }

  if (product_id) {
    referenceQuery = referenceQuery.eq("item_id", product_id);
  }

  const { data: referenceRows, error: referenceError } = await referenceQuery
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (referenceError) {
    return {
      data: null,
      error: toSafeActionError(
        referenceError,
        "Could not load the distributor transfer history.",
      ),
    };
  }

  const referenceIds: string[] = [];

  for (const row of referenceRows ?? []) {
    if (row.reference_id && !referenceIds.includes(row.reference_id)) {
      referenceIds.push(row.reference_id);
    }
  }

  if (referenceIds.length === 0) {
    return { data: [], error: null };
  }

  // 2. Fetch BOTH legs for exactly those references, chunked to keep every
  // request URL comfortably under Supabase's 16 KB limit.
  interface TransferMovementRow {
    id: string;
    item_id: string;
    batch_id: string | null;
    location_id: string;
    movement_type: MovementType;
    quantity_change: number;
    reference_id: string | null;
    notes: string | null;
    created_by: string | null;
    created_at: string;
  }

  const legsResult = await fetchAllPagesChunked<TransferMovementRow>(referenceIds, (chunk) =>
    supabase
      .from("stock_movements")
      .select(
        "id,item_id,batch_id,location_id,movement_type,quantity_change,reference_id,notes,created_by,created_at",
      )
      .in("reference_id", chunk)
      .in("movement_type", ["transfer_out", "transfer_in"])
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  );

  if (legsResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        legsResult.error,
        "Could not load the distributor transfer history.",
      ),
    };
  }

  type TransferAccumulator = {
    transfer_id: string;
    product_id: string;
    batch_id: string | null;
    quantity: number;
    from_location_id: string | null;
    to_location_id: string | null;
    notes: string | null;
    transferred_by: string | null;
    created_at: string;
  };

  const transfers = new Map<string, TransferAccumulator>();

  for (const movement of legsResult.data) {
    if (!movement.reference_id) {
      continue;
    }

    const existing = transfers.get(movement.reference_id) ?? {
      transfer_id: movement.reference_id,
      product_id: movement.item_id,
      batch_id: movement.batch_id,
      quantity: 0,
      from_location_id: null,
      to_location_id: null,
      notes: movement.notes,
      transferred_by: movement.created_by,
      created_at: movement.created_at,
    };

    if (movement.movement_type === "transfer_out") {
      existing.quantity = Math.abs(movement.quantity_change);
      existing.from_location_id = movement.location_id;
      existing.transferred_by = movement.created_by;
      existing.notes = movement.notes;
      existing.batch_id = movement.batch_id;
    } else {
      existing.to_location_id = movement.location_id;

      if (existing.quantity === 0) {
        existing.quantity = movement.quantity_change;
      }
    }

    if (movement.created_at > existing.created_at) {
      existing.created_at = movement.created_at;
    }

    transfers.set(movement.reference_id, existing);
  }

  const rows = referenceIds
    .map((referenceId) => transfers.get(referenceId))
    .filter((row): row is TransferAccumulator => Boolean(row));

  if (rows.length === 0) {
    return { data: [], error: null };
  }

  const productIds = Array.from(new Set(rows.map((row) => row.product_id)));
  const batchIds = Array.from(
    new Set(rows.map((row) => row.batch_id).filter((id): id is string => id !== null)),
  );
  const locationIds = Array.from(
    new Set(
      rows.flatMap((row) =>
        [row.from_location_id, row.to_location_id].filter(
          (value): value is string => typeof value === "string",
        ),
      ),
    ),
  );
  const userIds = Array.from(
    new Set(
      rows
        .map((row) => row.transferred_by)
        .filter((value): value is string => typeof value === "string"),
    ),
  );

  const [productsResult, batchesResult, locationsResult] = await Promise.all([
    fetchAllPagesChunked<{ id: string; sku_code: string; name: string }>(productIds, (chunk) =>
      supabase
        .from("products")
        .select("id,sku_code,name")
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
    fetchAllPagesChunked<{ id: string; name: string }>(locationIds, (chunk) =>
      supabase
        .from("storage_locations")
        .select("id,name")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
  ]);

  if (productsResult.error) {
    return {
      data: null,
      error: toSafeActionError(productsResult.error, "Could not load the transfer products."),
    };
  }

  if (batchesResult.error) {
    return {
      data: null,
      error: toSafeActionError(batchesResult.error, "Could not load the transfer batches."),
    };
  }

  if (locationsResult.error) {
    return {
      data: null,
      error: toSafeActionError(locationsResult.error, "Could not load the transfer locations."),
    };
  }

  // Editors only see their own `users` row under RLS, so a missing name simply
  // degrades to `null` instead of failing the whole list.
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

  const productById = new Map(productsResult.data.map((product) => [product.id, product] as const));
  const batchById = new Map(batchesResult.data.map((batch) => [batch.id, batch] as const));
  const locationNameById = new Map(
    locationsResult.data.map((location) => [location.id, location.name] as const),
  );

  const history: DistributorTransferHistoryItem[] = rows.map((row) => {
    const product = productById.get(row.product_id);
    const batch = row.batch_id ? batchById.get(row.batch_id) : null;

    return {
      transfer_id: row.transfer_id,
      product_id: row.product_id,
      sku_code: product?.sku_code ?? null,
      item_name: product?.name ?? null,
      batch_id: row.batch_id,
      batch_number: batch?.batch_number ?? null,
      expiry_date: batch?.expiry_date ?? null,
      quantity: row.quantity,
      from_location_id: row.from_location_id,
      from_location_name: row.from_location_id
        ? (locationNameById.get(row.from_location_id) ?? null)
        : null,
      to_location_id: row.to_location_id,
      to_location_name: row.to_location_id
        ? (locationNameById.get(row.to_location_id) ?? null)
        : null,
      notes: row.notes,
      transferred_by: row.transferred_by,
      transferred_by_name: row.transferred_by
        ? (userNameById.get(row.transferred_by) ?? null)
        : null,
      created_at: row.created_at,
    };
  });

  return { data: history, error: null };
}
