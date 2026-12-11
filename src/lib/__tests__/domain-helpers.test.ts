import { describe, expect, it } from "vitest";

import { formatMasterError } from "@/lib/format-master-error";
import {
  formatDateOnly,
  formatInr,
} from "@/lib/masters";
import { calculatePoTotals } from "@/lib/procurement";
import {
  batchExpirySignal,
  buyerTypesForChannel,
} from "@/lib/orders";
import {
  EXPIRY_STATUS_TONES,
  inventoryStockStatus,
  stockAdjustmentDirectionLabel,
} from "@/lib/inventory";
import {
  coerceDateCell,
  coerceImportRow,
  coerceImportRows,
  findMissingImportColumns,
  IMPORT_TEMPLATES,
  normalizeImportHeader,
} from "@/lib/onboarding";

function isoDaysFromToday(days: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

describe("formatMasterError", () => {
  it("never leaks raw Postgres table or constraint names", () => {
    const raw =
      'duplicate key value violates unique constraint "products_sku_code_key" on relation "public.products"';

    const message = formatMasterError(new Error(raw), "Fallback copy.");

    expect(message).toBe("A record with this code or name already exists.");
    expect(message).not.toMatch(/products|constraint|_key/);
  });

  it("maps duplicate, reference, permission and network signals", () => {
    expect(formatMasterError("23505 duplicate key value", "Fallback")).toBe(
      "A record with this code or name already exists.",
    );
    expect(formatMasterError("violates foreign key constraint", "Fallback")).toBe(
      "This record is referenced by existing stock or products and cannot be removed.",
    );
    expect(
      formatMasterError("new row violates row-level security policy", "Fallback"),
    ).toBe("You do not have permission to perform this action.");
    expect(formatMasterError(new Error("TypeError: Failed to fetch"), "Fallback")).toBe(
      "Network error while contacting the server. Please try again.",
    );
  });

  it("uses the fallback for raw schema vocabulary and blank input", () => {
    expect(formatMasterError('relation "public.products" does not exist', "Fallback")).toBe(
      "Fallback",
    );
    expect(formatMasterError("", "Fallback")).toBe("Fallback");
    expect(formatMasterError(null, "Fallback")).toBe("Fallback");
  });

  it("keeps safe domain validation copy", () => {
    expect(formatMasterError("A cancellation reason is required", "Fallback")).toBe(
      "A cancellation reason is required",
    );
  });
});

describe("currency and date formatting", () => {
  it("formats Indian Rupees, zero and lakh/crore grouping", () => {
    expect(formatInr(1299)).toBe("₹1,299.00");
    expect(formatInr(0)).toBe("₹0.00");
    expect(formatInr(12_345_678.9)).toBe("₹1,23,45,678.90");
    expect(formatInr(null)).toBe("—");
    expect(formatInr(Number.NaN)).toBe("—");
  });

  it("renders date-only values as DD MMM YYYY", () => {
    expect(formatDateOnly("2026-12-09")).toBe("09 Dec 2026");
    expect(formatDateOnly(null)).toBe("—");
    expect(formatDateOnly("not-a-date")).toBe("—");
  });
});

describe("procurement totals", () => {
  it("matches line subtotal, GST and rounding rules", () => {
    expect(
      calculatePoTotals([{ ordered_qty: 10, unit_price: 100, gst_pct: 18 }]),
    ).toEqual({ subtotal: 1000, tax: 180, roundOff: 0, total: 1180 });
  });

  it("rounds half-paisa line tax and grand total with a round-off line", () => {
    const totals = calculatePoTotals([
      { ordered_qty: 1, unit_price: 100.5, gst_pct: 18 },
    ]);

    expect(totals).toEqual({
      subtotal: 100.5,
      tax: 18.09,
      roundOff: 0.41,
      total: 119,
    });
  });
});

describe("order channel and FEFO expiry helpers", () => {
  it("maps channel compatibility", () => {
    expect(buyerTypesForChannel("distributor_direct")).toEqual(["distributor"]);
    expect(buyerTypesForChannel("shopify")).toEqual(["d2c"]);
    expect(buyerTypesForChannel("amazon")).toEqual(["d2c"]);
    expect(buyerTypesForChannel("flipkart")).toEqual(["d2c"]);
    expect(buyerTypesForChannel("in_house")).toBeNull();
    expect(buyerTypesForChannel("rupyz")).toBeNull();
  });

  it("uses critical, warning and neutral FEFO tones", () => {
    expect(batchExpirySignal(isoDaysFromToday(-1)).tone).toBe("critical");
    expect(batchExpirySignal(isoDaysFromToday(30)).tone).toBe("warning");
    expect(batchExpirySignal(isoDaysFromToday(120)).tone).toBe("neutral");
    expect(batchExpirySignal(null)).toEqual({
      days: null,
      label: "No expiry",
      tone: "neutral",
    });
  });
});

describe("inventory and Gate 3 helpers", () => {
  it("derives shortage, low-stock and healthy badges", () => {
    expect(inventoryStockStatus(0, 0, false)).toEqual({
      label: "Shortage",
      tone: "critical",
    });
    expect(inventoryStockStatus(5, 20, true)).toEqual({
      label: "Low Stock",
      tone: "warning",
    });
    expect(inventoryStockStatus(0, 20, false)).toEqual({
      label: "Low Stock",
      tone: "warning",
    });
    expect(inventoryStockStatus(10, 20, false)).toEqual({
      label: "Healthy",
      tone: "healthy",
    });
  });

  it("maps expiry buckets to semantic tones", () => {
    expect(EXPIRY_STATUS_TONES.expired).toBe("critical");
    expect(EXPIRY_STATUS_TONES.expiring_soon).toBe("warning");
    expect(EXPIRY_STATUS_TONES.healthy).toBe("neutral");
  });

  it("labels Gate 3 stock directions", () => {
    expect(stockAdjustmentDirectionLabel("physical_count_surplus")).toBe(
      "Increases stock",
    );
    expect(stockAdjustmentDirectionLabel("marketplace_rto_restock")).toBe(
      "Increases stock",
    );
    expect(stockAdjustmentDirectionLabel("damaged_scrap")).toBe("Decreases stock");
    expect(stockAdjustmentDirectionLabel("expired_write_off")).toBe("Decreases stock");
    expect(stockAdjustmentDirectionLabel("physical_count_shortage")).toBe(
      "Decreases stock",
    );
    expect(stockAdjustmentDirectionLabel("marketplace_rto_damaged")).toBe(
      "Audit only — no stock change",
    );
  });
});

describe("client bulk importer", () => {
  it("normalizes BOM, whitespace, case and punctuation in headers", () => {
    expect(normalizeImportHeader("\uFEFF  SKU Code  ")).toBe("sku_code");
    expect(normalizeImportHeader("Default MRP (₹)")).toBe("default_mrp");
  });

  it("coerces ISO, day-first and Excel date cells", () => {
    expect(coerceDateCell("2026-12-09")).toBe("2026-12-09");
    expect(coerceDateCell("09/12/2026")).toBe("2026-12-09");
    expect(coerceDateCell("9-12-2026")).toBe("2026-12-09");
    expect(coerceDateCell("")).toBeUndefined();
  });

  it("coerces a products row and reports required/invalid cells", () => {
    const parsed = coerceImportRow(
      IMPORT_TEMPLATES.products,
      {
        " SKU Code ": "SKU-1",
        Name: "Massage Oil",
        "Default MRP": "899.50",
        "Reorder Point": "12",
        "Is Active": "yes",
        "Product Type": "COMBO_KIT",
        "Kit Packing Mode": "pre_packed",
      },
      2,
    );

    expect(parsed.errors).toEqual([]);
    expect(parsed.values).toMatchObject({
      sku_code: "SKU-1",
      name: "Massage Oil",
      default_mrp: 899.5,
      reorder_point: 12,
      is_active: true,
      product_type: "combo_kit",
      kit_packing_mode: "pre_packed",
    });

    const missing = coerceImportRow(IMPORT_TEMPLATES.products, {}, 3);
    expect(missing.errors).toEqual(
      expect.arrayContaining([
        "sku_code is required.",
        "name is required.",
        "default_mrp is required.",
      ]),
    );

    const invalid = coerceImportRow(
      IMPORT_TEMPLATES.products,
      { sku_code: "SKU-2", name: "Bad", default_mrp: "abc" },
      4,
    );
    expect(invalid.errors).toContain("default_mrp must be a number.");
  });

  it("coerces packaging, supplier and buyer rows", () => {
    const packaging = coerceImportRow(
      IMPORT_TEMPLATES.packaging,
      {
        "Packaging Code": "BTL-100",
        Name: "Amber bottle",
        Category: "BOTTLE",
        "Reorder Point": "500",
        "Is Active": "no",
      },
      2,
    );
    expect(packaging.errors).toEqual([]);
    expect(packaging.values).toMatchObject({
      packaging_code: "BTL-100",
      category: "bottle",
      reorder_point: 500,
      is_active: false,
    });

    const supplier = coerceImportRow(
      IMPORT_TEMPLATES.suppliers,
      { Name: "Glassworks", "Supplier Type": "PACKAGING_SUPPLIER", "Lead Time Days": "7" },
      2,
    );
    expect(supplier.errors).toEqual([]);
    expect(supplier.values).toMatchObject({
      supplier_type: "packaging_supplier",
      lead_time_days: 7,
    });

    const buyer = coerceImportRow(
      IMPORT_TEMPLATES.buyers,
      { "Company Name": "Acme", "Buyer Type": "DISTRIBUTOR", "Base Discount Pct": "12.5" },
      2,
    );
    expect(buyer.errors).toEqual([]);
    expect(buyer.values).toMatchObject({
      company_name: "Acme",
      buyer_type: "distributor",
      base_discount_pct: 12.5,
    });

    const invalidEnum = coerceImportRow(
      IMPORT_TEMPLATES.packaging,
      { packaging_code: "X", name: "X", category: "spaceship" },
      3,
    );
    expect(invalidEnum.errors[0]).toContain("category must be one of");
  });

  it("detects missing required headers and skips empty rows", () => {
    expect(
      findMissingImportColumns("products", ["\uFEFFSKU Code", "Name"]),
    ).toEqual(["default_mrp"]);

    const rows = coerceImportRows("buyers", [
      {},
      { __rowNumber: 7, "Company Name": "Acme", "Buyer Type": "d2c" },
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].rowNumber).toBe(7);
  });
});
