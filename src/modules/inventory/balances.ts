"use server";

import type { PostgrestError } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import {
  chunkArray,
  fetchAllPages,
  type FetchAllPagesResult,
  type PageableQuery,
} from "@/modules/shared/pagination";
import {
  type BatchRow,
  type ItemType,
  type LocationType,
  type MovementType,
  type PackagingCategory,
  type ProductType,
  type StockMovementRow,
} from "@/types/database";

import { INVENTORY_READ_ROLES, requireInventoryRole, type InventoryClient } from "./auth";
import {
  buildPostgrestIlikeOr,
  distributorInventoryFilterSchema,
  finishedGoodsInventoryFilterSchema,
  formatZodError,
  packagingInventoryFilterSchema,
  stockMovementFilterSchema,
  type DistributorInventoryFilter,
  type FinishedGoodsInventoryFilter,
  type PackagingInventoryFilter,
  type StockMovementFilter,
} from "./schemas";
import { fetchUpTo, mergeRowsById } from "./search";
import type {
  ActionResult,
  DistributorInventoryItem,
  ExpiryStatus,
  FinishedGoodsInventoryItem,
  PackagingInventoryItem,
  StockMovementListItem,
} from "./types";

const STAFF_ROLES = ["admin", "editor"] as const;

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------
type NameRow = { id: string; name: string };

type LocationRow = {
  id: string;
  name: string;
  location_type: LocationType;
};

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

function mapNames(rows: NameRow[] | null | undefined): Map<string, string> {
  return new Map((rows ?? []).map((row) => [row.id, row.name] as const));
}

async function loadLocationNames(
  supabase: InventoryClient,
  ids: string[],
): Promise<{ data: Map<string, string>; error: PostgrestError | null }> {
  if (ids.length === 0) {
    return { data: new Map(), error: null };
  }

  const result = await fetchAllPagesChunked<NameRow>(ids, (chunk) =>
    supabase
      .from("storage_locations")
      .select("id,name")
      .in("id", chunk)
      .order("id", { ascending: true }),
  );

  return { data: mapNames(result.data), error: result.error };
}

async function loadUserNames(
  supabase: InventoryClient,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) {
    return new Map();
  }

  const result = await fetchAllPagesChunked<{ id: string; full_name: string | null }>(ids, (chunk) =>
    supabase.from("users").select("id,full_name").in("id", chunk).order("id", { ascending: true }),
  );
  const names = new Map<string, string>();

  for (const user of result.data) {
    if (user.full_name) {
      names.set(user.id, user.full_name);
    }
  }

  return names;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days between today (UTC) and an `YYYY-MM-DD` expiry date. */
function daysToExpiry(expiryDate: string): number {
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const [year, month, day] = expiryDate.split("-").map(Number);
  const targetUtc = Date.UTC(year, month - 1, day);

  return Math.round((targetUtc - todayUtc) / DAY_MS);
}

function expiryStatusFor(days: number): ExpiryStatus {
  if (days < 0) {
    return "expired";
  }

  if (days <= 60) {
    return "expiring_soon";
  }

  return "healthy";
}

function matchesExpiryWindow(days: number, window: "all" | "expiring_60d" | "expired"): boolean {
  if (window === "expired") {
    return days < 0;
  }

  if (window === "expiring_60d") {
    return days >= 0 && days <= 60;
  }

  return true;
}

function isLowStock(available: number, reorderPoint: number): boolean {
  return reorderPoint > 0 && available <= reorderPoint;
}

function compareStrings(a: string, b: string): number {
  if (a === b) {
    return 0;
  }

  return a < b ? -1 : 1;
}

/**
 * Loads the locations a `/inventory` tab covers. The scope is always enforced;
 * `location_id` only narrows it further, so a stale / forged id can never pull
 * a manufacturer factory into the finished-goods view (or vice versa).
 */
async function loadScopedLocations(
  supabase: InventoryClient,
  scope: readonly LocationType[],
  locationId?: string,
): Promise<{ data: LocationRow[]; error: PostgrestError | null }> {
  let query = supabase
    .from("storage_locations")
    .select("id,name,location_type")
    .in("location_type", scope);

  if (locationId) {
    query = query.eq("id", locationId);
  }

  const { data, error } = await query.order("name", { ascending: true }).order("id", {
    ascending: true,
  });

  return { data: (data ?? []) as LocationRow[], error };
}

// ---------------------------------------------------------------------------
// Finished goods (Main Office + distributor consignments)
// ---------------------------------------------------------------------------
export async function listFinishedGoodsInventory(
  filter: FinishedGoodsInventoryFilter = {},
): Promise<ActionResult<FinishedGoodsInventoryItem[]>> {
  const parsed = finishedGoodsInventoryFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, INVENTORY_READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const {
    location_id,
    location_type,
    product_type,
    expiry_window,
    product_id,
    batch_id,
    only_in_stock,
    positive_only,
    low_stock_only,
    search,
    limit,
    offset,
  } = parsed.data;

  const locationScope =
    location_type === "main_office"
      ? (["main_office"] as const)
      : location_type === "distributor"
        ? (["distributor"] as const)
        : (["main_office", "distributor"] as const);

  const locationsResult = await loadScopedLocations(supabase, locationScope, location_id);

  if (locationsResult.error) {
    return {
      data: null,
      error: toSafeActionError(locationsResult.error, "Could not load inventory locations."),
    };
  }

  const locations = locationsResult.data;

  if (locations.length === 0) {
    return { data: [], error: null };
  }

  const locationIds = locations.map((location) => location.id);
  const locationById = new Map(locations.map((location) => [location.id, location] as const));

  const balancesResult = await fetchAllPagesChunked<{
    id: string;
    item_id: string;
    batch_id: string | null;
    location_id: string;
    on_hand: number;
    reserved: number;
  }>(locationIds, (chunk) => {
    // Item / batch narrowing happens in SQL, before any paging window is
    // applied, so a FEFO drawer asking for one product or batch can never be
    // pushed past a row cap by unrelated inventory rows.
    let query = supabase
      .from("stock_balances")
      .select("id,item_id,batch_id,location_id,on_hand,reserved")
      .eq("item_type", "product")
      .in("location_id", chunk);

    if (product_id) {
      query = query.eq("item_id", product_id);
    }

    if (batch_id) {
      query = query.eq("batch_id", batch_id);
    }

    return query.order("id", { ascending: true });
  });

  if (balancesResult.error) {
    return {
      data: null,
      error: toSafeActionError(balancesResult.error, "Could not load finished goods balances."),
    };
  }

  const balances = balancesResult.data.filter((row) => row.batch_id !== null);

  if (balances.length === 0) {
    return { data: [], error: null };
  }

  const productIds = Array.from(new Set(balances.map((row) => row.item_id)));
  const batchIds = Array.from(
    new Set(balances.map((row) => row.batch_id).filter((id): id is string => id !== null)),
  );

  const [productsResult, batchesResult] = await Promise.all([
    fetchAllPagesChunked<{
      id: string;
      sku_code: string;
      name: string;
      product_type: ProductType;
      reorder_point: number;
      is_active: boolean;
    }>(productIds, (chunk) =>
      supabase
        .from("products")
        .select("id,sku_code,name,product_type,reorder_point,is_active")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<BatchRow>(batchIds, (chunk) =>
      supabase
        .from("batches")
        .select("id,product_id,batch_number,mfg_date,expiry_date,batch_mrp,cost_price,created_at")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
  ]);

  if (productsResult.error) {
    return {
      data: null,
      error: toSafeActionError(productsResult.error, "Could not load the product catalog."),
    };
  }

  if (batchesResult.error) {
    return {
      data: null,
      error: toSafeActionError(batchesResult.error, "Could not load product batches."),
    };
  }

  const productById = new Map(productsResult.data.map((product) => [product.id, product] as const));
  const batchById = new Map(batchesResult.data.map((batch) => [batch.id, batch] as const));

  // `sku_total_available` covers every batch at the location, including rows
  // hidden by the batch-level filters below.
  const skuTotals = new Map<string, number>();

  if (batch_id) {
    // A single-batch lookup must still report the product-wide total at that
    // location, so re-read every batch for the matched products/locations
    // (without the `batch_id` filter) before computing `skuTotals`. This keeps
    // `sku_total_available` / `low_stock` independent of the batch pre-filter.
    const totalRows: Array<{
      item_id: string;
      location_id: string;
      on_hand: number;
      reserved: number;
    }> = [];

    const matchedProductIds = Array.from(new Set(balances.map((row) => row.item_id)));
    const matchedLocationIds = Array.from(new Set(balances.map((row) => row.location_id)));

    for (const productChunk of chunkArray(matchedProductIds)) {
      for (const locationChunk of chunkArray(matchedLocationIds)) {
        const result = await fetchAllPages<{
          item_id: string;
          location_id: string;
          on_hand: number;
          reserved: number;
        }>(() =>
          supabase
            .from("stock_balances")
            .select("item_id,location_id,on_hand,reserved")
            .eq("item_type", "product")
            .in("item_id", productChunk)
            .in("location_id", locationChunk)
            .order("id", { ascending: true }),
        );

        if (result.error) {
          return {
            data: null,
            error: toSafeActionError(
              result.error,
              "Could not load product-wide stock totals.",
            ),
          };
        }

        totalRows.push(...result.data);
      }
    }

    for (const row of totalRows) {
      const key = `${row.item_id}:${row.location_id}`;
      skuTotals.set(key, (skuTotals.get(key) ?? 0) + (row.on_hand - row.reserved));
    }
  } else {
    for (const row of balances) {
      const key = `${row.item_id}:${row.location_id}`;
      skuTotals.set(key, (skuTotals.get(key) ?? 0) + (row.on_hand - row.reserved));
    }
  }

  const term = search ? search.trim().toLowerCase() : "";
  const window = expiry_window ?? "all";
  const inStockOnly = positive_only ?? only_in_stock ?? true;

  const rows: FinishedGoodsInventoryItem[] = [];

  for (const balance of balances) {
    const product = productById.get(balance.item_id);
    const batch = balance.batch_id ? batchById.get(balance.batch_id) : undefined;
    const location = locationById.get(balance.location_id);

    if (!product || !batch || !location) {
      continue;
    }

    if (product_type && product.product_type !== product_type) {
      continue;
    }

    if (inStockOnly && balance.on_hand <= 0) {
      continue;
    }

    const days = daysToExpiry(batch.expiry_date);

    if (!matchesExpiryWindow(days, window)) {
      continue;
    }

    if (
      term &&
      !product.name.toLowerCase().includes(term) &&
      !product.sku_code.toLowerCase().includes(term) &&
      !batch.batch_number.toLowerCase().includes(term)
    ) {
      continue;
    }

    const skuTotal = skuTotals.get(`${product.id}:${location.id}`) ?? 0;

    if (low_stock_only && !isLowStock(skuTotal, product.reorder_point)) {
      continue;
    }

    rows.push({
      product_id: product.id,
      sku_code: product.sku_code,
      name: product.name,
      product_type: product.product_type,
      is_active: product.is_active,
      batch_id: batch.id,
      batch_number: batch.batch_number,
      mfg_date: batch.mfg_date,
      expiry_date: batch.expiry_date,
      batch_mrp: Number(batch.batch_mrp),
      location_id: location.id,
      location_name: location.name,
      location_type: location.location_type,
      days_to_expiry: days,
      expiry_status: expiryStatusFor(days),
      on_hand: balance.on_hand,
      reserved: balance.reserved,
      available: balance.on_hand - balance.reserved,
      reorder_point: product.reorder_point,
      sku_total_available: skuTotal,
      low_stock: isLowStock(skuTotal, product.reorder_point),
    });
  }

  rows.sort(
    (a, b) =>
      compareStrings(a.location_name, b.location_name) ||
      compareStrings(a.name, b.name) ||
      compareStrings(a.expiry_date, b.expiry_date) ||
      compareStrings(a.batch_number, b.batch_number),
  );

  const pageSize = limit ?? 100;
  const start = offset ?? 0;

  return { data: rows.slice(start, start + pageSize), error: null };
}

// ---------------------------------------------------------------------------
// Packaging (Main Office + manufacturer factories)
// ---------------------------------------------------------------------------
export async function listPackagingInventory(
  filter: PackagingInventoryFilter = {},
): Promise<ActionResult<PackagingInventoryItem[]>> {
  const parsed = packagingInventoryFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, INVENTORY_READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { location_type, location_id, category, only_in_stock, low_stock_only, search, limit, offset } =
    parsed.data;

  const locationScope =
    location_type === "main_office"
      ? (["main_office"] as const)
      : location_type === "manufacturer"
        ? (["manufacturer"] as const)
        : (["main_office", "manufacturer"] as const);

  const locationsResult = await loadScopedLocations(supabase, locationScope, location_id);

  if (locationsResult.error) {
    return {
      data: null,
      error: toSafeActionError(locationsResult.error, "Could not load inventory locations."),
    };
  }

  const locations = locationsResult.data;

  if (locations.length === 0) {
    return { data: [], error: null };
  }

  const locationIds = locations.map((location) => location.id);
  const locationById = new Map(locations.map((location) => [location.id, location] as const));

  const balancesResult = await fetchAllPagesChunked<{
    id: string;
    item_id: string;
    location_id: string;
    on_hand: number;
    reserved: number;
  }>(locationIds, (chunk) =>
    supabase
      .from("stock_balances")
      .select("id,item_id,location_id,on_hand,reserved")
      .eq("item_type", "packaging")
      .in("location_id", chunk)
      .order("id", { ascending: true }),
  );

  if (balancesResult.error) {
    return {
      data: null,
      error: toSafeActionError(balancesResult.error, "Could not load packaging balances."),
    };
  }

  const balances = balancesResult.data;
  const materialIds = Array.from(new Set(balances.map((row) => row.item_id)));

  let materials: Array<{
    id: string;
    packaging_code: string;
    name: string;
    category: PackagingCategory;
    unit_of_measure: string;
    reorder_point: number;
    default_supplier_id: string | null;
  }> = [];

  if (materialIds.length > 0) {
    const materialsResult = await fetchAllPagesChunked<{
      id: string;
      packaging_code: string;
      name: string;
      category: PackagingCategory;
      unit_of_measure: string;
      reorder_point: number;
      default_supplier_id: string | null;
    }>(materialIds, (chunk) =>
      supabase
        .from("packaging_materials")
        .select(
          "id,packaging_code,name,category,unit_of_measure,reorder_point,default_supplier_id",
        )
        .in("id", chunk)
        .order("id", { ascending: true }),
    );

    if (materialsResult.error) {
      return {
        data: null,
        error: toSafeActionError(
          materialsResult.error,
          "Could not load the packaging materials.",
        ),
      };
    }

    materials = materialsResult.data;
  }

  const supplierByMaterial = new Map<string, { id: string; name: string }>();

  if (access.role === "admin" || access.role === "editor") {
    const supplierIds = Array.from(
      new Set(
        materials
          .map((material) => material.default_supplier_id)
          .filter((id): id is string => typeof id === "string"),
      ),
    );

    if (supplierIds.length > 0) {
      const suppliersResult = await fetchAllPagesChunked<NameRow>(supplierIds, (chunk) =>
        supabase.from("suppliers").select("id,name").in("id", chunk).order("id", { ascending: true }),
      );

      if (suppliersResult.error) {
        return {
          data: null,
          error: toSafeActionError(suppliersResult.error, "Could not load packaging suppliers."),
        };
      }

      for (const supplier of suppliersResult.data) {
        supplierByMaterial.set(supplier.id, { id: supplier.id, name: supplier.name });
      }
    }
  }

  const materialById = new Map(materials.map((material) => [material.id, material] as const));
  const term = search ? search.trim().toLowerCase() : "";
  const inStockOnly = only_in_stock ?? true;

  const rows: PackagingInventoryItem[] = [];

  for (const balance of balances) {
    const material = materialById.get(balance.item_id);
    const location = locationById.get(balance.location_id);

    if (!material || !location) {
      continue;
    }

    if (category && material.category !== category) {
      continue;
    }

    if (inStockOnly && balance.on_hand <= 0) {
      continue;
    }

    if (
      term &&
      !material.name.toLowerCase().includes(term) &&
      !material.packaging_code.toLowerCase().includes(term)
    ) {
      continue;
    }

    const available = balance.on_hand - balance.reserved;

    if (low_stock_only && !isLowStock(available, material.reorder_point)) {
      continue;
    }

    const supplier = material.default_supplier_id
      ? (supplierByMaterial.get(material.default_supplier_id) ?? null)
      : null;

    rows.push({
      packaging_material_id: material.id,
      packaging_code: material.packaging_code,
      name: material.name,
      category: material.category,
      unit_of_measure: material.unit_of_measure,
      location_id: location.id,
      location_name: location.name,
      location_type: location.location_type,
      supplier_id: supplier?.id ?? null,
      supplier_name: supplier?.name ?? null,
      reorder_point: material.reorder_point,
      on_hand: balance.on_hand,
      reserved: balance.reserved,
      available,
      low_stock: isLowStock(available, material.reorder_point),
    });
  }

  rows.sort(
    (a, b) =>
      compareStrings(a.location_name, b.location_name) ||
      compareStrings(a.name, b.name) ||
      compareStrings(a.packaging_code, b.packaging_code),
  );

  const pageSize = limit ?? 100;
  const start = offset ?? 0;

  return { data: rows.slice(start, start + pageSize), error: null };
}

// ---------------------------------------------------------------------------
// Distributor consignment stock
// ---------------------------------------------------------------------------
export async function listDistributorInventory(
  filter: DistributorInventoryFilter = {},
): Promise<ActionResult<DistributorInventoryItem[]>> {
  const parsed = distributorInventoryFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, INVENTORY_READ_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { location_id, buyer_id, expiry_window, only_in_stock, search, limit, offset } = parsed.data;

  const canReadBuyers = access.role === "admin" || access.role === "editor";

  if (buyer_id && !canReadBuyers) {
    return { data: [], error: null };
  }

  const locationsResult = await loadScopedLocations(supabase, ["distributor"], location_id);

  if (locationsResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        locationsResult.error,
        "Could not load distributor consignment locations.",
      ),
    };
  }

  let locations = locationsResult.data;

  if (buyer_id) {
    const buyerResult = await supabase
      .from("buyers")
      .select("id,company_name,linked_location_id")
      .eq("id", buyer_id)
      .maybeSingle();

    if (buyerResult.error) {
      return {
        data: null,
        error: toSafeActionError(buyerResult.error, "Could not load the distributor."),
      };
    }

    if (!buyerResult.data?.linked_location_id) {
      return { data: [], error: null };
    }

    locations = locations.filter(
      (location) => location.id === buyerResult.data?.linked_location_id,
    );
  }

  if (locations.length === 0) {
    return { data: [], error: null };
  }

  const locationIds = locations.map((location) => location.id);
  const locationById = new Map(locations.map((location) => [location.id, location] as const));

  const balancesResult = await fetchAllPagesChunked<{
    id: string;
    item_id: string;
    batch_id: string | null;
    location_id: string;
    on_hand: number;
    reserved: number;
  }>(locationIds, (chunk) =>
    supabase
      .from("stock_balances")
      .select("id,item_id,batch_id,location_id,on_hand,reserved")
      .eq("item_type", "product")
      .in("location_id", chunk)
      .order("id", { ascending: true }),
  );

  if (balancesResult.error) {
    return {
      data: null,
      error: toSafeActionError(
        balancesResult.error,
        "Could not load distributor consignment balances.",
      ),
    };
  }

  const balances = balancesResult.data.filter((row) => row.batch_id !== null);

  if (balances.length === 0) {
    return { data: [], error: null };
  }

  const productIds = Array.from(new Set(balances.map((row) => row.item_id)));
  const batchIds = Array.from(
    new Set(balances.map((row) => row.batch_id).filter((id): id is string => id !== null)),
  );

  const [productsResult, batchesResult] = await Promise.all([
    fetchAllPagesChunked<{ id: string; sku_code: string; name: string }>(productIds, (chunk) =>
      supabase
        .from("products")
        .select("id,sku_code,name")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
    fetchAllPagesChunked<BatchRow>(batchIds, (chunk) =>
      supabase
        .from("batches")
        .select("id,product_id,batch_number,mfg_date,expiry_date,batch_mrp,cost_price,created_at")
        .in("id", chunk)
        .order("id", { ascending: true }),
    ),
  ]);

  if (productsResult.error) {
    return {
      data: null,
      error: toSafeActionError(productsResult.error, "Could not load the product catalog."),
    };
  }

  if (batchesResult.error) {
    return {
      data: null,
      error: toSafeActionError(batchesResult.error, "Could not load product batches."),
    };
  }

  // Buyers are admin/editor-readable only; a viewer still sees the consignment
  // location and stock but never the buyer identity.
  const buyerByLocation = new Map<string, { id: string; name: string }>();

  if (canReadBuyers) {
    const buyersResult = await fetchAllPagesChunked<{
      id: string;
      company_name: string;
      linked_location_id: string | null;
    }>(locationIds, (chunk) =>
      supabase
        .from("buyers")
        .select("id,company_name,linked_location_id")
        .in("linked_location_id", chunk)
        .order("id", { ascending: true }),
    );

    if (buyersResult.error) {
      return {
        data: null,
        error: toSafeActionError(buyersResult.error, "Could not load distributor buyers."),
      };
    }

    for (const buyer of buyersResult.data) {
      if (buyer.linked_location_id) {
        buyerByLocation.set(buyer.linked_location_id, {
          id: buyer.id,
          name: buyer.company_name,
        });
      }
    }
  }

  const productById = new Map(productsResult.data.map((product) => [product.id, product] as const));
  const batchById = new Map(batchesResult.data.map((batch) => [batch.id, batch] as const));

  const skuTotals = new Map<string, number>();

  for (const row of balances) {
    const key = `${row.item_id}:${row.location_id}`;
    skuTotals.set(key, (skuTotals.get(key) ?? 0) + (row.on_hand - row.reserved));
  }

  const term = search ? search.trim().toLowerCase() : "";
  const window = expiry_window ?? "all";
  const inStockOnly = only_in_stock ?? true;

  const rows: DistributorInventoryItem[] = [];

  for (const balance of balances) {
    const product = productById.get(balance.item_id);
    const batch = balance.batch_id ? batchById.get(balance.batch_id) : undefined;
    const location = locationById.get(balance.location_id);

    if (!product || !batch || !location) {
      continue;
    }

    if (inStockOnly && balance.on_hand <= 0) {
      continue;
    }

    const days = daysToExpiry(batch.expiry_date);

    if (!matchesExpiryWindow(days, window)) {
      continue;
    }

    if (
      term &&
      !product.name.toLowerCase().includes(term) &&
      !product.sku_code.toLowerCase().includes(term) &&
      !batch.batch_number.toLowerCase().includes(term)
    ) {
      continue;
    }

    const buyer = buyerByLocation.get(location.id) ?? null;

    rows.push({
      location_id: location.id,
      location_name: location.name,
      buyer_id: buyer?.id ?? null,
      buyer_name: buyer?.name ?? null,
      product_id: product.id,
      sku_code: product.sku_code,
      name: product.name,
      batch_id: batch.id,
      batch_number: batch.batch_number,
      mfg_date: batch.mfg_date,
      expiry_date: batch.expiry_date,
      batch_mrp: Number(batch.batch_mrp),
      days_to_expiry: days,
      expiry_status: expiryStatusFor(days),
      on_hand: balance.on_hand,
      reserved: balance.reserved,
      available: balance.on_hand - balance.reserved,
      sku_total_available: skuTotals.get(`${product.id}:${location.id}`) ?? 0,
    });
  }

  rows.sort(
    (a, b) =>
      compareStrings(a.location_name, b.location_name) ||
      compareStrings(a.name, b.name) ||
      compareStrings(a.expiry_date, b.expiry_date) ||
      compareStrings(a.batch_number, b.batch_number),
  );

  const pageSize = limit ?? 100;
  const start = offset ?? 0;

  return { data: rows.slice(start, start + pageSize), error: null };
}

// ---------------------------------------------------------------------------
// Stock movement ledger (admin / editor only)
// ---------------------------------------------------------------------------
export async function listStockMovements(
  filter: StockMovementFilter = {},
): Promise<ActionResult<StockMovementListItem[]>> {
  const parsed = stockMovementFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireInventoryRole(supabase, STAFF_ROLES);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const {
    location_id,
    item_type,
    item_id,
    movement_type,
    date_from,
    date_to,
    search,
    limit,
    offset,
  } = parsed.data;
  const term = search ? search.trim() : "";
  const pageSize = limit ?? 100;
  const start = offset ?? 0;

  // Every non-search filter is preserved on each branch so the merged,
  // de-duplicated page keeps the caller's scope.
  const buildBaseQuery = () => {
    let query = supabase
      .from("stock_movements")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (location_id) {
      query = query.eq("location_id", location_id);
    }

    if (item_type) {
      query = query.eq("item_type", item_type);
    }

    if (item_id) {
      query = query.eq("item_id", item_id);
    }

    if (movement_type) {
      query = query.eq("movement_type", movement_type);
    }

    if (date_from) {
      query = query.gte("created_at", `${date_from}T00:00:00.000Z`);
    }

    if (date_to) {
      query = query.lte("created_at", `${date_to}T23:59:59.999Z`);
    }

    return query;
  };

  let rows: StockMovementRow[];

  if (!term) {
    const { data: movements, error: movementsError } = await buildBaseQuery().range(
      start,
      start + pageSize - 1,
    );

    if (movementsError) {
      return {
        data: null,
        error: toSafeActionError(movementsError, "Could not load the stock movement ledger."),
      };
    }

    rows = (movements ?? []) as StockMovementRow[];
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
      fetchUpTo<StockMovementRow>(
        () => buildBaseQuery().or(buildPostgrestIlikeOr(["notes"], term)),
        wanted,
      ),
    ];

    for (const chunk of chunkArray(productIds)) {
      branches.push(
        fetchUpTo<StockMovementRow>(
          () => buildBaseQuery().eq("item_type", "product").in("item_id", chunk),
          wanted,
        ),
      );
    }

    for (const chunk of chunkArray(packagingIds)) {
      branches.push(
        fetchUpTo<StockMovementRow>(
          () => buildBaseQuery().eq("item_type", "packaging").in("item_id", chunk),
          wanted,
        ),
      );
    }

    for (const chunk of chunkArray(batchIds)) {
      branches.push(
        fetchUpTo<StockMovementRow>(() => buildBaseQuery().in("batch_id", chunk), wanted),
      );
    }

    const branchResults = await Promise.all(branches);

    for (const branch of branchResults) {
      if (branch.error) {
        return {
          data: null,
          error: toSafeActionError(branch.error, "Could not load the stock movement ledger."),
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
  const userIds = Array.from(
    new Set(rows.map((row) => row.created_by).filter((id): id is string => id !== null)),
  );

  const [locationNames, productsResult, packagingResult, batchesResult] = await Promise.all([
    loadLocationNames(supabase, locationIds),
    fetchAllPagesChunked<{ id: string; sku_code: string; name: string }>(
      productIds,
      (chunk) =>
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

  if (locationNames.error) {
    return {
      data: null,
      error: toSafeActionError(locationNames.error, "Could not load the ledger locations."),
    };
  }

  if (productsResult.error) {
    return {
      data: null,
      error: toSafeActionError(productsResult.error, "Could not load the ledger products."),
    };
  }

  if (packagingResult.error) {
    return {
      data: null,
      error: toSafeActionError(packagingResult.error, "Could not load the ledger packaging."),
    };
  }

  if (batchesResult.error) {
    return {
      data: null,
      error: toSafeActionError(batchesResult.error, "Could not load the ledger batches."),
    };
  }

  const userNameById = await loadUserNames(supabase, userIds);

  const productById = new Map(productsResult.data.map((product) => [product.id, product] as const));
  const packagingById = new Map(
    packagingResult.data.map((material) => [material.id, material] as const),
  );
  const batchById = new Map(batchesResult.data.map((batch) => [batch.id, batch] as const));

  const items: StockMovementListItem[] = rows.map((movement) => {
    const product = movement.item_type === "product" ? productById.get(movement.item_id) : null;
    const material =
      movement.item_type === "packaging" ? packagingById.get(movement.item_id) : null;
    const batch = movement.batch_id ? batchById.get(movement.batch_id) : null;

    return {
      id: movement.id,
      item_type: movement.item_type as ItemType,
      item_id: movement.item_id,
      item_code: product?.sku_code ?? material?.packaging_code ?? null,
      item_name: product?.name ?? material?.name ?? null,
      unit_of_measure: product ? "pcs" : (material?.unit_of_measure ?? null),
      batch_id: movement.batch_id,
      batch_number: batch?.batch_number ?? null,
      expiry_date: batch?.expiry_date ?? null,
      location_id: movement.location_id,
      location_name: locationNames.data.get(movement.location_id) ?? null,
      movement_type: movement.movement_type as MovementType,
      quantity_change: movement.quantity_change,
      reference_id: movement.reference_id,
      notes: movement.notes,
      created_by: movement.created_by,
      created_by_name: movement.created_by
        ? (userNameById.get(movement.created_by) ?? null)
        : null,
      created_at: movement.created_at,
    };
  });

  return { data: items, error: null };
}
