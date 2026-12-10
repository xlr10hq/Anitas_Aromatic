"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import {
  ArrowRightUpIcon,
  BagIcon,
  BoxIcon,
  ClipboardAddIcon,
  ClipboardListIcon,
  PulseIcon,
  UsersGroupRoundedIcon,
} from "@solar-icons/react/linear";

import { DispatchTrendChart } from "@/components/dashboard/dispatch-trend-chart";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import {
  DASHBOARD_RANGE_LABELS,
  DASHBOARD_RANGES,
  EXPIRY_BUCKET_TONES,
  expiryBucketLabel,
  type DashboardRange,
} from "@/lib/dashboard";
import { formatDateOnly, formatInr } from "@/lib/masters";
import { ORDER_CHANNEL_LABELS } from "@/lib/orders";
import { requestQuickReceive } from "@/lib/quick-actions";
import type { DashboardSummary } from "@/modules/dashboard/types";

export interface DashboardScreenProps {
  summary: DashboardSummary | null;
  range: DashboardRange;
  error: string | null;
}

export function DashboardScreen({ summary, range, error }: DashboardScreenProps) {
  const router = useRouter();

  if (!summary) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Dashboard"
          description="Executive stock, buying, dispatch and B2B signals."
        />
        <InlineNotice tone="critical" title="Could not load the dashboard">
          {error ?? "The dashboard summary is unavailable."}
        </InlineNotice>
        <EmptyState
          icon={PulseIcon}
          title="No dashboard data"
          description="Refresh the page or ask an administrator to check the dashboard RPC."
        />
      </div>
    );
  }

  const { inventory, procurement, orders, b2b_and_claims: b2b } = summary;
  const isStaff = summary.role === "admin" || summary.role === "editor";
  const lowStockTotal =
    inventory.low_stock_products_count + inventory.low_stock_packaging_count;
  const hasLowStock = lowStockTotal > 0;
  const hasOutOfStock = inventory.out_of_stock_products_count > 0;
  const reordersDue = b2b ? b2b.b2b_overdue_count + b2b.b2b_due_soon_count : 0;
  const expiringRows = inventory.expiring_batches;
  const expiryWatchTotal =
    inventory.expiring_60d_count +
    inventory.expiring_90d_count +
    inventory.expired_in_stock_count;
  const expiryListCapped =
    expiringRows.length >= 20 || expiryWatchTotal > expiringRows.length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        description={`Executive snapshot for ${formatDateOnly(summary.as_of_date)} · ${DASHBOARD_RANGE_LABELS[range]} trend window.`}
        actions={
          <div
            role="group"
            aria-label="Dashboard trend window"
            className="flex w-fit items-center gap-1 rounded-full border border-hairline bg-surface p-1"
          >
            {DASHBOARD_RANGES.map((option) => (
              <Link
                key={option}
                href={`/dashboard?range=${option}`}
                aria-current={range === option ? "page" : undefined}
                className={cx(
                  "rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors",
                  range === option
                    ? "bg-action text-action-ink"
                    : "text-muted hover:bg-elevated hover:text-ink",
                )}
              >
                {DASHBOARD_RANGE_LABELS[option]}
              </Link>
            ))}
          </div>
        }
      />

      {error ? (
        <InlineNotice tone="warning" title="Dashboard partially loaded">
          {error}
        </InlineNotice>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          title="Low-stock SKUs"
          value={String(inventory.low_stock_products_count)}
          detail={`${inventory.out_of_stock_products_count} out of stock · ${inventory.low_stock_packaging_count} packaging low`}
          href="/inventory"
          badge={
            <StatusPill
              tone={hasOutOfStock ? "critical" : hasLowStock ? "warning" : "healthy"}
              label={
                hasOutOfStock
                  ? "Critical"
                  : hasLowStock
                    ? "Needs attention"
                    : "Healthy"
              }
            />
          }
        />

        <KpiCard
          title="Pending PO approvals"
          value={procurement ? String(procurement.draft_pos_count) : "—"}
          detail={
            procurement
              ? `${formatInr(procurement.open_po_value)} open · Gate 1`
              : "Admin/editor access required"
          }
          href={procurement ? "/buying?view=orders&status=draft" : undefined}
          badge={
            <StatusPill
              tone={
                procurement
                  ? procurement.draft_pos_count > 0
                    ? "warning"
                    : "healthy"
                  : "neutral"
              }
              label={procurement ? (procurement.draft_pos_count > 0 ? "Awaiting approval" : "Clear") : "Staff only"}
            />
          }
        />

        <KpiCard
          title="B2B reorders due"
          value={b2b ? String(reordersDue) : "—"}
          detail={
            b2b
              ? `${b2b.b2b_overdue_count} overdue · ${b2b.b2b_due_soon_count} due soon${
                  b2b.pending_claims_count > 0
                    ? ` · claims ${b2b.pending_claims_count}`
                    : ""
                }`
              : "Admin/editor access required"
          }
          href={b2b ? "/distributors?tab=reorder" : undefined}
          badge={
            <StatusPill
              tone={
                b2b
                  ? b2b.b2b_overdue_count > 0
                    ? "critical"
                    : b2b.b2b_due_soon_count > 0
                      ? "warning"
                      : "healthy"
                  : "neutral"
              }
              label={b2b ? (b2b.b2b_overdue_count > 0 ? "Overdue" : b2b.b2b_due_soon_count > 0 ? "Due soon" : "On track") : "Staff only"}
            />
          }
        />

        <KpiCard
          title="Expiring in ≤60 days"
          value={String(inventory.expiring_60d_count)}
          detail={`${inventory.expiring_90d_count} at 61–90 days · ${inventory.expired_in_stock_count} expired in stock`}
          href="/inventory?tab=finished"
          badge={
            <StatusPill
              tone={
                inventory.expired_in_stock_count > 0
                  ? "critical"
                  : inventory.expiring_60d_count > 0
                    ? "warning"
                    : "healthy"
              }
              label="FEFO watch"
            />
          }
        />

        <KpiCard
          title="Dispatched revenue"
          value={orders ? formatInr(orders.dispatched_period_net_revenue) : "—"}
          detail={
            orders
              ? `${orders.dispatched_period_count} orders · ${orders.dispatched_period_units} units · ${orders.dispatched_today_count} today`
              : "Admin/editor access required"
          }
          href={orders ? "/orders?tab=dispatched" : undefined}
          badge={
            <StatusPill
              tone={orders ? "healthy" : "neutral"}
              label={orders ? DASHBOARD_RANGE_LABELS[range] : "Staff only"}
            />
          }
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        {orders ? (
          <DispatchTrendChart points={orders.daily_trend} />
        ) : (
          <section className="rounded-card border border-hairline bg-surface">
            <div className="border-b border-hairline px-4 py-3">
              <h2 className="text-[13px] font-semibold text-ink">
                Dispatched revenue &amp; order volume
              </h2>
              <p className="mt-0.5 text-[11px] text-muted">
                Revenue trends are visible to administrators and editors.
              </p>
            </div>
            <EmptyState
              icon={PulseIcon}
              title="Revenue trend is restricted"
              description="Viewers can see inventory expiry signals but not dispatch revenue."
              className="py-10"
            />
          </section>
        )}

        <section
          aria-labelledby="quick-actions-heading"
          className="rounded-card border border-hairline bg-surface"
        >
          <div className="border-b border-hairline px-4 py-3">
            <h2 id="quick-actions-heading" className="text-[13px] font-semibold text-ink">
              Quick actions
            </h2>
            <p className="mt-0.5 text-[11px] text-muted">
              Actions available to your role.
            </p>
          </div>
          <div className="space-y-2 p-3">
            {summary.role === "admin" ? (
              <Button
                variant="secondary"
                fullWidth
                leadingIcon={ClipboardAddIcon}
                onClick={() => router.push("/buying?view=orders")}
              >
                Create Purchase Order
              </Button>
            ) : null}
            {isStaff ? (
              <Button
                variant="secondary"
                fullWidth
                leadingIcon={ClipboardListIcon}
                onClick={() => requestQuickReceive()}
              >
                Quick Receive GRN
              </Button>
            ) : null}
            {isStaff ? (
              <Button
                variant="secondary"
                fullWidth
                leadingIcon={BagIcon}
                onClick={() => router.push("/orders?create=1")}
              >
                Create B2B Order
              </Button>
            ) : null}
            {isStaff ? (
              <Button
                variant="secondary"
                fullWidth
                leadingIcon={UsersGroupRoundedIcon}
                onClick={() => router.push("/distributors?tab=claims")}
              >
                Monthly Claims
              </Button>
            ) : null}
            {!isStaff ? (
              <Button
                variant="secondary"
                fullWidth
                leadingIcon={BoxIcon}
                onClick={() => router.push("/inventory")}
              >
                View Inventory
              </Button>
            ) : null}
          </div>

          {orders && orders.by_channel.length > 0 ? (
            <div className="border-t border-hairline px-4 py-3">
              <h3 className="text-[11px] uppercase tracking-wider text-muted">
                Revenue by channel
              </h3>
              <ul className="mt-2 space-y-1.5">
                {orders.by_channel.map((channel) => (
                  <li
                    key={channel.channel}
                    className="flex items-center justify-between gap-2 text-[12px]"
                  >
                    <span className="text-muted">
                      {ORDER_CHANNEL_LABELS[channel.channel]}
                    </span>
                    <span className="tnum text-ink">
                      {formatInr(channel.net_revenue)}
                      <span className="ms-1 text-[10px] text-muted">
                        ({channel.order_count})
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      </div>

      <section
        aria-labelledby="expiring-heading"
        className="overflow-hidden rounded-card border border-hairline bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3">
          <div>
            <h2 id="expiring-heading" className="text-[13px] font-semibold text-ink">
              Expiring stock
            </h2>
            <p className="mt-0.5 text-[11px] text-muted">
              In-stock batches inside the 60/90-day watch window and already expired,
              soonest first.
            </p>
          </div>
          <Link
            href="/inventory?tab=finished"
            className="inline-flex items-center gap-1 text-[11px] text-muted transition-colors hover:text-ink"
          >
            Open inventory <ArrowRightUpIcon aria-hidden="true" size={13} />
          </Link>
        </div>

        {expiringRows.length === 0 ? (
          <EmptyState
            icon={PulseIcon}
            title="No batches expiring in 90 days"
            description="There is nothing to clear or discount for expiry right now."
            className="py-10"
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-[13px]">
                <thead className="bg-canvas">
                  <tr className="border-b border-hairline text-[11px] uppercase tracking-wider text-muted">
                    <th className="px-4 py-2.5 text-start font-medium">SKU / product</th>
                    <th className="px-4 py-2.5 text-start font-medium">Batch</th>
                    <th className="px-4 py-2.5 text-start font-medium">Location</th>
                    <th className="px-4 py-2.5 text-end font-medium">Available</th>
                    <th className="px-4 py-2.5 text-start font-medium">Expiry</th>
                    <th className="px-4 py-2.5 text-start font-medium">Signal</th>
                  </tr>
                </thead>
                <tbody>
                  {expiringRows.map((batch) => (
                    <tr
                      key={`${batch.batch_id}:${batch.location_id}`}
                      className="border-b border-hairline/70 last:border-b-0"
                    >
                      <td className="px-4 py-3">
                        <p className="tnum text-[11px] text-muted">{batch.sku_code}</p>
                        <p className="text-[12px] text-ink">{batch.product_name}</p>
                      </td>
                      <td className="tnum px-4 py-3 text-[12px] text-ink">
                        {batch.batch_number}
                      </td>
                      <td className="px-4 py-3 text-[12px] text-muted">
                        {batch.location_name}
                      </td>
                      <td className="tnum px-4 py-3 text-end text-[12px] text-ink">
                        {batch.available}
                      </td>
                      <td className="tnum px-4 py-3 text-[12px] text-muted">
                        {formatDateOnly(batch.expiry_date)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill
                          tone={EXPIRY_BUCKET_TONES[batch.expiry_bucket]}
                          label={expiryBucketLabel(batch.expiry_bucket, batch.days_to_expiry)}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {expiryListCapped ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline px-4 py-2 text-[11px] text-muted">
                <p>
                  Showing top {expiringRows.length} expiring batches
                  {expiryWatchTotal > expiringRows.length
                    ? ` of ${expiryWatchTotal}`
                    : ""}
                  .
                </p>
                <Link
                  href="/inventory?tab=finished"
                  className="inline-flex items-center gap-1 text-muted transition-colors hover:text-ink"
                >
                  View all in Inventory
                  <ArrowRightUpIcon aria-hidden="true" size={13} />
                </Link>
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

function KpiCard({
  title,
  value,
  detail,
  badge,
  href,
}: {
  title: string;
  value: string;
  detail: string;
  badge: ReactNode;
  href?: string;
}) {
  const body = (
    <div className="flex h-full flex-col gap-2 rounded-card border border-hairline bg-surface p-4 transition-colors hover:bg-elevated">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] uppercase tracking-wider text-muted">{title}</p>
        {badge}
      </div>
      <p
        className="tnum truncate text-[24px] font-semibold leading-none text-ink"
        title={value}
      >
        {value}
      </p>
      <p className="mt-auto line-clamp-2 text-[11px] leading-4 text-muted">{detail}</p>
    </div>
  );

  if (!href) {
    return body;
  }

  return (
    <Link href={href} className="block rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/40">
      {body}
    </Link>
  );
}
