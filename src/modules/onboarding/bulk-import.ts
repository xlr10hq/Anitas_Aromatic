"use server";

import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/modules/masters/auth";
import {
  createBuyerSchema,
  createPackagingMaterialSchema,
  createProductSchema,
  createSupplierSchema,
  formatZodError,
} from "@/modules/masters/schemas";
import type { ActionResult } from "@/modules/masters/types";
import { requireProcurementRole } from "@/modules/procurement/auth";
import { recentBatchesFilterSchema, type RecentBatchesFilter } from "@/modules/procurement/schemas";
import { toSafeActionError } from "@/modules/shared/errors";
import { fetchAllPages } from "@/modules/shared/pagination";
import { itemTypeSchema, uuidSchema } from "@/types/database";

import type {
  BulkImportInput,
  BulkImportResult,
  BulkRowResult,
  BulkRowStatus,
  BuyerImportRow,
  InitializeOpeningStockInput,
  InitializeOpeningStockResult,
  OpeningStockImportRow,
  PackagingImportRow,
  ProductImportRow,
  RecentBatchItem,
  SupplierImportRow,
} from "./types";

/** Trim Excel whitespace/BOM but never strip EAN variant suffixes like 8906127050060(1). */
function cleanText(value: string | null | undefined): string {
  return (value ?? "").replace(/^\uFEFF/, "").trim();
}

function normalizeKey(value: string): string {
  return cleanText(value).toLowerCase();
}

function toMessage(error: unknown): string {
  return toSafeActionError(error, "Unexpected import error.");
}

function pushResult(
  results: BulkRowResult[],
  rowNumber: number,
  status: BulkRowStatus,
  message: string,
): void {
  results.push({ rowNumber, status, message });
}

function summarise(rows: BulkRowResult[]): BulkImportResult {
  const summary = {
    total: rows.length,
    valid: 0,
    duplicate: 0,
    error: 0,
    imported: 0,
  };

  for (const row of rows) {
    summary[row.status] += 1;
  }

  return { rows, summary };
}

function isDuplicateOpeningStockError(error: { code?: string; message: string }): boolean {
  return (
    error.code === "23505" ||
    error.message.toLowerCase().includes("opening stock already exists") ||
    error.message.toLowerCase().includes("has already been initialized") ||
    error.message.toLowerCase().includes("duplicate key value")
  );
}

const optionalDateSchema = z
  .string()
  .trim()
  .refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value), "Use YYYY-MM-DD")
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

const openingStockSchema = z
  .object({
    p_location_id: uuidSchema,
    p_item_type: itemTypeSchema,
    p_item_id: uuidSchema,
    p_quantity: z.number().int("Quantity must be a whole number").positive("Quantity must be greater than zero"),
    p_batch_number: z.string().trim().nullable().optional(),
    p_manufacture_date: optionalDateSchema,
    p_expiry_date: optionalDateSchema,
    p_batch_mrp: z.number().positive("MRP must be greater than zero").nullable().optional(),
    p_notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

// ---------------------------------------------------------------------------
// Opening stock (single row)
// ---------------------------------------------------------------------------
export async function initializeOpeningStock(
  input: InitializeOpeningStockInput,
): Promise<ActionResult<InitializeOpeningStockResult>> {
  const parsed = openingStockSchema.safeParse(input);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const { data, error } = await supabase.rpc("initialize_opening_stock", parsed.data);

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not initialize the opening stock."),
    };
  }

  return { data, error: null };
}

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------
export async function importSuppliersBatch(
  input: BulkImportInput<SupplierImportRow>,
): Promise<ActionResult<BulkImportResult>> {
  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const results: BulkRowResult[] = [];
  const seenNames = new Set<string>();
  const dryRun = input.dryRun ?? false;

  for (const [index, raw] of input.rows.entries()) {
    const rowNumber = index + 2;
    try {
      const name = cleanText(raw.name);
      const parsed = createSupplierSchema.safeParse({
        name,
        supplier_type: raw.supplier_type,
        gstin: raw.gstin,
        contact_name: raw.contact_name,
        contact_email: raw.contact_email,
        phone: raw.phone,
        lead_time_days: raw.lead_time_days ?? undefined,
        is_active: raw.is_active,
      });

      if (!parsed.success) {
        pushResult(results, rowNumber, "error", formatZodError(parsed.error));
        continue;
      }

      const nameKey = normalizeKey(parsed.data.name);

      if (seenNames.has(nameKey)) {
        pushResult(results, rowNumber, "duplicate", "Supplier name appears more than once in this batch.");
        continue;
      }

      const existing = await supabase
        .from("suppliers")
        .select("id")
        .eq("name", parsed.data.name)
        .maybeSingle();

      if (existing.error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(existing.error, "Could not check whether this supplier already exists."),
        );
        continue;
      }

      if (existing.data) {
        pushResult(results, rowNumber, "duplicate", "Supplier already exists.");
        continue;
      }

      if (dryRun) {
        seenNames.add(nameKey);
        pushResult(results, rowNumber, "valid", "Ready to import.");
        continue;
      }

      const { error } = await supabase.from("suppliers").insert(parsed.data);

      if (error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(error, "Could not import this supplier."),
        );
        continue;
      }

      seenNames.add(nameKey);
      pushResult(results, rowNumber, "imported", "Imported.");
    } catch (error) {
      pushResult(results, rowNumber, "error", toMessage(error));
    }
  }

  return { data: summarise(results), error: null };
}

// ---------------------------------------------------------------------------
// Packaging materials
// ---------------------------------------------------------------------------
export async function importPackagingBatch(
  input: BulkImportInput<PackagingImportRow>,
): Promise<ActionResult<BulkImportResult>> {
  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const results: BulkRowResult[] = [];
  const seenCodes = new Set<string>();
  const dryRun = input.dryRun ?? false;

  for (const [index, raw] of input.rows.entries()) {
    const rowNumber = index + 2;
    try {
      const packagingCode = cleanText(raw.packaging_code);
      const name = cleanText(raw.name);
      const supplierName = cleanText(raw.default_supplier_name);
      let supplierId: string | null = null;

      if (supplierName) {
        const supplier = await supabase
          .from("suppliers")
          .select("id")
          .eq("name", supplierName)
          .maybeSingle();

        if (supplier.error) {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(
              supplier.error,
              "Could not resolve the default supplier for this packaging material.",
            ),
          );
          continue;
        }

        if (!supplier.data) {
          pushResult(results, rowNumber, "error", `Supplier "${supplierName}" was not found.`);
          continue;
        }

        supplierId = supplier.data.id;
      }

      const parsed = createPackagingMaterialSchema.safeParse({
        packaging_code: packagingCode,
        name,
        category: raw.category,
        unit_of_measure: raw.unit_of_measure,
        reorder_point: raw.reorder_point ?? undefined,
        default_supplier_id: supplierId,
        is_active: raw.is_active,
      });

      if (!parsed.success) {
        pushResult(results, rowNumber, "error", formatZodError(parsed.error));
        continue;
      }

      const codeKey = normalizeKey(parsed.data.packaging_code);

      if (seenCodes.has(codeKey)) {
        pushResult(
          results,
          rowNumber,
          "duplicate",
          "Packaging code appears more than once in this batch.",
        );
        continue;
      }

      const existing = await supabase
        .from("packaging_materials")
        .select("id")
        .eq("packaging_code", parsed.data.packaging_code)
        .maybeSingle();

      if (existing.error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(existing.error, "Could not check whether this packaging code already exists."),
        );
        continue;
      }

      if (existing.data) {
        pushResult(results, rowNumber, "duplicate", "Packaging code already exists.");
        continue;
      }

      if (dryRun) {
        seenCodes.add(codeKey);
        pushResult(results, rowNumber, "valid", "Ready to import.");
        continue;
      }

      const { error } = await supabase.from("packaging_materials").insert(parsed.data);

      if (error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(error, "Could not import this packaging material."),
        );
        continue;
      }

      seenCodes.add(codeKey);
      pushResult(results, rowNumber, "imported", "Imported.");
    } catch (error) {
      pushResult(results, rowNumber, "error", toMessage(error));
    }
  }

  return { data: summarise(results), error: null };
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------
export async function importProductsBatch(
  input: BulkImportInput<ProductImportRow>,
): Promise<ActionResult<BulkImportResult>> {
  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const results: BulkRowResult[] = [];
  const seenSkus = new Set<string>();
  const seenRupyzIds = new Set<string>();
  const dryRun = input.dryRun ?? false;

  for (const [index, raw] of input.rows.entries()) {
    const rowNumber = index + 2;
    try {
      const skuCode = cleanText(raw.sku_code);
      const name = cleanText(raw.name);
      const manufacturerName = cleanText(raw.default_manufacturer_name);
      let manufacturerId: string | null = null;

      if (manufacturerName) {
        const manufacturer = await supabase
          .from("suppliers")
          .select("id")
          .eq("name", manufacturerName)
          .eq("supplier_type", "manufacturer")
          .maybeSingle();

        if (manufacturer.error) {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(
              manufacturer.error,
              "Could not resolve the default manufacturer for this product.",
            ),
          );
          continue;
        }

        if (!manufacturer.data) {
          pushResult(
            results,
            rowNumber,
            "error",
            `Manufacturer "${manufacturerName}" was not found.`,
          );
          continue;
        }

        manufacturerId = manufacturer.data.id;
      }

      const parsed = createProductSchema.safeParse({
        sku_code: skuCode,
        name,
        product_type: raw.product_type,
        is_sold_separately: raw.is_sold_separately,
        kit_packing_mode: raw.kit_packing_mode,
        default_mrp: raw.default_mrp,
        reorder_point: raw.reorder_point ?? undefined,
        default_manufacturer_id: manufacturerId,
        rupyz_product_id: raw.rupyz_product_id,
        is_active: raw.is_active,
      });

      if (!parsed.success) {
        pushResult(results, rowNumber, "error", formatZodError(parsed.error));
        continue;
      }

      // PostgreSQL uniqueness on products is exact/case-sensitive for both
      // sku_code and rupyz_product_id (no lower() index), so match that here.
      const skuKey = parsed.data.sku_code;
      const rupyzId = parsed.data.rupyz_product_id ?? null;

      if (seenSkus.has(skuKey) || (rupyzId !== null && seenRupyzIds.has(rupyzId))) {
        pushResult(
          results,
          rowNumber,
          "duplicate",
          "SKU or Rupyz product id appears more than once in this batch.",
        );
        continue;
      }

      const existing = await supabase
        .from("products")
        .select("id")
        .eq("sku_code", skuKey)
        .maybeSingle();

      if (existing.error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(existing.error, "Could not check whether this SKU already exists."),
        );
        continue;
      }

      if (existing.data) {
        pushResult(results, rowNumber, "duplicate", "SKU already exists.");
        continue;
      }

      if (rupyzId) {
        const existingRupyz = await supabase
          .from("products")
          .select("id")
          .eq("rupyz_product_id", rupyzId)
          .maybeSingle();

        if (existingRupyz.error) {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(
              existingRupyz.error,
              "Could not check whether this Rupyz product id already exists.",
            ),
          );
          continue;
        }

        if (existingRupyz.data) {
          pushResult(results, rowNumber, "duplicate", "Rupyz product id already exists.");
          continue;
        }
      }

      if (dryRun) {
        seenSkus.add(skuKey);
        if (rupyzId) {
          seenRupyzIds.add(rupyzId);
        }
        pushResult(results, rowNumber, "valid", "Ready to import.");
        continue;
      }

      const productType = parsed.data.product_type ?? "single_product";

      const { error } = await supabase.rpc("create_product_with_links", {
        p_sku_code: parsed.data.sku_code,
        p_name: parsed.data.name,
        p_default_mrp: parsed.data.default_mrp,
        p_product_type: productType,
        p_is_sold_separately:
          parsed.data.is_sold_separately ?? (productType === "kit_only_item" ? false : true),
        p_kit_packing_mode:
          productType === "combo_kit" ? parsed.data.kit_packing_mode ?? null : null,
        p_reorder_point: parsed.data.reorder_point ?? 0,
        p_default_manufacturer_id: manufacturerId,
        p_rupyz_product_id: parsed.data.rupyz_product_id ?? null,
        p_is_active: parsed.data.is_active ?? true,
        p_packaging_links: [],
        p_kit_components: [],
      });

      if (error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(error, "Could not import this product."),
        );
        continue;
      }

      seenSkus.add(skuKey);
      if (rupyzId) {
        seenRupyzIds.add(rupyzId);
      }
      pushResult(results, rowNumber, "imported", "Imported.");
    } catch (error) {
      pushResult(results, rowNumber, "error", toMessage(error));
    }
  }

  return { data: summarise(results), error: null };
}

// ---------------------------------------------------------------------------
// Buyers
// ---------------------------------------------------------------------------
export async function importBuyersBatch(
  input: BulkImportInput<BuyerImportRow>,
): Promise<ActionResult<BulkImportResult>> {
  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const results: BulkRowResult[] = [];
  const seenCustomerIds = new Set<string>();
  const seenCompanyNames = new Set<string>();
  const dryRun = input.dryRun ?? false;

  for (const [index, raw] of input.rows.entries()) {
    const rowNumber = index + 2;
    try {
      const companyName = cleanText(raw.company_name);
      const parsed = createBuyerSchema.safeParse({
        company_name: companyName,
        rupyz_customer_id: raw.rupyz_customer_id,
        buyer_type: raw.buyer_type,
        gstin: raw.gstin,
        base_discount_pct: raw.base_discount_pct ?? undefined,
        payment_terms: raw.payment_terms,
        area_beat: raw.area_beat,
        city: raw.city,
        state: raw.state,
        contact_person: raw.contact_person,
        phone: raw.phone,
        email: raw.email,
        is_active: raw.is_active,
      });

      if (!parsed.success) {
        pushResult(results, rowNumber, "error", formatZodError(parsed.error));
        continue;
      }

      const companyKey = normalizeKey(parsed.data.company_name);
      const customerId = parsed.data.rupyz_customer_id ?? null;
      const customerKey = customerId ? normalizeKey(customerId) : null;

      if (
        seenCompanyNames.has(companyKey) ||
        (customerKey !== null && seenCustomerIds.has(customerKey))
      ) {
        pushResult(
          results,
          rowNumber,
          "duplicate",
          "Buyer company name or Rupyz customer id appears more than once in this batch.",
        );
        continue;
      }

      if (customerId) {
        const existingCustomer = await supabase
          .from("buyers")
          .select("id")
          .eq("rupyz_customer_id", customerId)
          .maybeSingle();

        if (existingCustomer.error) {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(
              existingCustomer.error,
              "Could not check whether this Rupyz customer id already exists.",
            ),
          );
          continue;
        }

        if (existingCustomer.data) {
          pushResult(results, rowNumber, "duplicate", "Rupyz customer id already exists.");
          continue;
        }
      }

      const existing = await supabase
        .from("buyers")
        .select("id")
        .eq("company_name", parsed.data.company_name)
        .maybeSingle();

      if (existing.error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(
            existing.error,
            "Could not check whether this buyer already exists.",
          ),
        );
        continue;
      }

      if (existing.data) {
        pushResult(results, rowNumber, "duplicate", "Buyer already exists.");
        continue;
      }

      if (dryRun) {
        seenCompanyNames.add(companyKey);
        if (customerKey !== null) {
          seenCustomerIds.add(customerKey);
        }
        pushResult(results, rowNumber, "valid", "Ready to import.");
        continue;
      }

      const { error } = await supabase.from("buyers").insert(parsed.data);

      if (error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(error, "Could not import this buyer."),
        );
        continue;
      }

      seenCompanyNames.add(companyKey);
      if (customerKey !== null) {
        seenCustomerIds.add(customerKey);
      }
      pushResult(results, rowNumber, "imported", "Imported.");
    } catch (error) {
      pushResult(results, rowNumber, "error", toMessage(error));
    }
  }

  return { data: summarise(results), error: null };
}

// ---------------------------------------------------------------------------
// Opening stock
// ---------------------------------------------------------------------------
export async function importOpeningStockBatch(
  input: BulkImportInput<OpeningStockImportRow>,
): Promise<ActionResult<BulkImportResult>> {
  const supabase = await createClient();
  const denied = await requireAdmin(supabase);
  if (denied) {
    return { data: null, error: denied };
  }

  const results: BulkRowResult[] = [];
  const seenSlots = new Set<string>();
  const seenBatches = new Map<string, { expiry: string; mrp: number }>();
  const dryRun = input.dryRun ?? false;

  for (const [index, raw] of input.rows.entries()) {
    const rowNumber = index + 2;
    try {
      if (raw.item_type !== "product" && raw.item_type !== "packaging") {
        pushResult(results, rowNumber, "error", "item_type must be product or packaging.");
        continue;
      }

      if (!Number.isInteger(raw.quantity) || raw.quantity <= 0) {
        pushResult(results, rowNumber, "error", "Quantity must be a whole number greater than zero.");
        continue;
      }

      const locationName = cleanText(raw.location_name);
      const locations = await supabase
        .from("storage_locations")
        .select("id")
        .eq("name", locationName)
        .eq("is_active", true)
        .limit(2);

      if (locations.error) {
        pushResult(
          results,
          rowNumber,
          "error",
          toSafeActionError(locations.error, "Could not look up the storage location for this row."),
        );
        continue;
      }

      if (!locations.data || locations.data.length === 0) {
        pushResult(
          results,
          rowNumber,
          "error",
          `Storage location "${locationName}" was not found or is inactive.`,
        );
        continue;
      }

      if (locations.data.length > 1) {
        pushResult(
          results,
          rowNumber,
          "error",
          `Multiple active storage locations are named "${locationName}"; disambiguate the sheet.`,
        );
        continue;
      }

      const locationId = locations.data[0].id;

      let itemId: string;
      let batchId: string | null = null;
      let batchNumber: string | null = null;
      let manufactureDate: string | null = null;
      let expiryDate: string | null = null;
      let batchMrp: number | null = null;
      let batchKey: string | null = null;
      let newBatchExpiry: string | null = null;
      let newBatchMrp: number | null = null;

      if (raw.item_type === "product") {
        const skuCode = cleanText(raw.sku_code);
        const product = await supabase
          .from("products")
          .select("id, is_active, product_type, kit_packing_mode, default_mrp")
          .eq("sku_code", skuCode)
          .maybeSingle();

        if (product.error) {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(product.error, "Could not look up the product for this row."),
          );
          continue;
        }

        if (!product.data) {
          pushResult(results, rowNumber, "error", `Product "${skuCode}" was not found.`);
          continue;
        }

        if (!product.data.is_active) {
          pushResult(results, rowNumber, "error", `Product "${skuCode}" is inactive.`);
          continue;
        }

        if (
          product.data.product_type === "combo_kit" &&
          product.data.kit_packing_mode === "pack_on_order"
        ) {
          pushResult(
            results,
            rowNumber,
            "error",
            "Pack-on-order combo kits cannot hold opening stock.",
          );
          continue;
        }

        batchNumber = cleanText(raw.batch_number) || null;
        expiryDate = cleanText(raw.expiry_date) || null;
        manufactureDate = cleanText(raw.manufacture_date) || null;
        batchMrp = raw.batch_mrp ?? null;

        if (!batchNumber) {
          pushResult(results, rowNumber, "error", "Batch number is required for products.");
          continue;
        }

        if (!expiryDate) {
          pushResult(results, rowNumber, "error", "Expiry date is required for products.");
          continue;
        }

        if (manufactureDate && expiryDate <= manufactureDate) {
          pushResult(results, rowNumber, "error", "Expiry date must be after the manufacture date.");
          continue;
        }

        itemId = product.data.id;

        batchKey = `${itemId}:${batchNumber}`;
        const existingBatch = await supabase
          .from("batches")
          .select("id, expiry_date, batch_mrp")
          .eq("product_id", itemId)
          .eq("batch_number", batchNumber)
          .maybeSingle();

        if (existingBatch.error) {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(existingBatch.error, "Could not look up the batch for this row."),
          );
          continue;
        }

        const seenBatch = seenBatches.get(batchKey);
        const knownBatch = existingBatch.data
          ? {
              id: existingBatch.data.id,
              expiry: existingBatch.data.expiry_date,
              mrp: Number(existingBatch.data.batch_mrp),
            }
          : seenBatch;

        if (knownBatch) {
          if (knownBatch.expiry !== expiryDate) {
            pushResult(
              results,
              rowNumber,
              "error",
              `Batch "${batchNumber}" already exists with expiry ${knownBatch.expiry}.`,
            );
            continue;
          }

          if (
            raw.batch_mrp !== undefined &&
            raw.batch_mrp !== null &&
            Number(raw.batch_mrp) !== Number(knownBatch.mrp)
          ) {
            pushResult(
              results,
              rowNumber,
              "error",
              `Batch "${batchNumber}" already exists with MRP ${knownBatch.mrp}.`,
            );
            continue;
          }

          // Omitted MRP (or a matching explicit MRP): inherit the known price.
          batchId = existingBatch.data?.id ?? null;
        } else {
          const effectiveMrp = raw.batch_mrp ?? product.data.default_mrp;

          if (effectiveMrp == null || effectiveMrp <= 0) {
            pushResult(results, rowNumber, "error", "Batch MRP must be greater than zero.");
            continue;
          }

          newBatchExpiry = expiryDate;
          newBatchMrp = Number(effectiveMrp);

          batchId = null;
        }
      } else {
        if (
          raw.batch_number != null ||
          raw.manufacture_date != null ||
          raw.expiry_date != null ||
          raw.batch_mrp != null
        ) {
          pushResult(
            results,
            rowNumber,
            "error",
            "Packaging is not batch-tracked; batch fields must be empty.",
          );
          continue;
        }

        const packagingCode = cleanText(raw.packaging_code);
        const material = await supabase
          .from("packaging_materials")
          .select("id, is_active")
          .eq("packaging_code", packagingCode)
          .maybeSingle();

        if (material.error) {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(
              material.error,
              "Could not look up the packaging material for this row.",
            ),
          );
          continue;
        }

        if (!material.data) {
          pushResult(
            results,
            rowNumber,
            "error",
            `Packaging material "${packagingCode}" was not found.`,
          );
          continue;
        }

        if (!material.data.is_active) {
          pushResult(
            results,
            rowNumber,
            "error",
            `Packaging material "${packagingCode}" is inactive.`,
          );
          continue;
        }

        itemId = material.data.id;
      }

      const slotKey = `${locationId}:${raw.item_type}:${itemId}:${batchNumber ?? ""}`;

      if (seenSlots.has(slotKey)) {
        pushResult(
          results,
          rowNumber,
          "duplicate",
          "Opening stock for this item/location/batch appears more than once in this batch.",
        );
        continue;
      }

      // Duplicate = this exact slot already has an opening_balance ledger row.
      // Using the append-only ledger means a depleted (on_hand = 0) slot is
      // still correctly rejected on re-import.
      if (!(raw.item_type === "product" && batchId === null)) {
        let ledgerQuery = supabase
          .from("stock_movements")
          .select("id")
          .eq("item_type", raw.item_type)
          .eq("item_id", itemId)
          .eq("location_id", locationId)
          .eq("movement_type", "opening_balance")
          .limit(1);

        if (batchId) {
          ledgerQuery = ledgerQuery.eq("batch_id", batchId);
        } else {
          ledgerQuery = ledgerQuery.is("batch_id", null);
        }

        const ledger = await ledgerQuery.maybeSingle();

        if (ledger.error) {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(
              ledger.error,
              "Could not check whether this opening stock already exists.",
            ),
          );
          continue;
        }

        if (ledger.data) {
          pushResult(
            results,
            rowNumber,
            "duplicate",
            "Opening stock already exists for this item/location/batch.",
          );
          continue;
        }
      }

      if (dryRun) {
        seenSlots.add(slotKey);
        if (batchKey !== null && newBatchExpiry !== null && newBatchMrp !== null) {
          seenBatches.set(batchKey, { expiry: newBatchExpiry, mrp: newBatchMrp });
        }
        pushResult(results, rowNumber, "valid", "Ready to import.");
        continue;
      }

      const { error } = await supabase.rpc("initialize_opening_stock", {
        p_location_id: locationId,
        p_item_type: raw.item_type,
        p_item_id: itemId,
        p_quantity: raw.quantity,
        p_batch_number: raw.item_type === "product" ? batchNumber : null,
        p_manufacture_date: raw.item_type === "product" ? manufactureDate : null,
        p_expiry_date: raw.item_type === "product" ? expiryDate : null,
        p_batch_mrp: raw.item_type === "product" ? batchMrp : null,
        p_notes: cleanText(raw.notes) || "Bulk opening stock import",
      });

      if (error) {
        if (isDuplicateOpeningStockError(error)) {
          pushResult(
            results,
            rowNumber,
            "duplicate",
            "Opening stock already exists for this item/location/batch.",
          );
        } else {
          pushResult(
            results,
            rowNumber,
            "error",
            toSafeActionError(error, "Could not import this opening stock row."),
          );
        }
        continue;
      }

      seenSlots.add(slotKey);
      if (batchKey !== null && newBatchExpiry !== null && newBatchMrp !== null) {
        seenBatches.set(batchKey, { expiry: newBatchExpiry, mrp: newBatchMrp });
      }
      pushResult(results, rowNumber, "imported", "Imported.");
    } catch (error) {
      pushResult(results, rowNumber, "error", toMessage(error));
    }
  }

  return { data: summarise(results), error: null };
}

// ---------------------------------------------------------------------------
// Recent opening stock — /onboarding "Recently initialized"
// ---------------------------------------------------------------------------
/**
 * Newest `opening_balance` ledger entries joined with their location, item
 * code/name and (for products) batch number / mfg / expiry / MRP.
 *
 * Admin / editor only. Returns `[]` (never `null`) when nothing has been
 * initialized yet.
 */
export async function listRecentBatches(
  filter: RecentBatchesFilter = {},
): Promise<ActionResult<RecentBatchItem[]>> {
  const parsed = recentBatchesFilterSchema.safeParse(filter);
  if (!parsed.success) {
    return { data: null, error: formatZodError(parsed.error) };
  }

  const supabase = await createClient();
  const access = await requireProcurementRole(supabase, ["admin", "editor"]);
  if (access.error) {
    return { data: null, error: access.error };
  }

  let query = supabase
    .from("stock_movements")
    .select("id,item_type,item_id,batch_id,location_id,quantity_change,created_by,created_at")
    .eq("movement_type", "opening_balance")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(parsed.data.limit ?? 20);

  if (parsed.data.location_id) {
    query = query.eq("location_id", parsed.data.location_id);
  }

  const { data: movements, error } = await query;

  if (error) {
    return {
      data: null,
      error: toSafeActionError(error, "Could not load the recent opening stock entries."),
    };
  }

  if (!movements || movements.length === 0) {
    return { data: [], error: null };
  }

  const productIds = Array.from(
    new Set(
      movements.filter((row) => row.item_type === "product").map((row) => row.item_id),
    ),
  );
  const packagingIds = Array.from(
    new Set(
      movements.filter((row) => row.item_type === "packaging").map((row) => row.item_id),
    ),
  );
  const batchIds = Array.from(
    new Set(
      movements
        .map((row) => row.batch_id)
        .filter((value): value is string => typeof value === "string"),
    ),
  );
  const locationIds = Array.from(new Set(movements.map((row) => row.location_id)));
  const userIds = Array.from(
    new Set(
      movements
        .map((row) => row.created_by)
        .filter((value): value is string => typeof value === "string"),
    ),
  );

  const productById = new Map<string, { code: string; name: string }>();

  if (productIds.length > 0) {
    const { data, error: productsError } = await supabase
      .from("products")
      .select("id,sku_code,name")
      .in("id", productIds);

    if (productsError) {
      return {
        data: null,
        error: toSafeActionError(productsError, "Could not load the products for recent batches."),
      };
    }

    for (const product of data ?? []) {
      productById.set(product.id, { code: product.sku_code, name: product.name });
    }
  }

  const packagingById = new Map<
    string,
    { code: string; name: string; unit_of_measure: string }
  >();

  if (packagingIds.length > 0) {
    const { data, error: packagingError } = await supabase
      .from("packaging_materials")
      .select("id,packaging_code,name,unit_of_measure")
      .in("id", packagingIds);

    if (packagingError) {
      return {
        data: null,
        error: toSafeActionError(
          packagingError,
          "Could not load the packaging materials for recent batches.",
        ),
      };
    }

    for (const material of data ?? []) {
      packagingById.set(material.id, {
        code: material.packaging_code,
        name: material.name,
        unit_of_measure: material.unit_of_measure,
      });
    }
  }

  const batchById = new Map<
    string,
    {
      batch_number: string;
      mfg_date: string | null;
      expiry_date: string;
      batch_mrp: number;
    }
  >();

  if (batchIds.length > 0) {
    const { data, error: batchesError } = await supabase
      .from("batches")
      .select("id,batch_number,mfg_date,expiry_date,batch_mrp")
      .in("id", batchIds);

    if (batchesError) {
      return {
        data: null,
        error: toSafeActionError(batchesError, "Could not load the batches for recent batches."),
      };
    }

    for (const batch of data ?? []) {
      batchById.set(batch.id, batch);
    }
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
        "Could not load the locations for recent batches.",
      ),
    };
  }

  const locationNameById = new Map((locations ?? []).map((row) => [row.id, row.name] as const));

  const userNameById = new Map<string, string>();

  if (userIds.length > 0) {
    const { data: users } = await supabase.from("users").select("id,full_name").in("id", userIds);

    for (const user of users ?? []) {
      if (user.full_name) {
        userNameById.set(user.id, user.full_name);
      }
    }
  }

  const rows: RecentBatchItem[] = movements.map((row) => {
    const product = row.item_type === "product" ? productById.get(row.item_id) : undefined;
    const material = row.item_type === "packaging" ? packagingById.get(row.item_id) : undefined;
    const batch = row.batch_id ? batchById.get(row.batch_id) : undefined;

    return {
      stock_movement_id: row.id,
      location_id: row.location_id,
      location_name: locationNameById.get(row.location_id) ?? null,
      item_type: row.item_type,
      item_id: row.item_id,
      item_code: product?.code ?? material?.code ?? null,
      item_name: product?.name ?? material?.name ?? null,
      unit_of_measure: material?.unit_of_measure ?? (product ? "pcs" : null),
      batch_id: row.batch_id,
      batch_number: batch?.batch_number ?? null,
      mfg_date: batch?.mfg_date ?? null,
      expiry_date: batch?.expiry_date ?? null,
      batch_mrp: batch?.batch_mrp ?? null,
      quantity: row.quantity_change,
      created_by: row.created_by,
      created_by_name: row.created_by ? (userNameById.get(row.created_by) ?? null) : null,
      created_at: row.created_at,
    };
  });

  return { data: rows, error: null };
}
