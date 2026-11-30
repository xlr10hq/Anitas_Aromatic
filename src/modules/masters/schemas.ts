import { z, type ZodError } from "zod";

import {
  locationTypeSchema,
  packagingCategorySchema,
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
    linked_location_id: uuidSchema.nullable().optional(),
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
// Helpers
// ---------------------------------------------------------------------------
export function formatZodError(error: ZodError): string {
  return error.issues
    .map((issue) =>
      issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
    )
    .join("; ");
}
