"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheckIcon } from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import {
  FormField,
  SelectInput,
  TextArea,
  TextInput,
  ToggleField,
} from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatMasterError } from "@/lib/format-master-error";
import { formatDateOnly } from "@/lib/masters";
import {
  hasUncertainSubmission,
  setUncertainSubmission,
  uncertainStorageKey,
} from "@/components/inventory/uncertain-submit";
import {
  STOCK_REASON_LABELS,
  STOCK_REASON_OPTIONS,
  stockAdjustmentDirectionLabel,
} from "@/lib/inventory";
import { adjustStockManually, listStockAdjustments } from "@/modules/inventory/adjustments";
import { listFinishedGoodsInventory } from "@/modules/inventory/balances";
import { adjustStockManuallySchema } from "@/modules/inventory/schemas";
import type {
  AdjustStockManuallyResult,
  FinishedGoodsInventoryItem,
  StockAdjustmentListItem,
} from "@/modules/inventory/types";
import type {
  PackagingMaterialListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type {
  ItemType,
  StockAdjustmentReason,
  StorageLocationRow,
} from "@/types/database";

export interface StockAdjustmentSaved {
  result: AdjustStockManuallyResult;
  itemLabel: string;
  locationName: string;
}

export interface StockAdjustmentDrawerProps {
  open: boolean;
  locations: StorageLocationRow[];
  products: ProductListItem[];
  packagingMaterials: PackagingMaterialListItem[];
  onClose: () => void;
  onSaved: (saved: StockAdjustmentSaved) => void;
}

const RTO_REASONS: readonly StockAdjustmentReason[] = [
  "marketplace_rto_restock",
  "marketplace_rto_damaged",
];

const AUDIT_LIMIT = 50;

function formatAuditTime(value: string): string {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function StockAdjustmentDrawer({
  open,
  locations,
  products,
  packagingMaterials,
  onClose,
  onSaved,
}: StockAdjustmentDrawerProps) {
  const formId = useId();
  const router = useRouter();
  const mainOffice = locations.find((location) => location.location_type === "main_office");

  const [locationId, setLocationId] = useState(mainOffice?.id ?? "");
  const [itemType, setItemType] = useState<ItemType>("product");
  const [itemId, setItemId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [reasonCode, setReasonCode] = useState<StockAdjustmentReason>("damaged_scrap");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [externalReference, setExternalReference] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState<AdjustStockManuallyResult | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [reconcile, setReconcile] = useState(false);
  const [locationBatches, setLocationBatches] = useState<FinishedGoodsInventoryItem[]>([]);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [batchCapped, setBatchCapped] = useState(false);
  const [auditRows, setAuditRows] = useState<StockAdjustmentListItem[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditToken, setAuditToken] = useState(0);

  useEffect(() => {
    if (!open) {
      return;
    }

    setLocationId(mainOffice?.id ?? "");
    setItemType("product");
    setItemId("");
    setBatchId("");
    setReasonCode("damaged_scrap");
    setQuantity("");
    setNotes("");
    setExternalReference("");
    setAcknowledged(false);
    setSubmitted(null);
    setUncertain(false);
    setReconcile(false);
    setError(null);
    setFieldErrors({});
  }, [open, mainOffice?.id]);

  const selectedProduct =
    itemType === "product"
      ? (products.find((product) => product.id === itemId) ?? null)
      : null;

  useEffect(() => {
    if (!open || !locationId || !itemId || !selectedProduct) {
      setLocationBatches([]);
      setBatchError(null);
      setBatchCapped(false);
      setBatchLoading(false);
      return;
    }

    let cancelled = false;
    setBatchLoading(true);
    setBatchError(null);
    setLocationBatches([]);

    // The contract has no product_id filter, so scope by the SKU search to
    // stop other products' batches from crowding this product out of the cap.
    // Zero-balance rows stay visible for RTO restocks.
    listFinishedGoodsInventory({
      location_id: locationId,
      only_in_stock: false,
      search: selectedProduct.sku_code,
      limit: 500,
    })
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setLocationBatches([]);
          setBatchCapped(false);
          setBatchError(
            formatMasterError(result.error, "Could not load batches for this product."),
          );
          return;
        }

        setLocationBatches(
          result.data.filter((row) => row.product_id === selectedProduct.id),
        );
        setBatchCapped(result.data.length >= 500);
      })
      .catch((cause) => {
        if (!cancelled) {
          setLocationBatches([]);
          setBatchCapped(false);
          setBatchError(
            formatMasterError(cause, "Could not load batches for this product."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setBatchLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, locationId, itemId, selectedProduct]);

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;
    setAuditLoading(true);
    setAuditError(null);

    listStockAdjustments({ limit: AUDIT_LIMIT })
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setAuditRows([]);
          setAuditError(
            formatMasterError(result.error, "Could not load the adjustment audit log."),
          );
          return;
        }

        setAuditRows(result.data);
      })
      .catch((cause) => {
        if (!cancelled) {
          setAuditRows([]);
          setAuditError(
            formatMasterError(cause, "Could not load the adjustment audit log."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setAuditLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, auditToken]);

  const auditEntries = useMemo(() => {
    const ranked = auditRows.map((row) => ({
      row,
      matchesItem: Boolean(itemId) && row.item_id === itemId,
      matchesBatch: Boolean(batchId) && row.batch_id === batchId,
    }));

    // Array.prototype.sort is stable, so newest-first order survives within
    // each group while the selected item/batch floats to the top.
    return ranked.sort((a, b) => {
      const rank = (entry: { matchesItem: boolean; matchesBatch: boolean }) =>
        entry.matchesBatch ? 2 : entry.matchesItem ? 1 : 0;

      return rank(b) - rank(a);
    });
  }, [auditRows, itemId, batchId]);

  const items = itemType === "product" ? products : packagingMaterials;
  const selectedItem = items.find((item) => item.id === itemId) ?? null;
  const itemBatches = locationBatches.filter((row) => row.product_id === itemId);
  const isRto = RTO_REASONS.includes(reasonCode);
  const allowedReasons = STOCK_REASON_OPTIONS.filter((option) => {
    if (!RTO_REASONS.includes(option.value)) {
      return true;
    }

    return itemType === "product" && locationId === mainOffice?.id;
  });

  const direction = stockAdjustmentDirectionLabel(reasonCode);
  const selectedBatchRow = itemBatches.find((batch) => batch.batch_id === batchId) ?? null;
  const lockKey =
    locationId && itemId
      ? uncertainStorageKey(["adjust", locationId, itemType, itemId])
      : null;

  useEffect(() => {
    setUncertain(hasUncertainSubmission(lockKey));
    setReconcile(false);
  }, [lockKey]);

  const itemLabel = useMemo(() => {
    if (!selectedItem) {
      return "Item";
    }

    return "sku_code" in selectedItem
      ? `${selectedItem.sku_code} · ${selectedItem.name}`
      : `${selectedItem.packaging_code} · ${selectedItem.name}`;
  }, [selectedItem]);

  function switchType(nextType: ItemType): void {
    setItemType(nextType);
    setItemId("");
    setBatchId("");

    if (nextType !== "product" && isRto) {
      setReasonCode("damaged_scrap");
    }
  }

  function switchLocation(nextLocationId: string): void {
    setLocationId(nextLocationId);
    setBatchId("");

    if (nextLocationId !== mainOffice?.id && isRto) {
      setReasonCode("damaged_scrap");
    }
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};
    const quantityValue = Number(quantity);

    if (!locationId) {
      errors.location_id = "Choose a storage location.";
    }

    if (!itemId) {
      errors.item_id = itemType === "product" ? "Choose a product." : "Choose a packaging material.";
    }

    if (itemType === "product" && !batchId) {
      errors.batch_id = "Choose the product batch being adjusted.";
    }

    if (!Number.isInteger(quantityValue) || quantityValue <= 0) {
      errors.quantity = "Quantity must be a whole number greater than zero.";
    } else if (
      direction === "Decreases stock" &&
      selectedBatchRow &&
      quantityValue > selectedBatchRow.available
    ) {
      errors.quantity = `Only ${selectedBatchRow.available} units are available to decrease in this batch.`;
    }

    if (!notes.trim()) {
      errors.notes = "An inspection note is required.";
    } else if (notes.trim().length > 2000) {
      errors.notes = "Notes must be 2,000 characters or fewer.";
    }

    if (externalReference.trim().length > 120) {
      errors.external_reference = "External reference must be 120 characters or fewer.";
    }

    if (!acknowledged) {
      errors.acknowledged = "Confirm the inspection before committing this adjustment.";
    }

    if (isRto && itemType !== "product") {
      errors.reason_code = "Marketplace RTO inspections apply to finished products only.";
    } else if (isRto && locationId !== mainOffice?.id) {
      errors.reason_code = "Marketplace RTO inspections must be recorded at the Main Office.";
    }

    if (
      reasonCode === "marketplace_rto_restock" &&
      selectedBatchRow?.expiry_status === "expired"
    ) {
      errors.reason_code =
        "Expired returns cannot be restocked; record as marketplace_rto_damaged instead.";
    }

    if (itemType === "product" && itemBatches.length === 0) {
      errors.batch_id = "No in-stock batch exists for this product at the selected location.";
    }

    if (uncertain && !reconcile) {
      errors.reconcile = "Verify the adjustment ledger before retrying.";
    } else if (uncertain && auditError) {
      errors.reconcile = "Refresh the audit log before acknowledging the retry.";
    } else if (uncertain && auditLoading) {
      errors.reconcile = "Wait for the audit log to finish reloading.";
    }

    setFieldErrors(errors);

    if (Object.keys(errors).length > 0) {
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

    const payload = {
      location_id: locationId,
      item_type: itemType,
      item_id: itemId,
      batch_id: itemType === "product" ? batchId : null,
      reason_code: reasonCode,
      quantity: Number(quantity),
      notes: notes.trim(),
      external_reference: externalReference.trim() || null,
    };

    const parsed = adjustStockManuallySchema.safeParse(payload);

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the adjustment values.");
      return;
    }

    const wasUncertain = uncertain;
    setUncertainSubmission(lockKey, true);
    setPending(true);

    try {
      const result = await adjustStockManually(parsed.data);

      if (result.error || !result.data) {
        // A failed replacement must keep the earlier unresolved lock; only a
        // definitive rejection of a first attempt clears its in-flight marker.
        if (!wasUncertain) {
          setUncertainSubmission(lockKey, false);
        }
        setError(formatMasterError(result.error, "Could not record the stock adjustment."));
        return;
      }

      setUncertainSubmission(lockKey, false);
      setSubmitted(result.data);
      setUncertain(false);
      setReconcile(false);
      setAuditToken((token) => token + 1);
      router.refresh();
      onSaved({
        result: result.data,
        itemLabel,
        locationName:
          locations.find((location) => location.id === locationId)?.name ?? "location",
      });
    } catch (cause) {
      const detail = formatMasterError(cause, "");
      setUncertainSubmission(lockKey, true);
      setUncertain(true);
      setReconcile(false);
      // Pull the audit log immediately so the operator can check whether this
      // inspection already committed before acknowledging a retry.
      setAuditToken((token) => token + 1);
      setError(
        `The adjustment status is uncertain — the server may already have recorded it. Verify the ledger before retrying.${
          detail ? ` ${detail}` : ""
        }`,
      );
    } finally {
      setPending(false);
    }
  }

  function dismissUncertain(): void {
    // The operator verified the original adjustment actually committed in the
    // audit ledger; drop the local gate and close the form so the same
    // correction cannot be recorded again from the values still on screen.
    setUncertainSubmission(lockKey, false);
    setUncertain(false);
    setReconcile(false);
    setError(null);
    onClose();
  }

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
      eyebrow="Inventory · Gate 3"
      title={submitted ? `Adjustment ${submitted.adjustment_number}` : "Stock adjustment & audit"}
      description={
        submitted
          ? "The adjustment is committed and the audit record is immutable."
          : "Manual Safety Gate #3 — record an inspection-driven stock correction with a reason code."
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
                batchLoading ||
                !acknowledged ||
                (uncertain && (!reconcile || auditLoading || Boolean(auditError)))
              }
            >
              {pending ? "Recording…" : "Commit adjustment"}
            </Button>
          </>
        )
      }
    >
      {submitted ? (
        <div className="space-y-4">
          <InlineNotice tone="healthy" title="Stock adjustment recorded">
            <span className="tnum">
              {submitted.adjustment_number} · {itemLabel} ·{" "}
              {submitted.quantity_change === 0
                ? "audit only, no stock change"
                : `${submitted.quantity_change > 0 ? "+" : ""}${submitted.quantity_change}`}
            </span>
          </InlineNotice>
          {submitted.detail_error ? (
            <InlineNotice tone="warning" title="Adjustment committed — detail unavailable">
              The adjustment was recorded but the detail could not be reloaded. Do not submit it
              again. {formatMasterError(submitted.detail_error, "")}
            </InlineNotice>
          ) : null}
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error ? (
            <InlineNotice tone="critical" title="Could not record the adjustment">
              {error}
            </InlineNotice>
          ) : null}

          <fieldset disabled={pending} className="m-0 min-w-0 space-y-4 border-0 p-0">
            <FormField
              label="Storage location"
              htmlFor={`${formId}-location`}
              required
              error={fieldErrors.location_id}
            >
              <SelectInput
                id={`${formId}-location`}
                value={locationId}
                onChange={(event) => switchLocation(event.target.value)}
              >
                <option value="">Select location</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>

            <div className="space-y-1.5">
              <span className="flex items-center gap-1 text-xs font-medium text-ink">
                Item type
                <span aria-hidden="true" className="text-status-critical">
                  *
                </span>
              </span>
              <div
                role="group"
                aria-label="Item type"
                className="flex w-fit items-center gap-1 rounded-full border border-hairline bg-canvas p-1"
              >
                {(["product", "packaging"] as const).map((type) => {
                  const isActive = itemType === type;

                  return (
                    <button
                      key={type}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => switchType(type)}
                      className={
                        isActive
                          ? "rounded-full bg-elevated px-3 py-1 text-xs font-medium text-ink shadow-sm"
                          : "rounded-full px-3 py-1 text-xs font-medium text-muted hover:text-ink"
                      }
                    >
                      {type === "product" ? "Finished goods" : "Packaging"}
                    </button>
                  );
                })}
              </div>
            </div>

            <FormField
              label={itemType === "product" ? "Product" : "Packaging material"}
              htmlFor={`${formId}-item`}
              required
              error={fieldErrors.item_id}
            >
              <SelectInput
                id={`${formId}-item`}
                value={itemId}
                onChange={(event) => {
                  setItemId(event.target.value);
                  setBatchId("");
                }}
              >
                <option value="">{itemType === "product" ? "Select product" : "Select packaging"}</option>
                {itemType === "product"
                  ? products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.sku_code} · {product.name}
                      </option>
                    ))
                  : packagingMaterials.map((material) => (
                      <option key={material.id} value={material.id}>
                        {material.packaging_code} · {material.name} ({material.unit_of_measure})
                      </option>
                    ))}
              </SelectInput>
            </FormField>

            {itemType === "product" ? (
              <>
                <FormField
                  label="Batch"
                  htmlFor={`${formId}-batch`}
                  required
                  error={fieldErrors.batch_id}
                  hint={
                    itemId && itemBatches.length === 0
                      ? "No batch exists for this product at this location."
                      : "Batches for this product at this location are listed, including zero balances for RTO restocks."
                  }
                >
                  <SelectInput
                    id={`${formId}-batch`}
                    value={batchId}
                    onChange={(event) => {
                      setBatchId(event.target.value);
                    }}
                    disabled={!itemId || batchLoading}
                  >
                    <option value="">Select batch</option>
                    {itemBatches.map((batch) => (
                      <option key={batch.batch_id} value={batch.batch_id}>
                        {batch.batch_number} · {batch.available} available · expires{" "}
                        {formatDateOnly(batch.expiry_date)}
                      </option>
                    ))}
                  </SelectInput>
                </FormField>

                {batchLoading ? (
                  <InlineNotice tone="neutral" title="Loading batches…">
                    Fetching batch balances for this product.
                  </InlineNotice>
                ) : batchError ? (
                  <InlineNotice tone="warning" title="Could not load batches">
                    {batchError}
                  </InlineNotice>
                ) : batchCapped ? (
                  <InlineNotice
                    tone="warning"
                    title="Showing the first 500 batches for this product"
                  >
                    Narrow the location/product selection; not every batch may be listed.
                  </InlineNotice>
                ) : null}
              </>
            ) : null}

            <FormField
              label="Audit reason code"
              htmlFor={`${formId}-reason`}
              required
              error={fieldErrors.reason_code}
              hint={direction}
            >
              <SelectInput
                id={`${formId}-reason`}
                value={reasonCode}
                onChange={(event) => {
                  setReasonCode(event.target.value as StockAdjustmentReason);
                }}
              >
                {allowedReasons.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </SelectInput>
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Quantity"
                htmlFor={`${formId}-quantity`}
                required
                error={fieldErrors.quantity}
              >
                <TextInput
                  id={`${formId}-quantity`}
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  className="tnum"
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                  placeholder="0"
                />
              </FormField>

              <FormField
                label="External reference"
                htmlFor={`${formId}-reference`}
                error={fieldErrors.external_reference}
                hint="Optional RTO / ticket reference."
              >
                <TextInput
                  id={`${formId}-reference`}
                  value={externalReference}
                  onChange={(event) => setExternalReference(event.target.value)}
                  maxLength={120}
                  className="tnum"
                  placeholder="Optional"
                />
              </FormField>
            </div>

            <FormField
              label="Inspection notes"
              htmlFor={`${formId}-notes`}
              required
              error={fieldErrors.notes}
              hint="Mandatory evidence for the audit trail."
            >
              <TextArea
                id={`${formId}-notes`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
                rows={3}
                placeholder="What was inspected, what was found, and why the stock is changing."
              />
            </FormField>

            {isRto ? (
              <InlineNotice tone="warning" title="Marketplace RTO inspection">
                {reasonCode === "marketplace_rto_damaged"
                  ? "This records a zero-delta audit row. Stock is unchanged because dispatch already deducted it."
                  : "This restocks returned finished goods at the Main Office."}
              </InlineNotice>
            ) : null}

            <InlineNotice tone="warning" title="Manual Safety Gate #3">
              The operator confirms the physical inspection before stock is corrected. The
              adjustment record is append-only and cannot be edited.
            </InlineNotice>

            <ToggleField
              id={`${formId}-ack`}
              label="I confirm the inspection and reason code are correct"
              description="Required before committing this stock adjustment."
              checked={acknowledged}
              onCheckedChange={setAcknowledged}
            />
            {fieldErrors.acknowledged ? (
              <p className="text-[11px] leading-5 text-status-critical">
                {fieldErrors.acknowledged}
              </p>
            ) : null}

            {uncertain ? (
              <div className="space-y-2 rounded-control border border-status-critical-line bg-status-critical-soft/40 p-3">
                <InlineNotice tone="critical" title="Adjustment status uncertain">
                  The last attempt may have recorded the adjustment even though the response was
                  lost. Verify the audit ledger before retrying.
                </InlineNotice>
                <ToggleField
                  id={`${formId}-reconcile`}
                  label="I verified this adjustment is not already in the audit ledger"
                  description={
                    auditError
                      ? "Refresh the audit log before acknowledging this retry."
                      : auditLoading
                        ? "Waiting for the audit log to reload…"
                        : "Acknowledgement unlocks retry for this form session only."
                  }
                  checked={reconcile}
                  disabled={auditLoading || Boolean(auditError)}
                  onCheckedChange={setReconcile}
                />
                {fieldErrors.reconcile ? (
                  <p className="text-[11px] leading-5 text-status-critical">
                    {fieldErrors.reconcile}
                  </p>
                ) : null}
                {auditError ? (
                  <p className="text-[11px] leading-5 text-status-critical">
                    The audit log could not be loaded. Use Refresh Audit Log before
                    acknowledging this retry.
                  </p>
                ) : null}
                <p className="text-[11px] leading-5 text-muted">
                  Already verified the original adjustment posted in the audit log? Dismiss the
                  warning without recording it again.
                </p>
                <Button variant="secondary" size="sm" fullWidth onClick={dismissUncertain}>
                  Confirmed already posted — dismiss lock
                </Button>
              </div>
            ) : null}

            <p className="tnum text-[11px] text-muted">
              Effective change:{" "}
              <StatusPill
                tone={direction === "Increases stock" ? "healthy" : direction === "Decreases stock" ? "critical" : "neutral"}
                label={direction}
              />
            </p>
          </fieldset>

          <section className="space-y-2 border-t border-hairline pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[13px] font-semibold text-ink">Recent adjustment audit</h3>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setAuditToken((token) => token + 1)}
                  disabled={auditLoading}
                >
                  Refresh Audit Log
                </Button>
                <StatusPill tone="neutral" label="Gate 3 log" />
              </div>
            </div>
            <p className="text-[11px] leading-5 text-muted">
              Use this log to verify whether an uncertain adjustment already committed before
              acknowledging a retry. The latest {AUDIT_LIMIT} rows are loaded, and the selected
              item/batch is pinned first.
            </p>

            {auditLoading ? (
              <InlineNotice tone="neutral" title="Loading recent adjustments…">
                Fetching the latest Gate 3 audit rows.
              </InlineNotice>
            ) : auditError ? (
              <InlineNotice tone="warning" title="Could not load the audit log">
                {auditError}
              </InlineNotice>
            ) : auditRows.length === 0 ? (
              <p className="text-[11px] leading-5 text-muted">
                No stock adjustments have been recorded yet.
              </p>
            ) : (
              <ul className="divide-y divide-hairline rounded-control border border-hairline">
                {auditEntries.map(({ row, matchesItem, matchesBatch }) => (
                  <li
                    key={row.id}
                    className={
                      matchesItem
                        ? "space-y-1 bg-canvas px-3 py-2"
                        : "space-y-1 px-3 py-2"
                    }
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="tnum text-[11px] font-medium text-ink">
                        {row.adjustment_number} ·{" "}
                        {row.quantity_change > 0 ? "+" : ""}
                        {row.quantity_change}
                      </p>
                      <div className="flex items-center gap-2">
                        {matchesBatch ? (
                          <StatusPill tone="healthy" label="Selected batch" />
                        ) : matchesItem ? (
                          <StatusPill tone="neutral" label="Selected item" />
                        ) : null}
                        <span className="tnum text-[10px] text-muted">
                          {formatAuditTime(row.created_at)}
                        </span>
                      </div>
                    </div>
                    <p className="truncate text-[12px] text-ink">
                      {row.item_code ?? ""} {row.item_name ?? ""}
                      {row.batch_number ? ` · ${row.batch_number}` : ""}
                    </p>
                    <p className="text-[11px] text-muted">
                      {STOCK_REASON_LABELS[row.reason_code]} · {row.location_name ?? "—"}
                    </p>
                    {row.notes ? (
                      <p className="line-clamp-2 text-[11px] leading-5 text-muted">{row.notes}</p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </form>
      )}
    </SlideOverDrawer>
  );
}
