"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  CheckCircleIcon,
  ClockCircleIcon,
  NotesMinimalisticIcon,
  PhoneIcon,
  UserCheckIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { FormField, TextArea } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatDateOnly, formatInr } from "@/lib/masters";
import {
  buildOrderConfirmationWhatsAppMessage,
  buildQuoteWhatsAppMessage,
  formatDemoTimestamp,
  RUPYZ_FLOW_LABELS,
  RUPYZ_STAGE_LABELS,
  RUPYZ_STAGE_TONES,
  type DemoApprover,
  type DemoFieldOrder,
  type DemoOutlet,
} from "@/lib/rupyz-demo";

import { DistributorLoadSheet } from "./distributor-load-sheet";
import { WhatsAppPreviewCard } from "./whatsapp-preview-card";

const DEFAULT_CHANGE_NOTE =
  "Customer called Anita: please adjust the order quantity and re-send the quote on WhatsApp.";

export interface QuoteReviewDrawerProps {
  order: DemoFieldOrder | null;
  outlet?: DemoOutlet | null;
  actingAdmin: DemoApprover;
  onClose: () => void;
  onApprove: (orderId: string, approver: DemoApprover) => void;
  onAcceptQuote: (orderId: string) => void;
  onRequestChanges: (orderId: string, note: string) => void;
  onUpdateQuantity: (
    orderId: string,
    skuCode: string,
    billedQty: number,
    freeQty: number,
  ) => void;
}

interface AuditStepProps {
  icon: ReactNode;
  title: string;
  detail: string;
  done: boolean;
}

function AuditStep({ icon, title, detail, done }: AuditStepProps) {
  return (
    <li className="flex items-start gap-2.5">
      <span
        aria-hidden="true"
        className={done ? "mt-0.5 shrink-0 text-status-healthy" : "mt-0.5 shrink-0 text-muted"}
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-ink">{title}</p>
        <p className="text-[11px] leading-5 text-muted tabular-nums">{detail}</p>
      </div>
    </li>
  );
}

/** Right-anchored quote approval and WhatsApp customer simulator drawer. */
export function QuoteReviewDrawer({
  order,
  outlet = null,
  actingAdmin,
  onClose,
  onApprove,
  onAcceptQuote,
  onRequestChanges,
  onUpdateQuantity,
}: QuoteReviewDrawerProps) {
  const [changeNote, setChangeNote] = useState(DEFAULT_CHANGE_NOTE);

  useEffect(() => {
    setChangeNote(DEFAULT_CHANGE_NOTE);
  }, [order?.id]);

  if (!order) {
    return null;
  }

  const isAwaitingApproval =
    order.approval_stage === "pending_admin_approval" ||
    order.approval_stage === "changes_requested";
  const isChangesRequested = order.approval_stage === "changes_requested";
  const isQuoteSent = order.approval_stage === "quote_sent_whatsapp";
  const isConfirmed = order.approval_stage === "order_confirmed";
  const flowLabel = RUPYZ_FLOW_LABELS[order.order_flow];

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow={isConfirmed ? "Confirmed Order" : "Quote Review"}
      title={order.order_number ?? order.quote_number}
      description={`${order.outlet_name} · ${order.rep_name}`}
      size="lg"
      footer={
        isAwaitingApproval ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button
              leadingIcon={CheckCircleIcon}
              onClick={() => onApprove(order.id, actingAdmin)}
            >
              {`Approve Quote as ${actingAdmin.name} & Send WhatsApp`}
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      <div className="space-y-5">
        <section className="rounded-xl border border-hairline bg-canvas p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                Quote / Order
              </p>
              <p className="text-lg font-semibold tabular-nums text-ink">
                {order.order_number ?? order.quote_number}
              </p>
              {order.order_number ? (
                <p className="text-xs tabular-nums text-muted">
                  Quote {order.quote_number}
                </p>
              ) : (
                <p className="text-xs tabular-nums text-muted">
                  Rupyz ID {order.rupyz_order_id}
                </p>
              )}
            </div>
            <StatusPill
              tone={RUPYZ_STAGE_TONES[order.approval_stage]}
              label={RUPYZ_STAGE_LABELS[order.approval_stage]}
            />
          </div>

          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted">Outlet</dt>
              <dd className="truncate text-[13px] font-medium text-ink">{order.outlet_name}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted">Flow</dt>
              <dd className="text-[13px] text-ink">
                <span className="inline-flex rounded-full border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium">
                  {flowLabel}
                </span>
                {order.order_flow === "secondary_salon" && order.fulfilled_by_distributor ? (
                  <span className="mt-1 block text-[11px] text-muted">
                    via {order.fulfilled_by_distributor}
                  </span>
                ) : null}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted">Sales Rep</dt>
              <dd className="text-[13px] text-ink">{order.rep_name}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted">Order Date</dt>
              <dd className="text-[13px] tabular-nums text-ink">
                {formatDateOnly(order.order_date)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted">Customer Phone</dt>
              <dd className="text-[13px] tabular-nums text-ink">{order.customer_phone}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] uppercase tracking-wider text-muted">Rupyz Order ID</dt>
              <dd className="text-[13px] tabular-nums text-ink">{order.rupyz_order_id}</dd>
            </div>
          </dl>
        </section>

        {isChangesRequested ? (
          <InlineNotice tone="warning" title="Customer requested changes via phone">
            <p>{order.change_request_note ?? DEFAULT_CHANGE_NOTE}</p>
            <p className="mt-1">
              Adjust the billed or free quantities below, then re-approve to send a fresh
              WhatsApp quote.
            </p>
          </InlineNotice>
        ) : null}

        <section className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[13px] font-medium text-ink">Itemized Quote Lines</h3>
            {isChangesRequested ? (
              <span className="text-[11px] text-muted">
                Quantities are editable before re-approval
              </span>
            ) : null}
          </div>

          <div className="overflow-hidden rounded-xl border border-hairline">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] border-collapse text-[13px]">
                <caption className="sr-only">Itemized quote lines</caption>
                <thead className="bg-canvas">
                  <tr className="border-b border-hairline">
                    <th
                      scope="col"
                      className="px-3 py-2 text-start text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      Product
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-end text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      Billed
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-end text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      Free
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-start text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      Scheme
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-end text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      Unit Price
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-end text-[11px] font-medium uppercase tracking-wider text-muted"
                    >
                      Line Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr
                      key={item.sku_code}
                      className="border-b border-hairline/70 last:border-b-0"
                    >
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-ink">{item.product_name}</p>
                        <p className="text-[11px] tabular-nums text-muted">
                          {item.sku_code}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-end tabular-nums text-ink">
                        {isChangesRequested ? (
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={item.billed_qty}
                            onChange={(event) => {
                              const parsed = Number(event.target.value);

                              if (Number.isFinite(parsed)) {
                                onUpdateQuantity(
                                  order.id,
                                  item.sku_code,
                                  parsed,
                                  item.free_qty,
                                );
                              }
                            }}
                            aria-label={`Billed quantity for ${item.product_name}`}
                            className="h-8 w-16 rounded-lg border border-hairline bg-surface px-2 text-end text-[13px] tabular-nums text-ink focus:border-ink/30 focus-visible:outline-none"
                          />
                        ) : (
                          item.billed_qty
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-end tabular-nums text-ink">
                        {isChangesRequested ? (
                          <input
                            type="number"
                            min={0}
                            step={1}
                            value={item.free_qty}
                            onChange={(event) => {
                              const parsed = Number(event.target.value);

                              if (Number.isFinite(parsed)) {
                                onUpdateQuantity(
                                  order.id,
                                  item.sku_code,
                                  item.billed_qty,
                                  parsed,
                                );
                              }
                            }}
                            aria-label={`Free quantity for ${item.product_name}`}
                            className="h-8 w-16 rounded-lg border border-hairline bg-surface px-2 text-end text-[13px] tabular-nums text-ink focus:border-ink/30 focus-visible:outline-none"
                          />
                        ) : (
                          item.free_qty
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {item.scheme_code ? (
                          <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium tabular-nums text-ink">
                            {item.scheme_code}
                          </span>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-end tabular-nums text-ink">
                        {formatInr(item.unit_price)}
                      </td>
                      <td className="px-3 py-2.5 text-end tabular-nums font-medium text-ink">
                        {formatInr(item.line_total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-canvas">
                  <tr className="border-t border-hairline">
                    <td colSpan={2} className="px-3 py-2.5 text-end text-[11px] text-muted">
                      Billed units
                    </td>
                    <td className="px-3 py-2.5 text-end tabular-nums text-ink">
                      {order.billed_units}
                    </td>
                    <td colSpan={2} className="px-3 py-2.5 text-end text-[11px] text-muted">
                      Free units
                    </td>
                    <td className="px-3 py-2.5 text-end tabular-nums text-ink">
                      {order.free_units}
                    </td>
                  </tr>
                  <tr className="border-t border-hairline">
                    <td colSpan={5} className="px-3 py-2.5 text-end text-[12px] font-medium text-ink">
                      Net Payable
                    </td>
                    <td className="px-3 py-2.5 text-end tabular-nums text-[14px] font-semibold text-ink">
                      {formatInr(order.net_amount)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-hairline bg-surface p-4">
          <div className="flex items-center gap-2">
            <NotesMinimalisticIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
            <h3 className="text-[13px] font-medium text-ink">Rep Notes</h3>
          </div>
          <p className="mt-2 text-[13px] leading-6 text-muted">
            {order.rep_notes || "No rep notes captured for this quote."}
          </p>
        </section>

        {order.order_flow === "secondary_salon" && order.fulfilled_by_distributor ? (
          <DistributorLoadSheet order={order} outlet={outlet} />
        ) : null}

        <section className="space-y-2">
          <h3 className="text-[13px] font-medium text-ink">Approval Audit Trail</h3>
          <ol className="space-y-3 rounded-xl border border-hairline bg-canvas p-4">
            <AuditStep
              icon={<UserCheckIcon aria-hidden="true" size={16} />}
              title="Captured by Rep"
              detail={`${order.rep_name} · ${formatDateOnly(order.order_date)}`}
              done
            />
            <AuditStep
              icon={
                order.approved_at ? (
                  <CheckCircleIcon aria-hidden="true" size={16} />
                ) : (
                  <ClockCircleIcon aria-hidden="true" size={16} />
                )
              }
              title="Approved by Admin"
              detail={
                order.approved_at && order.approved_by_name
                  ? `${order.approved_by_name}${order.approved_by_role ? ` (${order.approved_by_role})` : ""} · ${formatDemoTimestamp(order.approved_at)}`
                  : "Awaiting office admin approval"
              }
              done={Boolean(order.approved_at)}
            />
            <AuditStep
              icon={
                order.customer_accepted_at ? (
                  <CheckCircleIcon aria-hidden="true" size={16} />
                ) : (
                  <ClockCircleIcon aria-hidden="true" size={16} />
                )
              }
              title="Customer WhatsApp Acceptance"
              detail={
                order.customer_accepted_at
                  ? `Quote accepted · ${formatDemoTimestamp(order.customer_accepted_at)}`
                  : order.approval_stage === "changes_requested"
                    ? "Customer requested changes instead of accepting"
                    : "Awaiting customer reply on WhatsApp"
              }
              done={Boolean(order.customer_accepted_at)}
            />
            <AuditStep
              icon={
                order.whatsapp_confirmation_sent_at ? (
                  <CheckCircleIcon aria-hidden="true" size={16} />
                ) : (
                  <ClockCircleIcon aria-hidden="true" size={16} />
                )
              }
              title="Confirmation Sent"
              detail={
                order.whatsapp_confirmation_sent_at
                  ? `Order confirmation sent · ${formatDemoTimestamp(order.whatsapp_confirmation_sent_at)}`
                  : "Pending customer acceptance"
              }
              done={Boolean(order.whatsapp_confirmation_sent_at)}
            />
          </ol>
        </section>

        {isAwaitingApproval ? (
          <div className="rounded-xl border border-hairline bg-canvas px-3.5 py-3 text-[12px] leading-5 text-muted">
            Approving will stamp{" "}
            <span className="font-medium text-ink">{actingAdmin.name}</span> (
            {actingAdmin.role}) as the approving admin and send the itemized quote to{" "}
            <span className="tabular-nums text-ink">{order.customer_phone}</span> on WhatsApp.
          </div>
        ) : null}

        {isQuoteSent ? (
          <div className="space-y-3">
            <WhatsAppPreviewCard
              kind="quote"
              recipientName={order.outlet_name}
              recipientPhone={order.customer_phone}
              message={buildQuoteWhatsAppMessage(order)}
              sentAt={order.whatsapp_quote_sent_at}
            >
              <Button
                leadingIcon={CheckCircleIcon}
                onClick={() => onAcceptQuote(order.id)}
              >
                Simulate Customer: Accept Quote
              </Button>
              <Button
                variant="secondary"
                leadingIcon={PhoneIcon}
                onClick={() => onRequestChanges(order.id, changeNote)}
              >
                Simulate Customer: Call Anita for Changes
              </Button>
            </WhatsAppPreviewCard>

            <div className="rounded-xl border border-hairline bg-surface p-4">
              <FormField
                label="Simulated customer change note"
                htmlFor="rupyz-change-note"
                hint="Logged if the customer calls Anita instead of accepting the quote."
              >
                <TextArea
                  id="rupyz-change-note"
                  value={changeNote}
                  onChange={(event) => setChangeNote(event.target.value)}
                  className="min-h-20"
                />
              </FormField>
            </div>
          </div>
        ) : null}

        {isConfirmed ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-hairline bg-canvas p-4">
              <div className="min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                  Approved By
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <p className="text-[13px] font-medium text-ink">
                    {order.approved_by_name ?? "—"}
                  </p>
                  {order.approved_by_role ? (
                    <span className="inline-flex rounded-full border border-hairline bg-surface px-2 py-0.5 text-[11px] font-medium text-muted">
                      {order.approved_by_role}
                    </span>
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] tabular-nums text-muted">
                  {formatDemoTimestamp(order.approved_at)}
                </p>
              </div>
              <div className="text-end">
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                  Confirmed Order
                </p>
                <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">
                  {order.order_number}
                </p>
                <p className="text-[11px] tabular-nums text-muted">
                  Quote {order.quote_number}
                </p>
              </div>
            </div>

            <WhatsAppPreviewCard
              kind="confirmation"
              recipientName={order.outlet_name}
              recipientPhone={order.customer_phone}
              message={buildOrderConfirmationWhatsAppMessage(order)}
              sentAt={order.whatsapp_confirmation_sent_at}
            />
          </div>
        ) : null}
      </div>
    </SlideOverDrawer>
  );
}
