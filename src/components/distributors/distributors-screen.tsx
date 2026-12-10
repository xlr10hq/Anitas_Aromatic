"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  MagnifierSlashIcon,
  PhoneIcon,
  UsersGroupRoundedIcon,
} from "@solar-icons/react/linear";

import { ClaimDetailDrawer } from "@/components/distributors/claim-detail-drawer";
import { SettleClaimDrawer } from "@/components/distributors/settle-claim-drawer";
import { MastersAccessRestricted } from "@/components/masters/access-restricted";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { TextInput } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatDateOnly, formatInr, BUYER_TYPE_LABELS } from "@/lib/masters";
import {
  B2B_BUCKET_LABELS,
  B2B_BUCKET_TONES,
  CLAIM_STATUS_LABELS,
  CLAIM_STATUS_TABS,
  CLAIM_STATUS_TONES,
  REORDER_BUCKET_TABS,
  REORDER_PAGE_SIZE,
  formatClaimMonth,
  formatSignedInr,
  reorderTimingLabel,
  type ReorderBucketTab,
} from "@/lib/distributors";
import type {
  B2bReorderTrackerBuyer,
  B2bReorderTrackerResult,
  DistributorClaimStatusFilter,
  DistributorMonthlyClaimGroup,
  DistributorSettlementResult,
  MonthlyDistributorClaimsResult,
} from "@/modules/distributors/types";

type DistributorsTab = "claims" | "reorder";

export interface DistributorsScreenProps {
  initialTab: DistributorsTab;
  canRead: boolean;
  canSettle: boolean;
  claims: MonthlyDistributorClaimsResult | null;
  claimsError: string | null;
  initialMonth: string;
  initialClaimSearch: string;
  initialClaimStatus: DistributorClaimStatusFilter;
  reorder: B2bReorderTrackerResult | null;
  reorderBuyers: B2bReorderTrackerBuyer[];
  reorderError: string | null;
  initialBucket: ReorderBucketTab;
  initialReorderSearch: string;
  initialReorderOffset: number;
  reorderHasMore: boolean;
}

export function DistributorsScreen({
  initialTab,
  canRead,
  canSettle,
  claims,
  claimsError,
  initialMonth,
  initialClaimSearch,
  initialClaimStatus,
  reorder,
  reorderBuyers,
  reorderError,
  initialBucket,
  initialReorderSearch,
  initialReorderOffset,
  reorderHasMore,
}: DistributorsScreenProps) {
  const router = useRouter();
  const pathname = usePathname();

  const [tab, setTab] = useState<DistributorsTab>(initialTab);
  const [notice, setNotice] = useState<string | null>(null);

  // Claims filters
  const [month, setMonth] = useState(initialMonth.slice(0, 7));
  const [claimSearch, setClaimSearch] = useState(initialClaimSearch);
  const [claimStatus, setClaimStatus] =
    useState<DistributorClaimStatusFilter>(initialClaimStatus);
  const lastPushedClaimsRef = useRef(
    `${initialMonth.slice(0, 7)}|${initialClaimSearch}|${initialClaimStatus}`,
  );
  const claimsDebounceRef = useRef<number | null>(null);
  const reorderDebounceRef = useRef<number | null>(null);

  // Reorder filters
  const [bucket, setBucket] = useState<ReorderBucketTab>(initialBucket);
  const [reorderSearch, setReorderSearch] = useState(initialReorderSearch);
  const lastPushedReorderRef = useRef(`${initialBucket}|${initialReorderSearch}`);

  // Drawers carry the month that produced the loaded rows, not the live picker.
  const [detailTarget, setDetailTarget] = useState<{
    group: DistributorMonthlyClaimGroup;
    month: string;
  } | null>(null);
  const [settleTarget, setSettleTarget] = useState<{
    group: DistributorMonthlyClaimGroup;
    month: string;
  } | null>(null);

  useEffect(() => setTab(initialTab), [initialTab]);

  // Server echoes should update local filters unless they are our own push.
  useEffect(() => {
    const appliedMonth = initialMonth.slice(0, 7);
    const key = `${appliedMonth}|${initialClaimSearch}|${initialClaimStatus}`;

    if (key === lastPushedClaimsRef.current) {
      return;
    }

    setMonth(appliedMonth);
    setClaimSearch(initialClaimSearch);
    setClaimStatus(initialClaimStatus);
    lastPushedClaimsRef.current = key;
  }, [initialMonth, initialClaimSearch, initialClaimStatus]);

  useEffect(() => {
    const key = `${initialBucket}|${initialReorderSearch}`;

    if (key === lastPushedReorderRef.current) {
      return;
    }

    setBucket(initialBucket);
    setReorderSearch(initialReorderSearch);
    lastPushedReorderRef.current = key;
  }, [initialBucket, initialReorderSearch]);

  // Debounced claims filter sync. Changing month/search/status resets paging.
  useEffect(() => {
    const next = `${month}|${claimSearch.trim()}|${claimStatus}`;
    const applied = `${initialMonth.slice(0, 7)}|${initialClaimSearch}|${initialClaimStatus}`;

    if (next === applied) {
      return;
    }

    if (claimsDebounceRef.current !== null) {
      window.clearTimeout(claimsDebounceRef.current);
    }

    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      params.set("tab", "claims");

      if (month) {
        params.set("month", month);
      }

      const trimmed = claimSearch.trim();

      if (trimmed) {
        params.set("q", trimmed);
      }

      if (claimStatus !== "all") {
        params.set("status", claimStatus);
      }

      lastPushedClaimsRef.current = next;
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }, 350);
    claimsDebounceRef.current = timer;

    return () => {
      window.clearTimeout(timer);

      if (claimsDebounceRef.current === timer) {
        claimsDebounceRef.current = null;
      }
    };
  }, [month, claimSearch, claimStatus, initialMonth, initialClaimSearch, initialClaimStatus, pathname, router]);

  // Debounced reorder filter sync; bucket/search changes reset the offset.
  useEffect(() => {
    const next = `${bucket}|${reorderSearch.trim()}`;
    const applied = `${initialBucket}|${initialReorderSearch}`;

    if (next === applied) {
      return;
    }

    if (reorderDebounceRef.current !== null) {
      window.clearTimeout(reorderDebounceRef.current);
    }

    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      params.set("tab", "reorder");

      if (bucket !== "all") {
        params.set("bucket", bucket);
      }

      const trimmed = reorderSearch.trim();

      if (trimmed) {
        params.set("rq", trimmed);
      }

      lastPushedReorderRef.current = next;
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }, 350);
    reorderDebounceRef.current = timer;

    return () => {
      window.clearTimeout(timer);

      if (reorderDebounceRef.current === timer) {
        reorderDebounceRef.current = null;
      }
    };
  }, [bucket, reorderSearch, initialBucket, initialReorderSearch, pathname, router]);

  function clearPendingDebounces(): void {
    if (claimsDebounceRef.current !== null) {
      window.clearTimeout(claimsDebounceRef.current);
      claimsDebounceRef.current = null;
    }

    if (reorderDebounceRef.current !== null) {
      window.clearTimeout(reorderDebounceRef.current);
      reorderDebounceRef.current = null;
    }
  }

  function changeTab(next: DistributorsTab): void {
    // A pending search debounce must never navigate back to the old tab.
    clearPendingDebounces();
    setTab(next);
    router.replace(`${pathname}?tab=${next}`, { scroll: false });
  }

  function goToReorderOffset(nextOffset: number): void {
    if (reorderDebounceRef.current !== null) {
      window.clearTimeout(reorderDebounceRef.current);
      reorderDebounceRef.current = null;
    }

    // Use the live inputs, not the applied URL params: a search typed just
    // before paging must survive and reset to the first page.
    const liveSearch = reorderSearch.trim();
    const filtersChanged =
      liveSearch !== initialReorderSearch || bucket !== initialBucket;
    const targetOffset = filtersChanged ? 0 : nextOffset;

    const params = new URLSearchParams();
    params.set("tab", "reorder");

    if (bucket !== "all") {
      params.set("bucket", bucket);
    }

    if (liveSearch) {
      params.set("rq", liveSearch);
    }

    if (targetOffset > 0) {
      params.set("offset", String(targetOffset));
    }

    lastPushedReorderRef.current = `${bucket}|${liveSearch}`;
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function handleSettled(result: DistributorSettlementResult, group: DistributorMonthlyClaimGroup) {
    setNotice(
      `${result.settlement_number} settled ${result.settled_claim_count} claim${
        result.settled_claim_count === 1 ? "" : "s"
      } for ${group.company_name} · ${formatSignedInr(result.net_variance_amount)}.`,
    );
    router.refresh();
  }

  const tabLoading = tab !== initialTab;
  const claimsPending =
    tab === "claims" &&
    (month !== initialMonth.slice(0, 7) ||
      claimSearch.trim() !== initialClaimSearch ||
      claimStatus !== initialClaimStatus);
  const reorderPending =
    tab === "reorder" &&
    (bucket !== initialBucket || reorderSearch.trim() !== initialReorderSearch);
  const filteredClaims = claimSearch.trim() !== "" || claimStatus !== "all";

  const claimColumns: DataTableColumn<DistributorMonthlyClaimGroup>[] = [
    {
      id: "distributor",
      header: "Distributor",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[13px] font-medium text-ink">
            {row.company_name}
          </span>
          <span className="truncate text-[11px] text-muted">
            {[row.gstin, row.city].filter(Boolean).join(" · ") || "No GSTIN / city"}
          </span>
        </div>
      ),
    },
    {
      id: "claims",
      header: "Claims",
      align: "end",
      cell: (row) => (
        <div className="flex flex-col items-end gap-0.5">
          <span className="tnum text-[12px] text-ink">
            {new Set(row.items.map((item) => item.order_id)).size} orders
          </span>
          <span className="tnum text-[11px] text-muted">
            {row.pending_count} pending · {row.settled_count} settled · Base{" "}
            {row.base_discount_pct}%
          </span>
        </div>
      ),
    },
    {
      id: "variance",
      header: "Variance",
      align: "end",
      cell: (row) => (
        <div className="flex flex-col items-end gap-0.5">
          <span className="tnum text-[13px] font-medium text-ink">
            {formatSignedInr(row.net_variance)}
          </span>
          <span className="tnum text-[11px] text-muted">
            Unsettled {formatSignedInr(row.pending_variance)} · Settled{" "}
            {formatSignedInr(row.settled_variance)}
          </span>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <StatusPill
          tone={CLAIM_STATUS_TONES[row.status]}
          label={CLAIM_STATUS_LABELS[row.status]}
        />
      ),
    },
    {
      id: "settlement",
      header: "Settlement reference",
      cell: (row) => {
        const latest = row.settlements[0];

        if (!latest) {
          return <span className="text-[11px] text-muted">—</span>;
        }

        return (
          <div className="flex max-w-[210px] flex-col gap-0.5">
            <span className="tnum truncate text-[12px] text-ink">
              {latest.settlement_number}
            </span>
            <span className="truncate text-[11px] text-muted">
              {latest.payment_reference}
              {row.settlements.length > 1
                ? ` · +${row.settlements.length - 1} more`
                : ""}
            </span>
          </div>
        );
      },
    },
    {
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDetailTarget({
                group: row,
                month: claims?.claim_month ?? initialMonth.slice(0, 7),
              });
            }}
          >
            View
          </Button>
          {canSettle && row.pending_count > 0 ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSettleTarget({
                  group: row,
                  month: claims?.claim_month ?? initialMonth.slice(0, 7),
                });
              }}
            >
              Settle
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const reorderColumns: DataTableColumn<B2bReorderTrackerBuyer>[] = [
    {
      id: "company",
      header: "Company",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[13px] font-medium text-ink">
            {row.company_name}
          </span>
          <span className="truncate text-[11px] text-muted">
            {[row.area_beat, row.city].filter(Boolean).join(" · ") || "No area"}
          </span>
        </div>
      ),
    },
    {
      id: "type",
      header: "Buyer type",
      cell: (row) => (
        <StatusPill tone="neutral" label={BUYER_TYPE_LABELS[row.buyer_type]} />
      ),
    },
    {
      id: "contact",
      header: "Contact",
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-[12px] text-ink">
            {row.contact_person ?? "—"}
          </span>
          {row.phone ? (
            <a
              href={`tel:${row.phone.replace(/\s+/g, "")}`}
              className="tnum inline-flex w-fit items-center gap-1 text-[11px] text-muted hover:text-ink"
            >
              <PhoneIcon aria-hidden="true" size={12} />
              {row.phone}
            </a>
          ) : (
            <span className="text-[11px] text-muted">No phone</span>
          )}
        </div>
      ),
    },
    {
      id: "lastOrder",
      header: "Last order",
      cell: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="tnum text-[12px] text-ink">
            {formatDateOnly(row.last_order_date)}
          </span>
          <span className="tnum text-[11px] text-muted">
            {row.last_order_number ?? "No dispatched order"}
          </span>
        </div>
      ),
    },
    {
      id: "due",
      header: "Next reorder",
      cell: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="tnum text-[12px] text-ink">
            {formatDateOnly(row.next_reorder_due_date)}
          </span>
          <span className="tnum text-[11px] text-muted">
            {reorderTimingLabel(row)}
          </span>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <StatusPill
          tone={B2B_BUCKET_TONES[row.bucket]}
          label={B2B_BUCKET_LABELS[row.bucket]}
        />
      ),
    },
    {
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            router.push(`/orders?create=1&buyerId=${encodeURIComponent(row.buyer_id)}`)
          }
        >
          Create Reorder
        </Button>
      ),
    },
  ];

  const reorderCounts = reorder?.counts;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Distributors & B2B"
        description="Monthly distributor margin claims with net settlements, plus the 30-day B2B reorder tracker."
      />

      {!canRead ? (
        <MastersAccessRestricted
          title="Distributor claims are restricted"
          description="Only administrators and editors can read claims and the B2B reorder tracker."
        />
      ) : (
        <>
          {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

          <div
            role="group"
            aria-label="Distributor & B2B views"
            className="flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-hairline bg-surface p-1"
          >
            {(
              [
                { id: "claims", label: "Monthly Claims" },
                { id: "reorder", label: "30-Day Reorder Follow-Ups" },
              ] as const
            ).map((item) => {
              const isActive = tab === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => changeTab(item.id)}
                  className={cx(
                    "whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                    isActive
                      ? "bg-action text-action-ink"
                      : "text-muted hover:bg-elevated hover:text-ink",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {tabLoading ? (
            <div
              className="rounded-card border border-hairline bg-surface px-5 py-8 text-center"
              aria-busy="true"
            >
              <div className="mx-auto h-3 w-40 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <p className="mt-2 text-[12px] text-muted">Loading view…</p>
            </div>
          ) : null}

          {!tabLoading && tab === "claims" ? (
            <div className="space-y-4">
              {claimsError ? (
                <InlineNotice tone="critical" title="Could not load distributor claims">
                  {claimsError}
                </InlineNotice>
              ) : null}

              {claims ? (
                <div className="grid gap-3 sm:grid-cols-3">
                  <SummaryCard
                    label="Total net claim variance"
                    value={formatSignedInr(claims.summary.overall_net_variance)}
                    detail={`${claims.summary.distributor_count} distributor${
                      claims.summary.distributor_count === 1 ? "" : "s"
                    } · ${formatClaimMonth(claims.claim_month)}`}
                  />
                  <SummaryCard
                    label="Unsettled payable / receivable"
                    value={formatSignedInr(claims.summary.pending_net_variance)}
                    detail={`${claims.summary.total_pending_claims} pending claim${
                      claims.summary.total_pending_claims === 1 ? "" : "s"
                    }`}
                    muted
                  />
                  <SummaryCard
                    label="Settled claims"
                    value={String(claims.summary.total_settled_claims)}
                    detail={`Settled variance ${formatSignedInr(
                      claims.summary.settled_net_variance,
                    )}`}
                  />
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-[11px] text-muted">
                  Billing month
                  <TextInput
                    type="month"
                    value={month}
                    onChange={(event) => setMonth(event.target.value.slice(0, 7))}
                    aria-label="Billing month"
                    className="tnum h-9 w-[150px]"
                  />
                </label>
                <TextInput
                  value={claimSearch}
                  onChange={(event) => setClaimSearch(event.target.value)}
                  placeholder="Search distributor, GSTIN, order, SKU"
                  aria-label="Search distributor claims"
                  maxLength={200}
                  className="h-9 min-w-[240px] flex-1"
                />
                {claimSearch.trim() || claimStatus !== "all" || month !== initialMonth.slice(0, 7) ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setClaimSearch("");
                      setClaimStatus("all");
                      setMonth(initialMonth.slice(0, 7));
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null}
                {claimsPending ? (
                  <span className="text-[11px] text-muted" aria-live="polite">
                    Updating…
                  </span>
                ) : null}
              </div>

              <div
                role="group"
                aria-label="Claim status"
                className="flex w-fit items-center gap-1 rounded-full border border-hairline bg-surface p-1"
              >
                {CLAIM_STATUS_TABS.map((item) => {
                  const isActive = claimStatus === item.id;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setClaimStatus(item.id)}
                      className={cx(
                        "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                        isActive
                          ? "bg-elevated text-ink shadow-sm"
                          : "text-muted hover:text-ink",
                      )}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {filteredClaims ? (
                <InlineNotice tone="warning" title="Filtered totals are display-only">
                  Settlement always verifies the month's unfiltered pending claims before
                  committing, so these filtered KPI sums may not match a payout.
                </InlineNotice>
              ) : null}

              <div className="[&>section>div:first-child]:hidden">
                <DataTable
                  key={`${initialMonth}:${initialClaimSearch}:${initialClaimStatus}`}
                  label="Distributor monthly claims"
                  columns={claimColumns}
                  rows={claims?.distributors ?? []}
                  getRowId={(row) => row.buyer_id}
                  pageSize={25}
                  emptyState={
                    claimsError && (claims?.distributors.length ?? 0) === 0 ? (
                      <EmptyState
                        icon={MagnifierSlashIcon}
                        title="Could not load claims"
                        description={claimsError}
                      />
                    ) : (
                      <EmptyState
                        icon={UsersGroupRoundedIcon}
                        title={
                          filteredClaims
                            ? "No distributors match these filters"
                            : "No distributor claims for this month"
                        }
                        description={
                          filteredClaims
                            ? "Clear the search or switch the settlement status filter."
                            : "Claims appear after a distributor order is dispatched with a discount variance."
                        }
                      />
                    )
                  }
                />
              </div>
            </div>
          ) : null}

          {!tabLoading && tab === "reorder" ? (
            <div className="space-y-4">
              {reorderError ? (
                <InlineNotice tone="critical" title="Could not load the reorder tracker">
                  {reorderError}
                </InlineNotice>
              ) : null}

              {reorder ? (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                  <StatusPill tone="neutral" label={`As of ${formatDateOnly(reorder.as_of_date)}`} />
                  <StatusPill
                    tone="neutral"
                    label={`${reorder.counts.never_ordered} never ordered`}
                  />
                  <span>
                    Buckets are computed in IST; D2C and marketplace house accounts are
                    excluded.
                  </span>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <TextInput
                  value={reorderSearch}
                  onChange={(event) => setReorderSearch(event.target.value)}
                  placeholder="Search company, contact, city or beat"
                  aria-label="Search B2B buyers"
                  maxLength={200}
                  className="h-9 min-w-[240px] flex-1"
                />
                {reorderSearch.trim() || bucket !== "all" ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setReorderSearch("");
                      setBucket("all");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null}
                {reorderPending ? (
                  <span className="text-[11px] text-muted" aria-live="polite">
                    Updating…
                  </span>
                ) : null}
              </div>

              <div
                role="group"
                aria-label="Reorder alert bucket"
                className="flex w-fit max-w-full items-center gap-1 overflow-x-auto rounded-full border border-hairline bg-surface p-1"
              >
                {REORDER_BUCKET_TABS.map((item) => {
                  const isActive = bucket === item.id;
                  const count =
                    item.id === "all"
                      ? reorderCounts?.total
                      : reorderCounts?.[item.id];

                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setBucket(item.id)}
                      className={cx(
                        "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors",
                        isActive
                          ? "bg-elevated text-ink shadow-sm"
                          : "text-muted hover:text-ink",
                      )}
                    >
                      {item.label}
                      {count !== undefined ? ` (${count})` : ""}
                    </button>
                  );
                })}
              </div>

              <div className="[&>section>div:first-child]:hidden">
                <DataTable
                  key={`${initialBucket}:${initialReorderSearch}:${initialReorderOffset}`}
                  label="B2B 30-day reorder tracker"
                  columns={reorderColumns}
                  rows={reorderBuyers}
                  getRowId={(row) => row.buyer_id}
                  pageSize={REORDER_PAGE_SIZE}
                  emptyState={
                    reorderError && reorderBuyers.length === 0 ? (
                      <EmptyState
                        icon={MagnifierSlashIcon}
                        title="Could not load the reorder tracker"
                        description={reorderError}
                      />
                    ) : (
                      <EmptyState
                        icon={UsersGroupRoundedIcon}
                        title={
                          bucket === "all"
                            ? "No B2B buyers to track"
                            : "No buyers in this alert bucket"
                        }
                        description="Adjust the bucket or search to widen the follow-up list."
                      />
                    )
                  }
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="tnum text-[11px] text-muted">
                  {reorderBuyers.length === 0
                    ? "No rows on this page"
                    : `Showing ${initialReorderOffset + 1}–${
                        initialReorderOffset + reorderBuyers.length
                      }`}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={initialReorderOffset <= 0}
                    onClick={() =>
                      goToReorderOffset(
                        Math.max(0, initialReorderOffset - REORDER_PAGE_SIZE),
                      )
                    }
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!reorderHasMore}
                    onClick={() =>
                      goToReorderOffset(initialReorderOffset + REORDER_PAGE_SIZE)
                    }
                  >
                    Next
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}

      {detailTarget ? (
        <ClaimDetailDrawer
          open
          group={detailTarget.group}
          claimMonth={detailTarget.month}
          canSettle={canSettle}
          onClose={() => setDetailTarget(null)}
          onSettle={() => {
            setSettleTarget({
              group: detailTarget.group,
              month: detailTarget.month,
            });
            setDetailTarget(null);
          }}
        />
      ) : null}

      {settleTarget ? (
        <SettleClaimDrawer
          open
          group={settleTarget.group}
          claimMonth={settleTarget.month}
          onClose={() => setSettleTarget(null)}
          onSettled={(result) => handleSettled(result, settleTarget.group)}
        />
      ) : null}
    </div>
  );
}

function SummaryCard({
  label,
  value,
  detail,
  muted = false,
}: {
  label: string;
  value: string;
  detail: string;
  muted?: boolean;
}) {
  return (
    <div className="rounded-card border border-hairline bg-surface px-4 py-3">
      <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
      <p
        className={
          muted
            ? "tnum mt-1 text-[22px] font-medium text-ink"
            : "tnum mt-1 text-[22px] font-semibold text-ink"
        }
      >
        {value}
      </p>
      <p className="mt-1 text-[11px] text-muted">{detail}</p>
    </div>
  );
}
