"use client";

import { useEffect, useState } from "react";
import {
  ChatRoundCheckIcon,
  CheckCircleIcon,
  PrinterIcon,
  TruckIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { formatInr } from "@/lib/masters";
import {
  formatDemoTimestamp,
  type DemoFieldOrder,
  type DemoOutlet,
} from "@/lib/rupyz-demo";

export interface DistributorLoadSheetProps {
  order: DemoFieldOrder;
  outlet: DemoOutlet | null;
}

function buildLoadSheetMessage(
  order: DemoFieldOrder,
  outlet: DemoOutlet | null,
  distributor: string,
): string {
  const beatLine = outlet
    ? `${outlet.area} · ${outlet.beat_name}`
    : "Beat details unavailable";
  const reference = order.order_number
    ? `${order.order_number} / ${order.quote_number}`
    : order.quote_number;
  const approvedBy = order.approved_by_name
    ? `${order.approved_by_name}${order.approved_by_role ? ` (${order.approved_by_role})` : ""}${order.approved_at ? ` · ${formatDemoTimestamp(order.approved_at)}` : ""}`
    : "Awaiting Admin approval";
  const itemLines = order.items.map((item) => {
    const free =
      item.free_qty > 0
        ? `${item.free_qty} free${item.scheme_code ? ` (${item.scheme_code})` : ""}`
        : "0 free";

    return `• ${item.product_name} (${item.sku_code}) — ${item.billed_qty} billed + ${free}`;
  });

  return [
    `*DISTRIBUTOR LOAD SHEET — ${distributor}*`,
    `Outlet: ${order.outlet_name}`,
    `Address / Beat: ${beatLine}`,
    `Reference: ${reference}`,
    `Approved By: ${approvedBy}`,
    "",
    ...itemLines,
    "",
    `Billed: ${order.billed_units} units | Free: ${order.free_units} units`,
    `Net: ${formatInr(order.net_amount)}`,
    "Please load against the mapped distributor consignment stock.",
  ].join("\n");
}

/** Crisp WhatsApp / print consignment load sheet for secondary salon orders. */
export function DistributorLoadSheet({ order, outlet }: DistributorLoadSheetProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  useEffect(() => {
    setCopied(false);
    setCopyError(null);
  }, [order.id]);

  useEffect(() => {
    if (!copied) {
      return;
    }

    const timer = window.setTimeout(() => setCopied(false), 3200);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (order.order_flow !== "secondary_salon" || !order.fulfilled_by_distributor) {
    return null;
  }

  const distributor = order.fulfilled_by_distributor;
  const reference = order.order_number
    ? `${order.order_number} · ${order.quote_number}`
    : order.quote_number;
  const beatLine = outlet ? `${outlet.area} · ${outlet.beat_name}` : "Beat details unavailable";

  async function handleCopy() {
    const message = buildLoadSheetMessage(order, outlet, distributor);

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API unavailable");
      }

      await navigator.clipboard.writeText(message);
      setCopied(true);
      setCopyError(null);
    } catch {
      setCopyError(
        "Clipboard access was blocked by the browser. Use Print Load Sheet or copy from the preview.",
      );
    }
  }

  return (
    <section
      aria-label="Distributor load sheet"
      className="space-y-3 rounded-xl border border-hairline bg-canvas p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <TruckIcon aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-muted" />
          <div className="min-w-0">
            <h3 className="text-[13px] font-medium text-ink">Distributor Load Sheet</h3>
            <p className="text-[11px] leading-5 text-muted">
              WhatsApp / print consignment dispatch copy for the mapped distributor.
            </p>
          </div>
        </div>
        <span className="inline-flex rounded-full border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-muted">
          Secondary → {distributor}
        </span>
      </div>

      <div className="space-y-3 rounded-xl border border-hairline bg-surface p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2 border-b border-hairline pb-2.5">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
              Distributor Load Sheet
            </p>
            <p className="mt-0.5 text-[13px] font-medium text-ink">{distributor}</p>
          </div>
          <div className="text-end">
            <p className="text-[11px] text-muted">Reference (ORD / QT)</p>
            <p className="text-[12px] font-medium tabular-nums text-ink">{reference}</p>
          </div>
        </div>

        <dl className="grid gap-2.5 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-[10px] font-medium uppercase tracking-wider text-muted">
              Outlet
            </dt>
            <dd className="truncate text-[12px] font-medium text-ink">{order.outlet_name}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-[10px] font-medium uppercase tracking-wider text-muted">
              Address / Beat
            </dt>
            <dd className="truncate text-[12px] text-ink">{beatLine}</dd>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-[10px] font-medium uppercase tracking-wider text-muted">
              Approving Admin (Approved By)
            </dt>
            <dd className="text-[12px] text-ink">
              {order.approved_by_name ? (
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{order.approved_by_name}</span>
                  {order.approved_by_role ? (
                    <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[10px] font-medium text-muted">
                      {order.approved_by_role}
                    </span>
                  ) : null}
                  <span className="text-[11px] tabular-nums text-muted">
                    {formatDemoTimestamp(order.approved_at)}
                  </span>
                </span>
              ) : (
                <span className="text-muted">Awaiting Admin approval</span>
              )}
            </dd>
          </div>
        </dl>

        <div className="overflow-x-auto rounded-lg border border-hairline">
          <table className="w-full min-w-[420px] border-collapse text-[12px]">
            <caption className="sr-only">Distributor load sheet line items</caption>
            <thead className="bg-canvas">
              <tr className="border-b border-hairline">
                <th
                  scope="col"
                  className="px-2.5 py-2 text-start text-[10px] font-medium uppercase tracking-wider text-muted"
                >
                  SKU / Product
                </th>
                <th
                  scope="col"
                  className="px-2.5 py-2 text-end text-[10px] font-medium uppercase tracking-wider text-muted"
                >
                  Billed Qty
                </th>
                <th
                  scope="col"
                  className="px-2.5 py-2 text-end text-[10px] font-medium uppercase tracking-wider text-muted"
                >
                  Free Scheme Qty
                </th>
              </tr>
            </thead>
            <tbody>
              {order.items.map((item) => (
                <tr
                  key={item.sku_code}
                  className="border-b border-hairline/70 last:border-b-0"
                >
                  <td className="px-2.5 py-2">
                    <p className="font-medium text-ink">{item.product_name}</p>
                    <p className="text-[10px] tabular-nums text-muted">
                      {item.sku_code}
                      {item.scheme_code ? ` · ${item.scheme_code}` : ""}
                    </p>
                  </td>
                  <td className="px-2.5 py-2 text-end tabular-nums text-ink">
                    {item.billed_qty}
                  </td>
                  <td className="px-2.5 py-2 text-end tabular-nums text-ink">
                    {item.free_qty > 0
                      ? `${item.free_qty} free${item.scheme_code ? ` · ${item.scheme_code}` : ""}`
                      : "0"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2.5 text-[11px] tabular-nums">
          <span className="text-muted">
            Billed {order.billed_units} units · Free {order.free_units} units
          </span>
          <span className="font-medium text-ink">{formatInr(order.net_amount)}</span>
        </div>
      </div>

      {copyError ? (
        <InlineNotice tone="critical" title="Could not copy load sheet">
          {copyError}
        </InlineNotice>
      ) : null}

      {copied ? (
        <InlineNotice tone="healthy" title="WhatsApp load sheet copied">
          Clipboard ready — paste it into WhatsApp for {distributor}.
        </InlineNotice>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          leadingIcon={copied ? CheckCircleIcon : ChatRoundCheckIcon}
          onClick={handleCopy}
        >
          {copied ? "Load Sheet Copied" : "Copy WhatsApp Load Sheet"}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          leadingIcon={PrinterIcon}
          onClick={() => window.print()}
        >
          Print Load Sheet
        </Button>
      </div>
    </section>
  );
}
