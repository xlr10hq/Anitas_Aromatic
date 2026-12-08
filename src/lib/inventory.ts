import type { StatusTone } from "@/components/ui/status-pill";
import type {
  StockAdjustmentReason,
} from "@/types/database";

export interface InventoryStatus {
  label: "Healthy" | "Low Stock" | "Shortage";
  tone: StatusTone;
}

/** Batch/SKU health used by the finished-goods and packaging tabs. */
export function inventoryStockStatus(
  available: number,
  skuTotalAvailable: number,
  lowStock: boolean,
): InventoryStatus {
  if (skuTotalAvailable <= 0) {
    return { label: "Shortage", tone: "critical" };
  }

  if (lowStock) {
    return { label: "Low Stock", tone: "warning" };
  }

  if (available <= 0) {
    return { label: "Low Stock", tone: "warning" };
  }

  return { label: "Healthy", tone: "healthy" };
}

/** `expiring_soon` is the amber ≤60-day window from the backend. */
export const EXPIRY_STATUS_LABELS = {
  expired: "Expired",
  expiring_soon: "Expiring soon",
  healthy: "Healthy",
} as const;

export const EXPIRY_STATUS_TONES: Record<
  keyof typeof EXPIRY_STATUS_LABELS,
  StatusTone
> = {
  expired: "critical",
  expiring_soon: "warning",
  healthy: "neutral",
};

export const STOCK_REASON_LABELS: Record<StockAdjustmentReason, string> = {
  marketplace_rto_restock: "Marketplace RTO — Restock",
  marketplace_rto_damaged: "Marketplace RTO — Damaged (audit only)",
  damaged_scrap: "Damaged — Scrap",
  expired_write_off: "Expired — Write off",
  physical_count_shortage: "Physical count — Shortage",
  physical_count_surplus: "Physical count — Surplus",
};

export const STOCK_REASON_DIRECTION: Record<StockAdjustmentReason, -1 | 0 | 1> = {
  marketplace_rto_restock: 1,
  marketplace_rto_damaged: 0,
  damaged_scrap: -1,
  expired_write_off: -1,
  physical_count_shortage: -1,
  physical_count_surplus: 1,
};

export const STOCK_REASON_OPTIONS: ReadonlyArray<{
  value: StockAdjustmentReason;
  label: string;
  direction: -1 | 0 | 1;
}> = (
  Object.keys(STOCK_REASON_LABELS) as StockAdjustmentReason[]
).map((value) => ({
  value,
  label: STOCK_REASON_LABELS[value],
  direction: STOCK_REASON_DIRECTION[value],
}));

export function stockAdjustmentDirectionLabel(reason: StockAdjustmentReason): string {
  const direction = STOCK_REASON_DIRECTION[reason];

  if (direction === 1) {
    return "Increases stock";
  }

  if (direction === -1) {
    return "Decreases stock";
  }

  return "Audit only — no stock change";
}
