import assert from "node:assert/strict";
import { test } from "node:test";

import {
  inventoryStockStatus,
  STOCK_REASON_OPTIONS,
  stockAdjustmentDirectionLabel,
} from "./inventory.ts";
import type { StockAdjustmentReason } from "@/types/database";

test("an exhausted SKU is a shortage even if the backend also flags it as low stock", () => {
  assert.deepEqual(inventoryStockStatus(0, 0, true), {
    label: "Shortage",
    tone: "critical",
  });
  assert.deepEqual(inventoryStockStatus(-2, -2, false), {
    label: "Shortage",
    tone: "critical",
  });
});

test("an exhausted batch is low stock when another batch of the SKU has units", () => {
  assert.deepEqual(inventoryStockStatus(0, 12, false), {
    label: "Low Stock",
    tone: "warning",
  });
});

test("positive availability can be low stock or healthy depending on the reorder flag", () => {
  assert.deepEqual(inventoryStockStatus(1, 12, true), {
    label: "Low Stock",
    tone: "warning",
  });
  assert.deepEqual(inventoryStockStatus(1, 12, false), {
    label: "Healthy",
    tone: "healthy",
  });
});

test("Gate 3 offers all supported reasons with their stock impact", () => {
  const expected = {
    marketplace_rto_restock: 1,
    marketplace_rto_damaged: 0,
    damaged_scrap: -1,
    expired_write_off: -1,
    physical_count_shortage: -1,
    physical_count_surplus: 1,
  } satisfies Record<StockAdjustmentReason, -1 | 0 | 1>;

  assert.equal(STOCK_REASON_OPTIONS.length, Object.keys(expected).length);
  assert.deepEqual(
    Object.fromEntries(STOCK_REASON_OPTIONS.map(({ value, direction }) => [value, direction])),
    expected,
  );
});

test("the Gate 3 direction copy distinguishes restocking, deductions and zero-delta audits", () => {
  assert.equal(stockAdjustmentDirectionLabel("marketplace_rto_restock"), "Increases stock");
  assert.equal(stockAdjustmentDirectionLabel("damaged_scrap"), "Decreases stock");
  assert.equal(
    stockAdjustmentDirectionLabel("marketplace_rto_damaged"),
    "Audit only — no stock change",
  );
});
