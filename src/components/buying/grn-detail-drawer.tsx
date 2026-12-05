"use client";

import { useEffect, useState } from "react";

import { MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatMasterError } from "@/lib/format-master-error";
import { formatDateOnly, formatInr } from "@/lib/masters";
import { PO_TYPE_LABELS } from "@/lib/procurement";
import { getGrnDetail } from "@/modules/procurement/grns";
import type { GrnDetail } from "@/modules/procurement/types";

export interface GrnDetailDrawerProps {
  open: boolean;
  grnId: string | null;
  onClose: () => void;
}

/** Immutable audit view of a posted GRN: batches, wastage and ledger deductions. */
export function GrnDetailDrawer({ open, grnId, onClose }: GrnDetailDrawerProps) {
  const [detail, setDetail] = useState<GrnDetail | null>(null);
  const [loading, setLoading] = useState(grnId !== null);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!grnId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    getGrnDetail(grnId)
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setError(formatMasterError(result.error, "Could not load this GRN."));
          return;
        }

        setDetail(result.data);
      })
      .catch((cause) => {
        if (!cancelled) {
          setError(formatMasterError(cause, "Could not load this GRN."));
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
  }, [grnId, reloadToken]);

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      size="lg"
      eyebrow="Buying · GRN audit"
      title={detail ? detail.grn_number : "Goods receipt note"}
      description="Immutable audit trail of the posted receipt, batches and factory packaging deductions."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {loading ? (
        <div className="space-y-4" aria-busy="true">
          {[0, 1, 2].map((row) => (
            <div key={row} className="space-y-2">
              <div className="h-3 w-28 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <div className="h-9 w-full animate-pulse rounded-control bg-canvas motion-reduce:animate-none" />
            </div>
          ))}
          <span className="sr-only">Loading GRN audit detail…</span>
        </div>
      ) : error ? (
        <div className="space-y-3">
          <InlineNotice tone="critical" title="Could not load this GRN">
            {error}
          </InlineNotice>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setReloadToken((token) => token + 1)}
          >
            Try again
          </Button>
        </div>
      ) : detail ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill tone="healthy" label="Posted" />
            {detail.po_type ? <MasterBadge>{PO_TYPE_LABELS[detail.po_type]}</MasterBadge> : null}
            <span className="tnum text-[11px] text-muted">
              Received {formatDateOnly(detail.received_date)}
            </span>
          </div>

          <section className="space-y-3">
            <dl className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-3">
              <Detail label="PO number" value={detail.po_number ?? "—"} />
              <Detail label="Supplier" value={detail.supplier_name ?? "—"} />
              <Detail label="Delivery location" value={detail.delivery_location_name ?? "—"} />
              <Detail label="Invoice" value={detail.supplier_invoice_number ?? "—"} />
              <Detail label="Received by" value={detail.received_by_name ?? "—"} />
              <Detail label="Items" value={String(detail.item_count)} />
            </dl>
            {detail.notes ? (
              <p className="rounded-control border border-hairline bg-canvas px-3 py-2 text-[12px] leading-5 text-muted">
                {detail.notes}
              </p>
            ) : null}
          </section>

          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-ink">Received lines</h3>
            <div className="overflow-auto rounded-control border border-hairline">
              <table className="w-full min-w-[720px] border-collapse text-[12px]">
                <caption className="sr-only">GRN lines with batch assignments</caption>
                <thead className="bg-surface">
                  <tr className="border-b border-hairline">
                    {[
                      "Item",
                      "Batch / expiry",
                      "Ordered",
                      "PO received",
                      "Good",
                      "Damaged",
                      "Wastage",
                      "Unit cost",
                    ].map((heading, index) => (
                      <th
                        key={heading}
                        scope="col"
                        className={
                          index <= 1
                            ? "whitespace-nowrap px-3 py-2 text-start text-[10px] font-medium uppercase tracking-wider text-muted"
                            : "whitespace-nowrap px-3 py-2 text-end text-[10px] font-medium uppercase tracking-wider text-muted"
                        }
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item) => (
                    <tr key={item.id} className="border-b border-hairline/70 last:border-b-0">
                      <td className="px-3 py-2">
                        <p className="font-medium text-ink">{item.item_name ?? "—"}</p>
                        <p className="tnum text-[11px] text-muted">
                          {item.item_code ?? "—"} · {item.unit_of_measure ?? "pcs"}
                        </p>
                      </td>
                      <td className="px-3 py-2">
                        <p className="tnum text-[12px] text-ink">{item.batch_number ?? "—"}</p>
                        <p className="tnum text-[11px] text-muted">
                          {item.expiry_date ? `Exp ${formatDateOnly(item.expiry_date)}` : "No batch"}
                          {item.batch_mrp != null ? ` · ${formatInr(item.batch_mrp)}` : ""}
                        </p>
                      </td>
                      <td className="tnum px-3 py-2 text-end text-muted">{item.ordered_qty}</td>
                      <td className="tnum px-3 py-2 text-end text-muted">
                        {item.po_received_qty}
                      </td>
                      <td className="tnum px-3 py-2 text-end text-ink">{item.received_qty}</td>
                      <td className="tnum px-3 py-2 text-end text-ink">{item.damaged_qty}</td>
                      <td className="tnum px-3 py-2 text-end text-ink">
                        {item.packaging_wastage_qty}
                      </td>
                      <td className="tnum px-3 py-2 text-end text-ink">
                        {formatInr(item.unit_cost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="space-y-2">
            <h3 className="text-[13px] font-semibold text-ink">
              Factory packaging deductions
            </h3>
            {detail.packaging_deductions.length === 0 ? (
              <p className="text-[11px] leading-5 text-muted">
                No factory packaging was consumed by this receipt.
              </p>
            ) : (
              <div className="overflow-auto rounded-control border border-hairline">
                <table className="w-full min-w-[560px] border-collapse text-[12px]">
                  <caption className="sr-only">Packaging deducted at the factory</caption>
                  <thead className="bg-surface">
                    <tr className="border-b border-hairline">
                      {["Packaging", "Factory", "Used", "Wastage", "Total", "Movement"].map(
                        (heading, index) => (
                          <th
                            key={heading}
                            scope="col"
                            className={
                              index <= 1
                                ? "whitespace-nowrap px-3 py-2 text-start text-[10px] font-medium uppercase tracking-wider text-muted"
                                : "whitespace-nowrap px-3 py-2 text-end text-[10px] font-medium uppercase tracking-wider text-muted"
                            }
                          >
                            {heading}
                          </th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {detail.packaging_deductions.map((deduction) => (
                      <tr
                        key={deduction.id}
                        className="border-b border-hairline/70 last:border-b-0"
                      >
                        <td className="px-3 py-2">
                          <p className="font-medium text-ink">
                            {deduction.packaging_code ?? ""} {deduction.name ?? ""}
                          </p>
                          <p className="tnum text-[11px] text-muted">
                            {deduction.unit_of_measure ?? "pcs"}
                          </p>
                        </td>
                        <td className="max-w-[160px] truncate px-3 py-2 text-muted">
                          {deduction.factory_location_name ?? "—"}
                        </td>
                        <td className="tnum px-3 py-2 text-end text-ink">
                          {deduction.used_qty}
                        </td>
                        <td className="tnum px-3 py-2 text-end text-ink">
                          {deduction.wastage_qty}
                        </td>
                        <td className="tnum px-3 py-2 text-end font-medium text-ink">
                          {deduction.total_deducted_qty}
                        </td>
                        <td
                          className="tnum px-3 py-2 text-end text-[10px] text-muted"
                          title={
                            [deduction.used_movement_id, deduction.wastage_movement_id]
                              .filter(Boolean)
                              .join(" / ") || undefined
                          }
                        >
                          {deduction.used_movement_id
                            ? `${deduction.used_movement_id.slice(0, 8)}…`
                            : "—"}
                          {deduction.wastage_movement_id
                            ? ` / ${deduction.wastage_movement_id.slice(0, 8)}…`
                            : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </SlideOverDrawer>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-[10px] font-medium uppercase tracking-wider text-muted">{label}</dt>
      <dd className="text-[12px] text-ink">{value}</dd>
    </div>
  );
}
