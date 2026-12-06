"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextArea, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { formatMasterError } from "@/lib/format-master-error";
import { formatDateOnly } from "@/lib/masters";
import { transferDistributorStock } from "@/modules/inventory/transfers";
import type {
  DistributorTransferResult,
  FinishedGoodsInventoryItem,
} from "@/modules/inventory/types";
import type { StorageLocationRow } from "@/types/database";

export interface DistributorTransferSaved {
  result: DistributorTransferResult;
  productLabel: string;
  batchNumber: string;
  destinationName: string;
  quantity: number;
}

export interface TransferDistributorDrawerProps {
  open: boolean;
  /** Main Office batch rows (available > 0) used for product/batch selection. */
  batches: FinishedGoodsInventoryItem[];
  locations: StorageLocationRow[];
  onClose: () => void;
  onSaved: (saved: DistributorTransferSaved) => void;
}

export function TransferDistributorDrawer({
  open,
  batches,
  locations,
  onClose,
  onSaved,
}: TransferDistributorDrawerProps) {
  const formId = useId();
  const router = useRouter();
  const formatId = formId;

  const mainOffice = locations.find((location) => location.location_type === "main_office");
  const distributors = useMemo(
    () => locations.filter((location) => location.location_type === "distributor"),
    [locations],
  );

  const availableBatches = useMemo(
    () => batches.filter((row) => row.available > 0),
    [batches],
  );
  const products = useMemo(() => {
    const map = new Map<string, { id: string; sku: string; name: string }>();

    for (const row of availableBatches) {
      if (!map.has(row.product_id)) {
        map.set(row.product_id, {
          id: row.product_id,
          sku: row.sku_code,
          name: row.name,
        });
      }
    }

    return Array.from(map.values());
  }, [availableBatches]);

  const [destinationId, setDestinationId] = useState(distributors[0]?.id ?? "");
  const [productId, setProductId] = useState("");
  const [batchId, setBatchId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [reconcile, setReconcile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const productBatches = availableBatches.filter((row) => row.product_id === productId);
  const selectedBatch = productBatches.find((row) => row.batch_id === batchId) ?? null;
  const selectedProduct = products.find((product) => product.id === productId) ?? null;

  function resetSelection(nextProductId: string): void {
    setProductId(nextProductId);
    setBatchId("");
    setUncertain(false);
    setReconcile(false);
  }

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
        setError(formatMasterError(result.error, "Could not transfer this batch."));
        return;
      }

      router.refresh();
      onSaved({
        result: result.data,
        productLabel: `${selectedProduct.sku} · ${selectedProduct.name}`,
        batchNumber: selectedBatch.batch_number,
        destinationName:
          distributors.find((location) => location.id === destinationId)?.name ??
          "Distributor Consignment",
        quantity: Number(quantity),
      });
    } catch (cause) {
      const detail = formatMasterError(cause, "");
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
            form={formatId}
            disabled={pending || (uncertain && !reconcile)}
          >
            {pending ? "Transferring…" : "Transfer batch"}
          </Button>
        </>
      }
    >
      <form id={formatId} onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error ? (
          <InlineNotice tone="critical" title="Could not transfer stock">
            {error}
          </InlineNotice>
        ) : null}

        <fieldset disabled={pending} className="m-0 min-w-0 space-y-4 border-0 p-0">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="From" htmlFor={`${formatId}-from`} error={fieldErrors.from}>
              <TextInput
                id={`${formatId}-from`}
                value={mainOffice?.name ?? "Main Office"}
                readOnly
                disabled
              />
            </FormField>

            <FormField
              label="To distributor"
              htmlFor={`${formatId}-to`}
              required
              error={fieldErrors.to_location_id}
            >
              <SelectInput
                id={`${formatId}-to`}
                value={destinationId}
                onChange={(event) => {
                  setDestinationId(event.target.value);
                  setUncertain(false);
                  setReconcile(false);
                }}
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
            htmlFor={`${formatId}-product`}
            required
            error={fieldErrors.product_id}
          >
            <SelectInput
              id={`${formatId}-product`}
              value={productId}
              onChange={(event) => resetSelection(event.target.value)}
            >
              <option value="">Select product</option>
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.sku} · {product.name}
                </option>
              ))}
            </SelectInput>
          </FormField>

          <FormField
            label="Main Office batch"
            htmlFor={`${formatId}-batch`}
            required
            error={fieldErrors.batch_id}
            hint={
              selectedBatch
                ? `Available ${selectedBatch.available} · expires ${formatDateOnly(selectedBatch.expiry_date)}`
                : "Choose a product first."
            }
          >
            <SelectInput
              id={`${formatId}-batch`}
              value={batchId}
              onChange={(event) => {
                setBatchId(event.target.value);
                setUncertain(false);
                setReconcile(false);
              }}
              disabled={!productId}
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
            htmlFor={`${formatId}-quantity`}
            required
            error={fieldErrors.quantity}
          >
            <TextInput
              id={`${formatId}-quantity`}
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

          <FormField label="Notes" htmlFor={`${formatId}-notes`} error={fieldErrors.notes}>
            <TextArea
              id={`${formatId}-notes`}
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
                id={`${formatId}-reconcile`}
                label="I verified this transfer is not already in the stock ledger"
                checked={reconcile}
                onCheckedChange={setReconcile}
              />
              {fieldErrors.reconcile ? (
                <p className="text-[11px] leading-5 text-status-critical">
                  {fieldErrors.reconcile}
                </p>
              ) : null}
            </div>
          ) : null}
        </fieldset>
      </form>
    </SlideOverDrawer>
  );
}
