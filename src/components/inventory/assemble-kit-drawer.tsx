"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextArea, TextInput, ToggleField } from "@/components/ui/form-controls";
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
  assemblePrepackedKits,
  getKitAssemblyPreview,
} from "@/modules/inventory/kit-assembly";
import { assemblePrepackedKitsSchema, isValidCalendarDate } from "@/modules/inventory/schemas";
import type {
  AssemblePrepackedKitsResult,
  KitAssemblyPreview,
} from "@/modules/inventory/types";
import type { ProductListItem } from "@/modules/masters/types";

export interface AssembleKitSaved {
  result: AssemblePrepackedKitsResult;
  kitLabel: string;
  quantity: number;
}

export interface AssembleKitDrawerProps {
  open: boolean;
  kits: ProductListItem[];
  onClose: () => void;
  onSaved: (saved: AssembleKitSaved) => void;
}

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(2, "0")}-${`${now.getDate()}`.padStart(2, "0")}`;
}

export function AssembleKitDrawer({
  open,
  kits,
  onClose,
  onSaved,
}: AssembleKitDrawerProps) {
  const formId = useId();
  const router = useRouter();

  const [kitProductId, setKitProductId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [kitBatchNumber, setKitBatchNumber] = useState("");
  const [mfgDate, setMfgDate] = useState(todayIso());
  const [batchMrp, setBatchMrp] = useState("");
  const [notes, setNotes] = useState("");

  const [preview, setPreview] = useState<KitAssemblyPreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState<AssemblePrepackedKitsResult | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [reconcile, setReconcile] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }

    setKitProductId("");
    setQuantity("1");
    setKitBatchNumber("");
    setMfgDate(todayIso());
    setBatchMrp("");
    setNotes("");
    setPreview(null);
    setPreviewError(null);
    setSubmitted(null);
    setUncertain(false);
    setReconcile(false);
    setError(null);
    setFieldErrors({});
  }, [open]);

  const quantityValue = Number(quantity);
  const previewKey = `${kitProductId}:${quantity}`;

  useEffect(() => {
    if (!open || !kitProductId || !Number.isInteger(quantityValue) || quantityValue <= 0) {
      setPreview(null);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);

    const timer = window.setTimeout(() => {
      getKitAssemblyPreview(kitProductId, quantityValue)
        .then((result) => {
          if (cancelled) {
            return;
          }

          if (result.error || !result.data) {
            setPreview(null);
            setPreviewError(
              formatMasterError(result.error, "Could not preview this kit assembly."),
            );
            return;
          }

          setPreview(result.data);
        })
        .catch((cause) => {
          if (!cancelled) {
            setPreview(null);
            setPreviewError(
              formatMasterError(cause, "Could not preview this kit assembly."),
            );
          }
        })
        .finally(() => {
          if (!cancelled) {
            setPreviewLoading(false);
          }
        });
    }, 350);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, kitProductId, previewKey, quantityValue]);

  const selectedKit = kits.find((kit) => kit.id === kitProductId) ?? null;
  const lockKey = kitProductId
    ? uncertainStorageKey(["assemble", kitProductId])
    : null;

  // Restore the gate whenever the same kit is selected again.
  useEffect(() => {
    setUncertain(hasUncertainSubmission(lockKey));
    setReconcile(false);
  }, [lockKey]);

  const allocations = useMemo(() => {
    if (!preview) {
      return [];
    }

    return preview.components.flatMap((component) =>
      component.batches
        .filter((batch) => batch.suggested_qty > 0)
        .map((batch) => ({
          component_product_id: component.component_product_id,
          batch_id: batch.batch_id,
          quantity: batch.suggested_qty,
        })),
    );
  }, [preview]);

  function validate(): boolean {
    const errors: Record<string, string> = {};

    if (!kitProductId) {
      errors.kit_product_id = "Choose a pre-packed combo kit.";
    }

    if (!Number.isInteger(quantityValue) || quantityValue <= 0) {
      errors.quantity = "Assembly quantity must be a whole number greater than zero.";
    }

    if (!kitBatchNumber.trim()) {
      errors.kit_batch_number = "A kit batch number is required.";
    } else if (kitBatchNumber.trim().length > 120) {
      errors.kit_batch_number = "Kit batch number must be 120 characters or fewer.";
    }

    if (!isValidCalendarDate(mfgDate)) {
      errors.mfg_date = "Manufacture date must be a real calendar date.";
    } else if (
      preview?.projected_earliest_expiry &&
      mfgDate > preview.projected_earliest_expiry
    ) {
      errors.mfg_date = "Manufacture date cannot be after the earliest component expiry.";
    }

    if (batchMrp.trim() !== "") {
      const mrp = Number(batchMrp);

      if (!Number.isFinite(mrp) || mrp <= 0) {
        errors.batch_mrp = "Batch MRP must be greater than zero.";
      }
    }

    if (!preview) {
      errors.preview = "Wait for the component availability preview.";
    } else if (!preview.can_assemble) {
      errors.preview = "This kit cannot be assembled with the current Main Office stock.";
    }

    if (notes.trim().length > 2000) {
      errors.notes = "Notes must be 2,000 characters or fewer.";
    }

    if (uncertain && !reconcile) {
      errors.reconcile = "Verify in the assembly ledger before retrying.";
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

    if (pending || submitted || !preview) {
      return;
    }

    setError(null);

    if (!validate()) {
      return;
    }

    const payload = {
      kit_product_id: kitProductId,
      location_id: preview.location_id,
      quantity: quantityValue,
      kit_batch_number: kitBatchNumber.trim(),
      mfg_date: mfgDate,
      batch_mrp: batchMrp.trim() === "" ? null : Number(batchMrp),
      component_batches: allocations,
      notes: notes.trim() || null,
    };

    const parsed = assemblePrepackedKitsSchema.safeParse(payload);

    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the assembly values.");
      return;
    }

    const wasUncertain = uncertain;
    setUncertainSubmission(lockKey, true);
    setPending(true);

    try {
      const result = await assemblePrepackedKits(parsed.data);

      if (result.error || !result.data) {
        // A failed replacement must keep the earlier unresolved lock; only a
        // definitive rejection of a first attempt clears its in-flight marker.
        if (!wasUncertain) {
          setUncertainSubmission(lockKey, false);
        }
        setError(formatMasterError(result.error, "Could not assemble the kit."));
        return;
      }

      setUncertainSubmission(lockKey, false);
      setSubmitted(result.data);
      setUncertain(false);
      setReconcile(false);
      router.refresh();
      onSaved({
        result: result.data,
        kitLabel: selectedKit
          ? `${selectedKit.sku_code} · ${selectedKit.name}`
          : "Combo kit",
        quantity: quantityValue,
      });
    } catch (cause) {
      const detail = formatMasterError(cause, "");
      setUncertainSubmission(lockKey, true);
      setUncertain(true);
      setReconcile(false);
      setError(
        `The assembly status is uncertain — the server may already have assembled the kit. Verify before retrying.${
          detail ? ` ${detail}` : ""
        }`,
      );
    } finally {
      setPending(false);
    }
  }

  function dismissUncertain(): void {
    // The operator verified the original assembly actually committed; drop the
    // local gate and close the form so the same kit cannot be assembled again
    // from the values still on screen.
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
      eyebrow="Inventory · Kit assembly"
      title={submitted ? `Assembly ${submitted.assembly_number}` : "Assemble combo kit"}
      description={
        submitted
          ? "The kit batch and component deductions are committed."
          : "Assemble a pre-packed combo kit at the Main Office using FEFO component batches."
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
              disabled={
                pending ||
                previewLoading ||
                !preview?.can_assemble ||
                (uncertain && !reconcile)
              }
            >
              {pending ? "Assembling…" : "Assemble kit"}
            </Button>
          </>
        )
      }
    >
      {submitted ? (
        <div className="space-y-4">
          <InlineNotice tone="healthy" title="Kit assembled">
            <span className="tnum">
              {submitted.assembly_number} · kit batch expires{" "}
              {formatDateOnly(submitted.expiry_date)}.
            </span>
          </InlineNotice>
          {submitted.detail_error ? (
            <InlineNotice tone="warning" title="Assembly committed — detail unavailable">
              The kit was assembled and stock was posted, but the detail could not be reloaded.
              Do not submit it again. {formatMasterError(submitted.detail_error, "")}
            </InlineNotice>
          ) : null}
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error ? (
            <InlineNotice tone="critical" title="Could not assemble the kit">
              {error}
            </InlineNotice>
          ) : null}

          <fieldset disabled={pending} className="m-0 min-w-0 space-y-4 border-0 p-0">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Pre-packed combo kit"
                htmlFor={`${formId}-kit`}
                required
                error={fieldErrors.kit_product_id}
              >
                <SelectInput
                  id={`${formId}-kit`}
                  value={kitProductId}
                  onChange={(event) => {
                    setKitProductId(event.target.value);
                    setPreview(null);
                  }}
                >
                  <option value="">Select kit</option>
                  {kits.map((kit) => (
                    <option key={kit.id} value={kit.id}>
                      {kit.sku_code} · {kit.name}
                    </option>
                  ))}
                </SelectInput>
              </FormField>

              <FormField
                label="Assembly quantity"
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
                  onChange={(event) => {
                    setQuantity(event.target.value);
                  }}
                />
              </FormField>
            </div>

            {kits.length === 0 ? (
              <InlineNotice tone="warning" title="No pre-packed combo kits">
                Create a combo kit with `pre_packed` packing mode first.
              </InlineNotice>
            ) : null}

            {previewLoading ? (
              <InlineNotice tone="neutral" title="Checking component availability…">
                Loading the FEFO batch allocations and factory packaging.
              </InlineNotice>
            ) : previewError ? (
              <InlineNotice tone="warning" title="Preview unavailable">
                {previewError}
              </InlineNotice>
            ) : preview ? (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill
                    tone={preview.can_assemble ? "healthy" : "critical"}
                    label={preview.can_assemble ? "Ready to assemble" : "Shortage"}
                  />
                  <MasterBadge>{preview.location_name}</MasterBadge>
                  <span className="text-[11px] text-muted">
                    Projected expiry:{" "}
                    <span className="tnum text-ink">
                      {formatDateOnly(preview.projected_earliest_expiry)}
                    </span>
                  </span>
                </div>

                <div className="overflow-auto rounded-control border border-hairline">
                  <table className="w-full min-w-[560px] border-collapse text-[12px]">
                    <caption className="sr-only">Kit component availability</caption>
                    <thead className="bg-surface">
                      <tr className="border-b border-hairline">
                        {["Component", "Required", "Available", "Suggested FEFO batches"].map(
                          (heading, index) => (
                            <th
                              key={heading}
                              scope="col"
                              className={
                                index === 0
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
                      {preview.components.map((component) => (
                        <tr
                          key={component.component_product_id}
                          className="border-b border-hairline/70 last:border-b-0"
                        >
                          <td className="px-3 py-2">
                            <p className="font-medium text-ink">{component.name}</p>
                            <p className="tnum text-[11px] text-muted">
                              {component.sku_code} · {component.qty_per_kit} per kit
                            </p>
                          </td>
                          <td className="tnum px-3 py-2 text-end text-ink">
                            {component.required_qty}
                          </td>
                          <td
                            className={
                              component.can_allocate
                                ? "tnum px-3 py-2 text-end text-ink"
                                : "tnum px-3 py-2 text-end font-medium text-status-critical"
                            }
                          >
                            {component.available_qty}
                          </td>
                          <td className="px-3 py-2 text-end text-[11px] text-muted">
                            {component.batches
                              .filter((batch) => batch.suggested_qty > 0)
                              .map((batch) => (
                                <span key={batch.batch_id} className="tnum block">
                                  {batch.batch_number} · {batch.suggested_qty} · exp{" "}
                                  {formatDateOnly(batch.expiry_date)}
                                </span>
                              ))}
                            {component.batches.every(
                              (batch) => batch.suggested_qty === 0,
                            )
                              ? "No batch available"
                              : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {preview.packaging.length > 0 ? (
                  <div className="overflow-auto rounded-control border border-hairline">
                    <table className="w-full min-w-[420px] border-collapse text-[12px]">
                      <caption className="sr-only">Kit packaging availability</caption>
                      <thead className="bg-surface">
                        <tr className="border-b border-hairline">
                          {["Packaging", "Required", "Available", "Status"].map(
                            (heading, index) => (
                              <th
                                key={heading}
                                scope="col"
                                className={
                                  index === 0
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
                        {preview.packaging.map((packaging) => (
                          <tr
                            key={packaging.packaging_material_id}
                            className="border-b border-hairline/70 last:border-b-0"
                          >
                            <td className="px-3 py-2">
                              <p className="font-medium text-ink">{packaging.name}</p>
                              <p className="tnum text-[11px] text-muted">
                                {packaging.packaging_code} · {packaging.qty_per_unit} per kit
                              </p>
                            </td>
                            <td className="tnum px-3 py-2 text-end text-ink">
                              {packaging.required_qty}
                            </td>
                            <td className="tnum px-3 py-2 text-end text-ink">
                              {packaging.available_qty}
                            </td>
                            <td className="px-3 py-2 text-end">
                              <StatusPill
                                tone={packaging.sufficient ? "healthy" : "critical"}
                                label={packaging.sufficient ? "Sufficient" : "Shortage"}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {!preview.can_assemble ? (
                  <InlineNotice tone="critical" title="Cannot assemble this kit">
                    One or more components or packaging materials are short at the Main Office.
                    Transfer stock in before assembling.
                  </InlineNotice>
                ) : null}
              </div>
            ) : (
              <p className="text-[11px] leading-5 text-muted">
                Choose a kit and quantity to preview component and packaging availability.
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Kit batch number"
                htmlFor={`${formId}-batch`}
                required
                error={fieldErrors.kit_batch_number}
              >
                <TextInput
                  id={`${formId}-batch`}
                  value={kitBatchNumber}
                  onChange={(event) => setKitBatchNumber(event.target.value)}
                  maxLength={120}
                  className="tnum"
                  placeholder="e.g. KIT-2026-001"
                />
              </FormField>

              <FormField
                label="Manufacture date"
                htmlFor={`${formId}-mfg`}
                required
                error={fieldErrors.mfg_date}
              >
                <TextInput
                  id={`${formId}-mfg`}
                  type="date"
                  className="tnum"
                  value={mfgDate}
                  onChange={(event) => setMfgDate(event.target.value)}
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Batch MRP (₹)"
                htmlFor={`${formId}-mrp`}
                error={fieldErrors.batch_mrp}
                hint="Optional — defaults to the kit's MRP."
              >
                <TextInput
                  id={`${formId}-mrp`}
                  type="number"
                  min={0.01}
                  step="0.01"
                  inputMode="decimal"
                  className="tnum"
                  value={batchMrp}
                  onChange={(event) => setBatchMrp(event.target.value)}
                  placeholder="Default"
                />
              </FormField>

              <FormField label="Notes" htmlFor={`${formId}-notes`} error={fieldErrors.notes}>
                <TextInput
                  id={`${formId}-notes`}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  maxLength={2000}
                  placeholder="Optional assembly note"
                />
              </FormField>
            </div>

            {fieldErrors.preview ? (
              <p className="text-[11px] leading-5 text-status-critical">
                {fieldErrors.preview}
              </p>
            ) : null}

            {uncertain ? (
              <div className="space-y-2 rounded-control border border-status-critical-line bg-status-critical-soft/40 p-3">
                <InlineNotice tone="critical" title="Assembly status uncertain">
                  The last attempt may have assembled the kit even though the response was lost.
                  Verify the assembly ledger before retrying.
                </InlineNotice>
                <ToggleField
                  id={`${formId}-reconcile`}
                  label="I verified this assembly is not already in the ledger"
                  checked={reconcile}
                  onCheckedChange={(checked) => {
                    // Acknowledging only unlocks this form session; the lock is
                    // cleared by the replacement submission's server response.
                    setReconcile(checked);
                  }}
                />
                {fieldErrors.reconcile ? (
                  <p className="text-[11px] leading-5 text-status-critical">
                    {fieldErrors.reconcile}
                  </p>
                ) : null}
                <p className="text-[11px] leading-5 text-muted">
                  Already verified the original assembly posted? Dismiss the warning without
                  assembling again.
                </p>
                <Button variant="secondary" size="sm" fullWidth onClick={dismissUncertain}>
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
