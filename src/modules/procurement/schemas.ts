import { z, type ZodError } from "zod";

import {
  itemTypeSchema,
  packagingCategorySchema,
  poStatusSchema,
  poTypeSchema,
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

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional();

/** At most two decimal places, tolerant of IEEE-754 noise (4.26 * 100). */
export function hasAtMostTwoDecimals(value: number): boolean {
  const cents = value * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}

const positiveInteger = (label: string) =>
  z
    .number()
    .int(`${label} must be a whole number`)
    .positive(`${label} must be greater than zero`)
    .max(1_000_000, `${label} is too large`);

export const moneySchema = z
  .number()
  .min(0, "Amount cannot be negative")
  .max(99_999_999.99, "Amount is too large")
  .refine(hasAtMostTwoDecimals, "Amount can have at most 2 decimal places");

export const gstPctSchema = z
  .number()
  .min(0, "GST cannot be negative")
  .max(100, "GST cannot exceed 100")
  .refine(hasAtMostTwoDecimals, "GST can have at most 2 decimal places");

/** Commas/parentheses would break PostgREST's `or=()` filter syntax. */
export function sanitizeSearch(value: string): string {
  return value.replace(/[(),%_]/g, " ").trim();
}

const limitSchema = z.number().int().min(1).max(500).optional();

// ---------------------------------------------------------------------------
// Purchase order line items
// ---------------------------------------------------------------------------
export const purchaseOrderItemInputSchema = z
  .object({
    item_id: uuidSchema,
    ordered_qty: positiveInteger("Ordered quantity"),
    unit_price: moneySchema,
    gst_pct: gstPctSchema.default(18),
    hsn_code: optionalText(20),
  })
  .strict();

export type PurchaseOrderItemInput = z.input<typeof purchaseOrderItemInputSchema>;

const purchaseOrderItemsSchema = z
  .array(purchaseOrderItemInputSchema)
  .min(1, "A purchase order needs at least one line item")
  .superRefine((items, ctx) => {
    const seen = new Set<string>();

    items.forEach((item, index) => {
      if (seen.has(item.item_id)) {
        ctx.addIssue({
          code: "custom",
          path: [index, "item_id"],
          message: "Each item may only appear once on a purchase order",
        });
      }

      seen.add(item.item_id);
    });
  });

export type PurchaseOrderItemsInput = z.input<typeof purchaseOrderItemsSchema>;

// ---------------------------------------------------------------------------
// Purchase orders
// ---------------------------------------------------------------------------
export const createPurchaseOrderSchema = z
  .object({
    po_type: poTypeSchema,
    supplier_id: uuidSchema,
    delivery_location_id: uuidSchema,
    order_date: isoDateSchema,
    expected_delivery_date: optionalIsoDateSchema,
    notes: optionalText(2000),
    items: purchaseOrderItemsSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    if (
      value.expected_delivery_date &&
      value.expected_delivery_date < value.order_date
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["expected_delivery_date"],
        message: "Expected delivery date must be on or after the order date",
      });
    }
  });

export type CreatePurchaseOrderInput = z.input<typeof createPurchaseOrderSchema>;

export const updateDraftPurchaseOrderSchema = z
  .object({
    order_date: isoDateSchema.optional(),
    expected_delivery_date: optionalIsoDateSchema,
    delivery_location_id: uuidSchema.optional(),
    notes: optionalText(2000),
  })
  .strict();

export type UpdateDraftPurchaseOrderInput = z.input<typeof updateDraftPurchaseOrderSchema>;

export const purchaseOrderFilterSchema = z.object({
  status: poStatusSchema.optional(),
  po_type: poTypeSchema.optional(),
  supplier_id: uuidSchema.optional(),
  delivery_location_id: uuidSchema.optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
});

export type PurchaseOrderFilter = z.infer<typeof purchaseOrderFilterSchema>;

// ---------------------------------------------------------------------------
// Packaging transfers
// ---------------------------------------------------------------------------
export const packagingTransferSchema = z
  .object({
    packaging_material_id: uuidSchema,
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

export type PackagingTransferInput = z.input<typeof packagingTransferSchema>;

export const packagingTransferHistoryFilterSchema = z.object({
  packaging_material_id: uuidSchema.optional(),
  location_id: uuidSchema.optional(),
  limit: limitSchema,
});

export type PackagingTransferHistoryFilter = z.infer<
  typeof packagingTransferHistoryFilterSchema
>;

export const factoryPackagingBalancesFilterSchema = z.object({
  supplier_id: uuidSchema.optional(),
  category: packagingCategorySchema.optional(),
  search: z.string().trim().max(200).optional(),
  only_in_stock: z.boolean().optional(),
  limit: limitSchema,
});

export type FactoryPackagingBalancesFilter = z.infer<
  typeof factoryPackagingBalancesFilterSchema
>;

// ---------------------------------------------------------------------------
// Factory packaging sufficiency
// ---------------------------------------------------------------------------
const sufficiencyItemSchema = z
  .object({
    product_id: uuidSchema,
    ordered_qty: positiveInteger("Ordered quantity"),
  })
  .strict();

export const factoryPackagingSufficiencyInputSchema = z.union([
  z
    .object({
      supplier_id: uuidSchema,
      items: z.array(sufficiencyItemSchema).min(1, "Add at least one product"),
    })
    .strict(),
  z.object({ purchase_order_id: uuidSchema }).strict(),
]);

export type FactoryPackagingSufficiencyInput = z.input<
  typeof factoryPackagingSufficiencyInputSchema
>;

// ---------------------------------------------------------------------------
// Reorder queue
// ---------------------------------------------------------------------------
export const reorderQueueFilterSchema = z.object({
  item_type: itemTypeSchema.optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
});

export type ReorderQueueFilter = z.infer<typeof reorderQueueFilterSchema>;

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
