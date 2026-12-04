"use client";

import { useId, useState, type FormEvent } from "react";
import { CheckCircleIcon, ClipboardCheckIcon } from "@solar-icons/react/linear";

import { MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextArea, TextInput } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import { initializeOpeningStock } from "@/modules/onboarding/bulk-import";
import type {
  PackagingMaterialListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type { ItemType, StorageLocationRow } from "@/types/database";

export interface OpeningStockFormProps {
  locations: StorageLocationRow[];
  products: ProductListItem[];
  packagingMaterials: PackagingMaterialListItem[];
  /** Joined sanitized messages when any picker feed failed to load. */
  loadError: string | null;
}

type RecentEntry = {
  key: string;
  itemLabel: string;
  locationLabel: string;
  quantity: number;
  batchNumber: string | null;
  batchId: string | null;
  at: string;
};

export function OpeningStockForm({
  locations,
  products,
  packagingMaterials,
  loadError,
}: OpeningStockFormProps) {
  const formId = useId();

  const stockableProducts = products.filter(
    (product) =>
      !(product.product_type === "combo_kit" && product.kit_packing_mode === "pack_on_order"),
  );

  const [itemType, setItemType] = useState<ItemType>("product");
  const [locationId, setLocationId] = useState(locations[0]?.id ?? "");
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [batchNumber, setBatchNumber] = useState("");
  const [manufactureDate, setManufactureDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [batchMrp, setBatchMrp] = useState("");
  const [notes, setNotes] = useState("");

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [recent, setRecent] = useState<RecentEntry[]>([]);
  const [confirmed, setConfirmed] = useState<RecentEntry | null>(null);

  const isProduct = itemType === "product";
  const itemOptions = isProduct ? stockableProducts : packagingMaterials;
  const selectedLocation = locations.find((location) => location.id === locationId);

  function switchItemType(next: ItemType): void {
    setItemType(next);
    setItemId("");
    setFieldErrors({});
    setError(null);
  }

  function validate(): boolean {
    const nextErrors: Record<string, string> = {};
    const quantityValue = Number(quantity);

    if (!locationId) {
      nextErrors.location = "Choose a storage location.";
    }

    if (!itemId) {
      nextErrors.item = isProduct ? "Choose a product." : "Choose a packaging material.";
    }

    if (!Number.isInteger(quantityValue) || quantityValue <= 0) {
      nextErrors.quantity = "Quantity must be a whole number greater than zero.";
    }

    if (isProduct) {
      if (!batchNumber.trim()) {
        nextErrors.batch_number = "Batch number is required for products.";
      }

      if (!expiryDate) {
        nextErrors.expiry_date = "Expiry date is required for products.";
      }

      if (manufactureDate && expiryDate && expiryDate <= manufactureDate) {
        nextErrors.expiry_date = "Expiry date must be after the manufacture date.";
      }

      if (!batchMrp || Number(batchMrp) <= 0 || !Number.isFinite(Number(batchMrp))) {
        nextErrors.batch_mrp = "Batch MRP must be greater than zero.";
      }
    }

    if (notes.length > 2000) {
      nextErrors.notes = "Notes must be 2,000 characters or fewer.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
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
    setConfirmed(null);

    if (!validate()) {
      return;
    }

    const quantityValue = Number(quantity);
    const item = itemOptions.find((option) => option.id === itemId);
    const itemLabel = item
      ? "sku_code" in item
        ? `${item.sku_code} · ${item.name}`
        : `${item.packaging_code} · ${item.name}`
      : "Item";

    setPending(true);

    try {
      const result = await initializeOpeningStock({
        p_location_id: locationId,
        p_item_type: itemType,
        p_item_id: itemId,
        p_quantity: quantityValue,
        p_batch_number: isProduct ? batchNumber.trim() : null,
        p_manufacture_date: isProduct && manufactureDate ? manufactureDate : null,
        p_expiry_date: isProduct && expiryDate ? expiryDate : null,
        p_batch_mrp: isProduct ? Number(batchMrp) : null,
        p_notes: notes.trim() || null,
      });

      if (result.error || !result.data) {
        setError(
          formatMasterError(
            result.error,
            "Could not initialize opening stock. Please try again.",
          ),
        );
        return;
      }

      const entry: RecentEntry = {
        key: `${result.data.stock_movement_id}-${Date.now()}`,
        itemLabel,
        locationLabel: selectedLocation?.name ?? "Storage location",
        quantity: quantityValue,
        batchNumber: isProduct ? batchNumber.trim() : null,
        batchId: result.data.batch_id,
        at: new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }),
      };

      setRecent((current) => [entry, ...current].slice(0, 6));
      setConfirmed(entry);
      setQuantity("");
      setBatchNumber("");
      setManufactureDate("");
      setExpiryDate("");
      setBatchMrp("");
      setNotes("");
    } catch (cause) {
      setError(formatMasterError(cause, "Could not initialize opening stock. Please try again."));
    } finally {
      setPending(false);
    }
  }

  const emptyPickList = itemOptions.length === 0;

  return (
    <section
      aria-label="Opening stock initialization"
      className="overflow-hidden rounded-card border border-hairline bg-surface"
    >
      <header className="border-b border-hairline px-5 py-4">
        <h2 className="text-[15px] font-semibold text-ink">Opening stock initialization</h2>
        <p className="mt-1 max-w-2xl text-xs leading-5 text-muted">
          Post an opening balance through the ledger RPC. Product batches capture batch number,
          expiry and MRP; packaging stock has no batch.
        </p>
      </header>

      <div className="grid gap-6 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)]">
        <form id={formId} onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error ? (
            <InlineNotice tone="critical" title="Could not initialize opening stock">
              {error}
            </InlineNotice>
          ) : null}

          {loadError ? (
            <InlineNotice tone="warning" title="Some pickers are unavailable">
              {loadError}
            </InlineNotice>
          ) : null}

          <fieldset disabled={pending} className="m-0 min-w-0 space-y-4 border-0 p-0">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Storage location"
                htmlFor={`${formId}-location`}
                required
                error={fieldErrors.location}
              >
                <SelectInput
                  id={`${formId}-location`}
                  value={locationId}
                  onChange={(event) => setLocationId(event.target.value)}
                >
                  <option value="">Select location</option>
                  {locations.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                      {location.is_active ? "" : " (inactive)"}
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
                        onClick={() => switchItemType(type)}
                        className={cx(
                          "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                          isActive
                            ? "bg-elevated text-ink shadow-sm"
                            : "text-muted hover:text-ink",
                        )}
                      >
                        {type === "product" ? "Product" : "Packaging"}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <FormField
              label={isProduct ? "Product" : "Packaging material"}
              htmlFor={`${formId}-item`}
              required
              error={fieldErrors.item}
              hint={
                isProduct
                  ? "Pack-on-order combo kits are excluded by rule."
                  : "Packaging stock is tracked without a batch."
              }
            >
              <SelectInput
                id={`${formId}-item`}
                value={itemId}
                onChange={(event) => setItemId(event.target.value)}
              >
                <option value="">
                  {isProduct ? "Select product" : "Select packaging material"}
                </option>
                {isProduct
                  ? stockableProducts.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.sku_code} · {product.name}
                        {product.is_active ? "" : " (inactive)"}
                      </option>
                    ))
                  : packagingMaterials.map((material) => (
                      <option key={material.id} value={material.id}>
                        {material.packaging_code} · {material.name} ({material.unit_of_measure})
                      </option>
                    ))}
              </SelectInput>
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Initial quantity"
                htmlFor={`${formId}-quantity`}
                required
                error={fieldErrors.quantity}
                hint="Whole units added to this location."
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

              {isProduct ? (
                <FormField
                  label="Batch MRP (₹)"
                  htmlFor={`${formId}-mrp`}
                  required
                  error={fieldErrors.batch_mrp}
                  hint="Must match an existing batch when one is reused."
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
                    placeholder="0.00"
                  />
                </FormField>
              ) : null}
            </div>

            {isProduct ? (
              <div className="grid gap-4 sm:grid-cols-3">
                <FormField
                  label="Batch number"
                  htmlFor={`${formId}-batch`}
                  required
                  error={fieldErrors.batch_number}
                >
                  <TextInput
                    id={`${formId}-batch`}
                    value={batchNumber}
                    onChange={(event) => setBatchNumber(event.target.value)}
                    placeholder="e.g. B-2026-001"
                    maxLength={120}
                    className="tnum"
                  />
                </FormField>

                <FormField label="Manufacture date" htmlFor={`${formId}-mfg`}>
                  <TextInput
                    id={`${formId}-mfg`}
                    type="date"
                    className="tnum"
                    value={manufactureDate}
                    onChange={(event) => setManufactureDate(event.target.value)}
                  />
                </FormField>

                <FormField
                  label="Expiry date"
                  htmlFor={`${formId}-expiry`}
                  required
                  error={fieldErrors.expiry_date}
                >
                  <TextInput
                    id={`${formId}-expiry`}
                    type="date"
                    className="tnum"
                    value={expiryDate}
                    onChange={(event) => setExpiryDate(event.target.value)}
                  />
                </FormField>
              </div>
            ) : null}

            <FormField label="Notes" htmlFor={`${formId}-notes`} error={fieldErrors.notes}>
              <TextArea
                id={`${formId}-notes`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Optional context for the opening balance audit trail."
                maxLength={2000}
                rows={2}
              />
            </FormField>

            <div className="flex items-center gap-2">
              <Button
                type="submit"
                leadingIcon={ClipboardCheckIcon}
                disabled={pending || emptyPickList}
              >
                {pending ? "Initializing…" : "Initialize opening stock"}
              </Button>
              {emptyPickList ? (
                <span className="text-[11px] text-muted">
                  Add {isProduct ? "products" : "packaging materials"} first.
                </span>
              ) : null}
            </div>
          </fieldset>
        </form>

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13px] font-semibold text-ink">Recently initialized</h3>
            <MasterBadge>This session</MasterBadge>
          </div>

          {confirmed ? (
            <InlineNotice tone="healthy" title="Opening stock posted">
              <span className="block">
                {confirmed.quantity} × {confirmed.itemLabel} at {confirmed.locationLabel}.
              </span>
              {confirmed.batchNumber ? (
                <span className="tnum mt-1 block text-[11px] text-muted">
                  Batch {confirmed.batchNumber}
                  {confirmed.batchId ? ` · ${confirmed.batchId.slice(0, 8)}…` : ""}
                </span>
              ) : null}
            </InlineNotice>
          ) : null}

          {recent.length === 0 ? (
            <div className="rounded-control border border-dashed border-hairline px-4 py-6 text-center">
              <CheckCircleIcon aria-hidden="true" size={22} className="mx-auto text-muted" />
              <p className="mt-2 text-[12px] font-medium text-ink">No batches initialized yet</p>
              <p className="mt-1 text-[11px] leading-5 text-muted">
                Successful submissions appear here with their location, quantity and batch.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-hairline rounded-control border border-hairline">
              {recent.map((entry) => (
                <li key={entry.key} className="space-y-1 px-3 py-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="min-w-0 truncate text-[12px] font-medium text-ink">
                      {entry.itemLabel}
                    </p>
                    <span className="tnum shrink-0 text-[11px] text-muted">{entry.at}</span>
                  </div>
                  <p className="tnum text-[11px] text-muted">
                    {entry.quantity} units · {entry.locationLabel}
                    {entry.batchNumber ? ` · ${entry.batchNumber}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <p className="text-[10px] leading-5 text-muted">
            Session history only. A server-side batch/ledger list is pending (see Open Backend
            Requests in docs/FRONTEND_MAP.md).
          </p>
        </div>
      </div>
    </section>
  );
}
