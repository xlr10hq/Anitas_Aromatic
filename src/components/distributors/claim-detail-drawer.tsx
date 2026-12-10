"use client";

import { Button } from "@/components/ui/button";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatDateOnly, formatInr } from "@/lib/masters";
import {
  CLAIM_STATUS_LABELS,
  CLAIM_STATUS_TONES,
  formatClaimMonth,
  formatSignedInr,
} from "@/lib/distributors";
import type { DistributorMonthlyClaimGroup } from "@/modules/distributors/types";

export interface ClaimDetailDrawerProps {
  open: boolean;
  group: DistributorMonthlyClaimGroup;
  claimMonth: string;
  canSettle: boolean;
  onClose: () => void;
  onSettle: () => void;
}

export function ClaimDetailDrawer({
  open,
  group,
  claimMonth,
  canSettle,
  onClose,
  onSettle,
}: ClaimDetailDrawerProps) {
  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      size="lg"
      eyebrow="Distributors · Monthly claims"
      title={group.company_name}
      description={`${formatClaimMonth(claimMonth)} claim variance, items and settlement references.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {canSettle && group.pending_count > 0 ? (
            <Button onClick={onSettle}>Settle remaining claims</Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill
            tone={CLAIM_STATUS_TONES[group.status]}
            label={CLAIM_STATUS_LABELS[group.status]}
          />
          <StatusPill tone="neutral" label={`Base discount ${group.base_discount_pct}%`} />
          <StatusPill tone="neutral" label={`${group.pending_count} pending`} />
          <StatusPill tone="neutral" label={`${group.settled_count} settled`} />
        </div>

        <dl className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-3">
          <Detail label="Net variance" value={formatSignedInr(group.net_variance)} strong />
          <Detail label="Pending variance" value={formatSignedInr(group.pending_variance)} />
          <Detail label="Settled variance" value={formatSignedInr(group.settled_variance)} />
          <Detail label="GSTIN" value={group.gstin ?? "—"} />
          <Detail label="City" value={group.city ?? "—"} />
          <Detail label="Billing month" value={formatClaimMonth(claimMonth)} />
        </dl>

        {group.settlements.length > 0 ? (
          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-ink">Settlement references</h3>
            <ul className="divide-y divide-hairline overflow-hidden rounded-control border border-hairline">
              {group.settlements.map((settlement) => (
                <li
                  key={settlement.settlement_id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="tnum text-[12px] text-ink">{settlement.settlement_number}</p>
                    <p className="truncate text-[11px] text-muted">
                      {settlement.payment_reference} · {formatDateOnly(settlement.settled_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="tnum text-[11px] text-muted">
                      {settlement.claim_count} claims
                    </span>
                    <span className="tnum text-[12px] font-medium text-ink">
                      {formatSignedInr(settlement.net_variance_amount)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="text-[11px] leading-5 text-muted">
            No settlement has been recorded for this distributor and month.
          </p>
        )}

        <section className="space-y-2">
          <h3 className="text-[13px] font-semibold text-ink">Claim items</h3>
          <div className="overflow-x-auto rounded-control border border-hairline">
            <table className="w-full min-w-[860px] border-collapse text-[12px]">
              <thead className="bg-canvas">
                <tr className="border-b border-hairline text-[11px] uppercase tracking-wider text-muted">
                  <th className="px-3 py-2 text-start font-medium">Order / item</th>
                  <th className="px-3 py-2 text-end font-medium">Billed</th>
                  <th className="px-3 py-2 text-end font-medium">MRP</th>
                  <th className="px-3 py-2 text-end font-medium">Gross</th>
                  <th className="px-3 py-2 text-end font-medium">Base</th>
                  <th className="px-3 py-2 text-end font-medium">Actual</th>
                  <th className="px-3 py-2 text-end font-medium">Variance</th>
                  <th className="px-3 py-2 text-start font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {group.items.map((item) => (
                  <tr
                    key={item.id}
                    className={
                      item.status === "pending"
                        ? "border-b border-hairline/70 bg-status-warning-soft/20 last:border-b-0"
                        : "border-b border-hairline/70 last:border-b-0"
                    }
                  >
                    <td className="px-3 py-2">
                      <p className="tnum text-[11px] text-muted">
                        {item.order_number ?? item.order_id} · {formatDateOnly(item.order_date)}
                      </p>
                      <p className="text-[12px] text-ink">
                        {item.sku_code ?? "—"} · {item.product_name ?? "Item"}
                      </p>
                      {item.payment_reference ? (
                        <p className="truncate text-[11px] text-muted">
                          {item.settlement_number} · {item.payment_reference}
                        </p>
                      ) : null}
                    </td>
                    <td className="tnum px-3 py-2 text-end text-ink">{item.billed_quantity}</td>
                    <td className="tnum px-3 py-2 text-end text-muted">
                      {formatInr(item.unit_mrp)}
                    </td>
                    <td className="tnum px-3 py-2 text-end text-muted">
                      {formatInr(item.line_gross)}
                    </td>
                    <td className="tnum px-3 py-2 text-end text-muted">
                      {item.base_discount_pct}% · {formatInr(item.base_discount_amount)}
                    </td>
                    <td className="tnum px-3 py-2 text-end text-muted">
                      {item.final_discount_pct}% · {formatInr(item.actual_discount_amount)}
                    </td>
                    <td className="tnum px-3 py-2 text-end font-medium text-ink">
                      {formatSignedInr(item.rupee_variance)}
                      <span className="block text-[11px] font-normal text-muted">
                        {item.variance_pct > 0 ? "+" : ""}
                        {item.variance_pct}%
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <StatusPill
                        tone={item.status === "pending" ? "warning" : "healthy"}
                        label={item.status === "pending" ? "Unsettled" : "Settled"}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </SlideOverDrawer>
  );
}

function Detail({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-[11px] uppercase tracking-wider text-muted">{label}</dt>
      <dd className={strong ? "tnum font-semibold text-ink" : "tnum truncate text-ink"}>
        {value}
      </dd>
    </div>
  );
}
