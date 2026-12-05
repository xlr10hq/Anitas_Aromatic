"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { chunkArray, fetchAllPages, type PageableQuery } from "@/modules/shared/pagination";
import type {
  ItemType,
  KitAssemblyRow,
  KitPackingMode,
  ProductType,
} from "@/types/database";

import { requireInventoryRole, type InventoryClient } from "./auth";
import {
  assemblePrepackedKitsSchema,
  buildPostgrestIlikeOr,
  formatZodError,
  kitAssemblyFilterSchema,
  kitAssemblyPreviewInputSchema,
  type AssemblePrepackedKitsInput,
  type KitAssemblyFilter,
} from "./schemas";
import { fetchUpTo, mergeRowsById } from "./search";
import type {
  ActionResult,
  AssemblePrepackedKitsResult,
  KitAssemblyConsumptionItem,
  KitAssemblyListItem,
  KitAssemblyPreview,
  KitBatchAllocationPreview,
  KitComponentPreview,
  KitPackagingPreview,
} from "./types";

const STAFF_ROLES = ["admin", "editor"] as const;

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

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function compareStrings(a: string, b: string): number {
  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

/** Earliest of two ISO dates; `null` means "not set yet". */
function pickEarliest(current: string | null, candidate: string): string {
  if (!current || candidate < current) {
    return candidate;
  }

  return current;
}

interface KitConsumptionRow {
  id: string;
  kit_assembly_id: string;
  item_type: ItemType;
  item_id: string;
  batch_id: string | null;
  quantity_consumed: number;
  stock_movement_id: string;
  created_at: string;
}

/**
 * Hydrates the component/packaging consumption lines for a set of assemblies.
 */
async function loadConsumptions(
  supabase: InventoryClient,
  assemblyIds: string[],
): Promise<{
  data: Map<string, KitAssemblyConsumptionItem[]>;
  error: unknown;
}> {
  const byAssembly = new Map<string, KitAssemblyConsumptionItem[]>();

  if (assemblyIds.length === 0) {
    return { data: byAssembly, error: null };
  }

  const consumptionsResult = await fetchAllPagesChunked<KitConsumptionRow>(assemblyIds, (chunk) =>
    supabase
      .from("kit_assembly_consumptions")
      .select(
        "id,kit_assembly_id,item_type,item_id,batch_id,quantity_consumed,stock_movement_id,created_at",
      )
      .in("kit_assembly_id", chunk)
      .order("id", { ascending: true }),
  );

  if (consumptionsResult.error) {
    return { data: byAssembly, error: consumptionsResult.error };
  }

  const consumptions = consumptionsResult.data;
  const productIds = Array.from(
    new Set(consumptions.filter((row) => row.item_type === "product").map((row) => row.item_id)),
  );
  const packagingIds = Array.from(
    new Set(consumptions.filter((row) => row.item_type === "packaging").map((row) => row.item_id)),
  );
  const batchIds = Array.from(
    new Set(
      consumptions.map((row) => row.batch_id).filter((id): id is string => id !== null),
    ),
  );

  const [productsResult, packagingResult, batchesResult] = await Promise.all([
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

  if (productsResult.error) {
    return { data: byAssembly, error: productsResult.error };
  }

  if (packagingResult.error) {
    return { data: byAssembly, error: packagingResult.error };
  }

  if (batchesResult.error) {
    return { data: byAssembly, error: batchesResult.error };
  }

  const productById = new Map(productsResult.data.map((product) => [product.id, product] as const));
  const packagingById = new Map(
    packagingResult.data.map((material) => [material.id, material] as const),
  );
  const batchById = new Map(batchesResult.data.map((batch) => [batch.id, batch] as const));

  for (const row of consumptions) {
    const product = row.item_type === "product" ? productById.get(row.item_id) : null;
    const material = row.item_type === "packaging" ? packagingById.get(row.item_id) : null;
    const batch = row.batch_id ? batchById.get(row.batch_id) : null;

    const item: KitAssemblyConsumptionItem = {
      id: row.id,
      item_type: row.item_type,
      item_id: row.item_id,
      item_code: product?.sku_code ?? material?.packaging_code ?? null,
      item_name: product?.name ?? material?.name ?? null,
      unit_of_measure: product ? "pcs" : (material?.unit_of_measure ?? null),
      batch_id: row.batch_id,
      batch_number: batch?.batch_number ?? null,
      expiry_date: batch?.expiry_date ?? null,
      quantity_consumed: row.quantity_consumed,
      stock_movement_id: row.stock_movement_id,
    };

    const list = byAssembly.get(row.kit_assembly_id) ?? [];
    list.push(item);
    byAssembly.set(row.kit_assembly_id, list);
  }

  return { data: byAssembly, error: null };
}

/**
 * Read-only assembly preview: required components (with FEFO-suggested Main
 * Office batches), required kit outer packaging and whether the kit can be
 * assembled without a shortage. Admin / editor only.
 */
export async function getKitAssemblyPreview(
  kitProductId: string,
  quantity: number,
): Promise<ActionResult<KitAssemblyPreview>> {
  const parsed = kitAssemblyPreviewInputSchema.safeParse({
    kit_product_id: kitProductId,
    quantity,
  });

  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data: kit, error: kitError } = await supabase
    .from("products")
    .select("id,sku_code,name,product_type,kit_packing_mode,default_mrp,is_active")
    .eq("id", parsed.data.kit_product_id)
    .maybeSingle();

  if (kitError) {
    return { data: null, error: toSafeActionError(kitError, "Could not load the kit product.") };
  }

  if (!kit) {
    return { data: null, error: "Product not found." };
  }

  if (kit.is_active !== true) {
    return { data: null, error: `Product ${kit.id} is inactive` };
  }

  if (kit.product_type !== "combo_kit" || kit.kit_packing_mode !== "pre_packed") {
    return {
      data: null,
      error: "Only pre-packed combo kits can be assembled.",
    };
  }

  const { data: mainOffice, error: locationError } = await supabase
    .from("storage_locations")
    .select("id,name")
    .eq("location_type", "main_office")
    .eq("is_active", true)
    .order("name", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (locationError) {
    return {
      data: null,
      error: toSafeActionError(locationError, "Could not load the main office location."),
    };
  }

  if (!mainOffice) {
    return { data: null, error: "No active main office location was found." };
  }

  const { data: componentLinks, error: componentError } = await supabase
    .from("kit_components")
    .select("component_product_id,qty_per_kit")
    .eq("kit_product_id", kit.id)
    .order("component_product_id", { ascending: true });

  if (componentError) {
    return {
      data: null,
      error: toSafeActionError(componentError, "Could not load the kit components."),
    };
  }

  if ((componentLinks ?? []).length === 0) {
    return { data: null, error: "This kit has no components to assemble." };
  }

  const componentIds = (componentLinks ?? []).map((link) => link.component_product_id);

  const productsResult = await fetchAllPagesChunked<{
    id: string;
    sku_code: string;
    name: string;
    is_active: boolean;
  }>(componentIds, (chunk) =>
    supabase
      .from("products")
      .select("id,sku_code,name,is_active")
      .in("id", chunk)
      .order("id", { ascending: true }),
  );

  if (productsResult.error) {
    return {
      data: null,
      error: toSafeActionError(productsResult.error, "Could not load the kit component products."),
    };
  }

  const componentProducts = productsResult.data;
  const componentById = new Map(
    componentProducts.map((product) => [product.id, product] as const),
  );

  const balancesResult = await fetchAllPagesChunked<{
    item_id: string;
    batch_id: string | null;
    on_hand: number;
    reserved: number;
  }>(componentIds, (chunk) =>
    supabase
      .from("stock_balances")
      .select("item_id,batch_id,on_hand,reserved")
      .eq("item_type", "product")
      .eq("location_id", mainOffice.id)
      .in("item_id", chunk)
      .order("id", { ascending: true }),
  );

  if (balancesResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        balancesResult.error,
        "Could not load the component balances at the main office.",
      ),
    };
  }

  const balances = balancesResult.data.filter((row) => row.batch_id !== null);
  const batchIds = Array.from(
    new Set(balances.map((row) => row.batch_id).filter((id): id is string => id !== null)),
  );

  let batches: Array<{
    id: string;
    batch_number: string;
    mfg_date: string | null;
    expiry_date: string;
  }> = [];

  if (batchIds.length > 0) {
    const batchesResult = await fetchAllPagesChunked<{
      id: string;
      batch_number: string;
      mfg_date: string | null;
      expiry_date: string;
    }>(batchIds, (chunk) =>
      supabase
        .from("batches")
        .select("id,batch_number,mfg_date,expiry_date")
        .in("id", chunk)
        .order("id", { ascending: true }),
    );

    if (batchesResult.error) {
      return {
        data: null,
        error: toSafeActionError(batchesResult.error, "Could not load the component batches."),
      };
    }

    batches = batchesResult.data;
  }

  const batchById = new Map(batches.map((batch) => [batch.id, batch] as const));
  const today = todayIso();

  // Available quantity per (component, batch) at the Main Office.
  const availability = new Map<string, { available: number; batchId: string }>();

  for (const balance of balances) {
    if (!balance.batch_id) {
      continue;
    }

    const key = `${balance.item_id}:${balance.batch_id}`;
    const current = availability.get(key) ?? { available: 0, batchId: balance.batch_id };
    current.available += balance.on_hand - balance.reserved;
    availability.set(key, current);
  }

  let projectedEarliestExpiry: string | null = null;
  const components: KitComponentPreview[] = [];

  for (const link of componentLinks ?? []) {
    const product = componentById.get(link.component_product_id);
    const requiredQty = link.qty_per_kit * parsed.data.quantity;

    const candidateBatches: KitBatchAllocationPreview[] = [];
    const prefix = `${link.component_product_id}:`;

    for (const [key, entry] of availability.entries()) {
      if (!key.startsWith(prefix)) {
        continue;
      }

      const batch = batchById.get(entry.batchId);

      if (!batch || batch.expiry_date < today) {
        continue;
      }

      const available = entry.available;

      if (available <= 0) {
        continue;
      }

      candidateBatches.push({
        batch_id: batch.id,
        batch_number: batch.batch_number,
        mfg_date: batch.mfg_date,
        expiry_date: batch.expiry_date,
        available,
        suggested_qty: 0,
      });
    }

    candidateBatches.sort(
      (a, b) =>
        compareStrings(a.expiry_date, b.expiry_date) ||
        compareStrings(a.batch_number, b.batch_number),
    );

    let remaining = requiredQty;

    for (const candidate of candidateBatches) {
      if (remaining <= 0) {
        break;
      }

      const suggested = Math.min(candidate.available, remaining);
      candidate.suggested_qty = suggested;
      remaining -= suggested;

      if (suggested > 0) {
        projectedEarliestExpiry = pickEarliest(projectedEarliestExpiry, candidate.expiry_date);
      }
    }

    const availableQty = candidateBatches.reduce((total, batch) => total + batch.available, 0);

    components.push({
      component_product_id: link.component_product_id,
      sku_code: product?.sku_code ?? "",
      name: product?.name ?? "",
      is_active: product?.is_active === true,
      qty_per_kit: link.qty_per_kit,
      required_qty: requiredQty,
      available_qty: availableQty,
      batches: candidateBatches,
      can_allocate: availableQty >= requiredQty,
    });
  }

  // Kit outer / gift packaging.
  const { data: packagingLinks, error: packagingLinkError } = await supabase
    .from("product_packaging_links")
    .select("packaging_material_id,qty_per_unit")
    .eq("product_id", kit.id)
    .order("packaging_material_id", { ascending: true });

  if (packagingLinkError) {
    return {
      data: null,
      error: toSafeActionError(
        packagingLinkError,
        "Could not load the kit packaging requirements.",
      ),
    };
  }

  const materialIds = (packagingLinks ?? []).map((link) => link.packaging_material_id);
  const packaging: KitPackagingPreview[] = [];

  if (materialIds.length > 0) {
    const [materialsResult, packagingBalancesResult] = await Promise.all([
      fetchAllPagesChunked<{
        id: string;
        packaging_code: string;
        name: string;
        unit_of_measure: string;
        is_active: boolean;
      }>(materialIds, (chunk) =>
        supabase
          .from("packaging_materials")
          .select("id,packaging_code,name,unit_of_measure,is_active")
          .in("id", chunk)
          .order("id", { ascending: true }),
      ),
      fetchAllPagesChunked<{ item_id: string; on_hand: number; reserved: number }>(
        materialIds,
        (chunk) =>
          supabase
            .from("stock_balances")
            .select("item_id,on_hand,reserved")
            .eq("item_type", "packaging")
            .eq("location_id", mainOffice.id)
            .in("item_id", chunk)
            .order("id", { ascending: true }),
      ),
    ]);

    if (materialsResult.error) {
      return {
        data: null,
        error: toSafeActionError(materialsResult.error, "Could not load the kit packaging materials."),
      };
    }

    if (packagingBalancesResult.error) {
      return {
        data: null,
        error: toSafeActionError(
          packagingBalancesResult.error,
          "Could not load the kit packaging balances.",
        ),
      };
    }

    const materialById = new Map(
      (materialsResult.data ?? []).map((material) => [material.id, material] as const),
    );
    const availableByMaterial = new Map<string, number>();

    for (const balance of packagingBalancesResult.data) {
      availableByMaterial.set(
        balance.item_id,
        (availableByMaterial.get(balance.item_id) ?? 0) + (balance.on_hand - balance.reserved),
      );
    }

    for (const link of packagingLinks ?? []) {
      const material = materialById.get(link.packaging_material_id);
      const requiredQty = link.qty_per_unit * parsed.data.quantity;
      const availableQty = availableByMaterial.get(link.packaging_material_id) ?? 0;

      packaging.push({
        packaging_material_id: link.packaging_material_id,
        packaging_code: material?.packaging_code ?? "",
        name: material?.name ?? "",
        unit_of_measure: material?.unit_of_measure ?? "pcs",
        is_active: material?.is_active === true,
        qty_per_unit: link.qty_per_unit,
        required_qty: requiredQty,
        available_qty: availableQty,
        sufficient: availableQty >= requiredQty,
      });
    }
  }

  const canAssemble =
    kit.is_active === true &&
    components.length > 0 &&
    components.every((component) => component.is_active && component.can_allocate) &&
    packaging.every((line) => line.is_active && line.sufficient);

  return {
    data: {
      kit_product_id: kit.id,
      sku_code: kit.sku_code,
      kit_name: kit.name,
      product_type: kit.product_type as ProductType,
      kit_packing_mode: kit.kit_packing_mode as KitPackingMode | null,
      quantity: parsed.data.quantity,
      location_id: mainOffice.id,
      location_name: mainOffice.name,
      components,
      packaging,
      projected_earliest_expiry: projectedEarliestExpiry,
      can_assemble: canAssemble,
    },
    error: null,
  };
}

/**
 * Loads one assembly with its consumption lines. Used by the assemble action
 * (after the RPC committed) and by the history drawer.
 */
async function loadKitAssembly(
  supabase: InventoryClient,
  assemblyId: string,
): Promise<ActionResult<KitAssemblyListItem>> {
  const { data: assembly, error: assemblyError } = await supabase
    .from("kit_assemblies")
    .select(
      "id,assembly_number,kit_product_id,kit_batch_id,location_id,quantity_assembled,kit_in_movement_id,notes,assembled_by,created_at",
    )
    .eq("id", assemblyId)
    .maybeSingle();

  if (assemblyError) {
    return {
      data: null,
      error: toSafeActionError(assemblyError, "Could not load the kit assembly."),
    };
  }

  if (!assembly) {
    return { data: null, error: "Kit assembly not found." };
  }

  const consumptionsResult = await loadConsumptions(supabase, [assembly.id]);

  if (consumptionsResult.error) {
    return {
      data: null,
      error: toSafeActionError(consumptionsResult.error, "Could not load the kit consumption lines."),
    };
  }

  const [kitResult, batchResult, locationResult, userResult] = await Promise.all([
    supabase
      .from("products")
      .select("id,sku_code,name")
      .eq("id", assembly.kit_product_id)
      .maybeSingle(),
    supabase
      .from("batches")
      .select("id,batch_number,mfg_date,expiry_date")
      .eq("id", assembly.kit_batch_id)
      .maybeSingle(),
    supabase
      .from("storage_locations")
      .select("id,name")
      .eq("id", assembly.location_id)
      .maybeSingle(),
    supabase.from("users").select("id,full_name").eq("id", assembly.assembled_by).maybeSingle(),
  ]);

  if (kitResult.error || batchResult.error || locationResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        kitResult.error ?? batchResult.error ?? locationResult.error,
        "Could not load the kit assembly references.",
      ),
    };
  }

  return {
    data: {
      id: assembly.id,
      assembly_number: assembly.assembly_number,
      kit_product_id: assembly.kit_product_id,
      sku_code: kitResult.data?.sku_code ?? null,
      kit_name: kitResult.data?.name ?? null,
      kit_batch_id: assembly.kit_batch_id,
      batch_number: batchResult.data?.batch_number ?? null,
      mfg_date: batchResult.data?.mfg_date ?? null,
      expiry_date: batchResult.data?.expiry_date ?? null,
      location_id: assembly.location_id,
      location_name: locationResult.data?.name ?? null,
      quantity_assembled: assembly.quantity_assembled,
      notes: assembly.notes,
      assembled_by: assembly.assembled_by,
      assembled_by_name: userResult.data?.full_name ?? null,
      created_at: assembly.created_at,
      consumptions: consumptionsResult.data.get(assembly.id) ?? [],
    },
    error: null,
  };
}

/**
 * Assembles a pre-packed kit through `assemble_prepacked_kits()`.
 *
 * The assembly is committed as soon as the RPC returns, so the action always
 * returns `error: null` on success: a failed follow-up detail read only
 * populates `detail_error` and callers must never retry (that would assemble
 * a second kit).
 */
export async function assemblePrepackedKits(
  input: AssemblePrepackedKitsInput,
): Promise<ActionResult<AssemblePrepackedKitsResult>> {
  const parsed = assemblePrepackedKitsSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase.rpc("assemble_prepacked_kits", {
    p_kit_product_id: parsed.data.kit_product_id,
    p_location_id: parsed.data.location_id,
    p_quantity: parsed.data.quantity,
    p_kit_batch_number: parsed.data.kit_batch_number,
    p_mfg_date: parsed.data.mfg_date,
    p_batch_mrp: parsed.data.batch_mrp == null ? null : String(parsed.data.batch_mrp),
    p_component_batches: parsed.data.component_batches,
    p_notes: parsed.data.notes ?? null,
  });

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not assemble the kit."),
    };
  }

  const created = Array.isArray(data) ? (data[0] ?? null) : null;

  if (!created) {
    return { data: null, error: "Could not assemble the kit." };
  }

  const detailResult = await loadKitAssembly(supabase, created.kit_assembly_id);

  return {
    data: {
      kit_assembly_id: created.kit_assembly_id,
      assembly_number: created.assembly_number,
      kit_batch_id: created.kit_batch_id,
      expiry_date: created.expiry_date,
      kit_in_movement_id: created.kit_in_movement_id,
      detail: detailResult.data,
      detail_error: detailResult.error,
    },
    error: null,
  };
}

/**
 * Paginated kit assembly history with consumed component batches and packaging.
 * Admin / editor only.
 */
export async function listKitAssemblies(
  filter: KitAssemblyFilter = {},
): Promise<ActionResult<KitAssemblyListItem[]>> {
  const parsed = kitAssemblyFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { kit_product_id, location_id, search, limit, offset } = parsed.data;
  const term = search ? search.trim() : "";
  const pageSize = limit ?? 50;
  const start = offset ?? 0;

  // Every non-search filter is preserved on each branch so the merged,
  // de-duplicated page keeps the caller's scope.
  const buildBaseQuery = () => {
    let query = supabase
      .from("kit_assemblies")
      .select(
        "id,assembly_number,kit_product_id,kit_batch_id,location_id,quantity_assembled,kit_in_movement_id,notes,assembled_by,created_at",
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (kit_product_id) {
      query = query.eq("kit_product_id", kit_product_id);
    }

    if (location_id) {
      query = query.eq("location_id", location_id);
    }

    return query;
  };

  let rows: KitAssemblyRow[];

  if (!term) {
    const { data: assemblies, error: assembliesError } = await buildBaseQuery().range(
      start,
      start + pageSize - 1,
    );

    if (assembliesError) {
      return {
        data: null,
        error: toSafeActionError(assembliesError, "Could not load the kit assembly history."),
      };
    }

    rows = (assemblies ?? []) as KitAssemblyRow[];
  } else {
    // Resolve 100% of the matching kit ids (no 50-row truncation) before
    // building bounded branches, so a deep page never silently misses matches.
    const kitsResult = await fetchAllPages<{ id: string }>(() =>
      supabase
        .from("products")
        .select("id")
        .or(buildPostgrestIlikeOr(["name", "sku_code"], term))
        .order("id", { ascending: true }),
    );

    if (kitsResult.error) {
      return {
        data: null,
        error: toSafeActionError(kitsResult.error, "Could not search kits."),
      };
    }

    const matchingKitIds = kitsResult.data.map((kit) => kit.id);
    const wanted = start + pageSize;

    const branches = [
      fetchUpTo<KitAssemblyRow>(
        () =>
          buildBaseQuery().or(buildPostgrestIlikeOr(["assembly_number", "notes"], term)),
        wanted,
      ),
    ];

    for (const chunk of chunkArray(matchingKitIds)) {
      branches.push(
        fetchUpTo<KitAssemblyRow>(
          () => buildBaseQuery().in("kit_product_id", chunk),
          wanted,
        ),
      );
    }

    const branchResults = await Promise.all(branches);

    for (const branch of branchResults) {
      if (branch.error) {
        return {
          data: null,
          error: toSafeActionError(
            branch.error,
            "Could not load the kit assembly history.",
          ),
        };
      }
    }

    rows = mergeRowsById(branchResults.flatMap((branch) => branch.data)).slice(
      start,
      start + pageSize,
    );
  }

  if (rows.length === 0) {
    return { data: [], error: null };
  }

  const assemblyIds = rows.map((row) => row.id);
  const kitIds = Array.from(new Set(rows.map((row) => row.kit_product_id)));
  const batchIds = Array.from(new Set(rows.map((row) => row.kit_batch_id)));
  const locationIds = Array.from(new Set(rows.map((row) => row.location_id)));
  const userIds = Array.from(new Set(rows.map((row) => row.assembled_by)));

  const [consumptionsResult, kitsResult, batchesResult, locationsResult] = await Promise.all([
    loadConsumptions(supabase, assemblyIds),
    fetchAllPagesChunked<{ id: string; sku_code: string; name: string }>(kitIds, (chunk) =>
      supabase
        .from("products")
        .select("id,sku_code,name")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<{
      id: string;
      batch_number: string;
      mfg_date: string | null;
      expiry_date: string;
    }>(batchIds, (chunk) =>
      supabase
        .from("batches")
        .select("id,batch_number,mfg_date,expiry_date")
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

  if (consumptionsResult.error) {
    return {
      data: null,
      error: toSafeActionError(consumptionsResult.error, "Could not load the kit consumption lines."),
    };
  }

  if (kitsResult.error) {
    return {
      data: null,
      error: toSafeActionError(kitsResult.error, "Could not load the assembled kits."),
    };
  }

  if (batchesResult.error) {
    return {
      data: null,
      error: toSafeActionError(batchesResult.error, "Could not load the kit batches."),
    };
  }

  if (locationsResult.error) {
    return {
      data: null,
      error: toSafeActionError(locationsResult.error, "Could not load the kit assembly locations."),
    };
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

  const kitById = new Map(kitsResult.data.map((kit) => [kit.id, kit] as const));
  const batchById = new Map(batchesResult.data.map((batch) => [batch.id, batch] as const));
  const locationNameById = new Map(
    locationsResult.data.map((location) => [location.id, location.name] as const),
  );

  const items: KitAssemblyListItem[] = rows.map((assembly) => {
    const kit = kitById.get(assembly.kit_product_id);
    const batch = batchById.get(assembly.kit_batch_id);

    return {
      id: assembly.id,
      assembly_number: assembly.assembly_number,
      kit_product_id: assembly.kit_product_id,
      sku_code: kit?.sku_code ?? null,
      kit_name: kit?.name ?? null,
      kit_batch_id: assembly.kit_batch_id,
      batch_number: batch?.batch_number ?? null,
      mfg_date: batch?.mfg_date ?? null,
      expiry_date: batch?.expiry_date ?? null,
      location_id: assembly.location_id,
      location_name: locationNameById.get(assembly.location_id) ?? null,
      quantity_assembled: assembly.quantity_assembled,
      notes: assembly.notes,
      assembled_by: assembly.assembled_by,
      assembled_by_name: userNameById.get(assembly.assembled_by) ?? null,
      created_at: assembly.created_at,
      consumptions: consumptionsResult.data.get(assembly.id) ?? [],
    };
  });

  return { data: items, error: null };
}
