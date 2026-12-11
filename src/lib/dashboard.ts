import type { StatusTone } from "@/components/ui/status-pill";
import type { DashboardExpiryBucket } from "@/modules/dashboard/types";

/** Dashboard revenue trend windows. */
export const DASHBOARD_RANGES = [30, 60, 90] as const;
export type DashboardRange = (typeof DASHBOARD_RANGES)[number];

export const DASHBOARD_RANGE_LABELS: Record<DashboardRange, string> = {
  30: "30 days",
  60: "60 days",
  90: "90 days",
};

export const EXPIRY_BUCKET_LABELS: Record<DashboardExpiryBucket, string> = {
  expired: "Expired",
  expiring_60d: "≤ 60 days",
  expiring_90d: "≤ 90 days",
};

export const EXPIRY_BUCKET_TONES: Record<DashboardExpiryBucket, StatusTone> = {
  expired: "critical",
  expiring_60d: "warning",
  expiring_90d: "neutral",
};

export function expiryBucketLabel(
  bucket: DashboardExpiryBucket,
  daysToExpiry: number,
): string {
  if (bucket === "expired") {
    return `Expired ${Math.abs(daysToExpiry)}d ago`;
  }

  return `${daysToExpiry}d left`;
}
