"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { MapPointIcon } from "@solar-icons/react/linear";

import { MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import { BUYER_TYPE_OPTIONS } from "@/lib/masters";
import { createBuyer, getBuyerDetail, updateBuyer } from "@/modules/masters/buyers";
import { createBuyerSchema, type BuyerUpdateInput } from "@/modules/masters/schemas";
import type { ActionResult, BuyerListItem } from "@/modules/masters/types";
import type { BuyerType } from "@/types/database";

export interface BuyerDrawerProps {
  open: boolean;
  /** `null` opens the create form; an id loads that buyer for editing. */
  buyerId: string | null;
  onClose: () => void;
  onSaved: (buyer: BuyerListItem, mode: "create" | "edit") => void;
}

type BuyerDraft = {
  company_name: string;
  buyer_type: BuyerType;
  gstin: string;
  base_discount_pct: string;
  payment_terms: string;
  area_beat: string;
  city: string;
  state: string;
  contact_person: string;
  phone: string;
  email: string;
  is_active: boolean;
};

const EMPTY_DRAFT: BuyerDraft = {
  company_name: "",
  buyer_type: "distributor",
  gstin: "",
  base_discount_pct: "0",
  payment_terms: "",
  area_beat: "",
  city: "",
  state: "",
  contact_person: "",
  phone: "",
  email: "",
  is_active: true,
};

function draftFromBuyer(buyer: BuyerListItem): BuyerDraft {
  return {
    company_name: buyer.company_name,
    buyer_type: buyer.buyer_type,
    gstin: buyer.gstin ?? "",
    base_discount_pct: String(buyer.base_discount_pct),
    payment_terms: buyer.payment_terms ?? "",
    area_beat: buyer.area_beat ?? "",
    city: buyer.city ?? "",
    state: buyer.state ?? "",
    contact_person: buyer.contact_person ?? "",
    phone: buyer.phone ?? "",
    email: buyer.email ?? "",
    is_active: buyer.is_active,
  };
}

function sameDraft(a: BuyerDraft, b: BuyerDraft): boolean {
  const keys = Object.keys(a) as Array<keyof BuyerDraft>;
  return keys.every((key) => a[key] === b[key]);
}

function normalizeText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function toInput(draft: BuyerDraft) {
  return {
    company_name: draft.company_name.trim(),
    buyer_type: draft.buyer_type,
    gstin: normalizeText(draft.gstin)?.toUpperCase() ?? null,
    base_discount_pct:
      draft.base_discount_pct.trim() === "" ? 0 : Number(draft.base_discount_pct),
    payment_terms: normalizeText(draft.payment_terms),
    area_beat: normalizeText(draft.area_beat),
    city: normalizeText(draft.city),
    state: normalizeText(draft.state),
    contact_person: normalizeText(draft.contact_person),
    phone: normalizeText(draft.phone),
    email: normalizeText(draft.email),
    is_active: draft.is_active,
  };
}

/** Only the keys the admin actually changed, so a concurrent edit is preserved. */
function changedBuyerInput(opened: BuyerListItem, draft: BuyerDraft): BuyerUpdateInput {
  const next = toInput(draft);
  const payload: Record<string, unknown> = {};
  const original: Record<string, unknown> = {
    company_name: opened.company_name,
    buyer_type: opened.buyer_type,
    gstin: opened.gstin,
    base_discount_pct: opened.base_discount_pct,
    payment_terms: opened.payment_terms,
    area_beat: opened.area_beat,
    city: opened.city,
    state: opened.state,
    contact_person: opened.contact_person,
    phone: opened.phone,
    email: opened.email,
    is_active: opened.is_active,
  };

  for (const [key, value] of Object.entries(next)) {
    if (original[key] !== value) {
      payload[key] = value;
    }
  }

  return payload as BuyerUpdateInput;
}

/**
 * Create/edit drawer for buyers. Distributor consignment locations are
 * database-managed: the drawer never sends `linked_location_id`, it only shows
 * the location returned by the action.
 */
export function BuyerDrawer({ open, buyerId, onClose, onSaved }: BuyerDrawerProps) {
  const formId = useId();
  const isEdit = buyerId !== null;

  const [opened, setOpened] = useState<BuyerListItem | null>(null);
  const [draft, setDraft] = useState<BuyerDraft>(EMPTY_DRAFT);
  const [loading, setLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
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

  useEffect(() => {
    if (!buyerId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    getBuyerDetail(buyerId)
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setLoadError(formatMasterError(result.error, "Could not load this buyer."));
          return;
        }

        setOpened(result.data);
        setDraft(draftFromBuyer(result.data));
      })
      .catch((cause) => {
        if (cancelled) {
          return;
        }

        setLoadError(formatMasterError(cause, "Could not load this buyer."));
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [buyerId, reloadToken]);

  function update<K extends keyof BuyerDraft>(key: K, value: BuyerDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  const isDirty = opened ? !sameDraft(draft, draftFromBuyer(opened)) : true;

  function validate(): { ok: true; input: ReturnType<typeof toInput> } | { ok: false } {
    const input = toInput(draft);
    const nextErrors: Record<string, string> = {};

    if (!input.company_name) {
      nextErrors.company_name = "Company name is required.";
    }

    if (!Number.isFinite(input.base_discount_pct)) {
      nextErrors.base_discount_pct = "Discount must be a number.";
    }

    if (
      opened?.buyer_type === "distributor" &&
      opened.linked_location_id &&
      input.buyer_type !== "distributor"
    ) {
      nextErrors.buyer_type =
        "This distributor owns a consignment location and cannot be changed to another buyer type.";
    }

    const parsed = createBuyerSchema.safeParse(input);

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

    return { ok: true, input };
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending || loading) {
      return;
    }

    if (isEdit && !isDirty) {
      return;
    }

    setError(null);
    const validated = validate();

    if (!validated.ok) {
      return;
    }

    setFieldErrors({});
    setPending(true);

    try {
      let result: ActionResult<BuyerListItem>;

      if (isEdit && buyerId && opened) {
        result = await updateBuyer(buyerId, changedBuyerInput(opened, draft));
      } else {
        result = await createBuyer(validated.input);
      }

      if (!mountedRef.current || savedRef.current) {
        return;
      }

      if (result.error || !result.data) {
        setError(formatMasterError(result.error, "Could not save the buyer. Please try again."));
        setPending(false);
        return;
      }

      savedRef.current = true;
      onSaved(result.data, isEdit ? "edit" : "create");
    } catch (cause) {
      if (!mountedRef.current || savedRef.current) {
        return;
      }

      setError(formatMasterError(cause, "Could not save the buyer. Please try again."));
      setPending(false);
    }
  }

  const isDistributor = draft.buyer_type === "distributor";
  const consignmentName = opened?.linked_location_name ?? null;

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
      eyebrow="Masters · Buyers"
      title={isEdit ? "Edit buyer" : "Add buyer"}
      description={
        isEdit
          ? "Update company, commercial terms and contact details."
          : "Add a distributor, wholesale retailer, salon or direct-to-consumer buyer."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={pending || loading || Boolean(loadError) || (isEdit && !isDirty)}
          >
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add Buyer"}
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="space-y-4" aria-busy="true">
          {[0, 1, 2, 3, 4].map((row) => (
            <div key={row} className="space-y-2">
              <div className="h-3 w-24 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <div className="h-9 w-full animate-pulse rounded-control bg-canvas motion-reduce:animate-none" />
            </div>
          ))}
          <span className="sr-only">Loading buyer details…</span>
        </div>
      ) : loadError ? (
        <div className="space-y-3">
          <InlineNotice tone="critical" title="Could not load this buyer">
            {loadError}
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
            <InlineNotice tone="critical" title="Could not save the buyer">
              {error}
            </InlineNotice>
          ) : null}

          <fieldset disabled={pending} className="m-0 min-w-0 space-y-5 border-0 p-0">
            <DrawerSection
              title="Company"
              description="Buyer identity, type and the discount applied to every order."
            >
              <FormField
                label="Company name"
                htmlFor={`${formId}-company`}
                required
                error={fieldErrors.company_name}
              >
                <TextInput
                  id={`${formId}-company`}
                  value={draft.company_name}
                  onChange={(event) => update("company_name", event.target.value)}
                  placeholder="e.g. Bloom Beauty Distributors"
                  maxLength={200}
                  autoFocus
                />
              </FormField>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Buyer type"
                  htmlFor={`${formId}-type`}
                  required
                  error={fieldErrors.buyer_type}
                  hint="Distributors get an auto-created consignment location."
                >
                  <SelectInput
                    id={`${formId}-type`}
                    value={draft.buyer_type}
                    onChange={(event) => update("buyer_type", event.target.value as BuyerType)}
                  >
                    {BUYER_TYPE_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SelectInput>
                </FormField>

                <FormField
                  label="Base discount (%)"
                  htmlFor={`${formId}-discount`}
                  error={fieldErrors.base_discount_pct}
                  hint="0–100, used for distributor claim variance."
                >
                  <TextInput
                    id={`${formId}-discount`}
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    inputMode="decimal"
                    className="tnum"
                    value={draft.base_discount_pct}
                    onChange={(event) => update("base_discount_pct", event.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="GSTIN" htmlFor={`${formId}-gstin`} error={fieldErrors.gstin}>
                  <TextInput
                    id={`${formId}-gstin`}
                    value={draft.gstin}
                    onChange={(event) => update("gstin", event.target.value.toUpperCase())}
                    placeholder="27AAAAA0000A1Z5"
                    maxLength={15}
                    className="tnum"
                  />
                </FormField>

                <FormField
                  label="Payment terms"
                  htmlFor={`${formId}-terms`}
                  error={fieldErrors.payment_terms}
                >
                  <TextInput
                    id={`${formId}-terms`}
                    value={draft.payment_terms}
                    onChange={(event) => update("payment_terms", event.target.value)}
                    placeholder="e.g. 30 days"
                    maxLength={100}
                  />
                </FormField>
              </div>

              {isDistributor ? (
                <div className="rounded-control border border-hairline bg-canvas px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <MapPointIcon aria-hidden="true" size={15} className="shrink-0 text-muted" />
                    <p className="text-xs font-medium text-ink">Distributor Consignment</p>
                    <MasterBadge className="ms-auto">Auto-managed</MasterBadge>
                  </div>
                  <p className="mt-1 text-[11px] leading-5 text-muted">
                    {consignmentName ? (
                      <>
                        Linked location: <span className="text-ink">{consignmentName}</span>. Created and
                        managed automatically — it cannot be set or changed here.
                      </>
                    ) : (
                      <>
                        A consignment location is created automatically when this distributor is saved.
                        It is managed by the database and never sent from this form.
                      </>
                    )}
                  </p>
                </div>
              ) : null}
            </DrawerSection>

            <DrawerSection
              title="Contact & territory"
              description="Used by dispatch, claims and the 30-day reorder tracker."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Contact person"
                  htmlFor={`${formId}-contact`}
                  error={fieldErrors.contact_person}
                >
                  <TextInput
                    id={`${formId}-contact`}
                    value={draft.contact_person}
                    onChange={(event) => update("contact_person", event.target.value)}
                    placeholder="e.g. Neha Kulkarni"
                    maxLength={200}
                  />
                </FormField>

                <FormField label="Phone" htmlFor={`${formId}-phone`} error={fieldErrors.phone}>
                  <TextInput
                    id={`${formId}-phone`}
                    value={draft.phone}
                    onChange={(event) => update("phone", event.target.value)}
                    placeholder="+91 98200 00000"
                    maxLength={30}
                    className="tnum"
                  />
                </FormField>
              </div>

              <FormField label="Email" htmlFor={`${formId}-email`} error={fieldErrors.email}>
                <TextInput
                  id={`${formId}-email`}
                  type="email"
                  value={draft.email}
                  onChange={(event) => update("email", event.target.value)}
                  placeholder="orders@example.com"
                  maxLength={255}
                />
              </FormField>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Area / beat"
                  htmlFor={`${formId}-beat`}
                  error={fieldErrors.area_beat}
                >
                  <TextInput
                    id={`${formId}-beat`}
                    value={draft.area_beat}
                    onChange={(event) => update("area_beat", event.target.value)}
                    placeholder="e.g. West"
                    maxLength={100}
                  />
                </FormField>

                <FormField label="City" htmlFor={`${formId}-city`} error={fieldErrors.city}>
                  <TextInput
                    id={`${formId}-city`}
                    value={draft.city}
                    onChange={(event) => update("city", event.target.value)}
                    placeholder="e.g. Mumbai"
                    maxLength={100}
                  />
                </FormField>
              </div>

              <FormField label="State" htmlFor={`${formId}-state`} error={fieldErrors.state}>
                <TextInput
                  id={`${formId}-state`}
                  value={draft.state}
                  onChange={(event) => update("state", event.target.value)}
                  placeholder="e.g. Maharashtra"
                  maxLength={100}
                />
              </FormField>

              <ToggleField
                id={`${formId}-active`}
                label="Active buyer"
                description="Inactive buyers keep their history but are hidden from new orders."
                checked={draft.is_active}
                onCheckedChange={(checked) => update("is_active", checked)}
              />
            </DrawerSection>
          </fieldset>
        </form>
      )}
    </SlideOverDrawer>
  );
}

interface DrawerSectionProps {
  title: string;
  description: string;
  children: ReactNode;
}

function DrawerSection({ title, description, children }: DrawerSectionProps) {
  return (
    <section className={cx("space-y-3 border-t border-hairline pt-5 first:border-t-0 first:pt-0")}>
      <div className="space-y-0.5">
        <h3 className="text-[13px] font-semibold text-ink">{title}</h3>
        <p className="text-[11px] leading-5 text-muted">{description}</p>
      </div>
      {children}
    </section>
  );
}
