"use server";

import { createClient } from "@/lib/supabase/server";
import { toSafeActionError, type SafeErrorLike } from "@/modules/shared/errors";
import {
  uuidSchema,
  type PackagingCategory,
  type ProductType,
  type ProductUpdate,
} from "@/types/database";

import { requireAdmin, type MastersClient } from "./auth";
import {
  createProductSchema,
  formatZodError,
  kitComponentsSchema,
  packagingLinksSchema,
  productFilterSchema,
  updateProductSchema,
  type CreateProductInput,
  type KitComponentInput,
  type PackagingLinkInput,
  type ProductFilter,
  type ProductUpdateInput,
} from "./schemas";
import type {
  ActionResult,
  ProductDetail,
  ProductKitComponentItem,
  ProductListItem,
  ProductPackagingLinkItem,
} from "./types";

/** Embedded manufacturer is a LEFT JOIN (no `!inner`). */
const PRODUCT_SELECT =
  "id,sku_code,rupyz_product_id,name,product_type,is_sold_separately,kit_packing_mode,default_mrp,reorder_point,default_manufacturer_id,is_active,created_at,updated_at,default_manufacturer:suppliers!products_default_manufacturer_id_fkey(id,name)";

const PACKAGING_LINKS_SELECT =
  "id,packaging_material_id,qty_per_unit,packaging_material:packaging_materials!product_packaging_links_packaging_material_id_fkey(id,name,packaging_code,category)";

const KIT_COMPONENTS_SELECT =
  "id,component_product_id,qty_per_kit,component:products!kit_components_component_product_id_fkey(id,name,sku_code,product_type)";

type ProductQueryRow = {
  id: string;
  sku_code: string;
  rupyz_product_id: string | null;
  name: string;
  product_type: ProductType;
  is_sold_separately: boolean;
  kit_packing_mode: ProductListItem["kit_packing_mode"];
  default_mrp: number;
  reorder_point: number;
  default_manufacturer_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  default_manufacturer: { id: string; name: string } | null;
};

type PackagingLinkQueryRow = {
  id: string;
  packaging_material_id: string;
  qty_per_unit: number;
  packaging_material: {
    id: string;
    name: string;
    packaging_code: string;
    category: PackagingCategory;
  } | null;
};

type KitComponentQueryRow = {
  id: string;
  component_product_id: string;
  qty_per_kit: number;
  component: {
    id: string;
    name: string;
    sku_code: string;
    product_type: ProductType;
  } | null;
};

function toProductListItem(row: ProductQueryRow): ProductListItem {
  return {
    id: row.id,
    sku_code: row.sku_code,
    rupyz_product_id: row.rupyz_product_id,
    name: row.name,
    product_type: row.product_type,
    is_sold_separately: row.is_sold_separately,
    kit_packing_mode: row.kit_packing_mode,
    default_mrp: row.default_mrp,
    reorder_point: row.reorder_point,
    default_manufacturer_id: row.default_manufacturer_id,
    default_manufacturer_name: row.default_manufacturer?.name ?? null,
    is_active: row.is_active,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function toPackagingLinkItem(row: PackagingLinkQueryRow): ProductPackagingLinkItem {
  return {
    id: row.id,
    packaging_material_id: row.packaging_material_id,
    qty_per_unit: row.qty_per_unit,
    packaging_material_name: row.packaging_material?.name ?? null,
    packaging_material_code: row.packaging_material?.packaging_code ?? null,
    category: row.packaging_material?.category ?? null,
  };
}

function toKitComponentItem(row: KitComponentQueryRow): ProductKitComponentItem {
  return {
    id: row.id,
    component_product_id: row.component_product_id,
    qty_per_kit: row.qty_per_kit,
    component_name: row.component?.name ?? null,
    component_sku_code: row.component?.sku_code ?? null,
    component_type: row.component?.product_type ?? null,
  };
}

/** Commas/parentheses would break PostgREST's `or=()` filter syntax. */
function sanitizeSearch(value: string): string {
  return value.replace(/[(),]/g, " ").trim();
}

function mapProductWriteError(message: string): string | null {
  if (message.includes("must reference a manufacturer supplier")) {
    return "Default manufacturer must be a manufacturer supplier.";
  }

  if (message.includes("products_kit_packing_mode_check")) {
    return "Combo kits require a kit packing mode; other product types cannot have one.";
  }

  if (message.includes("products_kit_only_item_check")) {
    return "Kit-only items cannot be sold separately.";
  }

  return null;
}

function productWriteError(error: SafeErrorLike, fallback: string): string {
  const mapped = mapProductWriteError(
    typeof error.message === "string" ? error.message : "",
  );

  return mapped ?? toSafeActionError(error, fallback);
}

async function fetchProductDetail(
  supabase: MastersClient,
  id: string,
): Promise<ActionResult<ProductDetail>> {
  const { data: product, error } = await supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load the product.") };
  }

  if (!product) {
    return { data: null, error: "Product not found." };
  }

  const { data: links, error: linksError } = await supabase
    .from("product_packaging_links")
    .select(PACKAGING_LINKS_SELECT)
    .eq("product_id", id)
    .order("created_at", { ascending: true });

  if (linksError) {
    return {
      data: null,
      error: toSafeActionError(linksError, "Could not load the product packaging links."),
    };
  }

  const { data: components, error: componentsError } = await supabase
    .from("kit_components")
    .select(KIT_COMPONENTS_SELECT)
    .eq("kit_product_id", id)
    .order("created_at", { ascending: true });

  if (componentsError) {
    return {
      data: null,
      error: toSafeActionError(componentsError, "Could not load the kit components."),
    };
  }

  return {
    data: {
      ...toProductListItem(product),
      packaging_links: (links ?? []).map(toPackagingLinkItem),
      kit_components: (components ?? []).map(toKitComponentItem),
    },
    error: null,
  };
}

export async function listProducts(
  filter: ProductFilter = {},
): Promise<ActionResult<ProductListItem[]>> {
  const parsed = productFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  let query = supabase
    .from("products")
    .select(PRODUCT_SELECT)
    .order("name", { ascending: true });

  const { product_type, is_active, is_sold_separately, search } = parsed.data;

  if (product_type) {
    query = query.eq("product_type", product_type);
  }

  if (is_active !== undefined) {
    query = query.eq("is_active", is_active);
  }

  if (is_sold_separately !== undefined) {
    query = query.eq("is_sold_separately", is_sold_separately);
  }

  if (search) {
    const term = sanitizeSearch(search);

    if (term) {
      query = query.or(`name.ilike.%${term}%,sku_code.ilike.%${term}%`);
    }
  }

  const { data, error } = await query;

  if (error) {
    return { data: null, error: toSafeActionError(error, "Could not load products.") };
  }

  return { data: (data ?? []).map(toProductListItem), error: null };
}

export async function getProductDetail(id: string): Promise<ActionResult<ProductDetail>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid product id." };
  }

  const supabase = await createClient();
  return fetchProductDetail(supabase, idParsed.data);
}

export async function createProduct(
  input: CreateProductInput,
): Promise<ActionResult<ProductDetail>> {
  const { packaging_links, kit_components, ...productFields } = input;

  const parsed = createProductSchema.safeParse(productFields);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const linksParsed = packagingLinksSchema.optional().safeParse(packaging_links);
  if (!linksParsed.success) {
    return { data: null, error: formatZodError(linksParsed.error) };
  }

  const componentsParsed = kitComponentsSchema.optional().safeParse(kit_components);
  if (!componentsParsed.success) {
    return { data: null, error: formatZodError(componentsParsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const productType = parsed.data.product_type ?? "single_product";

  const { data: created, error } = await supabase.rpc("create_product_with_links", {
    p_sku_code: parsed.data.sku_code,
    p_name: parsed.data.name,
    p_default_mrp: parsed.data.default_mrp,
    p_product_type: productType,
    p_is_sold_separately:
      parsed.data.is_sold_separately ?? (productType === "kit_only_item" ? false : true),
    p_kit_packing_mode:
      productType === "combo_kit" ? parsed.data.kit_packing_mode ?? null : null,
    p_reorder_point: parsed.data.reorder_point ?? 0,
    p_default_manufacturer_id: parsed.data.default_manufacturer_id ?? null,
    p_rupyz_product_id: parsed.data.rupyz_product_id ?? null,
    p_is_active: parsed.data.is_active ?? true,
    p_packaging_links: linksParsed.data ?? [],
    p_kit_components: componentsParsed.data ?? [],
  });

  if (error || !created) {
    return {
      data: null,
      error: error
        ? productWriteError(error, "Could not create product.")
        : "Could not create product.",
    };
  }

  return fetchProductDetail(supabase, created.id);
}

export async function updateProduct(
  id: string,
  input: ProductUpdateInput,
): Promise<ActionResult<ProductDetail>> {
  const idParsed = uuidSchema.safeParse(id);
  if (!idParsed.success) {
    return { data: null, error: "Invalid product id." };
  }

  const parsed = updateProductSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const payload: ProductUpdate = { ...parsed.data };

  if (parsed.data.kit_packing_mode !== undefined) {
    // Explicit value (including null): write exactly what the caller sent.
    payload.kit_packing_mode = parsed.data.kit_packing_mode;
  } else if (parsed.data.product_type !== undefined) {
    if (parsed.data.product_type === "combo_kit") {
      // Mode omitted while (re)asserting combo_kit: keep the stored mode.
      delete payload.kit_packing_mode;
    } else {
      // Downgrading away from combo_kit clears the stored mode.
      payload.kit_packing_mode = null;
    }
  } else {
    // Neither field provided: never touch the stored mode.
    delete payload.kit_packing_mode;
  }

  if (parsed.data.product_type === "kit_only_item") {
    payload.is_sold_separately = false;
  }

  const { data: updated, error } = await supabase
    .from("products")
    .update(payload)
    .eq("id", idParsed.data)
    .select("id")
    .maybeSingle();

  if (error) {
    if (
      error.message.includes("products_kit_packing_mode_check") &&
      parsed.data.product_type === "combo_kit" &&
      parsed.data.kit_packing_mode === undefined
    ) {
      return { data: null, error: "Combo kits require a kit packing mode." };
    }

    return { data: null, error: productWriteError(error, "Could not update product.") };
  }

  if (!updated) {
    return { data: null, error: "Product not found." };
  }

  return fetchProductDetail(supabase, updated.id);
}

export async function toggleProductActive(
  id: string,
  isActive: boolean,
): Promise<ActionResult<ProductDetail>> {
  if (typeof isActive !== "boolean") {
    return { data: null, error: "isActive must be a boolean." };
  }

  return updateProduct(id, { is_active: isActive });
}

export async function replaceProductPackagingLinks(
  productId: string,
  links: PackagingLinkInput[],
): Promise<ActionResult<ProductDetail>> {
  const idParsed = uuidSchema.safeParse(productId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid product id." };
  }

  const parsed = packagingLinksSchema.safeParse(links);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { error } = await supabase.rpc("replace_product_packaging_links", {
    p_product_id: idParsed.data,
    p_links: parsed.data,
  });

  if (error) {
    return {
      data: null,
      error: productWriteError(error, "Could not replace the product packaging links."),
    };
  }

  return fetchProductDetail(supabase, idParsed.data);
}

export async function replaceKitComponents(
  kitProductId: string,
  components: KitComponentInput[],
): Promise<ActionResult<ProductDetail>> {
  const idParsed = uuidSchema.safeParse(kitProductId);
  if (!idParsed.success) {
    return { data: null, error: "Invalid kit product id." };
  }

  const parsed = kitComponentsSchema.safeParse(components);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { error } = await supabase.rpc("replace_kit_components", {
    p_kit_product_id: idParsed.data,
    p_components: parsed.data,
  });

  if (error) {
    return {
      data: null,
      error: productWriteError(error, "Could not replace the kit components."),
    };
  }

  return fetchProductDetail(supabase, idParsed.data);
}
