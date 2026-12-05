import { z, type ZodError } from "zod";

import {
  orderChannelSchema,
  orderStatusSchema,
  uuidSchema,
} from "@/types/database";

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

/** Import-friendly optional date: blank spreadsheet cells become `null`. */
const optionalImportDateSchema = z
  .string()
  .trim()
  .refine(
    (value) => value === "" || isValidCalendarDate(value),
    "Use a real calendar date in YYYY-MM-DD format",
  )
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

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

/** Finite percentage 0–100 with at most two decimals. */
export const discountPctSchema = z
  .number()
  .refine(Number.isFinite, "Discount must be a finite number")
  .min(0, "Discount cannot be below 0")
  .max(100, "Discount cannot exceed 100")
  .refine(hasAtMostTwoDecimals, "Discount can have at most 2 decimal places");

const positiveInteger = (label: string, max = 1_000_000) =>
  z
    .number()
    .int(`${label} must be a whole number`)
    .positive(`${label} must be greater than zero`)
    .max(max, `${label} is too large`);

const nonNegativeInteger = (label: string, max = 1_000_000) =>
  z
    .number()
    .int(`${label} must be a whole number`)
    .min(0, `${label} cannot be negative`)
    .max(max, `${label} is too large`);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional();

/**
 * Builds a PostgREST `or=(...)` body for literal ILIKE searches.
 *
 * The pattern is escaped for PostgreSQL `ILIKE` (`\`, `%`, `_`), has control
 * characters stripped, escapes embedded double quotes, and is wrapped in
 * PostgREST double quotes. That makes parentheses / commas / EAN suffixes such
 * as `8906127050060(1)` search literally without breaking `.or(...)` syntax and
 * blocks filter injection.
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
// Filters
// ---------------------------------------------------------------------------
export const orderFilterSchema = z.object({
  channel: orderChannelSchema.optional(),
  status: orderStatusSchema.optional(),
  buyer_id: uuidSchema.optional(),
  fulfilled_from_location_id: uuidSchema.optional(),
  date_from: isoDateSchema.optional(),
  date_to: isoDateSchema.optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type OrderFilter = z.infer<typeof orderFilterSchema>;

export const channelSkuMappingFilterSchema = z.object({
  channel: orderChannelSchema.optional(),
  product_id: uuidSchema.optional(),
  is_active: z.boolean().optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type ChannelSkuMappingFilter = z.infer<typeof channelSkuMappingFilterSchema>;

// ---------------------------------------------------------------------------
// Order lines / create / pricing preview
// ---------------------------------------------------------------------------
export const orderPricingLineSchema = z
  .object({
    product_id: uuidSchema,
    billed_quantity: positiveInteger("Billed quantity"),
    free_quantity: nonNegativeInteger("Free quantity").optional(),
    unit_mrp: moneySchema.nullable().optional(),
    applied_offer_id: uuidSchema.nullable().optional(),
    extra_discount_pct: discountPctSchema.nullable().optional(),
    final_discount_pct: discountPctSchema.nullable().optional(),
  })
  .strict();

export type OrderPricingLine = z.infer<typeof orderPricingLineSchema>;

const orderItemsSchema = z
  .array(orderPricingLineSchema)
  .min(1, "Add at least one order line")
  .max(200, "Too many order lines");

export const previewOrderPricingSchema = z
  .object({
    buyer_id: uuidSchema,
    order_date: isoDateSchema.optional(),
    items: orderItemsSchema,
  })
  .strict();

export type PreviewOrderPricingInput = z.infer<typeof previewOrderPricingSchema>;

export const createOrderSchema = z
  .object({
    channel: orderChannelSchema,
    buyer_id: uuidSchema,
    fulfilled_from_location_id: uuidSchema,
    order_date: isoDateSchema.optional(),
    external_order_id: optionalText(200),
    external_shipment_id: optionalText(200),
    customer_name: optionalText(200),
    shipping_city: optionalText(120),
    awb_number: optionalText(120),
    notes: optionalText(2000),
    items: orderItemsSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    const marketplace = value.channel === "shopify"
      || value.channel === "amazon"
      || value.channel === "flipkart";

    if (marketplace && !value.external_order_id) {
      ctx.addIssue({
        code: "custom",
        path: ["external_order_id"],
        message: "Marketplace orders require an external order id",
      });
    }
  });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

// ---------------------------------------------------------------------------
// Cancel / dispatch
// ---------------------------------------------------------------------------
export const orderIdSchema = z.object({ order_id: uuidSchema }).strict();

export const cancelOrderSchema = z
  .object({
    order_id: uuidSchema,
    reason: z
      .string()
      .trim()
      .min(1, "A cancellation reason is required")
      .max(2000, "Cancellation reason must be 2000 characters or fewer"),
  })
  .strict();

export type CancelOrderInput = z.infer<typeof cancelOrderSchema>;

export const dispatchOrderBatchSchema = z
  .object({
    order_item_id: uuidSchema,
    product_id: uuidSchema,
    batch_id: uuidSchema,
    quantity: positiveInteger("Allocation quantity"),
  })
  .strict();

export type DispatchOrderBatch = z.infer<typeof dispatchOrderBatchSchema>;

export const dispatchOrderSchema = z
  .object({
    order_id: uuidSchema,
    allocations: z
      .array(dispatchOrderBatchSchema)
      .min(1, "Add at least one batch allocation")
      .max(500, "Too many batch allocations")
      .nullable()
      .optional(),
    awb_number: optionalText(120),
    notes: optionalText(2000),
  })
  .strict()
  .superRefine((value, ctx) => {
    const seen = new Set<string>();

    (value.allocations ?? []).forEach((allocation, index) => {
      const key = `${allocation.order_item_id}:${allocation.product_id}:${allocation.batch_id}`;

      if (seen.has(key)) {
        ctx.addIssue({
          code: "custom",
          path: ["allocations", index, "batch_id"],
          message: "Each order item / product / batch may only be allocated once",
        });
      }

      seen.add(key);
    });
  });

export type DispatchOrderInput = z.infer<typeof dispatchOrderSchema>;

// ---------------------------------------------------------------------------
// Channel SKU mappings
// ---------------------------------------------------------------------------
export const importableOrderChannelSchema = z.enum([
  "rupyz",
  "shopify",
  "amazon",
  "flipkart",
]);

export const createChannelSkuMappingSchema = z
  .object({
    channel: importableOrderChannelSchema,
    external_sku: z
      .string()
      .trim()
      .min(1, "An external SKU is required")
      .max(120, "External SKU must be 120 characters or fewer"),
    external_listing_id: optionalText(120),
    product_id: uuidSchema,
    pack_multiplier: positiveInteger("Pack multiplier", 10_000).optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

export type CreateChannelSkuMappingInput = z.infer<typeof createChannelSkuMappingSchema>;

export const updateChannelSkuMappingSchema = createChannelSkuMappingSchema.partial();

export type UpdateChannelSkuMappingInput = z.infer<typeof updateChannelSkuMappingSchema>;

// ---------------------------------------------------------------------------
// Multi-channel CSV / XLSX order importer
// ---------------------------------------------------------------------------
export const channelOrderImportRowSchema = z
  .object({
    external_order_id: z
      .string()
      .trim()
      .min(1, "An external order id is required")
      .max(200, "External order id must be 200 characters or fewer"),
    external_shipment_id: optionalText(200),
    external_sku: optionalText(120),
    external_listing_id: optionalText(120),
    rupyz_customer_id: optionalText(120),
    buyer_name: optionalText(200),
    quantity: positiveInteger("Quantity"),
    unit_mrp: moneySchema.nullable().optional(),
    customer_name: optionalText(200),
    shipping_city: optionalText(120),
    awb_number: optionalText(120),
    order_date: optionalImportDateSchema,
    notes: optionalText(2000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.external_sku && !value.external_listing_id) {
      ctx.addIssue({
        code: "custom",
        path: ["external_sku"],
        message: "Each row needs an external SKU or an external listing id",
      });
    }
  });

export type ChannelOrderImportRow = z.infer<typeof channelOrderImportRowSchema>;

export const importChannelOrdersSchema = z
  .object({
    channel: importableOrderChannelSchema,
    rows: z
      .array(channelOrderImportRowSchema)
      .min(1, "Upload at least one order row")
      .max(1000, "Import at most 1,000 rows per call"),
    dryRun: z.boolean().optional(),
  })
  .strict();

export type ImportChannelOrdersInput = z.infer<typeof importChannelOrdersSchema>;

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

/** Kept for callers that need a compact non-empty search term. */
export function sanitizeSearch(value: string): string {
  return value.replace(/[(),%_]/g, " ").trim();
}
