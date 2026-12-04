"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextArea, TextInput } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { formatMasterError } from "@/lib/format-master-error";
import { transferPackagingToFactory } from "@/modules/procurement/transfers";
import type { PackagingTransferResult } from "@/modules/procurement/types";
import type { PackagingMaterialListItem } from "@/modules/masters/types";
import type { StorageLocationRow } from "@/types/database";

export interface PackagingTransferSaved {
  result: PackagingTransferResult;
  materialLabel: string;
  factoryName: string;
  quantity: number;
}

export interface PackagingTransferDrawerProps {
  open: boolean;
  locations: StorageLocationRow[];
  packagingMaterials: PackagingMaterialListItem[];
  onClose: () => void;
  onSaved: (saved: PackagingTransferSaved) => void;
}

/**
 * Main Office → manufacturer factory packaging transfer. The database owns both
 * ledger legs and validates stock; this form only collects the intent.
 */
export function PackagingTransferDrawer({
  open,
  locations,
  packagingMaterials,
  onClose,
  onSaved,
}: PackagingTransferDrawerProps) {
  const formId = useId();
  const router = useRouter();

  const mainOffices = useMemo(
    () => locations.filter((location) => location.location_type === "main_office"),
    [locations],
  );
  const factories = useMemo(
    () => locations.filter((location) => location.location_type === "manufacturer"),
    [locations],
  );

  const [fromLocationId, setFromLocationId] = useState(
    mainOffices[0]?.id ?? "",
  );
  const [toLocationId, setToLocationId] = useState(factories[0]?.id ?? "");
  const [materialId, setMaterialId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const selectedMaterial = packagingMaterials.find((material) => material.id === materialId);
  const selectedFactory = factories.find((factory) => factory.id === toLocationId);

  function validate(): boolean {
    const errors: Record<string, string> = {};
    const quantityValue = Number(quantity);

    if (!fromLocationId) {
      errors.from_location_id = "Choose the source location.";
    }

    if (!toLocationId) {
      errors.to_location_id = "Choose the destination factory.";
    }

    if (fromLocationId && toLocationId && fromLocationId === toLocationId) {
      errors.to_location_id = "Source and destination must differ.";
    }

    if (!materialId) {
      errors.packaging_material_id = "Choose a packaging material.";
    }

    if (!Number.isInteger(quantityValue) || quantityValue <= 0) {
      errors.quantity = "Quantity must be a whole number greater than zero.";
    }

    if (notes.trim().length > 2000) {
      errors.notes = "Notes must be 2,000 characters or fewer.";
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError("Check the highlighted fields and try again.");
      return false;
    }

    setFieldErrors({});
    return true;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (pending) {
      return;
    }

    setError(null);

    if (!validate() || !selectedMaterial) {
      return;
    }

    const quantityValue = Number(quantity);
    setPending(true);

    try {
      const result = await transferPackagingToFactory({
        packaging_material_id: materialId,
        from_location_id: fromLocationId,
        to_location_id: toLocationId,
        quantity: quantityValue,
        notes: notes.trim() || null,
      });

      if (result.error || !result.data) {
        setError(
          formatMasterError(result.error, "Could not transfer the packaging stock. Please try again."),
        );
        return;
      }

      router.refresh();
      onSaved({
        result: result.data,
        materialLabel: `${selectedMaterial.packaging_code} · ${selectedMaterial.name}`,
        factoryName: selectedFactory?.name ?? "Factory Warehouse",
        quantity: quantityValue,
      });
      setMaterialId("");
      setQuantity("");
      setNotes("");
    } catch (cause) {
      setError(
        formatMasterError(cause, "Could not transfer the packaging stock. Please try again."),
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
      size="md"
      eyebrow="Inventory · Packaging transfers"
      title="Send packaging to factory"
      description="Move packaging stock from the Main Office to a manufacturer's factory warehouse."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Transferring…" : "Send packaging"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error ? (
          <InlineNotice tone="critical" title="Could not transfer packaging">
            {error}
          </InlineNotice>
        ) : null}

        {factories.length === 0 ? (
          <InlineNotice tone="warning" title="No factory warehouses">
            Add a manufacturer supplier first — its factory warehouse is created automatically.
          </InlineNotice>
        ) : null}

        <fieldset disabled={pending} className="m-0 min-w-0 space-y-4 border-0 p-0">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label="From"
              htmlFor={`${formId}-from`}
              required
              error={fieldErrors.from_location_id}
              hint="Only the Main Office can send packaging."
            >
              <SelectInput
                id={`${formId}-from`}
                value={fromLocationId}
                onChange={(event) => setFromLocationId(event.target.value)}
              >
                <option value="">Select source</option>
                {mainOffices.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>

            <FormField
              label="To factory"
              htmlFor={`${formId}-to`}
              required
              error={fieldErrors.to_location_id}
            >
              <SelectInput
                id={`${formId}-to`}
                value={toLocationId}
                onChange={(event) => setToLocationId(event.target.value)}
              >
                <option value="">Select factory</option>
                {factories.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </SelectInput>
            </FormField>
          </div>

          <FormField
            label="Packaging material"
            htmlFor={`${formId}-material`}
            required
            error={fieldErrors.packaging_material_id}
            hint={
              selectedMaterial
                ? `Total on hand across all locations: ${selectedMaterial.on_hand} ${selectedMaterial.unit_of_measure}. The server validates Main Office availability.`
                : "One material per transfer."
            }
          >
            <SelectInput
              id={`${formId}-material`}
              value={materialId}
              onChange={(event) => setMaterialId(event.target.value)}
            >
              <option value="">Select material</option>
              {packagingMaterials.map((material) => (
                <option key={material.id} value={material.id}>
                  {material.packaging_code} · {material.name} ({material.unit_of_measure})
                </option>
              ))}
            </SelectInput>
          </FormField>

          <FormField
            label="Quantity"
            htmlFor={`${formId}-quantity`}
            required
            error={fieldErrors.quantity}
            hint="Whole units moved out of the Main Office."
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

          <FormField label="Notes" htmlFor={`${formId}-notes`} error={fieldErrors.notes}>
            <TextArea
              id={`${formId}-notes`}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Optional context for the transfer ledger."
              maxLength={2000}
              rows={2}
            />
          </FormField>
        </fieldset>
      </form>
    </SlideOverDrawer>
  );
}
