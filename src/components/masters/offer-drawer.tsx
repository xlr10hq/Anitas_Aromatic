"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import {
  BUYER_TYPE_OPTIONS,
  formatInr,
  OFFER_TYPE_OPTIONS,
} from "@/lib/masters";
import { createOffer, updateOffer } from "@/modules/masters/offers";
import { createOfferSchema, type OfferUpdateInput } from "@/modules/masters/schemas";
import type { OfferListItem, ProductListItem } from "@/modules/masters/types";
import type { BuyerType, OfferType } from "@/types/database";

export interface OfferDrawerProps {
  open: boolean;
  /** `null` opens the create form; an existing row seeds the edit form. */
  offer: OfferListItem | null;
  products: ProductListItem[];
  productsError: string | null;
  onClose: () => void;
  onSaved: (offer: OfferListItem, mode: "create" | "edit") => void;
}

type OfferDraft = {
  title: string;
  offer_type: OfferType;
  applicable_product_id: string;
  applicable_buyer_type: string;
  buy_quantity: string;
  get_free_quantity: string;
  extra_discount_pct: string;
  valid_from: string;
  valid_to: string;
  is_active: boolean;
};

const EMPTY_DRAFT: OfferDraft = {
  title: "",
  offer_type: "buy_x_get_y",
  applicable_product_id: "",
  applicable_buyer_type: "",
  buy_quantity: "3",
  get_free_quantity: "1",
  extra_discount_pct: "",
  valid_from: "",
  valid_to: "",
  is_active: true,
};

function draftFromOffer(offer: OfferListItem): OfferDraft {
  return {
    title: offer.title,
    offer_type: offer.offer_type,
    applicable_product_id: offer.applicable_product_id ?? "",
    applicable_buyer_type: offer.applicable_buyer_type ?? "",
    buy_quantity: offer.buy_quantity == null ? "" : String(offer.buy_quantity),
    get_free_quantity: String(offer.get_free_quantity),
    extra_discount_pct:
      offer.offer_type === "extra_discount" ? String(offer.extra_discount_pct) : "",
    valid_from: offer.valid_from ?? "",
    valid_to: offer.valid_to ?? "",
    is_active: offer.is_active,
  };
}

function normalizeText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function toNumberOrNull(value: string): number | null {
  if (value.trim() === "") {
    return null;
  }

  return Number(value);
}

function toInput(draft: OfferDraft) {
  const isBuyXGetY = draft.offer_type === "buy_x_get_y";

  return {
    title: draft.title.trim(),
    offer_type: draft.offer_type,
    applicable_product_id: draft.applicable_product_id || null,
    applicable_buyer_type: (draft.applicable_buyer_type as BuyerType) || null,
    buy_quantity: isBuyXGetY ? toNumberOrNull(draft.buy_quantity) : null,
    get_free_quantity: isBuyXGetY ? (toNumberOrNull(draft.get_free_quantity) ?? 0) : 0,
    extra_discount_pct: isBuyXGetY ? 0 : (toNumberOrNull(draft.extra_discount_pct) ?? 0),
    valid_from: normalizeText(draft.valid_from),
    valid_to: normalizeText(draft.valid_to),
    is_active: draft.is_active,
  };
}

function changedOfferInput(opened: OfferListItem, draft: OfferDraft): OfferUpdateInput {
  const next = toInput(draft);
  const original: Record<string, unknown> = {
    title: opened.title,
    offer_type: opened.offer_type,
    applicable_product_id: opened.applicable_product_id,
    applicable_buyer_type: opened.applicable_buyer_type,
    buy_quantity: opened.buy_quantity,
    get_free_quantity: opened.get_free_quantity,
    extra_discount_pct: opened.extra_discount_pct,
    valid_from: opened.valid_from,
    valid_to: opened.valid_to,
    is_active: opened.is_active,
  };
  const payload: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(next)) {
    if (original[key] !== value) {
      payload[key] = value;
    }
  }

  return payload as OfferUpdateInput;
}

function sameDraft(a: OfferDraft, b: OfferDraft): boolean {
  const keys = Object.keys(a) as Array<keyof OfferDraft>;
  return keys.every((key) => a[key] === b[key]);
}

export interface OfferPreview {
  billedUnits: number;
  freeUnits: number;
  totalUnits: number;
  effectiveDiscountPct: number;
  grossValue: number;
  netPayable: number;
}

/** Pure calculator so the drawer body stays declarative and testable. */
export function calculateOfferPreview(
  input: Pick<
    ReturnType<typeof toInput>,
    "offer_type" | "buy_quantity" | "get_free_quantity" | "extra_discount_pct"
  >,
  sampleQuantity: number,
  unitMrp: number,
): OfferPreview {
  const quantity =
    Number.isFinite(sampleQuantity) && sampleQuantity > 0 ? Math.floor(sampleQuantity) : 0;
  const mrp = Number.isFinite(unitMrp) && unitMrp > 0 ? unitMrp : 0;
  const grossValue = quantity * mrp;

  if (input.offer_type === "buy_x_get_y") {
    const buy = input.buy_quantity && input.buy_quantity > 0 ? Math.floor(input.buy_quantity) : 0;
    const freePerSet =
      input.get_free_quantity && input.get_free_quantity > 0
        ? Math.floor(input.get_free_quantity)
        : 0;
    const freeUnits = buy > 0 ? Math.floor(quantity / buy) * freePerSet : 0;
    const totalUnits = quantity + freeUnits;
    const effectiveDiscountPct = totalUnits > 0 ? (freeUnits / totalUnits) * 100 : 0;

    return {
      billedUnits: quantity,
      freeUnits,
      totalUnits,
      effectiveDiscountPct,
      grossValue,
      netPayable: grossValue,
    };
  }

  const discountPct =
    input.extra_discount_pct && input.extra_discount_pct > 0
      ? Math.min(100, input.extra_discount_pct)
      : 0;

  return {
    billedUnits: quantity,
    freeUnits: 0,
    totalUnits: quantity,
    effectiveDiscountPct: discountPct,
    grossValue,
    netPayable: grossValue * (1 - discountPct / 100),
  };
}

function formatPercent(value: number): string {
  if (!Number.isFinite(value)) {
    return "—";
  }

  return `${value.toFixed(2)}%`;
}

/**
 * Create/edit offer drawer with the live preview calculator required by the
 * Sprint 3 brief. The preview never talks to the server — it evaluates the
 * current (possibly unsaved) configuration.
 */
export function OfferDrawer({
  open,
  offer,
  products,
  productsError,
  onClose,
  onSaved,
}: OfferDrawerProps) {
  const formId = useId();
  const isEdit = offer !== null;

  const [draft, setDraft] = useState<OfferDraft>(offer ? draftFromOffer(offer) : EMPTY_DRAFT);
  const [sampleQuantity, setSampleQuantity] = useState("10");
  const [unitMrp, setUnitMrp] = useState("999");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const mountedRef = useRef(true);
  const savedRef = useRef(false);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  function update<K extends keyof OfferDraft>(key: K, value: OfferDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  const isDirty = offer ? !sameDraft(draft, draftFromOffer(offer)) : true;
  const actionIsBuyXGetY = draft.offer_type === "buy_x_get_y";
  const previewInput = toInput(draft);
  const preview = calculateOfferPreview(
    previewInput,
    Number(sampleQuantity),
    Number(unitMrp),
  );

  function validate(): { ok: true; input: ReturnType<typeof toInput> } | { ok: false } {
    const input = toInput(draft);
    const nextErrors: Record<string, string> = {};

    if (!input.title) {
      nextErrors.title = "Title is required.";
    }

    if (actionIsBuyXGetY) {
      const buy = input.buy_quantity;

      if (buy == null || !Number.isInteger(buy) || buy <= 0) {
        nextErrors.buy_quantity = "Buy quantity must be a whole number greater than zero.";
      }

      if (!Number.isInteger(input.get_free_quantity) || input.get_free_quantity <= 0) {
        nextErrors.get_free_quantity = "Free quantity must be a whole number greater than zero.";
      }
    } else if (
      !Number.isFinite(input.extra_discount_pct) ||
      input.extra_discount_pct <= 0 ||
      input.extra_discount_pct > 100
    ) {
      nextErrors.extra_discount_pct = "Extra discount must be greater than zero and at most 100.";
    }

    if (input.valid_from && input.valid_to && input.valid_to < input.valid_from) {
      nextErrors.valid_to = "Valid-to date must be on or after the valid-from date.";
    }

    const parsed = createOfferSchema.safeParse(input);

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const path = issue.path[0];

        if (typeof path === "string" && !nextErrors[path]) {
          nextErrors[path] = issue.message;
        }
      }
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setError("Check the highlighted fields and try again.");
      return { ok: false };
    }

    setFieldErrors({});
    return { ok: true, input };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending || (isEdit && !isDirty)) {
      return;
    }

    setError(null);
    const validated = validate();

    if (!validated.ok) {
      return;
    }

    setPending(true);

    try {
      const result =
        isEdit && offer
          ? await updateOffer(offer.id, changedOfferInput(offer, draft))
          : await createOffer(validated.input);

      if (!mountedRef.current || savedRef.current) {
        return;
      }

      if (result.error || !result.data) {
        setError(formatMasterError(result.error, "Could not save the offer. Please try again."));
        setPending(false);
        return;
      }

      savedRef.current = true;
      onSaved(result.data, isEdit ? "edit" : "create");
    } catch (cause) {
      if (!mountedRef.current || savedRef.current) {
        return;
      }

      setError(formatMasterError(cause, "Could not save the offer. Please try again."));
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
      eyebrow="Masters · Offers"
      title={isEdit ? "Edit offer" : "Add offer"}
      description="Configure a buy-x-get-y promotion or an extra percentage discount, then preview the net effect."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={pending || (isEdit && !isDirty)}
          >
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add Offer"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
        {error ? (
          <InlineNotice tone="critical" title="Could not save the offer">
            {error}
          </InlineNotice>
        ) : null}

        <fieldset disabled={pending} className="m-0 min-w-0 space-y-5 border-0 p-0">
          <DrawerSection
            title="Offer details"
            description="What the promotion is called and where it applies."
          >
            <FormField label="Title" htmlFor={`${formId}-title`} required error={fieldErrors.title}>
              <TextInput
                id={`${formId}-title`}
                value={draft.title}
                onChange={(event) => update("title", event.target.value)}
                placeholder="e.g. Monsoon Buy 3 Get 1"
                maxLength={200}
                autoFocus
              />
            </FormField>

            <fieldset className="space-y-1.5">
              <legend className="flex items-center gap-1 text-xs font-medium text-ink">
                Offer type
                <span aria-hidden="true" className="text-status-critical">
                  *
                </span>
              </legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {OFFER_TYPE_OPTIONS.map((option) => {
                  const selected = draft.offer_type === option.value;

                  return (
                    <label
                      key={option.value}
                      className={cx(
                        "flex cursor-pointer items-start gap-2 rounded-lg border p-3 transition-colors",
                        selected
                          ? "border-ink/40 bg-canvas"
                          : "border-hairline bg-surface hover:bg-canvas",
                      )}
                    >
                      <input
                        type="radio"
                        name={`${formId}-offer-type`}
                        value={option.value}
                        checked={selected}
                        onChange={() => update("offer_type", option.value)}
                        className="mt-0.5 size-4 accent-[var(--ink)]"
                      />
                      <span className="min-w-0 space-y-0.5">
                        <span className="block text-xs font-medium text-ink">{option.label}</span>
                        <span className="block text-[11px] leading-5 text-muted">
                          {option.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Applicable product"
                htmlFor={`${formId}-product`}
                hint="Leave blank to apply to every product."
              >
                <SelectInput
                  id={`${formId}-product`}
                  value={draft.applicable_product_id}
                  onChange={(event) => update("applicable_product_id", event.target.value)}
                >
                  <option value="">All products</option>
                  {products.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.sku_code} · {product.name}
                      {product.is_active ? "" : " (inactive)"}
                    </option>
                  ))}
                </SelectInput>
              </FormField>

              <FormField
                label="Applicable buyer type"
                htmlFor={`${formId}-buyer-type`}
                hint="Leave blank to apply to every buyer type."
              >
                <SelectInput
                  id={`${formId}-buyer-type`}
                  value={draft.applicable_buyer_type}
                  onChange={(event) => update("applicable_buyer_type", event.target.value)}
                >
                  <option value="">All buyer types</option>
                  {BUYER_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
            </div>

            {productsError ? (
              <InlineNotice tone="warning" title="Product list unavailable">
                {productsError}
              </InlineNotice>
            ) : null}
          </DrawerSection>

          <DrawerSection
            title={actionIsBuyXGetY ? "Buy X Get Y" : "Extra discount"}
            description={
              actionIsBuyXGetY
                ? "Free units are added once the customer reaches the buy quantity."
                : "A percentage is deducted from every billed unit."
            }
          >
            {actionIsBuyXGetY ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Buy quantity"
                  htmlFor={`${formId}-buy`}
                  required
                  error={fieldErrors.buy_quantity}
                >
                  <TextInput
                    id={`${formId}-buy`}
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    className="tnum"
                    value={draft.buy_quantity}
                    onChange={(event) => update("buy_quantity", event.target.value)}
                  />
                </FormField>

                <FormField
                  label="Free quantity"
                  htmlFor={`${formId}-free`}
                  required
                  error={fieldErrors.get_free_quantity}
                >
                  <TextInput
                    id={`${formId}-free`}
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    className="tnum"
                    value={draft.get_free_quantity}
                    onChange={(event) => update("get_free_quantity", event.target.value)}
                  />
                </FormField>
              </div>
            ) : (
              <FormField
                label="Extra discount (%)"
                htmlFor={`${formId}-discount`}
                required
                error={fieldErrors.extra_discount_pct}
              >
                <TextInput
                  id={`${formId}-discount`}
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  inputMode="decimal"
                  className="tnum"
                  value={draft.extra_discount_pct}
                  onChange={(event) => update("extra_discount_pct", event.target.value)}
                  placeholder="e.g. 12.5"
                />
              </FormField>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Valid from"
                htmlFor={`${formId}-from`}
                error={fieldErrors.valid_from}
              >
                <TextInput
                  id={`${formId}-from`}
                  type="date"
                  className="tnum"
                  value={draft.valid_from}
                  onChange={(event) => update("valid_from", event.target.value)}
                />
              </FormField>

              <FormField label="Valid to" htmlFor={`${formId}-to`} error={fieldErrors.valid_to}>
                <TextInput
                  id={`${formId}-to`}
                  type="date"
                  className="tnum"
                  value={draft.valid_to}
                  onChange={(event) => update("valid_to", event.target.value)}
                />
              </FormField>
            </div>

            <ToggleField
              id={`${formId}-active`}
              label="Active offer"
              description="Inactive offers remain visible here but are ignored at order time."
              checked={draft.is_active}
              onCheckedChange={(checked) => update("is_active", checked)}
            />
          </DrawerSection>

          <DrawerSection
            title="Live offer preview"
            description="Estimates the discount for a sample order using the values above. Nothing is saved from this calculator."
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Sample order quantity"
                htmlFor={`${formId}-sample-qty`}
                hint="Billed units the customer is paying for."
              >
                <TextInput
                  id={`${formId}-sample-qty`}
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  className="tnum"
                  value={sampleQuantity}
                  onChange={(event) => setSampleQuantity(event.target.value)}
                />
              </FormField>

              <FormField
                label="Unit MRP (₹)"
                htmlFor={`${formId}-sample-mrp`}
                hint="Used only for this estimate."
              >
                <TextInput
                  id={`${formId}-sample-mrp`}
                  type="number"
                  min={0}
                  step="0.01"
                  inputMode="decimal"
                  className="tnum"
                  value={unitMrp}
                  onChange={(event) => setUnitMrp(event.target.value)}
                />
              </FormField>
            </div>

            <div className="rounded-control border border-hairline bg-canvas p-3">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <PreviewMetric label="Billed units" value={String(preview.billedUnits)} />
                <PreviewMetric label="Free units" value={String(preview.freeUnits)} />
                <PreviewMetric
                  label="Effective discount"
                  value={formatPercent(preview.effectiveDiscountPct)}
                />
                <PreviewMetric label="Net payable" value={formatInr(preview.netPayable)} />
              </dl>
              <p className="mt-3 border-t border-hairline pt-2 text-[11px] leading-5 text-muted">
                {draft.offer_type === "buy_x_get_y"
                  ? `${preview.billedUnits} billed + ${preview.freeUnits} free = ${preview.totalUnits} units. Gross ${formatInr(
                      preview.grossValue,
                    )} is charged for the billed units only.`
                  : `${preview.billedUnits} units with a ${formatPercent(
                      preview.effectiveDiscountPct,
                    )} discount, saving ${formatInr(
                      preview.grossValue - preview.netPayable,
                    )} on this sample order.`}
              </p>
            </div>
          </DrawerSection>
        </fieldset>
      </form>
    </SlideOverDrawer>
  );
}

function PreviewMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-[10px] font-medium uppercase tracking-wider text-muted">{label}</dt>
      <dd className="tnum text-sm font-semibold text-ink">{value}</dd>
    </div>
  );
}

interface DrawerSectionProps {
  title: string;
  description: string;
  children: ReactNode;
}

function DrawerSection({ title, description, children }: DrawerSectionProps) {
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
