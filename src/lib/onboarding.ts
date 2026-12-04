/**
 * Client-side bulk-import metadata and coercion.
 *
 * The Worker never parses spreadsheets: the browser reads the file, turns the
 * sheet into the exact row shapes in `docs/BACKEND_CONTRACT.md`, and posts plain
 * JSON to the matching server action. These helpers are pure so the preview and
 * the submit path agree on every cell.
 */

export type ImportEntityId = "products" | "packaging" | "suppliers" | "buyers";

export type ImportColumnKind = "text" | "number" | "boolean" | "enum" | "date";

export interface ImportColumn {
  /** Exact backend row key and template header. */
  key: string;
  required?: boolean;
  kind: ImportColumnKind;
  options?: readonly string[];
  /** Shown in the template's Instructions sheet and the in-app column list. */
  hint: string;
}

export interface ImportTemplate {
  entity: ImportEntityId;
  label: string;
  description: string;
  /** Import rows are numbered from 2 because row 1 is the header. */
  columns: readonly ImportColumn[];
  exampleRows: ReadonlyArray<ReadonlyArray<string | number | boolean>>;
}

export const IMPORT_TEMPLATES: Record<ImportEntityId, ImportTemplate> = {
  products: {
    entity: "products",
    label: "Products",
    description: "Single products, kit-only items and combo kits (no BOM or components).",
    columns: [
      { key: "sku_code", required: true, kind: "text", hint: "Unique product code, e.g. OIL-100-MASSAGE." },
      { key: "name", required: true, kind: "text", hint: "Display name up to 200 characters." },
      {
        key: "product_type",
        kind: "enum",
        options: ["single_product", "kit_only_item", "combo_kit"],
        hint: "Default single_product.",
      },
      {
        key: "is_sold_separately",
        kind: "boolean",
        hint: "TRUE/FALSE. Kit-only items are forced to FALSE.",
      },
      {
        key: "kit_packing_mode",
        kind: "enum",
        options: ["pre_packed", "pack_on_order"],
        hint: "Required for combo_kit, blank otherwise.",
      },
      { key: "default_mrp", required: true, kind: "number", hint: "Zero or more, in INR." },
      { key: "reorder_point", kind: "number", hint: "Whole units, default 0." },
      {
        key: "default_manufacturer_name",
        kind: "text",
        hint: "Must match an existing manufacturer supplier name.",
      },
      { key: "rupyz_product_id", kind: "text", hint: "Optional Phase 2 external id." },
      { key: "is_active", kind: "boolean", hint: "TRUE/FALSE, default TRUE." },
    ],
    exampleRows: [
      ["OIL-100-MASSAGE", "100 ml Massage Oil", "single_product", true, "", 899, 12, "Anita Aromatics", "", true],
      ["KIT-MANICURE", "Manicure Cocktail Kit", "combo_kit", true, "pre_packed", 1299, 6, "", "", true],
    ],
  },
  packaging: {
    entity: "packaging",
    label: "Packaging Materials",
    description: "Bottles, caps, labels, boxes and pouches with an optional supplier.",
    columns: [
      { key: "packaging_code", required: true, kind: "text", hint: "Unique code, e.g. BTL-100-AMBER." },
      { key: "name", required: true, kind: "text", hint: "Display name up to 200 characters." },
      {
        key: "category",
        required: true,
        kind: "enum",
        options: ["bottle", "cap", "dropper", "label", "box", "pouch", "other"],
        hint: "Packaging category.",
      },
      { key: "unit_of_measure", kind: "text", hint: "Defaults to pcs." },
      { key: "reorder_point", kind: "number", hint: "Whole units, default 0." },
      {
        key: "default_supplier_name",
        kind: "text",
        hint: "Must match an existing supplier name.",
      },
      { key: "is_active", kind: "boolean", hint: "TRUE/FALSE, default TRUE." },
    ],
    exampleRows: [
      ["BTL-100-AMBER", "100 ml Amber Bottle", "bottle", "pcs", 500, "Glassworks India", true],
      ["LBL-OIL-MASSAGE", "Massage Oil Label", "label", "pcs", 500, "", true],
    ],
  },
  suppliers: {
    entity: "suppliers",
    label: "Suppliers",
    description: "Manufacturers and packaging suppliers. Manufacturer warehouses are auto-created.",
    columns: [
      { key: "name", required: true, kind: "text", hint: "Unique supplier name up to 200 characters." },
      {
        key: "supplier_type",
        required: true,
        kind: "enum",
        options: ["manufacturer", "packaging_supplier"],
        hint: "Manufacturer or packaging supplier.",
      },
      { key: "gstin", kind: "text", hint: "15-character GSTIN." },
      { key: "contact_name", kind: "text", hint: "Optional contact person." },
      { key: "contact_email", kind: "text", hint: "Optional valid email." },
      { key: "phone", kind: "text", hint: "Optional phone number." },
      { key: "lead_time_days", kind: "number", hint: "Whole days, zero or more." },
      { key: "is_active", kind: "boolean", hint: "TRUE/FALSE, default TRUE." },
    ],
    exampleRows: [
      ["Anita Aromatics", "manufacturer", "27AAAAA0000A1Z5", "Rhea Shah", "rhea@example.com", "+91 98200 00000", 14, true],
      ["Glassworks India", "packaging_supplier", "", "Amit Rao", "amit@example.com", "+91 90000 00000", 7, true],
    ],
  },
  buyers: {
    entity: "buyers",
    label: "Buyers",
    description: "Distributors, wholesale retailers, salons and D2C buyers. Distributor consignment locations are auto-created.",
    columns: [
      { key: "rupyz_customer_id", kind: "text", hint: "Optional external customer id." },
      { key: "company_name", required: true, kind: "text", hint: "Unique company name up to 200 characters." },
      {
        key: "buyer_type",
        required: true,
        kind: "enum",
        options: ["distributor", "wholesale_retailer", "salon", "d2c"],
        hint: "Distributors auto-create a consignment location.",
      },
      { key: "gstin", kind: "text", hint: "15-character GSTIN." },
      { key: "base_discount_pct", kind: "number", hint: "0 to 100." },
      { key: "payment_terms", kind: "text", hint: "e.g. 30 days." },
      { key: "area_beat", kind: "text", hint: "Sales beat." },
      { key: "city", kind: "text", hint: "City." },
      { key: "state", kind: "text", hint: "State." },
      { key: "contact_person", kind: "text", hint: "Primary contact." },
      { key: "phone", kind: "text", hint: "Phone number." },
      { key: "email", kind: "text", hint: "Valid email." },
      { key: "is_active", kind: "boolean", hint: "TRUE/FALSE, default TRUE." },
    ],
    exampleRows: [
      ["RUP-1001", "Bloom Beauty Distributors", "distributor", "27BBBBB0000B1Z6", 18, "30 days", "West", "Mumbai", "Maharashtra", "Neha Kulkarni", "+91 98200 11111", "neha@example.com", true],
      ["", "Aroma Salon & Spa", "salon", "", 10, "15 days", "South", "Pune", "Maharashtra", "Karan Mehta", "+91 90000 11111", "karan@example.com", true],
    ],
  },
};

export const IMPORT_ENTITIES: readonly ImportEntityId[] = [
  "products",
  "packaging",
  "suppliers",
  "buyers",
];

/** Template/enum spellings accepted for booleans. */
const TRUE_VALUES = new Set(["true", "yes", "y", "1"]);
const FALSE_VALUES = new Set(["false", "no", "n", "0"]);

export function normalizeImportHeader(value: string): string {
  return value
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/** `DD/MM/YYYY`, `D-M-YYYY`, ISO or a parsed Date â†’ `YYYY-MM-DD`. */
export function coerceDateCell(value: unknown): string | undefined {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear();
    const month = `${value.getMonth() + 1}`.padStart(2, "0");
    const day = `${value.getDate()}`.padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  if (typeof value === "number") {
    // Excel serial date (days since 1899-12-30).
    const epoch = Date.UTC(1899, 11, 30) + value * 86_400_000;
    const date = new Date(epoch);
    return `${date.getUTCFullYear()}-${`${date.getUTCMonth() + 1}`.padStart(2, "0")}-${`${date.getUTCDate()}`.padStart(2, "0")}`;
  }

  const text = String(value ?? "").trim();
  if (!text) {
    return undefined;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }

  const dayFirst = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dayFirst) {
    const [, day, month, year] = dayFirst;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }

  return undefined;
}

export interface CoercedImportRow {
  /** The original sheet row number (header is row 1). */
  rowNumber: number;
  /** Backend-shaped values; only valid when `errors` is empty. */
  values: Record<string, unknown>;
  errors: string[];
}

/**
 * Turn one raw sheet row into the backend row shape. Unknown columns are
 * ignored; empty cells become `undefined` so the action applies its defaults.
 */
export function coerceImportRow(
  template: ImportTemplate,
  raw: Record<string, unknown>,
  rowNumber: number,
): CoercedImportRow {
  const values: Record<string, unknown> = {};
  const errors: string[] = [];

  const normalized: Record<string, unknown> = {};
  for (const [header, value] of Object.entries(raw)) {
    normalized[normalizeImportHeader(header)] = value;
  }

  for (const column of template.columns) {
    const cell = normalized[column.key];
    const isEmpty =
      cell == null ||
      (typeof cell === "string" && cell.trim() === "");

    if (isEmpty) {
      if (column.required) {
        errors.push(`${column.key} is required.`);
      }
      continue;
    }

    if (column.kind === "number") {
      const numeric = typeof cell === "number" ? cell : Number(String(cell).replace(/,/g, "").trim());

      if (!Number.isFinite(numeric)) {
        errors.push(`${column.key} must be a number.`);
        continue;
      }

      values[column.key] = numeric;
      continue;
    }

    if (column.kind === "boolean") {
      if (typeof cell === "boolean") {
        values[column.key] = cell;
        continue;
      }

      const text = String(cell).trim().toLowerCase();

      if (TRUE_VALUES.has(text)) {
        values[column.key] = true;
      } else if (FALSE_VALUES.has(text)) {
        values[column.key] = false;
      } else {
        errors.push(`${column.key} must be TRUE or FALSE.`);
      }
      continue;
    }

    if (column.kind === "enum") {
      const text = String(cell).trim().toLowerCase();
      const options = column.options ?? [];

      if (!options.includes(text)) {
        errors.push(`${column.key} must be one of: ${options.join(", ")}.`);
        continue;
      }

      values[column.key] = text;
      continue;
    }

    if (column.kind === "date") {
      const date = coerceDateCell(cell);

      if (!date) {
        errors.push(`${column.key} must be a date (YYYY-MM-DD).`);
        continue;
      }

      values[column.key] = date;
      continue;
    }

    values[column.key] = String(cell).trim();
  }

  return { rowNumber, values, errors };
}

export function coerceImportRows(
  entity: ImportEntityId,
  rows: ReadonlyArray<Record<string, unknown>>,
): CoercedImportRow[] {
  const template = IMPORT_TEMPLATES[entity];
  const parsed: CoercedImportRow[] = [];

  for (const [index, raw] of rows.entries()) {
    const rowNumber =
      typeof raw.__rowNumber === "number" ? (raw.__rowNumber as number) : index + 2;
    const nonEmpty = Object.entries(raw).some(
      ([key, value]) =>
        key !== "__rowNumber" && value != null && String(value).trim() !== "",
    );

    if (!nonEmpty) {
      continue;
    }

    parsed.push(coerceImportRow(template, raw, rowNumber));
  }

  return parsed;
}

/** Required template headers missing from the uploaded sheet (if any). */
export function findMissingImportColumns(
  entity: ImportEntityId,
  headers: readonly string[],
): string[] {
  const normalized = new Set(headers.map(normalizeImportHeader));
  return IMPORT_TEMPLATES[entity].columns
    .filter((column) => column.required && !normalized.has(column.key))
    .map((column) => column.key);
}

