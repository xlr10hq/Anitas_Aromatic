import type { StatusTone } from "@/components/ui/status-pill";
import { formatInr } from "@/lib/masters";
import type {
  B2bReorderBucket,
  B2bReorderTrackerBuyer,
  DistributorClaimStatusFilter,
  DistributorMonthlyStatus,
} from "@/modules/distributors/types";

/** `partial` = some claims settled, some still pending in the month. */
export const CLAIM_STATUS_LABELS: Record<DistributorMonthlyStatus, string> = {
  pending: "Unsettled",
  settled: "Settled",
  partial: "Partially settled",
};

export const CLAIM_STATUS_TONES: Record<DistributorMonthlyStatus, StatusTone> = {
  pending: "warning",
  settled: "healthy",
  partial: "warning",
};

export const CLAIM_STATUS_TABS: ReadonlyArray<{
  id: DistributorClaimStatusFilter;
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "pending", label: "Unsettled" },
  { id: "settled", label: "Settled" },
];

/** Server-paged reorder tracker size. */
export const REORDER_PAGE_SIZE = 50;

export const B2B_BUCKET_LABELS: Record<B2bReorderBucket, string> = {
  overdue: "Overdue",
  due_soon: "Due Soon",
  on_track: "On Track",
  never_ordered: "Never Ordered",
};

export const B2B_BUCKET_TONES: Record<B2bReorderBucket, StatusTone> = {
  overdue: "critical",
  due_soon: "warning",
  on_track: "healthy",
  never_ordered: "neutral",
};

export type ReorderBucketTab = "all" | Extract<
  B2bReorderBucket,
  "overdue" | "due_soon" | "on_track"
>;

export const REORDER_BUCKET_TABS: ReadonlyArray<{
  id: ReorderBucketTab;
  label: string;
}> = [
  { id: "all", label: "All B2B" },
  { id: "overdue", label: "Overdue (> 30 Days)" },
  { id: "due_soon", label: "Due Soon (23–30 Days)" },
  { id: "on_track", label: "On Track" },
];

/** `+₹1,200.00` for promotional credits, `-₹400.00` for debits. */
export function formatSignedInr(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) {
    return "—";
  }

  if (value === 0) {
    return formatInr(0);
  }

  return `${value > 0 ? "+" : ""}${formatInr(value)}`;
}

/** `2026-12` or `2026-12-01` → `Dec 2026`. */
export function formatClaimMonth(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})/);

  if (!match) {
    return value;
  }

  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)));
}

/** Human timing copy for the 30-day tracker. */
export function reorderTimingLabel(
  buyer: Pick<
    B2bReorderTrackerBuyer,
    "bucket" | "days_since_last_order" | "days_until_due"
  >,
): string {
  if (buyer.bucket === "never_ordered" || buyer.days_since_last_order === null) {
    return "Never ordered";
  }

  const daysSince = buyer.days_since_last_order;
  const daysUntilDue = buyer.days_until_due;

  if (daysUntilDue !== null && daysUntilDue < 0) {
    const overdue = Math.abs(daysUntilDue);
    return `${overdue} ${overdue === 1 ? "day" : "days"} overdue`;
  }

  if (daysUntilDue === 0) {
    return "Due today";
  }

  if (daysUntilDue !== null && daysUntilDue <= 7) {
    return `Due in ${daysUntilDue} ${daysUntilDue === 1 ? "day" : "days"}`;
  }

  if (buyer.bucket === "overdue") {
    return `${daysSince} days since last order`;
  }

  if (daysUntilDue !== null) {
    return `Due in ${daysUntilDue} days`;
  }

  return `${daysSince} days since last order`;
}
