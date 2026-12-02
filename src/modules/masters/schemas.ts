import { z, type ZodError } from "zod";

import {
  buyerTypeSchema,
  kitPackingModeSchema,
  locationTypeSchema,
  offerTypeSchema,
  packagingCategorySchema,
  productTypeSchema,
  supplierTypeSchema,
  uuidSchema,
} from "@/types/database";

// ---------------------------------------------------------------------------
// Reusable field rules
// ---------------------------------------------------------------------------
/** Indian GSTIN: 2-digit state + 5-letter PAN + 4 digits + entity + Z + check. */
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const requiredText = (max: number) =>
  z.string().trim().min(1, "Required").max(max, `Must be ${max} characters or fewer`);

/** Empty strings from forms become NULL; whitespace is trimmed. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional();

/** Optional, but must be a valid GSTIN when non-empty. */
const optionalGstin = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .refine(
    (value) => value === "" || GSTIN_REGEX.test(value),
    "Invalid GSTIN — expected 15 characters, e.g. 27AAECS1234F1Z5",
  )
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

const optionalEmail = z
  .string()
  .trim()
  .max(255, "Must be 255 characters or fewer")
  .refine(
    (value) => value === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
    "Invalid email address",
  )
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

const nonNegativeInt = (label: string) =>
  z
    .number()
    .int(`${label} must be a whole number`)
    .min(0, `${label} cannot be negative`);

// ---------------------------------------------------------------------------
// Storage locations
// ---------------------------------------------------------------------------
export const createStorageLocationSchema = z
  .object({
    name: requiredText(200),
    location_type: locationTypeSchema,
    city: optionalText(120),
    address: optionalText(500),
    is_active: z.boolean().optional(),
  })
  .strict();

export const updateStorageLocationSchema = createStorageLocationSchema.partial();

export const storageLocationFilterSchema = z.object({
  location_type: locationTypeSchema.optional(),
  is_active: z.boolean().optional(),
  search: z.string().trim().max(200).optional(),
});

export type StorageLocationInput = z.input<typeof createStorageLocationSchema>;
export type StorageLocationUpdateInput = z.input<typeof updateStorageLocationSchema>;
export type StorageLocationFilter = z.infer<typeof storageLocationFilterSchema>;

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------
export const createSupplierSchema = z
  .object({
    name: requiredText(200),
    supplier_type: supplierTypeSchema,
    gstin: optionalGstin,
    contact_name: optionalText(200),
    contact_email: optionalEmail,
    phone: optionalText(30),
    lead_time_days: nonNegativeInt("Lead time").optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

export const updateSupplierSchema = createSupplierSchema.partial();

export const supplierFilterSchema = z.object({
  supplier_type: supplierTypeSchema.optional(),
  is_active: z.boolean().optional(),
  search: z.string().trim().max(200).optional(),
});

export type SupplierInput = z.input<typeof createSupplierSchema>;
export type SupplierUpdateInput = z.input<typeof updateSupplierSchema>;
export type SupplierFilter = z.infer<typeof supplierFilterSchema>;

// ---------------------------------------------------------------------------
// Packaging materials
// ---------------------------------------------------------------------------
export const createPackagingMaterialSchema = z
  .object({
    packaging_code: z
      .string()
      .trim()
      .min(1, "Required")
      .max(60, "Must be 60 characters or fewer"),
    name: requiredText(200),
    category: packagingCategorySchema,
    unit_of_measure: z
      .string()
      .trim()
      .min(1, "Required")
      .max(20, "Must be 20 characters or fewer")
      .optional(),
    reorder_point: nonNegativeInt("Reorder point").optional(),
    default_supplier_id: uuidSchema.nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

export const updatePackagingMaterialSchema = createPackagingMaterialSchema.partial();

export const packagingMaterialFilterSchema = z.object({
  category: packagingCategorySchema.optional(),
  is_active: z.boolean().optional(),
  default_supplier_id: uuidSchema.optional(),
  search: z.string().trim().max(200).optional(),
});

export type PackagingMaterialInput = z.input<typeof createPackagingMaterialSchema>;
export type PackagingMaterialUpdateInput = z.input<typeof updatePackagingMaterialSchema>;
export type PackagingMaterialFilter = z.infer<typeof packagingMaterialFilterSchema>;

// ---------------------------------------------------------------------------
// Products / packaging BOM / kit components
// ---------------------------------------------------------------------------
const productFieldsSchema = z
  .object({
    sku_code: z
      .string()
      .trim()
      .min(1, "Required")
      .max(60, "Must be 60 characters or fewer"),
    rupyz_product_id: optionalText(120),
    name: requiredText(200),
    product_type: productTypeSchema.optional(),
    is_sold_separately: z.boolean().optional(),
    kit_packing_mode: kitPackingModeSchema.nullable().optional(),
    default_mrp: z
      .number()
      .min(0, "MRP cannot be negative")
      .max(99_999_999.99, "MRP is too large"),
    reorder_point: nonNegativeInt("Reorder point").optional(),
    default_manufacturer_id: uuidSchema.nullable().optional(),
    is_active: z.boolean().optional(),
  })
  .strict();

export const createProductSchema = productFieldsSchema.superRefine((value, ctx) => {
  const productType = value.product_type ?? "single_product";

  if (productType === "combo_kit" && !value.kit_packing_mode) {
    ctx.addIssue({
      code: "custom",
      path: ["kit_packing_mode"],
      message: "Combo kits require a kit packing mode.",
    });
  }

  if (productType !== "combo_kit" && value.kit_packing_mode) {
    ctx.addIssue({
      code: "custom",
      path: ["kit_packing_mode"],
      message: "Only combo kits may have a kit packing mode.",
    });
  }

  if (productType === "kit_only_item" && value.is_sold_separately === true) {
    ctx.addIssue({
      code: "custom",
      path: ["is_sold_separately"],
      message: "Kit-only items cannot be sold separately.",
    });
  }
});

export const updateProductSchema = productFieldsSchema.partial().superRefine((value, ctx) => {
  // `undefined` means "keep the existing kit_packing_mode". Only an explicit
  // null while setting combo_kit is invalid; updateProduct merges against the
  // stored row before writing.
  if (value.product_type === "combo_kit" && value.kit_packing_mode === null) {
    ctx.addIssue({
      code: "custom",
      path: ["kit_packing_mode"],
      message: "Combo kits require a kit packing mode; omit the field to keep the existing mode.",
    });
  }

  if (value.product_type && value.product_type !== "combo_kit" && value.kit_packing_mode) {
    ctx.addIssue({
      code: "custom",
      path: ["kit_packing_mode"],
      message: "Only combo kits may have a kit packing mode.",
    });
  }

  if (value.product_type === "kit_only_item" && value.is_sold_separately === true) {
    ctx.addIssue({
      code: "custom",
      path: ["is_sold_separately"],
      message: "Kit-only items cannot be sold separately.",
    });
  }
});

export const packagingLinkItemSchema = z
  .object({
    packaging_material_id: uuidSchema,
    qty_per_unit: z
      .number()
      .int("Quantity must be a whole number")
      .positive("Quantity must be greater than zero"),
  })
  .strict();

export const packagingLinksSchema = z.array(packagingLinkItemSchema);

export const kitComponentItemSchema = z
  .object({
    component_product_id: uuidSchema,
    qty_per_kit: z
      .number()
      .int("Quantity must be a whole number")
      .positive("Quantity must be greater than zero"),
  })
  .strict();

export const kitComponentsSchema = z.array(kitComponentItemSchema);

export const productFilterSchema = z.object({
  product_type: productTypeSchema.optional(),
  is_active: z.boolean().optional(),
  is_sold_separately: z.boolean().optional(),
  search: z.string().trim().max(200).optional(),
});

export type ProductInput = z.input<typeof createProductSchema>;
export type ProductUpdateInput = z.input<typeof updateProductSchema>;
export type ProductFilter = z.infer<typeof productFilterSchema>;
export type PackagingLinkInput = z.input<typeof packagingLinkItemSchema>;
export type KitComponentInput = z.input<typeof kitComponentItemSchema>;
export type CreateProductInput = ProductInput & {
  packaging_links?: PackagingLinkInput[];
  kit_components?: KitComponentInput[];
};

// ---------------------------------------------------------------------------
// Buyers
// ---------------------------------------------------------------------------
export const createBuyerSchema = z
  .object({
    company_name: requiredText(200),
    rupyz_customer_id: optionalText(120),
    buyer_type: buyerTypeSchema,
    gstin: optionalGstin,
    base_discount_pct: z.number().min(0, "Discount cannot be negative").max(100, "Discount cannot exceed 100").optional(),
    payment_terms: optionalText(100),
    area_beat: optionalText(100),
    city: optionalText(100),
    state: optionalText(100),
    contact_person: optionalText(200),
    phone: optionalText(30),
    email: optionalEmail,
    is_active: z.boolean().optional(),
  })
  .strict();

export const updateBuyerSchema = createBuyerSchema.partial();

export const buyerFilterSchema = z.object({
  buyer_type: buyerTypeSchema.optional(),
  is_active: z.boolean().optional(),
  area_beat: z.string().trim().max(100).optional(),
  search: z.string().trim().max(200).optional(),
});

export type BuyerInput = z.input<typeof createBuyerSchema>;
export type BuyerUpdateInput = z.input<typeof updateBuyerSchema>;
export type BuyerFilter = z.infer<typeof buyerFilterSchema>;

// ---------------------------------------------------------------------------
// Offers
// ---------------------------------------------------------------------------
const optionalDate = z
  .string()
  .trim()
  .refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value), "Use YYYY-MM-DD")
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

const offerFieldsSchema = z
  .object({
    title: requiredText(200),
    offer_type: offerTypeSchema,
    applicable_product_id: uuidSchema.nullable().optional(),
    applicable_buyer_type: buyerTypeSchema.nullable().optional(),
    buy_quantity: z.number().int("Buy quantity must be a whole number").positive("Buy quantity must be greater than zero").nullable().optional(),
    get_free_quantity: z.number().int("Free quantity must be a whole number").min(0, "Free quantity cannot be negative").optional(),
    extra_discount_pct: z.number().min(0, "Discount cannot be negative").max(100, "Discount cannot exceed 100").optional(),
    valid_from: optionalDate,
    valid_to: optionalDate,
    is_active: z.boolean().optional(),
  })
  .strict();

export const createOfferSchema = offerFieldsSchema.superRefine((value, ctx) => {
  if (value.offer_type === "buy_x_get_y") {
    if (value.buy_quantity == null) {
      ctx.addIssue({
        code: "custom",
        path: ["buy_quantity"],
        message: "Buy quantity is required for buy-x-get-y offers.",
      });
    }

    if ((value.get_free_quantity ?? 0) <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["get_free_quantity"],
        message: "Free quantity must be greater than zero for buy-x-get-y offers.",
      });
    }

    if ((value.extra_discount_pct ?? 0) !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["extra_discount_pct"],
        message: "Buy-x-get-y offers cannot also carry an extra discount.",
      });
    }
  } else {
    if ((value.extra_discount_pct ?? 0) <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["extra_discount_pct"],
        message: "Extra discount must be greater than zero.",
      });
    }

    if (value.buy_quantity != null) {
      ctx.addIssue({
        code: "custom",
        path: ["buy_quantity"],
        message: "Extra-discount offers cannot carry a buy quantity.",
      });
    }

    if ((value.get_free_quantity ?? 0) !== 0) {
      ctx.addIssue({
        code: "custom",
        path: ["get_free_quantity"],
        message: "Extra-discount offers cannot carry a free quantity.",
      });
    }
  }

  if (value.valid_from && value.valid_to && value.valid_to < value.valid_from) {
    ctx.addIssue({
      code: "custom",
      path: ["valid_to"],
      message: "valid_to must be on or after valid_from.",
    });
  }
});

export const updateOfferSchema = offerFieldsSchema.partial().superRefine((value, ctx) => {
  // Partial updates: only reject explicitly conflicting values. Omitted fields
  // are left untouched; PostgreSQL enforces the final combination atomically.
  if (value.offer_type === "buy_x_get_y") {
    if (value.buy_quantity === null) {
      ctx.addIssue({
        code: "custom",
        path: ["buy_quantity"],
        message: "Buy-x-get-y offers require a buy quantity.",
      });
    }

    if (value.get_free_quantity !== undefined && value.get_free_quantity <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["get_free_quantity"],
        message: "Free quantity must be greater than zero for buy-x-get-y offers.",
      });
    }

    if (value.extra_discount_pct !== undefined && value.extra_discount_pct > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["extra_discount_pct"],
        message: "Buy-x-get-y offers cannot also carry an extra discount.",
      });
    }
  }

  if (value.offer_type === "extra_discount") {
    if (value.buy_quantity !== undefined && value.buy_quantity !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["buy_quantity"],
        message: "Extra-discount offers cannot carry a buy quantity.",
      });
    }

    if (value.get_free_quantity !== undefined && value.get_free_quantity > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["get_free_quantity"],
        message: "Extra-discount offers cannot carry a free quantity.",
      });
    }

    if (value.extra_discount_pct !== undefined && value.extra_discount_pct <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["extra_discount_pct"],
        message: "Extra discount must be greater than zero.",
      });
    }
  }

  if (value.valid_from && value.valid_to && value.valid_to < value.valid_from) {
    ctx.addIssue({
      code: "custom",
      path: ["valid_to"],
      message: "valid_to must be on or after valid_from.",
    });
  }
});

export const offerFilterSchema = z.object({
  offer_type: offerTypeSchema.optional(),
  is_active: z.boolean().optional(),
  applicable_product_id: uuidSchema.optional(),
  applicable_buyer_type: buyerTypeSchema.optional(),
  search: z.string().trim().max(200).optional(),
});

export type OfferInput = z.input<typeof createOfferSchema>;
export type OfferUpdateInput = z.input<typeof updateOfferSchema>;
export type OfferFilter = z.infer<typeof offerFilterSchema>;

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
