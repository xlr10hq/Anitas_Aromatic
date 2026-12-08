"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import {
  chunkArray,
  fetchAllPages,
  type PageableQuery,
} from "@/modules/shared/pagination";
import { uuidSchema, type KitPackingMode, type ProductType } from "@/types/database";

import { requireOrdersRole, type OrdersClient } from "./auth";
import {
  buildPostgrestIlikeOr,
  channelSkuMappingFilterSchema,
  createChannelSkuMappingSchema,
  formatZodError,
  updateChannelSkuMappingSchema,
  type ChannelSkuMappingFilter,
  type CreateChannelSkuMappingInput,
  type UpdateChannelSkuMappingInput,
} from "./schemas";
import { fetchUpTo, mergeById } from "./search";
import type { ActionResult, ChannelSkuMappingListItem } from "./types";

const MAPPING_SELECT =
  "id,channel,external_sku,external_listing_id,product_id,pack_multiplier,is_active,created_at,updated_at";

type MappingRow = {
  id: string;
  channel: ChannelSkuMappingListItem["channel"];
  external_sku: string;
  external_listing_id: string | null;
  product_id: string;
  pack_multiplier: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

type MappingProductRow = {
  id: string;
  sku_code: string;
  name: string;
  product_type: ProductType;
  kit_packing_mode: KitPackingMode | null;
  is_sold_separately: boolean;
};

function compareCreatedDesc(
  a: { created_at: string; id: string },
  b: { created_at: string; id: string },
): number {
  if (a.created_at !== b.created_at) {
    return a.created_at < b.created_at ? 1 : -1;
  }

  if (a.id === b.id) {
    return 0;
  }

  return a.id < b.id ? 1 : -1;
}

async function loadProductsById(
  supabase: OrdersClient,
  ids: string[],
): Promise<{ data: Map<string, MappingProductRow>; error: unknown }> {
  const byId = new Map<string, MappingProductRow>();

  if (ids.length === 0) {
    return { data: byId, error: null };
  }

  for (const chunk of chunkArray(ids)) {
    const result = await fetchAllPages<MappingProductRow>(() =>
      supabase
        .from("products")
        .select("id,sku_code,name,product_type,kit_packing_mode,is_sold_separately")
        .in("id", chunk)
        .order("id", { ascending: true }),
    );

    if (result.error) {
      return { data: byId, error: result.error };
    }

    for (const product of result.data) {
      byId.set(product.id, product);
    }
  }

  return { data: byId, error: null };
}

function toMappingItem(
  row: MappingRow,
  product: MappingProductRow | undefined,
): ChannelSkuMappingListItem {
  return {
    id: row.id,
    channel: row.channel,
    external_sku: row.external_sku,
    external_listing_id: row.external_listing_id,
    product_id: row.product_id,
    sku_code: product?.sku_code ?? null,
    product_name: product?.name ?? null,
    product_type: product?.product_type ?? null,
    is_sold_separately: product?.is_sold_separately ?? null,
    pack_multiplier: row.pack_multiplier,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function loadMapping(
  supabase: OrdersClient,
  mappingId: string,
): Promise<ActionResult<ChannelSkuMappingListItem>> {
  const { data, error } = await supabase
    .from("channel_sku_mappings")
    .select(MAPPING_SELECT)
    .eq("id", mappingId)
    .maybeSingle();

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load the channel SKU mapping.") };
  }

  if (!data) {
    return { data: null, error: "Channel SKU mapping not found." };
  }

  const row = data as unknown as MappingRow;
  const products = await loadProductsById(supabase, [row.product_id]);

  if (products.error) {
    return {
      data: null,
      error: toSafeActionError(products.error, "Could not load the mapped product."),
    };
  }

  return { data: toMappingItem(row, products.data.get(row.product_id)), error: null };
}

export async function listChannelSkuMappings(
  filter: ChannelSkuMappingFilter = {},
): Promise<ActionResult<ChannelSkuMappingListItem[]>> {
  const parsed = channelSkuMappingFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { channel, product_id, is_active, search, limit, offset } = parsed.data;
  const term = search ? search.trim() : "";
  const pageSize = limit ?? 50;
  const start = offset ?? 0;

  const buildBaseQuery = () => {
    let query = supabase
      .from("channel_sku_mappings")
      .select(MAPPING_SELECT)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false });

    if (channel) {
      query = query.eq("channel", channel);
    }

    if (product_id) {
      query = query.eq("product_id", product_id);
    }

    if (is_active !== undefined) {
      query = query.eq("is_active", is_active);
    }

    return query;
  };

  let rows: MappingRow[];

  if (!term) {
    const { data, error } = await buildBaseQuery().range(start, start + pageSize - 1);

    if (error) {
      return {
        data: null,
        error: toSafeActionError(error, "Could not load channel SKU mappings."),
      };
    }

    rows = (data ?? []) as unknown as MappingRow[];
  } else {
    const productsResult = await fetchAllPages<{ id: string }>(() =>
      supabase
        .from("products")
        .select("id")
        .or(buildPostgrestIlikeOr(["sku_code", "name"], term))
        .order("id", { ascending: true }),
    );

    if (productsResult.error) {
      return {
        data: null,
        error: toSafeActionError(productsResult.error, "Could not search products."),
      };
    }

    const productIds = productsResult.data.map((product) => product.id);
    const wanted = start + pageSize;

    const branches = [
      fetchUpTo<MappingRow>(
        () =>
          buildBaseQuery().or(
            buildPostgrestIlikeOr(["external_sku", "external_listing_id"], term),
          ) as unknown as PageableQuery<MappingRow>,
        wanted,
      ),
    ];

    for (const chunk of chunkArray(productIds)) {
      branches.push(
        fetchUpTo<MappingRow>(
          () => buildBaseQuery().in("product_id", chunk) as unknown as PageableQuery<MappingRow>,
          wanted,
        ),
      );
    }

    const branchResults = await Promise.all(branches);

    for (const branch of branchResults) {
      if (branch.error) {
        return {
          data: null,
          error: toSafeActionError(branch.error, "Could not load channel SKU mappings."),
        };
      }
    }

    rows = mergeById(branchResults.flatMap((branch) => branch.data))
      .sort(compareCreatedDesc)
      .slice(start, start + pageSize);
  }

  if (rows.length === 0) {
    return { data: [], error: null };
  }

  const productIds = Array.from(new Set(rows.map((row) => row.product_id)));
  const products = await loadProductsById(supabase, productIds);

  if (products.error) {
    return {
      data: null,
      error: toSafeActionError(products.error, "Could not load the mapped products."),
    };
  }

  return {
    data: rows.map((row) => toMappingItem(row, products.data.get(row.product_id))),
    error: null,
  };
}

export async function createChannelSkuMapping(
  input: CreateChannelSkuMappingInput,
): Promise<ActionResult<ChannelSkuMappingListItem>> {
  const parsed = createChannelSkuMappingSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const { data, error } = await supabase
    .from("channel_sku_mappings")
    .insert({
      channel: parsed.data.channel,
      external_sku: parsed.data.external_sku,
      external_listing_id: parsed.data.external_listing_id ?? null,
      product_id: parsed.data.product_id,
      pack_multiplier: parsed.data.pack_multiplier ?? 1,
      is_active: parsed.data.is_active ?? true,
    })
    .select("id")
    .single();

  if (error || !data) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not create the channel SKU mapping."),
    };
  }

  return loadMapping(supabase, data.id);
}

export async function updateChannelSkuMapping(
  id: string,
  input: UpdateChannelSkuMappingInput,
): Promise<ActionResult<ChannelSkuMappingListItem>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid channel SKU mapping id." };
  }

  const parsed = updateChannelSkuMappingSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  if (Object.keys(parsed.data).length === 0) {
    return loadMapping(supabase, idParsed.data);
  }

  const { data, error } = await supabase
    .from("channel_sku_mappings")
    .update(parsed.data)
    .eq("id", idParsed.data)
    .select("id")
    .maybeSingle();

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not update the channel SKU mapping."),
    };
  }

  if (!data) {
    return { data: null, error: "Channel SKU mapping not found." };
  }

  return loadMapping(supabase, idParsed.data);
}

export async function toggleChannelSkuMappingActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult<ChannelSkuMappingListItem>> {
  if (typeof isActive !== "boolean") {
    return { data: null, error: "isActive must be a boolean." };
  }

  return updateChannelSkuMapping(id, { is_active: isActive });
}
