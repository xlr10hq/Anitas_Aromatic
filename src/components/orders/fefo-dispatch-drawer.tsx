"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { MagnifierSlashIcon } from "@solar-icons/react/linear";

import {
  hasUncertainSubmission,
  setUncertainSubmission,
  uncertainStorageKey,
} from "@/components/inventory/uncertain-submit";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField, TextArea, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatMasterError } from "@/lib/format-master-error";
import { formatDateOnly, formatInr } from "@/lib/masters";
import { batchExpirySignal } from "@/lib/orders";
import { listFinishedGoodsInventory } from "@/modules/inventory/balances";
import type { FinishedGoodsInventoryItem } from "@/modules/inventory/types";
import { dispatchOrder, getOrderFefoSuggestions } from "@/modules/orders/dispatch";
import type {
  DispatchOrderResult,
  OrderFefoSuggestion,
  OrderListItem,
} from "@/modules/orders/types";

const INVENTORY_LIMIT = 500;

export interface FefoDispatchDrawerProps {
  open: boolean;
  order: OrderListItem;
  onClose: () => void;
  onDispatched: (orderNumber: string, dispatchedAt: string) => void;
}

export function FefoDispatchDrawer({
  open,
  order,
  onClose,
  onDispatched,
}: FefoDispatchDrawerProps) {
  const formId = useId();
  const router = useRouter();

  const [suggestion, setSuggestion] = useState<OrderFefoSuggestion | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [inventoryRows, setInventoryRows] = useState<FinishedGoodsInventoryItem[]>([]);
  const [inventoryCapped, setInventoryCapped] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);

  const [awbNumber, setAwbNumber] = useState(order.awb_number ?? "");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<DispatchOrderResult | null>(null);

  const [uncertain, setUncertain] = useState(false);
  const [reconcile, setReconcile] = useState(false);

  const lockKey = uncertainStorageKey(["order_dispatch", order.id]);

  useEffect(() => {
    setUncertain(hasUncertainSubmission(lockKey));
    setReconcile(false);
  }, [lockKey]);

  useEffect(() => {
    if (!open) {
      return;
    }

    setAwbNumber(order.awb_number ?? "");
    setNotes("");
    setSubmitted(null);
    setError(null);
    setPending(false);
  }, [open, order.awb_number, order.id]);

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setSuggestion(null);

    getOrderFefoSuggestions(order.id)
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setLoadError(
            formatMasterError(result.error, "Could not build the FEFO dispatch plan."),
          );
          return;
        }

        setSuggestion(result.data);
      })
      .catch((cause) => {
        if (!cancelled) {
          setLoadError(formatMasterError(cause, "Could not build the FEFO dispatch plan."));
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
  }, [open, order.id, reloadToken]);

  // Batch availability is supplementary context; a failure never hides the
  // authoritative FEFO plan from getOrderFefoSuggestions().
  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setInventoryRows([]);
    setInventoryCapped(false);
    setInventoryError(null);

    listFinishedGoodsInventory({
      location_id: order.fulfilled_from_location_id,
      only_in_stock: false,
      limit: INVENTORY_LIMIT,
    })
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setInventoryError(
            formatMasterError(result.error, "Could not load live batch availability."),
          );
          return;
        }

        setInventoryRows(result.data);
        setInventoryCapped(result.data.length >= INVENTORY_LIMIT);
      })
      .catch((cause) => {
        if (!cancelled) {
          setInventoryError(
            formatMasterError(cause, "Could not load live batch availability."),
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, order.fulfilled_from_location_id, reloadToken]);

  const availableByBatch = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of inventoryRows) {
      map.set(row.batch_id, row.available);
    }
    return map;
  }, [inventoryRows]);

  function dismissUncertain(): void {
    setUncertainSubmission(lockKey, false);
    setUncertain(false);
    setReconcile(false);
    setError(null);
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (pending || submitted || !suggestion?.can_dispatch) {
      return;
    }

    setError(null);

    const wasUncertain = uncertain;
    setUncertainSubmission(lockKey, true);
    setPending(true);

    try {
      const result = await dispatchOrder({
        order_id: order.id,
        awb_number: awbNumber.trim() || null,
        notes: notes.trim() || null,
      });

      if (result.error || !result.data) {
        if (!wasUncertain) {
          setUncertainSubmission(lockKey, false);
        }
        setError(formatMasterError(result.error, "Could not dispatch this order."));
        return;
      }

      setUncertainSubmission(lockKey, false);
      setUncertain(false);
      setReconcile(false);
      router.refresh();

      if (result.data.detail_error) {
        // The dispatch committed; only the detail refresh failed, so keep the
        // drawer open with an explicit never-retry warning.
        setSubmitted(result.data);
        return;
      }

      onDispatched(result.data.order_number, result.data.dispatched_at);
    } catch (cause) {
      const detail = formatMasterError(cause, "");
      setUncertainSubmission(lockKey, true);
      setUncertain(true);
      setReconcile(false);
      setError(
        `The dispatch status is uncertain — the server may already have deducted the batches. Check the order before retrying.${
          detail ? ` ${detail}` : ""
        }`,
      );
    } finally {
      setPending(false);
    }
  }

  const canDispatch = suggestion?.can_dispatch ?? false;

  return (
    <SlideOverDrawer
      open={open}
      onClose={() => {
        if (!pending) {
          onClose();
        }
      }}
      closeDisabled={pending}
      size="lg"
      eyebrow="Orders · FEFO dispatch"
      title={submitted ? `Dispatched ${submitted.order_number}` : `Dispatch ${order.order_number}`}
      description="Verify the auto-FEFO batches first; dispatch deducts billed + free units and updates B2B reorder tracking."
      footer={
        submitted ? (
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button
              type="submit"
              form={formId}
              disabled={
                pending ||
                loading ||
                !canDispatch ||
                (uncertain && !reconcile)
              }
            >
              {pending ? "Dispatching…" : "Verify & Dispatch Order"}
            </Button>
          </>
        )
      }
    >
      {submitted ? (
        <div className="space-y-4">
          <InlineNotice tone="healthy" title="Order dispatched">
            <span className="tnum">{submitted.order_number}</span> was dispatched on{" "}
            {formatDateOnly(submitted.dispatched_at)}.
          </InlineNotice>
          {submitted.detail_error ? (
            <InlineNotice tone="warning" title="Dispatch committed — detail unavailable">
              The dispatch was recorded but the detail could not be reloaded. Do not
              dispatch this order again. {formatMasterError(submitted.detail_error, "")}
            </InlineNotice>
          ) : null}
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
          <fieldset disabled={pending} className="m-0 min-w-0 space-y-5 border-0 p-0">
          {error ? (
            <InlineNotice tone="critical" title="Could not dispatch the order">
              {error}
            </InlineNotice>
          ) : null}

          {loading ? (
            <div className="rounded-control border border-hairline bg-surface px-4 py-8 text-center" aria-busy="true">
              <div className="mx-auto h-3 w-48 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <p className="mt-2 text-[12px] text-muted">Building FEFO allocations…</p>
            </div>
          ) : loadError ? (
            <div className="space-y-3">
              <InlineNotice tone="critical" title="Could not build the dispatch plan">
                {loadError}
              </InlineNotice>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setReloadToken((token) => token + 1)}
              >
                Retry
              </Button>
            </div>
          ) : suggestion ? (
            <>
              <InlineNotice
                tone={canDispatch ? "healthy" : "critical"}
                title={
                  canDispatch
                    ? "All lines can be fulfilled FEFO"
                    : "Insufficient stock — dispatch is blocked"
                }
              >
                {canDispatch
                  ? `Batches at ${order.location_name ?? "the fulfilment location"} cover every billed and free unit.`
                  : "At least one product, pack-on-order component or packaging line is short. Receive or transfer stock before dispatching."}
              </InlineNotice>

              {inventoryError ? (
                <InlineNotice tone="warning" title="Live batch availability unavailable">
                  {inventoryError}
                </InlineNotice>
              ) : inventoryCapped ? (
                <InlineNotice tone="warning" title="Availability is capped">
                  Only the first {INVENTORY_LIMIT} batch rows were loaded; “available” may be
                  incomplete for a very large catalogue.
                </InlineNotice>
              ) : null}

              <div className="space-y-3">
                <h3 className="text-[13px] font-semibold text-ink">FEFO allocations</h3>
                {suggestion.lines.length === 0 ? (
                  <EmptyState
                    icon={MagnifierSlashIcon}
                    title="No allocation lines"
                    description="This order has no dispatchable lines."
                  />
                ) : null}

                {suggestion.lines.map((line) => {
                  const isPackOnOrderKit =
                    line.product_type === "combo_kit" &&
                    line.kit_packing_mode === "pack_on_order";

                  return (
                    <section
                      key={line.order_item_id}
                      className="space-y-2 rounded-control border border-hairline bg-canvas p-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="tnum text-[11px] text-muted">{line.sku_code}</p>
                          <p className="truncate text-[13px] font-medium text-ink">
                            {line.product_name}
                          </p>
                          <p className="text-[11px] text-muted">
                            {isPackOnOrderKit
                              ? "Pack-on-order kit · components expanded below"
                              : line.kit_packing_mode === "pre_packed"
                                ? "Pre-packed kit batch"
                                : "Single product"}
                          </p>
                        </div>
                        <StatusPill
                          tone={line.can_fulfil ? "healthy" : "critical"}
                          label={
                            line.can_fulfil
                              ? "Ready"
                              : `Short ${line.shortage_qty}`
                          }
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <StatusPill tone="neutral" label={`Billed ${line.billed_quantity}`} />
                        <StatusPill
                          tone={line.free_quantity > 0 ? "healthy" : "neutral"}
                          label={`Free ${line.free_quantity}`}
                        />
                        <StatusPill tone="neutral" label={`Deduct ${line.total_quantity}`} />
                        <StatusPill tone="neutral" label={`MRP ${formatInr(line.unit_mrp)}`} />
                      </div>

                      <ul className="divide-y divide-hairline overflow-hidden rounded-control border border-hairline bg-surface">
                        {line.product_allocations.map((allocation) => {
                          const expiry = batchExpirySignal(allocation.expiry_date);
                          const available = availableByBatch.get(allocation.batch_id);

                          return (
                            <li
                              key={`${line.order_item_id}:${allocation.batch_id}`}
                              className="grid gap-1 px-3 py-2 sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-3"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-[12px] text-ink">
                                  {isPackOnOrderKit
                                    ? `${allocation.sku_code} · ${allocation.product_name}`
                                    : allocation.batch_number}
                                </p>
                                <p className="tnum text-[11px] text-muted">
                                  Batch {allocation.batch_number} ·{" "}
                                  {formatDateOnly(allocation.expiry_date)}
                                </p>
                              </div>
                              <StatusPill tone={expiry.tone} label={expiry.label} />
                              <div className="flex items-center gap-3 text-[11px] sm:justify-end">
                                <span className="tnum text-ink">
                                  Allocated {allocation.quantity}
                                </span>
                                <span className="tnum text-muted">
                                  Available {available ?? "—"}
                                </span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>

                      {!line.can_fulfil ? (
                        <p className="text-[11px] leading-5 text-status-critical">
                          Short by <span className="tnum">{line.shortage_qty}</span>. FEFO cannot
                          cover billed + free units.
                        </p>
                      ) : null}
                    </section>
                  );
                })}
              </div>

              <div className="space-y-2">
                <h3 className="text-[13px] font-semibold text-ink">Packaging requirements</h3>
                {suggestion.packaging_requirements.length === 0 ? (
                  <p className="text-[11px] leading-5 text-muted">
                    No pack-on-order packaging is required for this order.
                  </p>
                ) : (
                  <ul className="divide-y divide-hairline overflow-hidden rounded-control border border-hairline">
                    {suggestion.packaging_requirements.map((requirement) => (
                      <li
                        key={`${requirement.order_item_id}:${requirement.packaging_material_id}`}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="tnum truncate text-[12px] text-ink">
                            {requirement.packaging_code} · {requirement.name}
                          </p>
                          <p className="tnum text-[11px] text-muted">
                            Required {requirement.required_qty} · Available{" "}
                            {requirement.available_qty}
                          </p>
                        </div>
                        <StatusPill
                          tone={requirement.sufficient ? "healthy" : "critical"}
                          label={
                            requirement.sufficient
                              ? "Sufficient"
                              : `Short ${requirement.shortage_qty}`
                          }
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="AWB / tracking" htmlFor={`${formId}-awb`}>
                  <TextInput
                    id={`${formId}-awb`}
                    value={awbNumber}
                    onChange={(event) => setAwbNumber(event.target.value)}
                    maxLength={120}
                    className="tnum"
                  />
                </FormField>
                <FormField label="Dispatch notes" htmlFor={`${formId}-notes`}>
                  <TextArea
                    id={`${formId}-notes`}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    maxLength={2000}
                    rows={2}
                    placeholder="Optional warehouse note."
                  />
                </FormField>
              </div>
            </>
          ) : null}

          {uncertain ? (
            <div className="space-y-2 rounded-control border border-status-critical-line bg-status-critical-soft/40 p-3">
              <InlineNotice tone="critical" title="Dispatch status uncertain">
                The last attempt may have deducted the batches even though the response
                was lost. Check the order before retrying.
              </InlineNotice>
              <ToggleField
                id={`${formId}-reconcile`}
                label="I verified this order is not already dispatched"
                checked={reconcile}
                disabled={pending}
                onCheckedChange={(checked) => {
                  // Acknowledging only unlocks this form session; the lock is
                  // cleared by the replacement submission's response.
                  setReconcile(checked);
                }}
              />
              <p className="text-[11px] leading-5 text-muted">
                Already dispatched? Dismiss the warning without deducting stock again.
              </p>
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                onClick={dismissUncertain}
                disabled={pending}
              >
                Confirmed already posted — dismiss lock
              </Button>
            </div>
          ) : null}
          </fieldset>
        </form>
      )}
    </SlideOverDrawer>
  );
}
