"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError } from "@/modules/shared/errors";
import { chunkArray, fetchAllPages } from "@/modules/shared/pagination";
import type { BuyerType, OrderChannel } from "@/types/database";

import { requireOrdersRole, type OrdersClient } from "./auth";
import {
  formatZodError,
  importChannelOrdersSchema,
  type ImportChannelOrdersInput,
} from "./schemas";
import { mergeById } from "./search";
import type {
  ActionResult,
  ChannelOrderImportOrderResult,
  ChannelOrderImportResult,
  ChannelOrderImportRow,
  ChannelOrderImportUnmappedSku,
  HouseD2cBuyer,
  ImportableOrderChannel,
} from "./types";

/** House D2C buyer accounts provisioned by migration 0015 and bound by 0017. */
const HOUSE_D2C_BUYERS: Array<{
  channel: ImportableOrderChannel;
  company_name: string;
}> = [
  { channel: "shopify", company_name: "Shopify Website (D2C)" },
  { channel: "amazon", company_name: "Amazon India (Marketplace)" },
  { channel: "flipkart", company_name: "Flipkart (Marketplace)" },
];

const MARKETPLACE_CHANNELS: readonly ImportableOrderChannel[] = ["shopify", "amazon", "flipkart"];

/**
 * Supabase rejects GET request URLs longer than 16 KB. Duplicate lookups are
 * split so the encoded `or=(...)` body always stays well under that cap, even
 * for 200-character external order ids.
 */
const MAX_ENCODED_OR_CLAUSE_LENGTH = 6000;

type BuyerRow = {
  id: string;
  company_name: string;
  buyer_type: BuyerType;
  house_channel: OrderChannel | null;
  payment_terms: string | null;
  is_active: boolean;
};

type RupyzBuyerRow = BuyerRow & {
  rupyz_customer_id: string | null;
};

type MappingRow = {
  id: string;
  channel: OrderChannel;
  external_sku: string;
  external_listing_id: string | null;
  product_id: string;
  pack_multiplier: number;
};

type ProductRow = {
  id: string;
  sku_code: string;
  rupyz_product_id: string | null;
  default_mrp: number;
  is_active: boolean;
  is_sold_separately: boolean;
};

type ExistingOrderRow = {
  id: string;
  order_number: string;
  external_order_id: string | null;
};

type ResolvedLine = {
  product_id: string;
  billed_quantity: number;
  unit_mrp?: number | null;
};

type GroupEvaluation = {
  externalOrderId: string;
  normalizedId: string;
  rows: ChannelOrderImportRow[];
  buyerId: string | null;
  buyerError: string | null;
  lines: ResolvedLine[];
  errorMessage: string | null;
  unmappedSkus: ChannelOrderImportUnmappedSku[];
};

function cleanText(value: string | null | undefined): string {
  return (value ?? "").replace(/^\uFEFF/, "").trim();
}

function normalizeKey(value: string | null | undefined): string {
  return cleanText(value).toLowerCase();
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Case-insensitive exact match in a PostgREST `or=(...)` body. */
function exactIlikeTerm(column: string, value: string): string {
  const escaped = value
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_")
    .replace(/"/g, '\\"');

  return `${column}.ilike."${escaped}"`;
}

/**
 * Groups exact-match clauses into `or=(...)` bodies whose **URL-encoded** length
 * stays under `MAX_ENCODED_OR_CLAUSE_LENGTH`. Splitting on whole clauses (never
 * on raw characters) keeps long 200-character external order ids safe.
 */
function buildExactOrClauseGroups(
  column: string,
  values: readonly string[],
): string[] {
  const groups: string[] = [];
  let current: string[] = [];

  for (const value of values) {
    const term = exactIlikeTerm(column, value);

    if (current.length === 0) {
      current.push(term);
      continue;
    }

    const candidate = `${current.join(",")},${term}`;

    if (encodeURIComponent(candidate).length > MAX_ENCODED_OR_CLAUSE_LENGTH) {
      groups.push(current.join(","));
      current = [term];
      continue;
    }

    current.push(term);
  }

  if (current.length > 0) {
    groups.push(current.join(","));
  }

  return groups;
}

async function loadHouseBuyers(
  supabase: OrdersClient,
): Promise<{ data: Map<string, BuyerRow>; error: unknown }> {
  const result = await fetchAllPages<BuyerRow>(() =>
    supabase
      .from("buyers")
      .select("id,company_name,buyer_type,house_channel,payment_terms,is_active")
      .eq("buyer_type", "d2c")
      .not("house_channel", "is", null)
      .order("id", { ascending: true }),
  );

  if (result.error) {
    return { data: new Map(), error: result.error };
  }

  // house_channel is unique (partial unique index) — never index by the
  // non-unique company_name.
  const byChannel = new Map<string, BuyerRow>();

  for (const buyer of result.data) {
    if (buyer.house_channel) {
      byChannel.set(buyer.house_channel, buyer);
    }
  }

  return { data: byChannel, error: null };
}

async function loadRupyzBuyers(
  supabase: OrdersClient,
): Promise<{ data: Map<string, RupyzBuyerRow>; error: unknown }> {
  const result = await fetchAllPages<RupyzBuyerRow>(() =>
    supabase
      .from("buyers")
      .select("id,company_name,buyer_type,house_channel,payment_terms,is_active,rupyz_customer_id")
      .order("id", { ascending: true }),
  );

  if (result.error) {
    return { data: new Map(), error: result.error };
  }

  return { data: new Map(result.data.map((buyer) => [buyer.id, buyer] as const)), error: null };
}

async function loadChannelMappings(
  supabase: OrdersClient,
  channel: ImportableOrderChannel,
): Promise<{ data: MappingRow[]; error: unknown }> {
  const result = await fetchAllPages<MappingRow>(() =>
    supabase
      .from("channel_sku_mappings")
      .select("id,channel,external_sku,external_listing_id,product_id,pack_multiplier")
      .eq("channel", channel)
      .eq("is_active", true)
      .order("id", { ascending: true }),
  );

  return { data: result.data, error: result.error };
}

type FallbackProducts = {
  /** Exact-case, trimmed `products.sku_code` keys. */
  byExactSku: Map<string, ProductRow>;
  /** Exact-case, trimmed `products.rupyz_product_id` keys (rupyz only). */
  byExactRupyzId: Map<string, ProductRow>;
};

async function loadFallbackProducts(
  supabase: OrdersClient,
  channel: ImportableOrderChannel,
  rawSkuValues: string[],
): Promise<{ data: FallbackProducts; error: unknown }> {
  const byExactSku = new Map<string, ProductRow>();
  const byExactRupyzId = new Map<string, ProductRow>();
  const data: FallbackProducts = { byExactSku, byExactRupyzId };

  if (rawSkuValues.length === 0) {
    return { data, error: null };
  }

  for (const chunk of chunkArray(rawSkuValues)) {
    const skuResult = await fetchAllPages<ProductRow>(() =>
      supabase
        .from("products")
        .select("id,sku_code,rupyz_product_id,default_mrp,is_active,is_sold_separately")
        .in("sku_code", chunk)
        .eq("is_active", true)
        .eq("is_sold_separately", true)
        .order("id", { ascending: true }),
    );

    if (skuResult.error) {
      return { data, error: skuResult.error };
    }

    for (const product of skuResult.data) {
      // Exact case only: `Tea-1` and `TEA-1` are distinct SKUs.
      byExactSku.set(cleanText(product.sku_code), product);
    }

    if (channel === "rupyz") {
      const rupyzResult = await fetchAllPages<ProductRow>(() =>
        supabase
          .from("products")
          .select("id,sku_code,rupyz_product_id,default_mrp,is_active,is_sold_separately")
          .in("rupyz_product_id", chunk)
          .eq("is_active", true)
          .eq("is_sold_separately", true)
          .order("id", { ascending: true }),
      );

      if (rupyzResult.error) {
        return { data, error: rupyzResult.error };
      }

      for (const product of rupyzResult.data) {
        if (product.rupyz_product_id) {
          byExactRupyzId.set(cleanText(product.rupyz_product_id), product);
        }
      }
    }
  }

  return { data, error: null };
}

export async function listHouseD2cBuyers(): Promise<ActionResult<HouseD2cBuyer[]>> {
  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const houseBuyers = await loadHouseBuyers(supabase);
  if (houseBuyers.error) {
    return {
      data: null,
      error: toSafeActionError(houseBuyers.error, "Could not load the house D2C buyers."),
    };
  }

  return {
    data: HOUSE_D2C_BUYERS.map((entry) => {
      const buyer = houseBuyers.data.get(entry.channel);

      return {
        channel: entry.channel,
        buyer_id: buyer?.id ?? null,
        company_name: buyer?.company_name ?? entry.company_name,
        buyer_type: buyer?.buyer_type ?? "d2c",
        payment_terms: buyer?.payment_terms ?? null,
        is_active: buyer?.is_active ?? false,
      };
    }),
    error: null,
  };
}

export async function importChannelOrdersBatch(
  input: ImportChannelOrdersInput,
): Promise<ActionResult<ChannelOrderImportResult>> {
  const parsed = importChannelOrdersSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireOrdersRole(supabase);
  if (access.error) {
    return { data: null, error: access.error };
  }

  const channel = parsed.data.channel;
  const rows = parsed.data.rows as ChannelOrderImportRow[];
  const dryRun = parsed.data.dryRun ?? false;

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

  const houseBuyerResult = MARKETPLACE_CHANNELS.includes(channel)
    ? await loadHouseBuyers(supabase)
    : { data: new Map<string, BuyerRow>(), error: null };

  if (houseBuyerResult.error) {
    return {
      data: null,
      error: toSafeActionError(houseBuyerResult.error, "Could not load the house D2C buyers."),
    };
  }

  const rupyzBuyerResult = channel === "rupyz"
    ? await loadRupyzBuyers(supabase)
    : { data: new Map<string, RupyzBuyerRow>(), error: null };

  if (rupyzBuyerResult.error) {
    return {
      data: null,
      error: toSafeActionError(rupyzBuyerResult.error, "Could not load the buyers."),
    };
  }

  const mappingsResult = await loadChannelMappings(supabase, channel);
  if (mappingsResult.error) {
    return {
      data: null,
      error: toSafeActionError(mappingsResult.error, "Could not load the channel SKU mappings."),
    };
  }

  const mappingsBySku = new Map<string, MappingRow>();
  const mappingsByListing = new Map<string, MappingRow>();

  for (const mapping of mappingsResult.data) {
    mappingsBySku.set(normalizeKey(mapping.external_sku), mapping);

    if (mapping.external_listing_id) {
      mappingsByListing.set(normalizeKey(mapping.external_listing_id), mapping);
    }
  }

  const rawSkuValues = Array.from(
    new Set(
      rows
        .map((row) => cleanText(row.external_sku))
        .filter((value) => value.length > 0),
    ),
  );

  const fallbackResult = await loadFallbackProducts(supabase, channel, rawSkuValues);
  if (fallbackResult.error) {
    return {
      data: null,
      error: toSafeActionError(fallbackResult.error, "Could not resolve the product SKUs."),
    };
  }

  // Group rows into multi-line orders by their normalized external order id.
  const groups = new Map<string, { externalOrderId: string; rows: ChannelOrderImportRow[] }>();

  for (const row of rows) {
    const normalizedId = normalizeKey(row.external_order_id);

    if (!normalizedId) {
      continue;
    }

    const group = groups.get(normalizedId);

    if (group) {
      group.rows.push(row);
    } else {
      groups.set(normalizedId, {
        externalOrderId: cleanText(row.external_order_id),
        rows: [row],
      });
    }
  }

  const houseBuyersByChannel = houseBuyerResult.data;
  const rupyzBuyerById = new Map<string, RupyzBuyerRow>();
  const rupyzBuyerByName = new Map<string, RupyzBuyerRow[]>();

  for (const buyer of rupyzBuyerResult.data.values()) {
    if (buyer.rupyz_customer_id) {
      rupyzBuyerById.set(normalizeKey(buyer.rupyz_customer_id), buyer);
    }

    if (buyer.is_active) {
      const nameKey = normalizeKey(buyer.company_name);
      const existing = rupyzBuyerByName.get(nameKey);

      if (existing) {
        existing.push(buyer);
      } else {
        rupyzBuyerByName.set(nameKey, [buyer]);
      }
    }
  }

  const evaluations: GroupEvaluation[] = [];

  for (const [normalizedId, group] of groups.entries()) {
    const evaluation: GroupEvaluation = {
      externalOrderId: group.externalOrderId,
      normalizedId,
      rows: group.rows,
      buyerId: null,
      buyerError: null,
      lines: [],
      errorMessage: null,
      unmappedSkus: [],
    };

    if (channel === "rupyz") {
      let buyer: RupyzBuyerRow | undefined;

      for (const row of group.rows) {
        if (row.rupyz_customer_id) {
          buyer = rupyzBuyerById.get(normalizeKey(row.rupyz_customer_id));

          if (buyer) {
            break;
          }
        }
      }

      if (!buyer) {
        let ambiguousName: string | null = null;

        for (const row of group.rows) {
          if (!row.buyer_name) {
            continue;
          }

          const matches = rupyzBuyerByName.get(normalizeKey(row.buyer_name)) ?? [];

          if (matches.length === 1) {
            buyer = matches[0];
            break;
          }

          if (matches.length > 1 && ambiguousName === null) {
            ambiguousName = cleanText(row.buyer_name);
          }
        }

        if (!buyer && ambiguousName) {
          evaluation.buyerError =
            `Multiple active buyers match "${ambiguousName}"; supply a Rupyz customer ID`;
        }
      }

      if (!buyer) {
        if (!evaluation.buyerError) {
          evaluation.buyerError = "Could not resolve a Rupyz buyer for this order.";
        }
      } else if (!buyer.is_active) {
        evaluation.buyerError = `Buyer ${buyer.company_name} is inactive.`;
      } else {
        evaluation.buyerId = buyer.id;
      }
    } else {
      const houseBuyer = houseBuyersByChannel.get(channel);

      if (!houseBuyer) {
        evaluation.buyerError = "The house D2C buyer for this channel is missing.";
      } else if (!houseBuyer.is_active) {
        evaluation.buyerError = "The house D2C buyer for this channel is inactive.";
      } else {
        evaluation.buyerId = houseBuyer.id;
      }
    }

    for (const row of group.rows) {
      const skuKey = normalizeKey(row.external_sku);
      const listingKey = normalizeKey(row.external_listing_id);
      const exactSkuKey = cleanText(row.external_sku);

      const mapping =
        (skuKey ? mappingsBySku.get(skuKey) : undefined)
        ?? (listingKey ? mappingsByListing.get(listingKey) : undefined);

      // Exact-case fallback: sku_code first, then rupyz_product_id (rupyz only).
      const product =
        (exactSkuKey ? fallbackResult.data.byExactSku.get(exactSkuKey) : undefined)
        ?? (channel === "rupyz" && exactSkuKey
          ? fallbackResult.data.byExactRupyzId.get(exactSkuKey)
          : undefined);

      if (!mapping && !product) {
        evaluation.unmappedSkus.push({
          channel,
          external_sku: cleanText(row.external_sku) || null,
          external_listing_id: cleanText(row.external_listing_id) || null,
        });
        continue;
      }

      const packMultiplier = mapping?.pack_multiplier ?? 1;

      if (!Number.isInteger(packMultiplier) || packMultiplier < 1) {
        evaluation.errorMessage = "A channel SKU mapping has an invalid pack multiplier.";
        continue;
      }

      const billedQuantity = row.quantity * packMultiplier;

      if (!Number.isInteger(billedQuantity) || billedQuantity <= 0 || billedQuantity > 1_000_000) {
        evaluation.errorMessage = "An order line quantity is invalid or too large.";
        continue;
      }

      let unitMrp: number | null = null;

      if (row.unit_mrp !== null && row.unit_mrp !== undefined) {
        unitMrp = packMultiplier > 1 ? round2(row.unit_mrp / packMultiplier) : row.unit_mrp;
      }

      evaluation.lines.push({
        product_id: mapping?.product_id ?? (product as ProductRow).id,
        billed_quantity: billedQuantity,
        unit_mrp: unitMrp,
      });
    }

    evaluations.push(evaluation);
  }

  // Duplicate detection on (channel, external_order_id). Clauses are grouped so
  // the encoded `or=(...)` body always stays under the URL cap.
  const displayIds = Array.from(new Set(evaluations.map((evaluation) => evaluation.externalOrderId)));
  const existingByNormalized = new Map<string, ExistingOrderRow>();

  for (const orClause of buildExactOrClauseGroups("external_order_id", displayIds)) {
    const result = await fetchAllPages<ExistingOrderRow>(() =>
      supabase
        .from("orders")
        .select("id,order_number,external_order_id")
        .eq("channel", channel)
        .or(orClause)
        .order("id", { ascending: true }),
    );

    if (result.error) {
      return {
        data: null,
        error: toSafeActionError(result.error, "Could not check for duplicate orders."),
      };
    }

    for (const order of mergeById(result.data)) {
      if (order.external_order_id) {
        existingByNormalized.set(normalizeKey(order.external_order_id), order);
      }
    }
  }

  const orders: ChannelOrderImportOrderResult[] = [];
  const unmappedSkuMap = new Map<string, ChannelOrderImportUnmappedSku>();

  for (const evaluation of evaluations) {
    for (const unmapped of evaluation.unmappedSkus) {
      const key = `${unmapped.channel}:${normalizeKey(unmapped.external_sku)}:${normalizeKey(
        unmapped.external_listing_id,
      )}`;
      unmappedSkuMap.set(key, unmapped);
    }

    const existing = existingByNormalized.get(evaluation.normalizedId);

    if (existing) {
      orders.push({
        external_order_id: evaluation.externalOrderId,
        status: "duplicate",
        message: `Order ${existing.order_number} already exists for this channel.`,
        order_id: existing.id,
        order_number: existing.order_number,
        line_count: evaluation.lines.length,
      });
      continue;
    }

    if (evaluation.buyerError) {
      orders.push({
        external_order_id: evaluation.externalOrderId,
        status: "unmapped_buyer",
        message: evaluation.buyerError,
        order_id: null,
        order_number: null,
        line_count: evaluation.lines.length,
      });
      continue;
    }

    if (evaluation.errorMessage) {
      orders.push({
        external_order_id: evaluation.externalOrderId,
        status: "error",
        message: evaluation.errorMessage,
        order_id: null,
        order_number: null,
        line_count: evaluation.lines.length,
      });
      continue;
    }

    if (evaluation.unmappedSkus.length > 0 || evaluation.lines.length === 0) {
      const listed = evaluation.unmappedSkus
        .map((item) => item.external_sku ?? item.external_listing_id ?? "")
        .filter((value) => value.length > 0)
        .join(", ");

      orders.push({
        external_order_id: evaluation.externalOrderId,
        status: "unmapped_sku",
        message: listed
          ? `Map these marketplace SKUs before importing: ${listed}`
          : "This order has no resolvable line items.",
        order_id: null,
        order_number: null,
        line_count: evaluation.lines.length,
      });
      continue;
    }

    if (dryRun) {
      orders.push({
        external_order_id: evaluation.externalOrderId,
        status: "valid",
        message: `Ready to import ${evaluation.lines.length} line(s).`,
        order_id: null,
        order_number: null,
        line_count: evaluation.lines.length,
      });
      continue;
    }

    const first = evaluation.rows[0];
    const shipmentId = evaluation.rows
      .map((row) => cleanText(row.external_shipment_id))
      .find((value) => value.length > 0) ?? null;
    const customerName = evaluation.rows
      .map((row) => cleanText(row.customer_name))
      .find((value) => value.length > 0) ?? null;
    const shippingCity = evaluation.rows
      .map((row) => cleanText(row.shipping_city))
      .find((value) => value.length > 0) ?? null;
    const awbNumber = evaluation.rows
      .map((row) => cleanText(row.awb_number))
      .find((value) => value.length > 0) ?? null;
    const notes = evaluation.rows
      .map((row) => cleanText(row.notes))
      .find((value) => value.length > 0) ?? null;

    const { data, error } = await supabase.rpc("create_order_with_items", {
      p_channel: channel,
      p_buyer_id: evaluation.buyerId as string,
      p_fulfilled_from_location_id: mainOffice.id,
      p_order_date: first.order_date ?? todayIso(),
      p_external_order_id: evaluation.externalOrderId,
      p_external_shipment_id: shipmentId,
      p_customer_name: customerName,
      p_shipping_city: shippingCity,
      p_awb_number: awbNumber,
      p_notes: notes,
      p_items: evaluation.lines.map((line) => ({
        product_id: line.product_id,
        billed_quantity: line.billed_quantity,
        unit_mrp: line.unit_mrp ?? null,
      })),
    });

    if (error) {
      if (error.code === "23505") {
        orders.push({
          external_order_id: evaluation.externalOrderId,
          status: "duplicate",
          message: "This order was imported by another request.",
          order_id: null,
          order_number: null,
          line_count: evaluation.lines.length,
        });
      } else {
        orders.push({
          external_order_id: evaluation.externalOrderId,
          status: "error",
          message: toSafeActionError(error, "Could not import this order."),
          order_id: null,
          order_number: null,
          line_count: evaluation.lines.length,
        });
      }
      continue;
    }

    const created = Array.isArray(data) ? (data[0] ?? null) : null;

    orders.push({
      external_order_id: evaluation.externalOrderId,
      status: created ? "imported" : "error",
      message: created
        ? `Imported ${evaluation.lines.length} line(s).`
        : "Could not import this order.",
      order_id: created?.order_id ?? null,
      order_number: created?.order_number ?? null,
      line_count: evaluation.lines.length,
    });
  }

  const summary = {
    total_orders: orders.length,
    valid: 0,
    duplicate: 0,
    unmapped_sku: 0,
    unmapped_buyer: 0,
    error: 0,
    imported: 0,
  };

  for (const order of orders) {
    if (order.status === "valid" || order.status === "imported") {
      summary.valid += 1;
    }

    if (order.status === "duplicate") {
      summary.duplicate += 1;
    } else if (order.status === "unmapped_sku") {
      summary.unmapped_sku += 1;
    } else if (order.status === "unmapped_buyer") {
      summary.unmapped_buyer += 1;
    } else if (order.status === "error") {
      summary.error += 1;
    } else if (order.status === "imported") {
      summary.imported += 1;
    }
  }

  return {
    data: {
      orders,
      summary,
      unmapped_skus: Array.from(unmappedSkuMap.values()),
    },
    error: null,
  };
}
