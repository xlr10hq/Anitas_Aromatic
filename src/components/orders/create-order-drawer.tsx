"use client";

import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AddIcon,
  ClipboardCheckIcon,
  TrashBinMinimalisticIcon,
} from "@solar-icons/react/linear";

import {
  hasUncertainSubmission,
  setUncertainSubmission,
  uncertainStorageKey,
} from "@/components/inventory/uncertain-submit";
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
import { formatInr, BUYER_TYPE_LABELS } from "@/lib/masters";
import {
  buyerTypesForChannel,
  isMarketplaceChannel,
  ORDER_CHANNEL_OPTIONS,
  todayIsoDate,
} from "@/lib/orders";
import { createOrder, previewOrderPricing } from "@/modules/orders/orders";
import { createOrderSchema, formatZodError } from "@/modules/orders/schemas";
import type {
  CreateOrderResult,
  OrderPricingPreview,
} from "@/modules/orders/types";
import type {
  BuyerListItem,
  ProductListItem,
} from "@/modules/masters/types";
import type { OrderChannel, StorageLocationRow } from "@/types/database";

let lineSequence = 0;

function nextLineKey(): string {
  lineSequence += 1;
  return `order-line-${lineSequence}`;
}

interface LineDraft {
  key: string;
  productId: string;
  billedQuantity: string;
  appliedOfferId: string;
  appliedOfferTitle: string;
}

function emptyLine(): LineDraft {
  return {
    key: nextLineKey(),
    productId: "",
    billedQuantity: "1",
    appliedOfferId: "",
    appliedOfferTitle: "",
  };
}

export interface OrderCreateSaved {
  result: CreateOrderResult;
  buyerName: string;
  totalUnits: number;
}

export interface CreateOrderDrawerProps {
  open: boolean;
  /** Pre-select a buyer from a reorder-tracker deep link. */
  initialBuyerId?: string;
  products: ProductListItem[];
  buyers: BuyerListItem[];
  locations: StorageLocationRow[];
  onClose: () => void;
  onSaved: (saved: OrderCreateSaved) => void;
}

export function CreateOrderDrawer({
  open,
  initialBuyerId = "",
  products,
  buyers,
  locations,
  onClose,
  onSaved,
}: CreateOrderDrawerProps) {
  const formId = useId();
  const router = useRouter();

  const [channel, setChannel] = useState<OrderChannel>("in_house");
  const [buyerId, setBuyerId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [orderDate, setOrderDate] = useState(() => todayIsoDate());
  const [externalOrderId, setExternalOrderId] = useState("");
  const [externalShipmentId, setExternalShipmentId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [shippingCity, setShippingCity] = useState("");
  const [awbNumber, setAwbNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<CreateOrderResult | null>(null);
  const [preview, setPreview] = useState<OrderPricingPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [uncertain, setUncertain] = useState(false);
  const [reconcile, setReconcile] = useState(false);

  const selectedBuyer = buyers.find((buyer) => buyer.id === buyerId) ?? null;

  // The lock key, pricing preview and submitted payload all read this stored
  // date. Clearing the input writes today's date back into state so the value
  // (and the lock key) never becomes empty or changes on a later render.
  const orderDateValue = orderDate.trim();
  const hasOrderDate = orderDateValue !== "";

  const buyerOptions = useMemo(() => {
    const allowedTypes = buyerTypesForChannel(channel);

    return buyers.filter((buyer) => {
      if (!allowedTypes || allowedTypes.includes(buyer.buyer_type)) {
        return true;
      }

      return false;
    });
  }, [buyers, channel]);

  const locationOptions = useMemo(() => {
    if (channel === "distributor_direct") {
      if (!selectedBuyer?.linked_location_id) {
        return [];
      }

      return locations.filter(
        (location) => location.id === selectedBuyer.linked_location_id,
      );
    }

    return locations.filter((location) => location.location_type === "main_office");
  }, [channel, locations, selectedBuyer?.linked_location_id]);

  // Reset the drawer for every fresh open.
  useEffect(() => {
    if (!open) {
      return;
    }

    const prefillBuyer =
      initialBuyerId !== ""
        ? (buyers.find((buyer) => buyer.id === initialBuyerId) ?? null)
        : null;

    setChannel(
      prefillBuyer?.buyer_type === "distributor" ? "distributor_direct" : "in_house",
    );
    setBuyerId(prefillBuyer?.id ?? "");
    setLocationId("");
    setOrderDate(todayIsoDate());
    setExternalOrderId("");
    setExternalShipmentId("");
    setCustomerName("");
    setShippingCity("");
    setAwbNumber("");
    setNotes("");
    setLines([emptyLine()]);
    setPending(false);
    setError(null);
    setSubmitted(null);
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(false);
    setUncertain(false);
    setReconcile(false);
  }, [open]);

  // Keep the buyer valid for the selected channel.
  useEffect(() => {
    if (buyerId && !buyerOptions.some((buyer) => buyer.id === buyerId)) {
      setBuyerId("");
    }
  }, [buyerId, buyerOptions]);

  // Keep the fulfilment location valid for the channel/buyer.
  useEffect(() => {
    if (!locationOptions.some((location) => location.id === locationId)) {
      setLocationId(locationOptions[0]?.id ?? "");
    }
  }, [locationId, locationOptions]);

  const lockKey =
    buyerId && hasOrderDate
      ? uncertainStorageKey(["order_create", buyerId, orderDateValue])
      : null;

  useEffect(() => {
    setUncertain(hasUncertainSubmission(lockKey));
    setReconcile(false);
  }, [lockKey]);

  const previewInputs = useMemo(
    () =>
      lines
        .filter((line) => line.productId && Number.isInteger(Number(line.billedQuantity)))
        .map((line) => ({
          product_id: line.productId,
          billed_quantity: Number(line.billedQuantity),
          applied_offer_id: line.appliedOfferId || null,
        })),
    [lines],
  );

  const previewReady =
    buyerId !== "" &&
    hasOrderDate &&
    previewInputs.length === lines.length &&
    lines.length > 0 &&
    previewInputs.every((item) => item.billed_quantity > 0);

  // Debounced server-backed pricing preview: the backend owns offer selection,
  // per-line rounding and the billed/free split.
  useEffect(() => {
    if (!open || !previewReady) {
      setPreview(null);
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);

    const timer = window.setTimeout(() => {
      previewOrderPricing({
        buyer_id: buyerId,
        order_date: orderDateValue,
        items: previewInputs,
      })
        .then((result) => {
          if (cancelled) {
            return;
          }

          if (result.error || !result.data) {
            setPreview(null);
            setPreviewError(
              formatMasterError(result.error, "Could not price this order."),
            );
            return;
          }

          setPreview(result.data);
        })
        .catch((cause) => {
          if (!cancelled) {
            setPreview(null);
            setPreviewError(formatMasterError(cause, "Could not price this order."));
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
  }, [open, previewReady, buyerId, orderDateValue, previewInputs]);

  function updateLine(key: string, patch: Partial<LineDraft>): void {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, ...patch } : line)),
    );
  }

  function previewLineFor(productId: string) {
    return preview?.lines.find((line) => line.product_id === productId) ?? null;
  }

  function dismissUncertain(): void {
    setUncertainSubmission(lockKey, false);
    setUncertain(false);
    setReconcile(false);
    setError(null);
    onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (pending || submitted) {
      return;
    }

    setError(null);

    if (!preview || preview.lines.length !== lines.length) {
      setError("Wait for the live pricing preview before creating the order.");
      return;
    }

    if (!hasOrderDate) {
      setError("Choose an order date before creating the order.");
      return;
    }

    const payload = {
      channel,
      buyer_id: buyerId,
      fulfilled_from_location_id: locationId,
      order_date: orderDateValue,
      external_order_id: externalOrderId,
      external_shipment_id: externalShipmentId,
      customer_name: customerName,
      shipping_city: shippingCity,
      awb_number: awbNumber,
      notes,
      items: lines.map((line) => {
        const priced = previewLineFor(line.productId);

        return {
          product_id: line.productId,
          billed_quantity: Number(line.billedQuantity),
          free_quantity: priced?.free_quantity,
          unit_mrp: priced?.unit_mrp,
          applied_offer_id: priced?.applied_offer_id ?? null,
          extra_discount_pct: priced?.extra_discount_pct,
          final_discount_pct: priced?.final_discount_pct,
        };
      }),
    };

    const parsed = createOrderSchema.safeParse(payload);

    if (!parsed.success) {
      setError(formatZodError(parsed.error));
      return;
    }

    setUncertainSubmission(lockKey, true);
    setPending(true);

    try {
      const result = await createOrder(parsed.data);

      if (result.error || !result.data) {
        // A returned error is not proof that nothing committed: the RPC may
        // have succeeded before the response was lost. Keep the lock (even for
        // a first attempt) until the operator verifies the orders list or
        // explicitly dismisses it.
        setUncertainSubmission(lockKey, true);
        setUncertain(true);
        setReconcile(false);
        setError(
          `${formatMasterError(result.error, "Could not create the order.")} Verify the orders list before retrying.`,
        );
        return;
      }

      setUncertainSubmission(lockKey, false);
      setUncertain(false);
      setReconcile(false);
      setSubmitted(result.data);
      router.refresh();
      onSaved({
        result: result.data,
        buyerName: selectedBuyer?.company_name ?? "buyer",
        totalUnits:
          preview.totals.billed_quantity + preview.totals.free_quantity,
      });
    } catch (cause) {
      const detail = formatMasterError(cause, "");
      setUncertainSubmission(lockKey, true);
      setUncertain(true);
      setReconcile(false);
      setError(
        `The order status is uncertain — the server may already have created it. Check the orders list before retrying.${
          detail ? ` ${detail}` : ""
        }`,
      );
    } finally {
      setPending(false);
    }
  }

  const totals = preview?.totals ?? null;
  const extraPromoPct = preview
    ? Math.max(0, ...preview.lines.map((line) => line.extra_discount_pct))
    : 0;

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
      eyebrow="Orders · Create order"
      title={submitted ? `Order ${submitted.order_number}` : "Create manual order"}
      description={
        submitted
          ? "The order is committed. The dispatch queue now shows its FEFO batches."
          : "Prices, offers and the billed/free split are calculated by the server preview."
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
                previewLoading ||
                !preview ||
                !hasOrderDate ||
                (uncertain && !reconcile)
              }
            >
              {pending ? "Creating…" : "Create order"}
            </Button>
          </>
        )
      }
    >
      {submitted ? (
        <div className="space-y-4">
          <InlineNotice tone="healthy" title="Order created">
            <span className="tnum">{submitted.order_number}</span> is pending dispatch.
          </InlineNotice>
          {submitted.detail_error ? (
            <InlineNotice tone="warning" title="Order committed — detail unavailable">
              The order was recorded but its detail could not be reloaded. Do not create
              it again. {formatMasterError(submitted.detail_error, "")}
            </InlineNotice>
          ) : null}
          <p className="text-[12px] leading-5 text-muted">
            Open the Pending / Dispatch Queue tab to verify FEFO batches and dispatch.
          </p>
        </div>
      ) : (
        <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error ? (
            <InlineNotice tone="critical" title="Could not create the order">
              {error}
            </InlineNotice>
          ) : null}

          <fieldset disabled={pending} className="m-0 min-w-0 space-y-4 border-0 p-0">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Channel" htmlFor={`${formId}-channel`} required>
                <SelectInput
                  id={`${formId}-channel`}
                  value={channel}
                  onChange={(event) => setChannel(event.target.value as OrderChannel)}
                >
                  {ORDER_CHANNEL_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectInput>
              </FormField>

              <FormField
                label="Order date"
                htmlFor={`${formId}-date`}
                required
                hint="Offers are evaluated against this date."
              >
                <TextInput
                  id={`${formId}-date`}
                  type="date"
                  value={orderDate}
                  onChange={(event) => {
                    const nextDate = event.target.value;
                    // Store the concrete fallback immediately so clearing the
                    // input can never produce an empty lock key.
                    setOrderDate(nextDate || todayIsoDate());
                  }}
                  className="tnum"
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField label="Buyer" htmlFor={`${formId}-buyer`} required>
                <SelectInput
                  id={`${formId}-buyer`}
                  value={buyerId}
                  onChange={(event) => {
                    setBuyerId(event.target.value);
                  }}
                >
                  <option value="">Select buyer</option>
                  {buyerOptions.map((buyer) => (
                    <option key={buyer.id} value={buyer.id}>
                      {buyer.company_name} · {BUYER_TYPE_LABELS[buyer.buyer_type]}
                    </option>
                  ))}
                </SelectInput>
              </FormField>

              <FormField
                label="Fulfil from"
                htmlFor={`${formId}-location`}
                required
                error={
                  locationOptions.length === 0
                    ? channel === "distributor_direct" && selectedBuyer
                      ? "This distributor has no linked consignment location."
                      : "No active Main Office location."
                    : undefined
                }
              >
                <SelectInput
                  id={`${formId}-location`}
                  value={locationId}
                  onChange={(event) => setLocationId(event.target.value)}
                  disabled={locationOptions.length === 0}
                >
                  {locationOptions.length === 0 ? (
                    <option value="">No eligible location</option>
                  ) : null}
                  {locationOptions.map((location) => (
                    <option key={location.id} value={location.id}>
                      {location.name}
                    </option>
                  ))}
                </SelectInput>
              </FormField>
            </div>

            {selectedBuyer ? (
              <div className="flex flex-wrap items-center gap-2 rounded-control border border-hairline bg-canvas px-3 py-2">
                <StatusPill
                  tone="neutral"
                  label={`Buyer discount ${selectedBuyer.base_discount_pct}%`}
                />
                <StatusPill
                  tone="neutral"
                  label={BUYER_TYPE_LABELS[selectedBuyer.buyer_type]}
                />
                {selectedBuyer.payment_terms ? (
                  <span className="text-[11px] text-muted">
                    {selectedBuyer.payment_terms}
                  </span>
                ) : null}
              </div>
            ) : null}

            {isMarketplaceChannel(channel) ? (
              <FormField
                label="External order ID"
                htmlFor={`${formId}-external`}
                required
                hint="Marketplace channels require the marketplace order id."
              >
                <TextInput
                  id={`${formId}-external`}
                  value={externalOrderId}
                  onChange={(event) => setExternalOrderId(event.target.value)}
                  maxLength={200}
                  className="tnum"
                  placeholder="e.g. AMZ-123456"
                />
              </FormField>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                label="Customer name"
                htmlFor={`${formId}-customer`}
                hint="Optional marketplace/end-customer name."
              >
                <TextInput
                  id={`${formId}-customer`}
                  value={customerName}
                  onChange={(event) => setCustomerName(event.target.value)}
                  maxLength={200}
                />
              </FormField>
              <FormField label="Shipping city" htmlFor={`${formId}-city`}>
                <TextInput
                  id={`${formId}-city`}
                  value={shippingCity}
                  onChange={(event) => setShippingCity(event.target.value)}
                  maxLength={120}
                />
              </FormField>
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
              <FormField label="External shipment ID" htmlFor={`${formId}-shipment`}>
                <TextInput
                  id={`${formId}-shipment`}
                  value={externalShipmentId}
                  onChange={(event) => setExternalShipmentId(event.target.value)}
                  maxLength={200}
                  className="tnum"
                />
              </FormField>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-ink">Order lines</h3>
                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={AddIcon}
                  onClick={() => setLines((current) => [...current, emptyLine()])}
                  disabled={lines.length >= 200}
                >
                  Add line
                </Button>
              </div>

              {lines.map((line, index) => {
                const priced = previewLineFor(line.productId);
                const selectedProduct =
                  products.find((product) => product.id === line.productId) ?? null;

                return (
                  <div
                    key={line.key}
                    className="space-y-3 rounded-control border border-hairline bg-canvas p-3"
                  >
                    <div className="flex items-start gap-2">
                      <div className="flex-1">
                        <FormField
                          label={`Line ${index + 1} product`}
                          htmlFor={`${formId}-product-${line.key}`}
                          required
                        >
                          <SelectInput
                            id={`${formId}-product-${line.key}`}
                            value={line.productId}
                            onChange={(event) =>
                              updateLine(line.key, {
                                productId: event.target.value,
                                appliedOfferId: "",
                                appliedOfferTitle: "",
                              })
                            }
                          >
                            <option value="">Select salable product</option>
                            {products
                              .filter((product) => product.is_sold_separately)
                              .map((product) => {
                                const usedElsewhere = lines.some(
                                  (other) =>
                                    other.key !== line.key &&
                                    other.productId === product.id,
                                );

                                return (
                                  <option
                                    key={product.id}
                                    value={product.id}
                                    disabled={usedElsewhere}
                                  >
                                    {product.sku_code} · {product.name}
                                  </option>
                                );
                              })}
                          </SelectInput>
                        </FormField>
                      </div>

                      {lines.length > 1 ? (
                        <button
                          type="button"
                          aria-label={`Remove line ${index + 1}`}
                          onClick={() =>
                            setLines((current) =>
                              current.filter((entry) => entry.key !== line.key),
                            )
                          }
                          className="mt-6 grid size-8 shrink-0 place-items-center rounded-control border border-hairline bg-surface text-muted transition-colors hover:bg-elevated hover:text-ink"
                        >
                          <TrashBinMinimalisticIcon aria-hidden="true" size={15} />
                        </button>
                      ) : null}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <FormField
                        label="Billed quantity"
                        htmlFor={`${formId}-qty-${line.key}`}
                        required
                        hint="Only billed units are charged; free units ship too."
                      >
                        <TextInput
                          id={`${formId}-qty-${line.key}`}
                          type="number"
                          min={1}
                          step={1}
                          inputMode="numeric"
                          className="tnum"
                          value={line.billedQuantity}
                          onChange={(event) =>
                            updateLine(line.key, { billedQuantity: event.target.value })
                          }
                        />
                      </FormField>

                      <FormField
                        label="Offer"
                        htmlFor={`${formId}-offer-${line.key}`}
                        hint={
                          priced?.eligible_offers.length
                            ? "Auto applies the best eligible offer."
                            : line.appliedOfferId
                              ? "The selected offer is not valid for the current product/quantity; clear it or adjust the line."
                              : "No active offer matches this product/buyer."
                        }
                      >
                        <div className="flex items-center gap-2">
                          <SelectInput
                            id={`${formId}-offer-${line.key}`}
                            className="flex-1"
                            value={line.appliedOfferId}
                            onChange={(event) => {
                              const nextOfferId = event.target.value;
                              const nextOffer = (priced?.eligible_offers ?? []).find(
                                (offer) => offer.id === nextOfferId,
                              );

                              updateLine(line.key, {
                                appliedOfferId: nextOfferId,
                                appliedOfferTitle: nextOffer?.title ?? "",
                              });
                            }}
                            disabled={
                              !selectedProduct ||
                              (!line.appliedOfferId && !priced?.eligible_offers.length)
                            }
                          >
                            <option value="">Auto / best offer</option>
                            {line.appliedOfferId &&
                            !(priced?.eligible_offers ?? []).some(
                              (offer) => offer.id === line.appliedOfferId,
                            ) ? (
                              <option value={line.appliedOfferId}>
                                {line.appliedOfferTitle || "Selected offer (no longer compatible)"}
                              </option>
                            ) : null}
                            {(priced?.eligible_offers ?? []).map((offer) => (
                              <option key={offer.id} value={offer.id}>
                                {offer.title}
                                {offer.offer_type === "buy_x_get_y"
                                  ? ` · buy ${offer.buy_quantity} get ${offer.get_free_quantity}`
                                  : ` · ${offer.extra_discount_pct}% extra`}
                              </option>
                            ))}
                          </SelectInput>
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              updateLine(line.key, {
                                appliedOfferId: "",
                                appliedOfferTitle: "",
                              })
                            }
                            disabled={!line.appliedOfferId}
                          >
                            Clear
                          </Button>
                        </div>
                      </FormField>
                    </div>

                    {priced ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusPill
                          tone="neutral"
                          label={`Billed ${priced.billed_quantity}`}
                        />
                        <StatusPill
                          tone={priced.free_quantity > 0 ? "healthy" : "neutral"}
                          label={`Free ${priced.free_quantity}`}
                        />
                        <StatusPill
                          tone="neutral"
                          label={`MRP ${formatInr(priced.unit_mrp)}`}
                        />
                        {priced.final_discount_pct > 0 ? (
                          <StatusPill
                            tone="warning"
                            label={`${priced.final_discount_pct}% off`}
                          />
                        ) : null}
                        {priced.extra_discount_pct > 0 ? (
                          <StatusPill
                            tone="warning"
                            label={`${priced.extra_discount_pct}% promo`}
                          />
                        ) : null}
                        <span className="tnum ms-auto text-[12px] font-medium text-ink">
                          {formatInr(priced.line_net)}
                        </span>
                      </div>
                    ) : null}

                    {priced?.applied_offer_title ? (
                      <p className="text-[11px] text-muted">
                        Applied offer: {priced.applied_offer_title}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <FormField label="Notes" htmlFor={`${formId}-notes`}>
              <TextArea
                id={`${formId}-notes`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={2000}
                rows={2}
                placeholder="Optional order context."
              />
            </FormField>

            {previewLoading ? (
              <InlineNotice tone="neutral" title="Pricing…">
                Recalculating buyer discount, offers and line totals.
              </InlineNotice>
            ) : previewError ? (
              <InlineNotice tone="critical" title="Could not price this order">
                {previewError}
              </InlineNotice>
            ) : null}

            {totals ? (
              <section className="space-y-2 rounded-control border border-hairline bg-surface p-3">
                <h3 className="text-[13px] font-semibold text-ink">Order summary</h3>
                <div className="grid gap-2 text-[12px] sm:grid-cols-2">
                  <SummaryRow
                    label="Buyer base discount"
                    value={`${preview?.base_discount_pct ?? 0}%`}
                  />
                  <SummaryRow
                    label="Extra promo discount"
                    value={extraPromoPct > 0 ? `${extraPromoPct}% max` : "None"}
                  />
                  <SummaryRow label="Gross" value={formatInr(totals.gross_amount)} />
                  <SummaryRow
                    label="Discount"
                    value={`- ${formatInr(totals.discount_amount)}`}
                  />
                  <SummaryRow label="Net payable" value={formatInr(totals.net_amount)} strong />
                  <SummaryRow
                    label="Billed units"
                    value={String(totals.billed_quantity)}
                  />
                  <SummaryRow label="Free units" value={`+ ${totals.free_quantity}`} />
                  <SummaryRow
                    label="Physical units to deduct"
                    value={String(totals.billed_quantity + totals.free_quantity)}
                    strong
                  />
                </div>
              </section>
            ) : null}

            {uncertain ? (
              <div className="space-y-2 rounded-control border border-status-critical-line bg-status-critical-soft/40 p-3">
                <InlineNotice tone="critical" title="Order status uncertain">
                  The last attempt may have created the order even though the response was
                  lost. Check the orders list before retrying.
                </InlineNotice>
                <ToggleField
                  id={`${formId}-reconcile`}
                  label="I verified this order is not already in the list"
                  checked={reconcile}
                  onCheckedChange={(checked) => {
                    // Acknowledging only unlocks this form session; the lock is
                    // cleared by the replacement submission's response.
                    setReconcile(checked);
                  }}
                />
                <p className="text-[11px] leading-5 text-muted">
                  Already found the order? Dismiss the warning without creating it again.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth
                  onClick={dismissUncertain}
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

function SummaryRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-hairline/60 pb-1.5 last:border-b-0 last:pb-0">
      <span className="text-muted">{label}</span>
      <span className={strong ? "tnum font-semibold text-ink" : "tnum text-ink"}>
        {value}
      </span>
    </div>
  );
}
