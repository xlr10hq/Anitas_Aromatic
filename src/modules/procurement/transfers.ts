"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { fetchAllPages } from "@/modules/shared/pagination";
import type { MovementType } from "@/types/database";

import { requireProcurementRole } from "./auth";
import {
  factoryPackagingBalancesFilterSchema,
  formatZodError,
  packagingBalancesAtLocationFilterSchema,
  packagingTransferHistoryFilterSchema,
  packagingTransferSchema,
  sanitizeSearch,
  type FactoryPackagingBalancesFilter,
  type PackagingTransferHistoryFilter,
  type PackagingTransferInput,
} from "./schemas";
import type {
  ActionResult,
  FactoryPackagingBalanceGroup,
  FactoryPackagingBalanceItem,
  PackagingBalanceAtLocationItem,
  PackagingTransferHistoryItem,
  PackagingTransferResult,
} from "./types";

const ALL_ROLES = ["admin", "editor", "viewer"] as const;

/**
 * Moves packaging stock from the main office to a manufacturer factory.
 *
 * The RPC writes both ledger legs atomically and shares one `transfer_id`
 * between them. Admin / editor only.
 */
export async function transferPackagingToFactory(
  input: PackagingTransferInput,
): Promise<ActionResult<PackagingTransferResult>> {
  const parsed = packagingTransferSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ["admin", "editor"]);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("transfer_packaging_to_factory", {
    p_packaging_material_id: parsed.data.packaging_material_id,
    p_from_location_id: parsed.data.from_location_id,
    p_to_location_id: parsed.data.to_location_id,
    p_quantity: parsed.data.quantity,
    p_notes: parsed.data.notes ?? null,
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not transfer the packaging stock."),
    };
  }

  const row = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!row) {
    return { data: null, error: "Could not transfer the packaging stock." };
  }

  return { data: row, error: null };
}

/**
 * Packaging stock held at every manufacturer factory, grouped by location.
 *
 * Suppliers are admin/editor-readable only, so a viewer gets the same grouping
 * with `supplier_id` / `supplier_name` set to `null`. A `supplier_id` filter is
 * therefore meaningless for viewers and returns an empty list.
 */
export async function listFactoryPackagingBalances(
  filter: FactoryPackagingBalancesFilter = {},
): Promise<ActionResult<FactoryPackagingBalanceGroup[]>> {
  const parsed = factoryPackagingBalancesFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ALL_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const canReadSuppliers = access.role === "admin" || access.role === "editor";
  const { supplier_id, category, search, only_in_stock, limit } = parsed.data;

  if (supplier_id && !canReadSuppliers) {
    return { data: [], error: null };
  }

  const { data: locations, error: locationsError } = await supabase
    .from("storage_locations")
    .select("id,name")
    .eq("location_type", "manufacturer")
    .order("name", { ascending: true });

  if (locationsError) {
    return {
      data: null,
      error: toSafeActionError(locationsError, "Could not load factory locations."),
    };
  }

  const supplierByLocation = new Map<string, { id: string; name: string }>();

  if (canReadSuppliers) {
    const { data: suppliers, error: suppliersError } = await supabase
      .from("suppliers")
      .select("id,name,linked_location_id")
      .not("linked_location_id", "is", null);

    if (suppliersError) {
      return {
        data: null,
        error: toSafeActionError(suppliersError, "Could not load factory suppliers."),
      };
    }

    for (const supplier of suppliers ?? []) {
      if (supplier.linked_location_id) {
        supplierByLocation.set(supplier.linked_location_id, {
          id: supplier.id,
          name: supplier.name,
        });
      }
    }
  }

  const scopedLocations = (locations ?? []).filter((location) => {
    if (!supplier_id) {
      return true;
    }

    return supplierByLocation.get(location.id)?.id === supplier_id;
  });

  if (scopedLocations.length === 0) {
    return { data: [], error: null };
  }

  const { data: materials, error: materialsError } = await supabase
    .from("packaging_materials")
    .select("id,packaging_code,name,category,unit_of_measure,reorder_point,is_active");

  if (materialsError) {
    return {
      data: null,
      error: toSafeActionError(materialsError, "Could not load packaging materials."),
    };
  }

  const term = search ? sanitizeSearch(search).toLowerCase() : "";
  const materialById = new Map(
    (materials ?? [])
      .filter((material) => (category ? material.category === category : true))
      .filter((material) => {
        if (!term) {
          return true;
        }

        return (
          material.name.toLowerCase().includes(term) ||
          material.packaging_code.toLowerCase().includes(term)
        );
      })
      .map((material) => [material.id, material] as const),
  );

  const balancesResult = await fetchAllPages<{
    item_id: string;
    location_id: string;
    on_hand: number;
    reserved: number;
  }>(() =>
    supabase
      .from("stock_balances")
      .select("item_id,location_id,on_hand,reserved")
      .eq("item_type", "packaging")
      .in(
        "location_id",
        scopedLocations.map((location) => location.id),
      )
      .order("id", { ascending: true }),
  );

  if (balancesResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        balancesResult.error,
        "Could not load factory packaging balances.",
      ),
    };
  }

  const balances = balancesResult.data;

  const groups = new Map<string, FactoryPackagingBalanceGroup>();

  for (const location of scopedLocations) {
    const supplier = supplierByLocation.get(location.id) ?? null;

    groups.set(location.id, {
      location_id: location.id,
      location_name: location.name,
      supplier_id: supplier?.id ?? null,
      supplier_name: supplier?.name ?? null,
      items: [],
    });
  }

  for (const balance of balances ?? []) {
    if (only_in_stock && balance.on_hand <= 0) {
      continue;
    }

    const material = materialById.get(balance.item_id);
    const group = groups.get(balance.location_id);

    if (!material || !group) {
      continue;
    }

    const item: FactoryPackagingBalanceItem = {
      packaging_material_id: material.id,
      packaging_code: material.packaging_code,
      name: material.name,
      category: material.category,
      unit_of_measure: material.unit_of_measure,
      reorder_point: material.reorder_point,
      on_hand: balance.on_hand,
      reserved: balance.reserved,
      available: balance.on_hand - balance.reserved,
    };

    group.items.push(item);
  }

  const maxItems = limit ?? 500;
  let emitted = 0;
  const result: FactoryPackagingBalanceGroup[] = [];

  for (const group of groups.values()) {
    if (group.items.length === 0) {
      continue;
    }

    group.items.sort((a, b) => a.name.localeCompare(b.name));
    const remaining = maxItems - emitted;

    if (remaining <= 0) {
      break;
    }

    group.items = group.items.slice(0, remaining);
    emitted += group.items.length;
    result.push(group);
  }

  return { data: result, error: null };
}

/**
 * Packaging stock held at one specific location.
 *
 * The transfer drawer uses this for an accurate Main Office source hint
 * (the factory-side action only reports manufacturer balances). Admin / editor
 * only. Every material is returned, including zero-balance rows, so the drawer
 * can show "0 available" instead of guessing.
 */
export async function listPackagingBalancesAtLocation(
  locationId: string,
): Promise<ActionResult<PackagingBalanceAtLocationItem[]>> {
  const parsed = packagingBalancesAtLocationFilterSchema.safeParse({ location_id: locationId });
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ["admin", "editor"]);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data: location, error: locationError } = await supabase
    .from("storage_locations")
    .select("id,name,is_active")
    .eq("id", parsed.data.location_id)
    .maybeSingle();

  if (locationError) {
    return {
      data: null,
      error: toSafeActionError(locationError, "Could not load the storage location."),
    };
  }

  if (!location) {
    return { data: null, error: "Storage location not found." };
  }

  const { data: materials, error: materialsError } = await supabase
    .from("packaging_materials")
    .select("id,packaging_code,name,category,unit_of_measure,is_active")
    .order("name", { ascending: true });

  if (materialsError) {
    return {
      data: null,
      error: toSafeActionError(materialsError, "Could not load the packaging materials."),
    };
  }

  const balancesResult = await fetchAllPages<{
    item_id: string;
    on_hand: number;
    reserved: number;
  }>(() =>
    supabase
      .from("stock_balances")
      .select("item_id,on_hand,reserved")
      .eq("item_type", "packaging")
      .eq("location_id", location.id)
      .order("id", { ascending: true }),
  );

  if (balancesResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        balancesResult.error,
        "Could not load the packaging balances for this location.",
      ),
    };
  }

  const totals = new Map<string, { on_hand: number; reserved: number }>();

  for (const row of balancesResult.data) {
    const current = totals.get(row.item_id) ?? { on_hand: 0, reserved: 0 };

    current.on_hand += row.on_hand;
    current.reserved += row.reserved;

    totals.set(row.item_id, current);
  }

  const items: PackagingBalanceAtLocationItem[] = [];

  for (const material of materials ?? []) {
    const balance = totals.get(material.id);

    if (!material.is_active && !balance) {
      continue;
    }

    items.push({
      packaging_material_id: material.id,
      packaging_code: material.packaging_code,
      name: material.name,
      category: material.category,
      unit_of_measure: material.unit_of_measure,
      on_hand: balance?.on_hand ?? 0,
      reserved: balance?.reserved ?? 0,
      available: (balance?.on_hand ?? 0) - (balance?.reserved ?? 0),
    });
  }

  return { data: items, error: null };
}

/**
 * Pairs `transfer_out` / `transfer_in` ledger rows by their shared
 * `reference_id`. Admin / editor only.
 */
export async function listPackagingTransferHistory(
  filter: PackagingTransferHistoryFilter = {},
): Promise<ActionResult<PackagingTransferHistoryItem[]>> {
  const parsed = packagingTransferHistoryFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ["admin", "editor"]);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const limit = parsed.data.limit ?? 50;
  const { location_id, packaging_material_id } = parsed.data;

  // 1. Pick the matching transfer references FIRST, so the display limit can
  // never split a pair at the boundary.
  let referenceQuery = supabase
    .from("stock_movements")
    .select("reference_id")
    .eq("item_type", "packaging")
    .not("reference_id", "is", null);

  if (location_id) {
    // A given location participates in at most one leg of a transfer.
    referenceQuery = referenceQuery
      .eq("location_id", location_id)
      .in("movement_type", ["transfer_out", "transfer_in"]);
  } else {
    // Count each transfer once via its outbound leg.
    referenceQuery = referenceQuery.eq("movement_type", "transfer_out");
  }

  if (packaging_material_id) {
    referenceQuery = referenceQuery.eq("item_id", packaging_material_id);
  }

  const { data: referenceRows, error: referenceError } = await referenceQuery
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (referenceError) {
    return {
      data: null,
      error: toSafeActionError(referenceError, "Could not load the packaging transfer history."),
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

  // 2. Fetch BOTH legs for exactly those references (paged past the 1,000 cap).
  interface TransferMovementRow {
    id: string;
    item_id: string;
    location_id: string;
    movement_type: MovementType;
    quantity_change: number;
    reference_id: string | null;
    notes: string | null;
    created_by: string | null;
    created_at: string;
  }

  const legsResult = await fetchAllPages<TransferMovementRow>(() =>
    supabase
      .from("stock_movements")
      .select(
        "id,item_id,location_id,movement_type,quantity_change,reference_id,notes,created_by,created_at",
      )
      .in("reference_id", referenceIds)
      .in("movement_type", ["transfer_out", "transfer_in"])
      .order("created_at", { ascending: true })
      .order("id", { ascending: true }),
  );

  if (legsResult.error) {
    return {
      data: null,
      error: toSafeActionError(legsResult.error, "Could not load the packaging transfer history."),
    };
  }

  type TransferAccumulator = {
    transfer_id: string;
    packaging_material_id: string;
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
      packaging_material_id: movement.item_id,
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

  // Preserve the newest-first order chosen when the references were selected.
  const rows = referenceIds
    .map((referenceId) => transfers.get(referenceId))
    .filter((row): row is TransferAccumulator => Boolean(row));

  if (rows.length === 0) {
    return { data: [], error: null };
  }

  const materialIds = Array.from(new Set(rows.map((row) => row.packaging_material_id)));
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

  const { data: materials, error: materialsError } = await supabase
    .from("packaging_materials")
    .select("id,packaging_code,name")
    .in("id", materialIds);

  if (materialsError) {
    return {
      data: null,
      error: toSafeActionError(
        materialsError,
        "Could not load the packaging materials for this transfer history.",
      ),
    };
  }

  const { data: locations, error: locationsError } = await supabase
    .from("storage_locations")
    .select("id,name")
    .in("id", locationIds);

  if (locationsError) {
    return {
      data: null,
      error: toSafeActionError(
        locationsError,
        "Could not load the locations for this transfer history.",
      ),
    };
  }

  // Editors only see their own `users` row under RLS, so a missing name simply
  // degrades to `null` instead of failing the whole list.
  const userNameById = new Map<string, string>();

  if (userIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id,full_name")
      .in("id", userIds);

    for (const user of users ?? []) {
      if (user.full_name) {
        userNameById.set(user.id, user.full_name);
      }
    }
  }

  const materialById = new Map(
    (materials ?? []).map((material) => [material.id, material] as const),
  );
  const locationNameById = new Map(
    (locations ?? []).map((location) => [location.id, location.name] as const),
  );

  const history: PackagingTransferHistoryItem[] = rows.map((row) => {
    const material = materialById.get(row.packaging_material_id);

    return {
      transfer_id: row.transfer_id,
      packaging_material_id: row.packaging_material_id,
      packaging_code: material?.packaging_code ?? null,
      item_name: material?.name ?? null,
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
