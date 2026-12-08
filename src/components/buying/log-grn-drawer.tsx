"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheckIcon } from "@solar-icons/react/linear";

import { MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import {
  FormField,
  SelectInput,
  TextInput,
  ToggleField,
} from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import {
  hasUncertainSubmission,
  setUncertainSubmission,
  uncertainStorageKey,
} from "@/components/inventory/uncertain-submit";
import { formatInr } from "@/lib/masters";
import {
  PO_STATUS_LABELS,
  PO_STATUS_TONES,
} from "@/lib/procurement";
import { listProducts } from "@/modules/masters/products";
import {
  listReceivablePurchaseOrders,
  previewGrnImpact,
  submitGrn,
} from "@/modules/procurement/grns";
import {
  isValidCalendarDate,
  submitGrnInputSchema,
} from "@/modules/procurement/schemas";
import type {
  GrnPreviewResult,
  ReceivablePurchaseOrder,
  ReceivablePurchaseOrderLine,
  SubmitGrnResult,
} from "@/modules/procurement/types";
import type { ProductListItem } from "@/modules/masters/types";
import type { ItemType } from "@/types/database";

export interface LogGrnDrawerProps {
  open: boolean;
  /** Preselected PO when opened from a row/detail action. */
  initialPoId?: string | null;
  onClose: () => void;
  onSubmitted?: (result: SubmitGrnResult) => void;
}

type GrnLineDraft = {
  key: string;
  purchase_order_item_id: string;
  item_type: ItemType;
  item_id: string;
  item_code: string | null;
  item_name: string | null;
  unit_of_measure: string | null;
  ordered_qty: number;
  already_received_qty: number;
  remaining_qty: number;
  unit_price: number;
  requires_batch: boolean;
  received_qty: string;
  damaged_qty: string;
  packaging_wastage_qty: string;
  batch_number: string;
  mfg_date: string;
  expiry_date: string;
  batch_mrp: string;
};

let lineSequence = 0;

function nextKey(): string {
  lineSequence += 1;
  return `grn-line-${lineSequence}`;
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}-${`${now.getDate()}`.padStart(2, "0")}`;
}

/**
 * An ambiguous transport failure may have committed the GRN, so the
 * reconciliation gate survives closing/reopening the drawer in this tab.
 */
function grnUncertainKey(poId: string): string {
  return uncertainStorageKey(["grn", poId]);
}

function readUncertainCommit(poId: string): boolean {
  return hasUncertainSubmission(grnUncertainKey(poId));
}

function writeUncertainCommit(poId: string, uncertain: boolean): void {
  setUncertainSubmission(grnUncertainKey(poId), uncertain);
}

function numeric(value: string): number {
  return value.trim() === "" ? 0 : Number(value);
}

function isCount(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function toDraft(
  line: ReceivablePurchaseOrderLine,
  product: ProductListItem | undefined,
): GrnLineDraft {
  return {
    key: nextKey(),
    purchase_order_item_id: line.purchase_order_item_id,
    item_type: line.item_type,
    item_id: line.item_id,
    item_code: line.item_code,
    item_name: line.item_name,
    unit_of_measure: line.unit_of_measure,
    ordered_qty: line.ordered_qty,
    already_received_qty: line.received_qty,
    remaining_qty: line.remaining_qty,
    unit_price: line.unit_price,
    requires_batch: line.requires_batch,
    received_qty: "0",
    damaged_qty: "0",
    packaging_wastage_qty: "0",
    batch_number: "",
    mfg_date: "",
    expiry_date: "",
    batch_mrp: product ? String(product.default_mrp) : "",
  };
}

/**
 * Manual Safety Gate #2: the only path that books received stock. Preview is
 * read-only; submission is atomic through `submit_grn()` and must never be
 * retried once the RPC has committed.
 */
export function LogGrnDrawer({
  open,
  initialPoId = null,
  onClose,
  onSubmitted,
}: LogGrnDrawerProps) {
  const formId = useId();
  const router = useRouter();

  const [eligible, setEligible] = useState<ReceivablePurchaseOrder[]>([]);
  const [productMap, setProductMap] = useState<Map<string, ProductListItem>>(
    () => new Map(),
  );
  const [poolsLoading, setPoolsLoading] = useState(false);
  const [poolError, setPoolError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [selectedPoId, setSelectedPoId] = useState(initialPoId ?? "");
  const [receivedDate, setReceivedDate] = useState(todayIso());
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<GrnLineDraft[]>([]);
  const [gate2, setGate2] = useState(false);

  const [preview, setPreview] = useState<GrnPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState<SubmitGrnResult | null>(null);
  const [uncertainCommit, setUncertainCommit] = useState(false);
  const [reconcileConfirmed, setReconcileConfirmed] = useState(false);
  const [productLookupError, setProductLookupError] = useState<string | null>(null);

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    setSubmitted(null);
    setError(null);
    setFieldErrors({});
    setLineErrors({});
    setGate2(false);
    setReconcileConfirmed(false);
    setProductLookupError(null);
    setReceivedDate(todayIso());
    setInvoiceNumber("");
    setNotes("");
    const nextPoId = initialPoId ?? "";
    setSelectedPoId(nextPoId);
    setUncertainCommit(readUncertainCommit(nextPoId));
  }, [open, initialPoId]);

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setPoolsLoading(true);
    setPoolError(null);

    Promise.all([listReceivablePurchaseOrders({ limit: 500 }), listProducts()])
      .then(([ordersResult, productsResult]) => {
        if (cancelled) {
          return;
        }

        if (ordersResult.error || !ordersResult.data) {
          setPoolError(
            formatMasterError(
              ordersResult.error,
              "Could not load purchase orders awaiting receipt.",
            ),
          );
          setEligible([]);
        } else {
          setEligible(ordersResult.data);
        }

        if (productsResult.error) {
          setProductLookupError(
            formatMasterError(
              productsResult.error,
              "Could not load product MRP defaults.",
            ),
          );
        } else {
          setProductLookupError(null);
        }

        if (productsResult.data) {
          setProductMap(new Map(productsResult.data.map((product) => [product.id, product])));
        }
      })
      .catch((cause) => {
        if (!cancelled) {
          setPoolError(
            formatMasterError(cause, "Could not load purchase orders awaiting receipt."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setPoolsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, reloadToken]);

  useEffect(() => {
    if (!selectedPoId) {
      setLines([]);
      setPreview(null);
      setPreviewError(null);
      return;
    }

    const po = eligible.find((order) => order.id === selectedPoId);

    if (!po) {
      setLines([]);
      setPreview(null);
      setPreviewError(null);
      return;
    }

    setLines(po.items.map((line) => toDraft(line, productMap.get(line.item_id))));
  }, [selectedPoId, eligible, productMap]);

  const selectedPo = eligible.find((order) => order.id === selectedPoId) ?? null;

  const previewKey = lines
    .map(
      (line) =>
        `${line.purchase_order_item_id}:${line.received_qty}:${line.damaged_qty}:${line.packaging_wastage_qty}`,
    )
    .join("|");

  useEffect(() => {
    if (!open || !selectedPoId) {
      setPreview(null);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }

    const items = lines
      .filter(
        (line) => numeric(line.received_qty) + numeric(line.damaged_qty) > 0,
      )
      .map((line) => ({
        purchase_order_item_id: line.purchase_order_item_id,
        received_qty: Math.max(0, Math.trunc(numeric(line.received_qty))),
        damaged_qty: Math.max(0, Math.trunc(numeric(line.damaged_qty))),
        packaging_wastage_qty: Math.max(0, Math.trunc(numeric(line.packaging_wastage_qty))),
      }));

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);

    const timer = window.setTimeout(() => {
      previewGrnImpact({ purchase_order_id: selectedPoId, items })
        .then((result) => {
          if (cancelled) {
            return;
          }

          if (result.error || !result.data) {
            setPreview(null);
            setPreviewError(
              formatMasterError(result.error, "Could not preview this receipt."),
            );
            return;
          }

          setPreview(result.data);
        })
        .catch((cause) => {
          if (!cancelled) {
            setPreview(null);
            setPreviewError(formatMasterError(cause, "Could not preview this receipt."));
          }
        })
        .finally(() => {
          if (!cancelled) {
            setPreviewLoading(false);
          }
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, selectedPoId, previewKey]);

  function updateLine(key: string, patch: Partial<GrnLineDraft>): void {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  function activeLines(): GrnLineDraft[] {
    return lines.filter(
      (line) =>
        numeric(line.received_qty) + numeric(line.damaged_qty) > 0,
    );
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};
    const rowErrors: Record<string, string> = {};
    const active = activeLines();

    if (!selectedPoId) {
      errors.purchase_order_id = "Choose the purchase order being received.";
    }

    if (!isValidCalendarDate(receivedDate)) {
      errors.received_date = "Receipt date must be a real calendar date.";
    }

    if (invoiceNumber.trim().length > 120) {
      errors.supplier_invoice_number = "Invoice number must be 120 characters or fewer.";
    }

    if (notes.trim().length > 2000) {
      errors.notes = "Notes must be 2,000 characters or fewer.";
    }

    if (active.length === 0) {
      errors.items = "Enter a received or damaged quantity on at least one line.";
    }

    if (!gate2) {
      errors.gate2 = "Confirm the physical count before posting this GRN.";
    }

    if (uncertainCommit && !reconcileConfirmed) {
      errors.reconcile =
        "Verify in GRN History that this delivery was not already logged before retrying.";
    }

    for (const [index, line] of lines.entries()) {
      const received = numeric(line.received_qty);
      const damaged = numeric(line.damaged_qty);
      const wastage = numeric(line.packaging_wastage_qty);
      const label = line.item_code ?? `line ${index + 1}`;

      if (!isCount(received) || !isCount(damaged) || !isCount(wastage)) {
        rowErrors[line.key] = `${label}: quantities must be whole numbers, zero or more.`;
        continue;
      }

      if (received + damaged <= 0) {
        if (wastage > 0) {
          rowErrors[line.key] = `${label}: packaging wastage cannot be recorded with 0 received and 0 damaged units — enter received/damaged units or set wastage to 0.`;
        }
        continue;
      }

      if (received > line.remaining_qty) {
        rowErrors[line.key] = `${label}: received quantity exceeds the remaining ${line.remaining_qty}.`;
        continue;
      }

      if (!line.requires_batch) {
        continue;
      }

      if (!line.batch_number.trim()) {
        rowErrors[line.key] = `${label}: batch number is required.`;
        continue;
      }

      if (!line.expiry_date || !isValidCalendarDate(line.expiry_date)) {
        rowErrors[line.key] = `${label}: a valid expiry date is required.`;
        continue;
      }

      if (line.mfg_date && !isValidCalendarDate(line.mfg_date)) {
        rowErrors[line.key] = `${label}: manufacture date must be a real calendar date.`;
        continue;
      }

      if (line.mfg_date && line.expiry_date && line.expiry_date < line.mfg_date) {
        rowErrors[line.key] = `${label}: expiry must be on or after the manufacture date.`;
        continue;
      }

      const mrp = numeric(line.batch_mrp);
      const product = productMap.get(line.item_id);

      if (!line.batch_mrp.trim() || !Number.isFinite(mrp) || mrp < 0) {
        rowErrors[line.key] = `${label}: batch MRP is required and must be zero or more.`;
        continue;
      }

      if (product?.product_type !== "kit_only_item" && mrp <= 0) {
        rowErrors[line.key] = `${label}: batch MRP must be greater than zero.`;
      }
    }

    if (Object.keys(rowErrors).length > 0) {
      errors.items = "Fix the highlighted receipt lines.";
    }

    setFieldErrors(errors);
    setLineErrors(rowErrors);

    if (Object.keys(errors).length > 0 || Object.keys(rowErrors).length > 0) {
      setError("Check the highlighted fields and try again.");
      return false;
    }

    return true;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (pending || submitted) {
      return;
    }

    setError(null);

    if (!validate()) {
      return;
    }

    const items = activeLines().map((line) => ({
      purchase_order_item_id: line.purchase_order_item_id,
      received_qty: Math.trunc(numeric(line.received_qty)),
      damaged_qty: Math.trunc(numeric(line.damaged_qty)),
      packaging_wastage_qty: Math.trunc(numeric(line.packaging_wastage_qty)),
      batch_number: line.requires_batch ? line.batch_number.trim() : null,
      mfg_date: line.requires_batch && line.mfg_date ? line.mfg_date : null,
      expiry_date: line.requires_batch ? line.expiry_date : null,
      batch_mrp: line.requires_batch ? numeric(line.batch_mrp) : null,
    }));

    const parsed = submitGrnInputSchema.safeParse({
      purchase_order_id: selectedPoId,
      received_date: receivedDate,
      supplier_invoice_number: invoiceNumber.trim() || null,
      notes: notes.trim() || null,
      items,
    });

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the receipt values and try again.");
      return;
    }

    const wasUncertain = uncertainCommit;
    writeUncertainCommit(selectedPoId, true);
    setPending(true);

    try {
      const result = await submitGrn(parsed.data);
      const failed = Boolean(result.error || !result.data);

      // A clean success always clears the lock. A definitive rejection clears
      // only a first attempt's in-flight marker; a failed replacement must keep
      // the earlier recovery obligation. Transport throws keep it (catch).
      if (!failed || !wasUncertain) {
        writeUncertainCommit(selectedPoId, false);
      }

      if (!mountedRef.current) {
        return;
      }

      if (result.error || !result.data) {
        setError(
          formatMasterError(result.error, "Could not post the goods receipt note."),
        );
        return;
      }

      setUncertainCommit(false);
      setReconcileConfirmed(false);
      setSubmitted(result.data);
      router.refresh();
      onSubmitted?.(result.data);
    } catch (cause) {
      if (!mountedRef.current) {
        return;
      }

      const detail = formatMasterError(cause, "");
      writeUncertainCommit(selectedPoId, true);
      setUncertainCommit(true);
      setReconcileConfirmed(false);
      setError(
        `The receipt status is uncertain — the server may already have posted it. Check GRN History before retrying.${
          detail ? ` ${detail}` : ""
        }`,
      );
    } finally {
      if (mountedRef.current) {
        setPending(false);
      }
    }
  }

  function dismissUncertainCommit(): void {
    // The operator verified the original receipt committed in GRN History;
    // drop the local gate and close the form so the same receipt cannot be
    // posted again from the values still on screen.
    writeUncertainCommit(selectedPoId, false);
    setUncertainCommit(false);
    setReconcileConfirmed(false);
    setError(null);
    onClose();
  }

  const hasShortage = preview?.has_shortage ?? false;
  const wastageOnlyLines = lines.filter(
    (line) =>
      numeric(line.packaging_wastage_qty) > 0 &&
      numeric(line.received_qty) + numeric(line.damaged_qty) === 0,
  );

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
      eyebrow="Buying · Receiving"
      title={
        submitted
          ? `GRN ${submitted.grn_number}`
          : initialPoId
            ? "Log goods receipt note"
            : "Quick receive (log new GRN)"
      }
      description={
        submitted
          ? "The receipt is committed and the ledger is posted."
          : "Manual Safety Gate #2 — record the physical goods received against a sent purchase order."
      }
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
              leadingIcon={ClipboardCheckIcon}
              disabled={
                pending ||
                poolsLoading ||
                !gate2 ||
                (uncertainCommit && !reconcileConfirmed)
              }
            >
              {pending ? "Posting…" : "Post GRN"}
            </Button>
          </>
        )
      }
    >
      {submitted ? (
        <div className="space-y-4">
          <InlineNotice tone="healthy" title="Goods receipt posted">
            <span className="tnum">
              {submitted.grn_number} · purchase order is now{" "}
              {PO_STATUS_LABELS[submitted.po_status]}.
            </span>
          </InlineNotice>

          {submitted.detail_error ? (
            <InlineNotice tone="warning" title="GRN committed — detail unavailable">
              The receipt was saved and stock was posted, but the audit detail could not be
              reloaded. Do not submit it again. {formatMasterError(submitted.detail_error, "")}
            </InlineNotice>
          ) : null}

          <p className="text-[11px] leading-5 text-muted">
            Batches, packaging deductions and ledger movements are available in Buying → GRN
            History.
          </p>
        </div>
      ) : poolsLoading ? (
        <div className="space-y-4" aria-busy="true">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="space-y-2">
              <div className="h-3 w-24 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <div className="h-9 w-full animate-pulse rounded-control bg-canvas motion-reduce:animate-none" />
            </div>
          ))}
          <span className="sr-only">Loading receivable purchase orders…</span>
        </div>
      ) : poolError ? (
        <div className="space-y-3">
          <InlineNotice tone="critical" title="Could not load receivable purchase orders">
            {poolError}
          </InlineNotice>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setReloadToken((token) => token + 1)}
          >
            Try again
          </Button>
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error ? (
            <InlineNotice tone="critical" title="Could not post the receipt">
              {error}
            </InlineNotice>
          ) : null}

          <fieldset disabled={pending} className="m-0 min-w-0 space-y-5 border-0 p-0">
            <DrawerSection
              title="Receipt details"
              description="Only sent or partially received purchase orders can be received."
            >
              <FormField
                label="Purchase order"
                htmlFor={`${formId}-po`}
                required
                error={fieldErrors.purchase_order_id}
              >
                <SelectInput
                  id={`${formId}-po`}
                  value={selectedPoId}
                  onChange={(event) => {
                    const nextPoId = event.target.value;
                    setSelectedPoId(nextPoId);
                    setSubmitted(null);
                    setGate2(false);
                    setUncertainCommit(readUncertainCommit(nextPoId));
                    setReconcileConfirmed(false);
                    setPreview(null);
                  }}
                >
                  <option value="">Select purchase order</option>
                  {eligible.map((order) => (
                    <option key={order.id} value={order.id}>
                      {order.po_number} · {order.supplier_name ?? "Supplier"} ·{" "}
                      {order.remaining_qty_total} remaining
                    </option>
                  ))}
                </SelectInput>
              </FormField>

              {eligible.length === 0 ? (
                <InlineNotice tone="neutral" title="No purchase orders awaiting receipt">
                  Mark an approved purchase order as sent before receiving stock.
                </InlineNotice>
              ) : null}

              {selectedPoId && !selectedPo ? (
                <InlineNotice tone="warning" title="This purchase order is not receivable">
                  Only sent or partially received orders can be received. Mark the PO as sent
                  first, then reopen this drawer.
                </InlineNotice>
              ) : null}

              {productLookupError ? (
                <InlineNotice tone="warning" title="Product MRP lookup unavailable">
                  {productLookupError} Enter each batch MRP manually.
                </InlineNotice>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Receipt date"
                  htmlFor={`${formId}-date`}
                  required
                  error={fieldErrors.received_date}
                >
                  <TextInput
                    id={`${formId}-date`}
                    type="date"
                    className="tnum"
                    value={receivedDate}
                    onChange={(event) => setReceivedDate(event.target.value)}
                  />
                </FormField>

                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-ink">Destination</p>
                  <div className="rounded-control border border-hairline bg-canvas px-3 py-2">
                    <p className="text-[13px] text-ink">
                      {preview?.delivery_location_name ??
                        selectedPo?.delivery_location_name ??
                        "Main Office"}
                    </p>
                    <p className="text-[11px] text-muted">
                      Fixed by the purchase order — the GRN posts stock here.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Supplier invoice number"
                  htmlFor={`${formId}-invoice`}
                  error={fieldErrors.supplier_invoice_number}
                >
                  <TextInput
                    id={`${formId}-invoice`}
                    value={invoiceNumber}
                    onChange={(event) => setInvoiceNumber(event.target.value)}
                    placeholder="Optional"
                    maxLength={120}
                    className="tnum"
                  />
                </FormField>

                <FormField label="Notes" htmlFor={`${formId}-notes`} error={fieldErrors.notes}>
                  <TextInput
                    id={`${formId}-notes`}
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Optional receiving note"
                    maxLength={2000}
                  />
                </FormField>
              </div>
            </DrawerSection>

            {selectedPo ? (
              <DrawerSection
                title="Line items"
                description="Record good units, damaged units and factory packaging wastage per line."
              >
                {fieldErrors.items ? (
                  <p className="text-[11px] leading-5 text-status-critical">
                    {fieldErrors.items}
                  </p>
                ) : null}

                <div className="space-y-3">
                  {lines.map((line, index) => (
                    <div
                      key={line.key}
                      className="space-y-3 rounded-control border border-hairline bg-canvas p-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="tnum text-[11px] font-medium text-muted">
                            {line.item_code ?? `Line ${index + 1}`}
                          </p>
                          <p className="truncate text-[13px] font-medium text-ink">
                            {line.item_name ?? "Item"}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <MasterBadge>
                            {line.item_type === "product" ? "Finished goods" : "Packaging"}
                          </MasterBadge>
                          <MasterBadge>{line.unit_of_measure ?? "pcs"}</MasterBadge>
                        </div>
                      </div>

                      <dl className="grid grid-cols-3 gap-2 text-[11px]">
                        <div>
                          <dt className="text-muted">Ordered</dt>
                          <dd className="tnum text-[12px] text-ink">{line.ordered_qty}</dd>
                        </div>
                        <div>
                          <dt className="text-muted">Received</dt>
                          <dd className="tnum text-[12px] text-ink">
                            {line.already_received_qty}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted">Remaining</dt>
                          <dd className="tnum text-[12px] font-medium text-ink">
                            {line.remaining_qty}
                          </dd>
                        </div>
                      </dl>

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        <FormField
                          label="Good qty"
                          htmlFor={`${line.key}-received`}
                        >
                          <TextInput
                            id={`${line.key}-received`}
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            className="tnum"
                            value={line.received_qty}
                            onChange={(event) =>
                              updateLine(line.key, { received_qty: event.target.value })
                            }
                          />
                        </FormField>

                        <FormField label="Damaged" htmlFor={`${line.key}-damaged`}>
                          <TextInput
                            id={`${line.key}-damaged`}
                            type="number"
                            min={0}
                            step={1}
                            inputMode="numeric"
                            className="tnum"
                            value={line.damaged_qty}
                            onChange={(event) =>
                              updateLine(line.key, { damaged_qty: event.target.value })
                            }
                          />
                        </FormField>

                        {line.item_type === "product" ? (
                          <FormField
                            label="Packaging wastage"
                            htmlFor={`${line.key}-wastage`}
                          >
                            <TextInput
                              id={`${line.key}-wastage`}
                              type="number"
                              min={0}
                              step={1}
                              inputMode="numeric"
                              className="tnum"
                              value={line.packaging_wastage_qty}
                              onChange={(event) =>
                                updateLine(line.key, {
                                  packaging_wastage_qty: event.target.value,
                                })
                              }
                            />
                          </FormField>
                        ) : null}
                      </div>

                      {line.requires_batch ? (
                        <div className="grid gap-2 sm:grid-cols-2">
                          <FormField
                            label="Batch number"
                            htmlFor={`${line.key}-batch`}
                            required
                          >
                            <TextInput
                              id={`${line.key}-batch`}
                              value={line.batch_number}
                              onChange={(event) =>
                                updateLine(line.key, { batch_number: event.target.value })
                              }
                              maxLength={120}
                              className="tnum"
                              placeholder="e.g. B-2026-001"
                            />
                          </FormField>

                          <FormField
                            label="Batch MRP (₹)"
                            htmlFor={`${line.key}-mrp`}
                            required
                          >
                            <TextInput
                              id={`${line.key}-mrp`}
                              type="number"
                              min={0}
                              step="0.01"
                              inputMode="decimal"
                              className="tnum"
                              value={line.batch_mrp}
                              onChange={(event) =>
                                updateLine(line.key, { batch_mrp: event.target.value })
                              }
                            />
                          </FormField>

                          <FormField
                            label="Manufacture date"
                            htmlFor={`${line.key}-mfg`}
                          >
                            <TextInput
                              id={`${line.key}-mfg`}
                              type="date"
                              className="tnum"
                              value={line.mfg_date}
                              onChange={(event) =>
                                updateLine(line.key, { mfg_date: event.target.value })
                              }
                            />
                          </FormField>

                          <FormField
                            label="Expiry date"
                            htmlFor={`${line.key}-expiry`}
                            required
                          >
                            <TextInput
                              id={`${line.key}-expiry`}
                              type="date"
                              className="tnum"
                              value={line.expiry_date}
                              onChange={(event) =>
                                updateLine(line.key, { expiry_date: event.target.value })
                              }
                            />
                          </FormField>
                        </div>
                      ) : null}

                      {lineErrors[line.key] ? (
                        <p className="text-[11px] leading-5 text-status-critical">
                          {lineErrors[line.key]}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </DrawerSection>
            ) : null}

            <DrawerSection
              title="Live stock & packaging deduction preview"
              description="Read-only projection from the receiving action. Nothing is written until the GRN is posted."
            >
              {wastageOnlyLines.length > 0 ? (
                <InlineNotice
                  tone="critical"
                  title="Packaging wastage needs received or damaged units"
                >
                  {wastageOnlyLines
                    .map((line) => line.item_code ?? line.item_name ?? "A line")
                    .join(", ")}{" "}
                  {wastageOnlyLines.length === 1 ? "has" : "have"} packaging wastage but 0
                  received and 0 damaged units. Enter received/damaged units or set wastage to 0
                  before posting.
                </InlineNotice>
              ) : null}

              {previewLoading ? (
                <InlineNotice tone="neutral" title="Calculating the receipt impact…">
                  Comparing the quantities with destination stock and factory packaging.
                </InlineNotice>
              ) : previewError ? (
                <InlineNotice tone="warning" title="Preview unavailable">
                  {previewError}
                </InlineNotice>
              ) : preview ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-muted">PO status after posting</span>
                    <StatusPill
                      tone={PO_STATUS_TONES[preview.next_status]}
                      label={PO_STATUS_LABELS[preview.next_status]}
                    />
                    {preview.po_type === "finished_goods" && preview.factory_location_name ? (
                      <span className="text-[11px] text-muted">
                        Factory: {preview.factory_location_name}
                      </span>
                    ) : null}
                  </div>

                  {hasShortage ? (
                    <InlineNotice tone="critical" title="Factory packaging shortage">
                      This receipt would deduct more packaging than the factory currently holds.
                      Transfer packaging to the factory before posting.
                    </InlineNotice>
                  ) : null}

                  {preview.items.length > 0 ? (
                    <div className="overflow-auto rounded-control border border-hairline">
                      <table className="w-full min-w-[420px] border-collapse text-[12px]">
                        <caption className="sr-only">Projected stock change</caption>
                        <thead className="bg-surface">
                          <tr className="border-b border-hairline">
                            {["Item", "Current", "+ Received", "Projected"].map((heading, index) => (
                              <th
                                key={heading}
                                scope="col"
                                className={cx(
                                  "whitespace-nowrap px-3 py-2 text-[10px] font-medium uppercase tracking-wider text-muted",
                                  index === 0 ? "text-start" : "text-end",
                                )}
                              >
                                {heading}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {preview.items.map((item) => (
                            <tr
                              key={item.purchase_order_item_id}
                              className="border-b border-hairline/70 last:border-b-0"
                            >
                              <td className="max-w-[220px] truncate px-3 py-2 text-ink">
                                {item.item_name ?? item.item_code ?? "Item"}
                              </td>
                              <td className="tnum px-3 py-2 text-end text-muted">
                                {item.current_on_hand}
                              </td>
                              <td className="tnum px-3 py-2 text-end text-ink">
                                +{item.received_qty}
                              </td>
                              <td className="tnum px-3 py-2 text-end font-medium text-ink">
                                {item.projected_on_hand}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-[11px] leading-5 text-muted">
                      Enter received or damaged quantities to preview the stock delta.
                    </p>
                  )}

                  {preview.packaging_deductions.length > 0 ? (
                    <div className="overflow-auto rounded-control border border-hairline">
                      <table className="w-full min-w-[520px] border-collapse text-[12px]">
                        <caption className="sr-only">Factory packaging deduction preview</caption>
                        <thead className="bg-surface">
                          <tr className="border-b border-hairline">
                            {[
                              "Packaging",
                              "Available",
                              "Used + wastage",
                              "Projected",
                              "Shortage",
                            ].map((heading, index) => (
                              <th
                                key={heading}
                                scope="col"
                                className={cx(
                                  "whitespace-nowrap px-3 py-2 text-[10px] font-medium uppercase tracking-wider text-muted",
                                  index === 0 ? "text-start" : "text-end",
                                )}
                              >
                                {heading}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {preview.packaging_deductions.map((deduction) => (
                            <tr
                              key={deduction.packaging_material_id}
                              className={cx(
                                "border-b border-hairline/70 last:border-b-0",
                                !deduction.sufficient && "bg-status-critical-soft/40",
                              )}
                            >
                              <td className="max-w-[200px] truncate px-3 py-2 text-ink">
                                {deduction.packaging_code ?? ""} {deduction.name ?? ""}
                              </td>
                              <td className="tnum px-3 py-2 text-end text-muted">
                                {deduction.current_available}
                              </td>
                              <td className="tnum px-3 py-2 text-end text-ink">
                                {deduction.used_qty} + {deduction.wastage_qty}
                              </td>
                              <td className="tnum px-3 py-2 text-end text-ink">
                                {deduction.projected_remaining}
                              </td>
                              <td
                                className={cx(
                                  "tnum px-3 py-2 text-end",
                                  deduction.shortage_qty > 0
                                    ? "font-medium text-status-critical"
                                    : "text-muted",
                                )}
                              >
                                {deduction.shortage_qty > 0 ? deduction.shortage_qty : "—"}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}

                  <p className="tnum text-[11px] text-muted">
                    Subtotal at PO rates:{" "}
                    {formatInr(
                      preview.items.reduce(
                        (sum, item) => sum + item.received_qty * (selectedPo?.items.find(
                          (line) => line.purchase_order_item_id === item.purchase_order_item_id,
                        )?.unit_price ?? 0),
                        0,
                      ),
                    )}
                  </p>
                </div>
              ) : (
                <p className="text-[11px] leading-5 text-muted">
                  Choose a purchase order to preview the receipt.
                </p>
              )}
            </DrawerSection>

            <DrawerSection
              title="Manual Safety Gate #2"
              description="A human must verify the physical count before stock is posted."
            >
              <InlineNotice tone="warning" title="Confirm the physical receipt">
                Posting this GRN adds the good units to{" "}
                {preview?.delivery_location_name ?? "the destination"}, deducts packaging from
                the manufacturer factory, and advances the purchase order. This cannot be undone
                — corrections are made with a later Gate 3 adjustment. If the connection drops
                while posting, check GRN History before retrying.
              </InlineNotice>

              {uncertainCommit ? (
                <div className="space-y-2 rounded-control border border-status-critical-line bg-status-critical-soft/40 p-3">
                  <InlineNotice tone="critical" title="Receipt status uncertain">
                    The last attempt may have committed the GRN even though the response was
                    lost. Open GRN History and confirm this delivery is not already logged before
                    retrying.
                  </InlineNotice>
                  <ToggleField
                    id={`${formId}-reconcile`}
                    label="I verified this delivery is not already in GRN History"
                    description="Required before a retry after an ambiguous network failure."
                    checked={reconcileConfirmed}
                    onCheckedChange={(checked) => {
                      // Acknowledging only unlocks this form session; the lock
                      // is cleared by the replacement submission's response.
                      setReconcileConfirmed(checked);
                    }}
                  />
                  {fieldErrors.reconcile ? (
                    <p className="text-[11px] leading-5 text-status-critical">
                      {fieldErrors.reconcile}
                    </p>
                  ) : null}
                  <p className="text-[11px] leading-5 text-muted">
                    Already verified the original GRN posted in GRN History? Dismiss the warning
                    without posting a duplicate receipt.
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    fullWidth
                    onClick={dismissUncertainCommit}
                  >
                    Confirmed already posted — dismiss lock
                  </Button>
                </div>
              ) : null}

              <ToggleField
                id={`${formId}-gate2`}
                label="I confirm the physical count matches this receipt"
                description="Required before the GRN can be posted."
                checked={gate2}
                onCheckedChange={setGate2}
              />

              {fieldErrors.gate2 ? (
                <p className="text-[11px] leading-5 text-status-critical">
                  {fieldErrors.gate2}
                </p>
              ) : null}
            </DrawerSection>
          </fieldset>
        </form>
      )}
    </SlideOverDrawer>
  );
}

function DrawerSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3 border-t border-hairline pt-5 first:border-t-0 first:pt-0">
      <div className="space-y-0.5">
        <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
        <p className="text-[11px] leading-5 text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}
