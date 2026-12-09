import { z, type ZodError } from "zod";

import { itemTypeSchema, stockAdjustmentReasonSchema, uuidSchema } from "@/types/database";

// ---------------------------------------------------------------------------
// Reusable field rules
// ---------------------------------------------------------------------------
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Accepts only real calendar dates in `YYYY-MM-DD` form.
 *
 * Regex alone would let `2025-02-30` through, so the value is round-tripped
 * through `Date.UTC` and compared back.
 */
export function isValidCalendarDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }

  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));

  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarDate, "Use a real calendar date in YYYY-MM-DD format");

export const optionalIsoDateSchema = isoDateSchema.nullable().optional();

/** At most two decimal places, tolerant of IEEE-754 noise (4.26 * 100). */
export function hasAtMostTwoDecimals(value: number): boolean {
  const cents = value * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}

/** Finite, non-negative money with at most two decimals. */
export const moneySchema = z
  .number()
  .refine(Number.isFinite, "Amount must be a finite number")
  .min(0, "Amount cannot be negative")
  .max(99_999_999.99, "Amount is too large")
  .refine(hasAtMostTwoDecimals, "Amount can have at most 2 decimal places");

/** Finite money strictly greater than zero (batch MRP). */
export const positiveMoneySchema = z
  .number()
  .refine(Number.isFinite, "Amount must be a finite number")
  .min(0.01, "Amount must be greater than zero")
  .max(99_999_999.99, "Amount is too large")
  .refine(hasAtMostTwoDecimals, "Amount can have at most 2 decimal places");

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional();

const positiveInteger = (label: string) =>
  z
    .number()
    .int(`${label} must be a whole number`)
    .positive(`${label} must be greater than zero`)
    .max(1_000_000, `${label} is too large`);

/**
 * Legacy in-memory/PostgREST sanitiser kept for compatibility.
 *
 * Inventory searches no longer strip SKU characters: use
 * `buildPostgrestIlikeOr()` for `.or(...)` filters and compare
 * `search.trim().toLowerCase()` in memory so real EAN-13 codes such as
 * `8906127050060(1)` still match.
 */
export function sanitizeSearch(value: string): string {
  return value.replace(/[(),%_]/g, " ").trim();
}

/**
 * Builds a PostgREST `or=(...)` body for literal ILIKE searches.
 *
 * The pattern is escaped for PostgreSQL `ILIKE` (`\`, `%`, `_`), has control
 * characters stripped, escapes embedded double quotes, and is wrapped in
 * PostgREST double quotes. That makes parentheses / commas search literally
 * without breaking `.or(...)` syntax and blocks filter injection.
 */
export function buildPostgrestIlikeOr(columns: readonly string[], rawTerm: string): string {
  const escaped = rawTerm
    .trim()
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_")
    .replace(/"/g, '\\"');

  const pattern = `%${escaped}%`;

  return columns.map((column) => `${column}.ilike."${pattern}"`).join(",");
}

const limitSchema = z.number().int().min(1).max(500).optional();
const offsetSchema = z.number().int().min(0).optional();

// ---------------------------------------------------------------------------
// Inventory filters
// ---------------------------------------------------------------------------
export const inventoryLocationScopeSchema = z.enum(["main_office", "distributor", "all"]);
export const packagingLocationScopeSchema = z.enum(["all", "main_office", "manufacturer"]);
export const expiryWindowSchema = z.enum(["all", "expiring_60d", "expired"]);

export const finishedGoodsInventoryFilterSchema = z.object({
  location_id: uuidSchema.optional(),
  location_type: inventoryLocationScopeSchema.optional(),
  product_type: z.enum(["single_product", "kit_only_item", "combo_kit"]).optional(),
  expiry_window: expiryWindowSchema.optional(),
  /** Pre-cap filters: applied in SQL before the row window is built. */
  product_id: uuidSchema.optional(),
  batch_id: uuidSchema.optional(),
  only_in_stock: z.boolean().optional(),
  /** Alias of `only_in_stock: true` (FEFO drawers ask for positive rows only). */
  positive_only: z.boolean().optional(),
  low_stock_only: z.boolean().optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type FinishedGoodsInventoryFilter = z.infer<
  typeof finishedGoodsInventoryFilterSchema
>;

export const packagingInventoryFilterSchema = z.object({
  location_type: packagingLocationScopeSchema.optional(),
  location_id: uuidSchema.optional(),
  category: z
    .enum(["bottle", "cap", "dropper", "label", "box", "pouch", "other"])
    .optional(),
  only_in_stock: z.boolean().optional(),
  low_stock_only: z.boolean().optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type PackagingInventoryFilter = z.infer<typeof packagingInventoryFilterSchema>;

export const distributorInventoryFilterSchema = z.object({
  location_id: uuidSchema.optional(),
  buyer_id: uuidSchema.optional(),
  expiry_window: expiryWindowSchema.optional(),
  only_in_stock: z.boolean().optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type DistributorInventoryFilter = z.infer<
  typeof distributorInventoryFilterSchema
>;

export const stockMovementFilterSchema = z.object({
  location_id: uuidSchema.optional(),
  item_type: itemTypeSchema.optional(),
  item_id: uuidSchema.optional(),
  movement_type: z
    .enum([
      "opening_balance",
      "stock_in",
      "transfer_out",
      "transfer_in",
      "reserve",
      "dispatch",
      "packaging_used",
      "wastage",
      "damage",
      "adjustment",
    ])
    .optional(),
  date_from: isoDateSchema.optional(),
  date_to: isoDateSchema.optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type StockMovementFilter = z.infer<typeof stockMovementFilterSchema>;

// ---------------------------------------------------------------------------
// Distributor transfers
// ---------------------------------------------------------------------------
export const distributorTransferSchema = z
  .object({
    product_id: uuidSchema,
    batch_id: uuidSchema,
    from_location_id: uuidSchema,
    to_location_id: uuidSchema,
    quantity: positiveInteger("Transfer quantity"),
    notes: optionalText(2000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.from_location_id === value.to_location_id) {
      ctx.addIssue({
        code: "custom",
        path: ["to_location_id"],
        message: "Source and destination locations must differ",
      });
    }
  });

export type DistributorTransferInput = z.input<typeof distributorTransferSchema>;

export const distributorTransferHistoryFilterSchema = z.object({
  product_id: uuidSchema.optional(),
  location_id: uuidSchema.optional(),
  limit: limitSchema,
});

export type DistributorTransferHistoryFilter = z.infer<
  typeof distributorTransferHistoryFilterSchema
>;

// ---------------------------------------------------------------------------
// Pre-packed kit assembly
// ---------------------------------------------------------------------------
export const kitAssemblyPreviewInputSchema = z
  .object({
    kit_product_id: uuidSchema,
    quantity: positiveInteger("Assembly quantity"),
  })
  .strict();

export type KitAssemblyPreviewInput = z.input<typeof kitAssemblyPreviewInputSchema>;

export const kitComponentBatchInputSchema = z
  .object({
    component_product_id: uuidSchema,
    batch_id: uuidSchema,
    quantity: positiveInteger("Component quantity"),
  })
  .strict();

export type KitComponentBatchInput = z.input<typeof kitComponentBatchInputSchema>;

const componentBatchListSchema = z
  .array(kitComponentBatchInputSchema)
  .min(1, "Add at least one component batch allocation")
  .superRefine((items, ctx) => {
    const seen = new Set<string>();

    items.forEach((item, index) => {
      const key = `${item.component_product_id}:${item.batch_id}`;

      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "batch_id"],
          message: "Each component batch may only be allocated once",
        });
      }

      seen.add(key);
    });
  });

export const assemblePrepackedKitsSchema = z
  .object({
    kit_product_id: uuidSchema,
    location_id: uuidSchema,
    quantity: positiveInteger("Assembly quantity"),
    kit_batch_number: z
      .string()
      .trim()
      .min(1, "A kit batch number is required")
      .max(120, "Kit batch number must be 120 characters or fewer"),
    mfg_date: isoDateSchema,
    batch_mrp: positiveMoneySchema.nullable().optional(),
    component_batches: componentBatchListSchema,
    notes: optionalText(2000),
  })
  .strict();

export type AssemblePrepackedKitsInput = z.input<typeof assemblePrepackedKitsSchema>;

export const kitAssemblyFilterSchema = z.object({
  kit_product_id: uuidSchema.optional(),
  location_id: uuidSchema.optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type KitAssemblyFilter = z.infer<typeof kitAssemblyFilterSchema>;

// ---------------------------------------------------------------------------
// Manual Safety Gate #3 — stock adjustments
// ---------------------------------------------------------------------------
const rtoReasons = ["marketplace_rto_restock", "marketplace_rto_damaged"] as const;

export const adjustStockManuallySchema = z
  .object({
    location_id: uuidSchema,
    item_type: itemTypeSchema,
    item_id: uuidSchema,
    batch_id: uuidSchema.nullable().optional(),
    reason_code: stockAdjustmentReasonSchema,
    quantity: positiveInteger("Adjustment quantity"),
    notes: z
      .string()
      .trim()
      .min(1, "An inspection note is required for manual stock adjustments")
      .max(2000, "Notes must be 2000 characters or fewer"),
    external_reference: optionalText(120),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.item_type === "product" && !value.batch_id) {
      ctx.addIssue({
        code: "custom",
        path: ["batch_id"],
        message: "A product batch is required for product adjustments",
      });
    }

    if (value.item_type === "packaging" && value.batch_id) {
      ctx.addIssue({
        code: "custom",
        path: ["batch_id"],
        message: "Packaging adjustments cannot reference a product batch",
      });
    }

    if (rtoReasons.includes(value.reason_code as (typeof rtoReasons)[number])
      && value.item_type !== "product"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["item_type"],
        message: "Marketplace RTO inspections apply to finished products only",
      });
    }
  });

export type AdjustStockManuallyInput = z.input<typeof adjustStockManuallySchema>;

export const stockAdjustmentFilterSchema = z.object({
  location_id: uuidSchema.optional(),
  reason_code: stockAdjustmentReasonSchema.optional(),
  item_type: itemTypeSchema.optional(),
  /** Pre-cap filters: applied in SQL before `.range(start, end)`. */
  product_id: uuidSchema.optional(),
  batch_id: uuidSchema.optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type StockAdjustmentFilter = z.infer<typeof stockAdjustmentFilterSchema>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export function formatZodError(error: ZodError): string {
  return error.issues
    .map((issue) =>
      issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
    )
    .join("; ");
}
