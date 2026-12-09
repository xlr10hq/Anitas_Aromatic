import type { Metadata } from "next";

import { DistributorsScreen } from "@/components/distributors/distributors-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { getMastersAccess } from "@/lib/masters-access";
import {
  REORDER_PAGE_SIZE,
  type ReorderBucketTab,
} from "@/lib/distributors";
import { getMonthlyDistributorClaims } from "@/modules/distributors/claims";
import { getB2bReorderTracker } from "@/modules/distributors/reorder-tracker";
import type {
  B2bReorderTrackerResult,
  DistributorClaimStatusFilter,
  MonthlyDistributorClaimsResult,
} from "@/modules/distributors/types";

export const metadata: Metadata = {
  title: "Distributors & B2B",
};

const CLAIMS_FALLBACK = "Could not load the monthly distributor claims.";
const REORDER_FALLBACK = "Could not load the B2B reorder tracker.";

type DistributorsTab = "claims" | "reorder";

interface DistributorsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function DistributorsPage({
  searchParams,
}: DistributorsPageProps) {
  const params = await searchParams;

  const rawTab = firstValue(params.tab);
  const tab: DistributorsTab = rawTab === "reorder" ? "reorder" : "claims";

  const rawMonth = firstValue(params.month);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth) ? rawMonth : "";

  const claimSearch = firstValue(params.q).trim().slice(0, 200);
  const rawClaimStatus = firstValue(params.status);
  const claimStatus: DistributorClaimStatusFilter =
    rawClaimStatus === "pending" || rawClaimStatus === "settled"
      ? rawClaimStatus
      : "all";

  const rawBucket = firstValue(params.bucket);
  const bucket: ReorderBucketTab =
    rawBucket === "overdue" || rawBucket === "due_soon" || rawBucket === "on_track"
      ? rawBucket
      : "all";
  const reorderSearch = firstValue(params.rq).trim().slice(0, 200);
  const rawOffset = Number(firstValue(params.offset));
  const reorderOffset = Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;

  const access = await getMastersAccess();
  const canRead = access.role === "admin" || access.role === "editor";
  const canSettle = access.role === "admin";

  const claimsResult =
    canRead && tab === "claims"
      ? await getMonthlyDistributorClaims({
          ...(month ? { claim_month: `${month}-01` } : {}),
          ...(claimSearch ? { search: claimSearch } : {}),
          ...(claimStatus !== "all" ? { status: claimStatus } : {}),
        }).catch(
          (): { data: null; error: string } => ({ data: null, error: CLAIMS_FALLBACK }),
        )
      : { data: null as MonthlyDistributorClaimsResult | null, error: null };

  const reorderResult =
    canRead && tab === "reorder"
      ? await getB2bReorderTracker({
          ...(bucket !== "all" ? { bucket } : {}),
          ...(reorderSearch ? { search: reorderSearch } : {}),
          limit: REORDER_PAGE_SIZE + 1,
          offset: reorderOffset,
        }).catch(
          (): { data: null; error: string } => ({ data: null, error: REORDER_FALLBACK }),
        )
      : { data: null as B2bReorderTrackerResult | null, error: null };

  const reorderRows = (reorderResult.data?.buyers ?? []).slice(0, REORDER_PAGE_SIZE);
  const reorderHasMore = (reorderResult.data?.buyers.length ?? 0) > REORDER_PAGE_SIZE;

  const claimsError = claimsResult.error
    ? formatMasterError(claimsResult.error, CLAIMS_FALLBACK)
    : null;
  const reorderError = reorderResult.error
    ? formatMasterError(reorderResult.error, REORDER_FALLBACK)
    : null;

  return (
    <DistributorsScreen
      initialTab={tab}
      canRead={canRead}
      canSettle={canSettle}
      claims={claimsResult.data}
      claimsError={claimsError}
      initialMonth={claimsResult.data?.claim_month ?? month}
      initialClaimSearch={claimSearch}
      initialClaimStatus={claimStatus}
      reorder={reorderResult.data}
      reorderBuyers={reorderRows}
      reorderError={reorderError}
      initialBucket={bucket}
      initialReorderSearch={reorderSearch}
      initialReorderOffset={reorderOffset}
      reorderHasMore={reorderHasMore}
    />
  );
}
