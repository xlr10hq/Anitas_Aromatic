"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextArea, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { formatMasterError } from "@/lib/format-master-error";
import { formatDateOnly } from "@/lib/masters";
import {
  hasUncertainSubmission,
  setUncertainSubmission,
  uncertainStorageKey,
} from "@/components/inventory/uncertain-submit";
import { listFinishedGoodsInventory } from "@/modules/inventory/balances";
import { transferDistributorStock } from "@/modules/inventory/transfers";
import type {
  ActionResult,
  DistributorTransferResult,
  FinishedGoodsInventoryItem,
} from "@/modules/inventory/types";
import type { ProductListItem } from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

const PAGE_LIMIT = 500;

export interface DistributorTransferSaved {
  result: DistributorTransferResult;
  productLabel: string;
  batchNumber: string;
  destinationName: string;
  quantity: number;
}

export interface TransferDistributorDrawerProps {
  open: boolean;
  locations: StorageLocationRow[];
  products: ProductListItem[];
  onClose: () => void;
  onSaved: (saved: DistributorTransferSaved) => void;
}

export function TransferDistributorDrawer({
  open,
  locations,
  products,
  onClose,
  onSaved,
}: TransferDistributorDrawerProps) {
  const formId = useId();
  const router = useRouter();

  const mainOffice = locations.find((location) => location.location_type === "main_office");
  const distributors = useMemo(
    () => locations.filter((location) => location.location_type === "distributor"),
    [locations],
  );

  const [batches, setBatches] = useState<FinishedGoodsInventoryItem[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchesError, setBatchesError] = useState<string | null>(null);
  const [batchesCapped, setBatchesCapped] = useState(false);

  const [destinationId, setDestinationId] = useState("");
  const [productId, setProductId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [reconcile, setReconcile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) {
      return;
    }

    setDestinationId(distributors[0]?.id ?? "");
    setProductId("");
    setBatchId("");
    setQuantity("");
    setNotes("");
    setError(null);
    setFieldErrors({});
    setUncertain(false);
    setReconcile(false);
  }, [open, distributors]);

  const selectedProduct = products.find((product) => product.id === productId) ?? null;

  useEffect(() => {
    if (!open || !productId || !selectedProduct) {
      setBatches([]);
      setBatchesLoading(false);
      setBatchesError(null);
      setBatchesCapped(false);
      return;
    }

    let cancelled = false;
    setBatches([]);
    setBatchesLoading(true);
    setBatchesError(null);

    // The contract has no product_id filter; scoping by SKU search keeps other
    // products from crowding this product's batches out of the row limit.
    listFinishedGoodsInventory({
      location_type: "main_office",
      only_in_stock: true,
      search: selectedProduct.sku_code,
      limit: PAGE_LIMIT,
    })
      .then((result: ActionResult<FinishedGoodsInventoryItem[]>) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setBatches([]);
          setBatchesCapped(false);
          setBatchesError(
            formatMasterError(result.error, "Could not load batches for this product."),
          );
          return;
        }

        setBatches(result.data);
        setBatchesCapped(result.data.length >= PAGE_LIMIT);
      })
      .catch((cause) => {
        if (!cancelled) {
          setBatches([]);
          setBatchesCapped(false);
          setBatchesError(
            formatMasterError(cause, "Could not load batches for this product."),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setBatchesLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, productId, selectedProduct]);

  const availableBatches = useMemo(
    () =>
      batches.filter(
        (row) =>
          row.product_id === productId &&
          row.available > 0 &&
          row.expiry_status !== "expired",
      ),
    [batches, productId],
  );

  const productOptions = products.filter(
    (product) =>
      product.is_active &&
      !(product.product_type === "combo_kit" && product.kit_packing_mode === "pack_on_order"),
  );

  const productBatches = availableBatches;
  const selectedBatch = productBatches.find((row) => row.batch_id === batchId) ?? null;

  const lockKey =
    mainOffice && destinationId && productId && batchId
      ? uncertainStorageKey([
          "transfer",
          mainOffice.id,
          destinationId,
          productId,
          batchId,
        ])
      : null;

  // Restore the gate whenever this exact transfer target is selected.
  useEffect(() => {
    setUncertain(hasUncertainSubmission(lockKey));
    setReconcile(false);
  }, [lockKey]);

  function validate(): boolean {
    const errors: Record<string, string> = {};
    const quantityValue = Number(quantity);

    if (!mainOffice) {
      errors.from = "The Main Office location is missing.";
    }

    if (!destinationId) {
      errors.to_location_id = "Choose a distributor consignment.";
    }

    if (mainOffice && destinationId === mainOffice.id) {
      errors.to_location_id = "Source and destination must differ.";
    }

    if (!productId) {
      errors.product_id = "Choose a finished product.";
    }

    if (!batchId) {
      errors.batch_id = "Choose the Main Office batch to transfer.";
    }

    if (!Number.isInteger(quantityValue) || quantityValue <= 0) {
      errors.quantity = "Quantity must be a whole number greater than zero.";
    } else if (selectedBatch && quantityValue > selectedBatch.available) {
      errors.quantity = `Only ${selectedBatch.available} units are available in this batch.`;
    }

    if (notes.trim().length > 2000) {
      errors.notes = "Notes must be 2,000 characters or fewer.";
    }

    if (uncertain && !reconcile) {
      errors.reconcile = "Verify the transfer in the ledger before retrying.";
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

    if (pending || !selectedBatch || !selectedProduct || !mainOffice) {
      return;
    }

    setError(null);

    if (!validate()) {
      return;
    }

    const wasUncertain = uncertain;
    setUncertainSubmission(lockKey, true);
    setPending(true);

    try {
      const result = await transferDistributorStock({
        product_id: productId,
        batch_id: batchId,
        from_location_id: mainOffice.id,
        to_location_id: destinationId,
        quantity: Number(quantity),
        notes: notes.trim() || null,
      });

      if (result.error || !result.data) {
        // A failed replacement must keep the earlier unresolved lock; only a
        // definitive rejection of a first attempt clears its in-flight marker.
        if (!wasUncertain) {
          setUncertainSubmission(lockKey, false);
        }
        setError(formatMasterError(result.error, "Could not transfer this batch."));
        return;
      }

      setUncertainSubmission(lockKey, false);
      router.refresh();
      onSaved({
        result: result.data,
        productLabel: `${selectedProduct.sku_code} · ${selectedProduct.name}`,
        batchNumber: selectedBatch.batch_number,
        destinationName:
          distributors.find((location) => location.id === destinationId)?.name ??
          "Distributor Consignment",
        quantity: Number(quantity),
      });
    } catch (cause) {
      const detail = formatMasterError(cause, "");
      setUncertainSubmission(lockKey, true);
      setUncertain(true);
      setReconcile(false);
      setError(
        `The transfer status is uncertain — the server may already have moved the stock. Check the stock ledger before retrying.${
          detail ? ` ${detail}` : ""
        }`,
      );
    } finally {
      setPending(false);
    }
  }

  function dismissUncertain(): void {
    // The operator verified the original request actually committed; drop the
    // local gate and close the form so the same movement cannot be submitted
    // again from the values still on screen.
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
      eyebrow="Inventory · Distributor transfer"
      title="Transfer to distributor"
      description="Move a finished-goods batch from the Main Office to a distributor consignment location."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={pending || batchesLoading || (uncertain && !reconcile)}
          >
            {pending ? "Transferring…" : "Transfer batch"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error ? (
          <InlineNotice tone="critical" title="Could not transfer stock">
            {error}
          </InlineNotice>
        ) : null}

        {batchesError ? (
          <InlineNotice tone="critical" title="Could not load batches for this product">
            {batchesError}
          </InlineNotice>
        ) : null}

        {batchesCapped ? (
          <InlineNotice tone="warning" title={`Showing the first ${PAGE_LIMIT} batches for this product`}>
            Narrow the product selection further; not every Main Office batch may be listed.
          </InlineNotice>
        ) : null}

        <fieldset
          disabled={pending || batchesLoading}
          className="m-0 min-w-0 space-y-4 border-0 p-0"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="From" htmlFor={`${formId}-from`} error={fieldErrors.from}>
              <TextInput
                id={`${formId}-from`}
                value={mainOffice?.name ?? "Main Office"}
                readOnly
                disabled
              />
            </FormField>

            <FormField
              label="To distributor"
              htmlFor={`${formId}-to`}
              required
              error={fieldErrors.to_location_id}
            >
              <SelectInput
                id={`${formId}-to`}
                value={destinationId}
                onChange={(event) => setDestinationId(event.target.value)}
              >
                <option value="">Select distributor consignment</option>
                {distributors.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          </div>

          {distributors.length === 0 ? (
            <InlineNotice tone="warning" title="No distributor consignments">
              Create a distributor buyer first — its consignment location is created automatically.
            </InlineNotice>
          ) : null}

          <FormField
            label="Product"
            htmlFor={`${formId}-product`}
            required
            error={fieldErrors.product_id}
          >
            <SelectInput
              id={`${formId}-product`}
              value={productId}
              onChange={(event) => {
                setProductId(event.target.value);
                setBatchId("");
              }}
            >
              <option value="">Select product</option>
              {productOptions.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.sku_code} · {product.name}
                </option>
              ))}
            </SelectInput>
          </FormField>

          <FormField
            label="Main Office batch"
            htmlFor={`${formId}-batch`}
            required
            error={fieldErrors.batch_id}
            hint={
              batchesLoading && productId
                ? "Loading batches for this product…"
                : selectedBatch
                  ? `Available ${selectedBatch.available} · expires ${formatDateOnly(selectedBatch.expiry_date)}`
                  : productId
                    ? "No non-expired in-stock batch at the Main Office for this product."
                    : "Choose a product first."
            }
          >
            <SelectInput
              id={`${formId}-batch`}
              value={batchId}
              onChange={(event) => setBatchId(event.target.value)}
              disabled={!productId || batchesLoading}
            >
              <option value="">Select batch</option>
              {productBatches.map((batch) => (
                <option key={batch.batch_id} value={batch.batch_id}>
                  {batch.batch_number} · {batch.available} available · expires{" "}
                  {formatDateOnly(batch.expiry_date)}
                </option>
              ))}
            </SelectInput>
          </FormField>

          <FormField
            label="Transfer quantity"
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
              placeholder={selectedBatch ? `Max ${selectedBatch.available}` : "0"}
            />
          </FormField>

          <FormField label="Notes" htmlFor={`${formId}-notes`} error={fieldErrors.notes}>
            <TextArea
              id={`${formId}-notes`}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Optional transfer context for the ledger."
              maxLength={2000}
              rows={2}
            />
          </FormField>

          {uncertain ? (
            <div className="space-y-2 rounded-control border border-status-critical-line bg-status-critical-soft/40 p-3">
              <InlineNotice tone="critical" title="Transfer status uncertain">
                The last attempt may have moved the stock even though the response was lost.
                Verify the ledger before retrying.
              </InlineNotice>
              <ToggleField
                id={`${formId}-reconcile`}
                label="I verified this transfer is not already in the stock ledger"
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
                Already verified the original transfer posted? Dismiss the warning without
                resubmitting.
              </p>
              <Button variant="secondary" size="sm" fullWidth onClick={dismissUncertain}>
                Confirmed already posted — dismiss lock
              </Button>
            </div>
          ) : null}
        </fieldset>
      </form>
    </SlideOverDrawer>
  );
}
