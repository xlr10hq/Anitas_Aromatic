import type { StatusTone } from "@/components/ui/status-pill";
import type { PoStatus, PoType } from "@/types/database";

/** Human labels for the procurement enums. */
export const PO_STATUS_LABELS: Record<PoStatus, string> = {
  draft: "Draft",
  approved: "Approved",
  sent: "Sent",
  partially_received: "Partially Received",
  closed: "Closed",
  cancelled: "Cancelled",
};

export const PO_STATUS_TONES: Record<PoStatus, StatusTone> = {
  draft: "neutral",
  approved: "healthy",
  sent: "neutral",
  partially_received: "warning",
  closed: "healthy",
  cancelled: "critical",
};

export const PO_TYPE_LABELS: Record<PoType, string> = {
  finished_goods: "Finished Goods",
  packaging: "Packaging",
};

/** Maximum page size accepted by the procurement list schemas. */
export const PO_PAGE_LIMIT = 500;

/** GRN history page size; `listGrns` supports offset paging. */
export const GRN_PAGE_SIZE = 50;

/** Status tabs requested by the Sprint 4 brief (Cancelled kept for the audit trail). */
export const PO_STATUS_TABS: ReadonlyArray<{ id: PoStatus; label: string }> = [
  { id: "draft", label: PO_STATUS_LABELS.draft },
  { id: "approved", label: PO_STATUS_LABELS.approved },
  { id: "sent", label: PO_STATUS_LABELS.sent },
  { id: "partially_received", label: PO_STATUS_LABELS.partially_received },
  { id: "closed", label: PO_STATUS_LABELS.closed },
  { id: "cancelled", label: PO_STATUS_LABELS.cancelled },
];

export interface PackagingStockStatus {
  label: "Healthy" | "Low Stock" | "Shortage";
  tone: StatusTone;
}

/**
 * Packaging at a factory is judged on `available` (on_hand - reserved):
 * no availability is a shortage, below the configured threshold is low stock.
 */
export function packagingStockStatus(
  available: number,
  reorderPoint: number,
): PackagingStockStatus {
  if (available <= 0) {
    return { label: "Shortage", tone: "critical" };
  }

  if (reorderPoint > 0 && available < reorderPoint) {
    return { label: "Low Stock", tone: "warning" };
  }

  return { label: "Healthy", tone: "healthy" };
}

export interface PoTotalLine {
  ordered_qty: number;
  unit_price: number;
  gst_pct: number;
}

export interface PoTotals {
  subtotal: number;
  tax: number;
  roundOff: number;
  total: number;
}

/**
 * Mirrors `recalculate_purchase_order_totals()`: each line's subtotal and tax
 * are rounded to 2 decimals by generated columns before summing, the gross is
 * rounded to the nearest rupee, and the remainder is stored as round-off.
 */
export function calculatePoTotals(lines: readonly PoTotalLine[]): PoTotals {
  let subtotal = 0;
  let tax = 0;

  for (const line of lines) {
    const base = Math.round(line.ordered_qty * line.unit_price * 100) / 100;
    const lineTax = Math.round(base * line.gst_pct) / 100;

    subtotal += base;
    tax += lineTax;
  }

  subtotal = Math.round(subtotal * 100) / 100;
  tax = Math.round(tax * 100) / 100;

  const gross = subtotal + tax;
  const total = Math.round(gross);

  return {
    subtotal,
    tax,
    roundOff: Math.round((total - gross) * 100) / 100,
    total,
  };
}

/** Orders that may still be cancelled before any receiving happens. */
export function canCancelPo(status: PoStatus): boolean {
  return status === "draft" || status === "approved" || status === "sent";
}
