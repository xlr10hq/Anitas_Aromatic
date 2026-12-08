"use client";

import { useEffect, useState } from "react";
import { MagnifierSlashIcon } from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatMasterError } from "@/lib/format-master-error";
import { formatDateOnly, formatInr, BUYER_TYPE_LABELS } from "@/lib/masters";
import {
  batchExpirySignal,
  ORDER_CHANNEL_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONES,
} from "@/lib/orders";
import { getOrderDetail } from "@/modules/orders/orders";
import type { OrderDetail } from "@/modules/orders/types";

export interface OrderDetailDrawerProps {
  open: boolean;
  orderId: string;
  onClose: () => void;
  /** Provided only for pending orders. */
  onDispatch: (() => void) | null;
}

export function OrderDetailDrawer({
  open,
  orderId,
  onClose,
  onDispatch,
}: OrderDetailDrawerProps) {
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setDetail(null);

    getOrderDetail(orderId)
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setError(formatMasterError(result.error, "Could not load this order."));
          return;
        }

        setDetail(result.data);
      })
      .catch((cause) => {
        if (!cancelled) {
          setError(formatMasterError(cause, "Could not load this order."));
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, orderId, reloadToken]);

  const canDispatch = detail?.status === "pending" && onDispatch !== null;

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      size="lg"
      eyebrow="Orders · Detail"
      title={detail ? detail.order_number : "Order detail"}
      description="Header, priced lines and the immutable dispatch allocation snapshot."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {canDispatch && onDispatch ? (
            <Button onClick={onDispatch}>Open Dispatch Verification</Button>
          ) : null}
        </>
      }
    >
      {loading ? (
        <div className="rounded-control border border-hairline bg-surface px-4 py-8 text-center" aria-busy="true">
          <div className="mx-auto h-3 w-40 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
          <p className="mt-2 text-[12px] text-muted">Loading order detail…</p>
        </div>
      ) : error ? (
        <div className="space-y-3">
          <InlineNotice tone="critical" title="Could not load this order">
            {error}
          </InlineNotice>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setReloadToken((token) => token + 1)}
          >
            Retry
          </Button>
        </div>
      ) : detail ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              tone={ORDER_STATUS_TONES[detail.status]}
              label={ORDER_STATUS_LABELS[detail.status]}
            />
            <StatusPill tone="neutral" label={ORDER_CHANNEL_LABELS[detail.channel]} />
            {detail.buyer ? (
              <StatusPill
                tone="neutral"
                label={BUYER_TYPE_LABELS[detail.buyer.buyer_type]}
              />
            ) : null}
            {detail.external_order_id ? (
              <StatusPill tone="neutral" label={`Ext ${detail.external_order_id}`} />
            ) : null}
          </div>

          <dl className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-3">
            <Detail label="Order date" value={formatDateOnly(detail.order_date)} />
            <Detail label="Buyer" value={detail.buyer?.company_name ?? detail.buyer_name ?? "—"} />
            <Detail
              label="Fulfil from"
              value={detail.location?.name ?? detail.location_name ?? "—"}
            />
            <Detail label="Customer" value={detail.customer_name ?? "—"} />
            <Detail label="AWB" value={detail.awb_number ?? "—"} numeric />
            <Detail
              label="Base discount"
              value={`${detail.buyer_discount_pct}%`}
              numeric
            />
            <Detail
              label="Created"
              value={
                detail.created_at
                  ? `${formatDateOnly(detail.created_at)}${detail.created_by_name ? ` · ${detail.created_by_name}` : ""}`
                  : "—"
              }
            />
            <Detail
              label="Dispatched"
              value={
                detail.dispatched_at
                  ? `${formatDateOnly(detail.dispatched_at)}${detail.dispatched_by_name ? ` · ${detail.dispatched_by_name}` : ""}`
                  : "—"
              }
            />
            <Detail
              label="Cancelled"
              value={
                detail.cancelled_at
                  ? `${formatDateOnly(detail.cancelled_at)} · ${detail.cancellation_reason ?? "No reason"}`
                  : "—"
              }
            />
          </dl>

          {detail.notes ? (
            <p className="rounded-control border border-hairline bg-canvas px-3 py-2 text-[12px] leading-5 text-muted">
              {detail.notes}
            </p>
          ) : null}

          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-ink">Lines</h3>
            <div className="overflow-x-auto rounded-control border border-hairline">
              <table className="w-full min-w-[640px] border-collapse text-[12px]">
                <thead className="bg-canvas">
                  <tr className="border-b border-hairline text-[11px] uppercase tracking-wider text-muted">
                    <th className="px-3 py-2 text-start font-medium">Product</th>
                    <th className="px-3 py-2 text-end font-medium">Billed</th>
                    <th className="px-3 py-2 text-end font-medium">Free</th>
                    <th className="px-3 py-2 text-end font-medium">Total</th>
                    <th className="px-3 py-2 text-end font-medium">MRP</th>
                    <th className="px-3 py-2 text-end font-medium">Disc.</th>
                    <th className="px-3 py-2 text-end font-medium">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.lines.map((line) => (
                    <tr key={line.id} className="border-b border-hairline/70 last:border-b-0">
                      <td className="px-3 py-2">
                        <p className="tnum text-[11px] text-muted">{line.sku_code}</p>
                        <p className="text-[12px] text-ink">{line.product_name}</p>
                        {line.applied_offer_title ? (
                          <p className="text-[11px] text-muted">
                            {line.applied_offer_title}
                          </p>
                        ) : null}
                      </td>
                      <td className="tnum px-3 py-2 text-end text-ink">{line.billed_quantity}</td>
                      <td className="tnum px-3 py-2 text-end text-muted">{line.free_quantity}</td>
                      <td className="tnum px-3 py-2 text-end text-ink">{line.total_quantity}</td>
                      <td className="tnum px-3 py-2 text-end text-muted">
                        {formatInr(line.unit_mrp)}
                      </td>
                      <td className="tnum px-3 py-2 text-end text-muted">
                        {line.final_discount_pct}%
                      </td>
                      <td className="tnum px-3 py-2 text-end font-medium text-ink">
                        {formatInr(line.line_net)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <dl className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-4">
            <Detail label="Gross" value={formatInr(detail.gross_amount)} numeric />
            <Detail label="Discount" value={`- ${formatInr(detail.discount_amount)}`} numeric />
            <Detail label="Net payable" value={formatInr(detail.net_amount)} numeric strong />
            <Detail label="Units" value={String(detail.total_quantity)} numeric strong />
          </dl>

          {detail.dispatch_allocations.length > 0 ? (
            <section className="space-y-2">
              <h3 className="text-[13px] font-semibold text-ink">
                Dispatch allocations (FEFO snapshot)
              </h3>
              <ul className="divide-y divide-hairline overflow-hidden rounded-control border border-hairline">
                {detail.dispatch_allocations.map((allocation) => {
                  const expiry = batchExpirySignal(allocation.expiry_date);

                  return (
                    <li
                      key={allocation.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[12px] text-ink">
                          {allocation.item_code ?? allocation.item_id} ·{" "}
                          {allocation.item_name ?? "Item"}
                        </p>
                        <p className="tnum text-[11px] text-muted">
                          Batch {allocation.batch_number ?? "—"}
                          {allocation.expiry_date
                            ? ` · ${formatDateOnly(allocation.expiry_date)}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        {allocation.expiry_date ? (
                          <StatusPill tone={expiry.tone} label={expiry.label} />
                        ) : null}
                        <span className="tnum text-[12px] text-ink">
                          {allocation.quantity_dispatched}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : detail.status === "pending" ? (
            <EmptyState
              icon={MagnifierSlashIcon}
              title="No dispatch allocations yet"
              description="Allocations are recorded when the order is dispatched."
            />
          ) : null}
        </div>
      ) : null}
    </SlideOverDrawer>
  );
}

function Detail({
  label,
  value,
  numeric = false,
  strong = false,
}: {
  label: string;
  value: string;
  numeric?: boolean;
  strong?: boolean;
}) {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="text-[11px] uppercase tracking-wider text-muted">{label}</dt>
      <dd
        className={
          strong
            ? "tnum font-semibold text-ink"
            : numeric
              ? "tnum text-ink"
              : "truncate text-ink"
        }
      >
        {value}
      </dd>
    </div>
  );
}
