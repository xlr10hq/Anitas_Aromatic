"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  AddIcon,
  ClipboardCheckIcon,
  DownloadMinimalisticIcon,
  TrashBinMinimalisticIcon,
} from "@solar-icons/react/linear";

import { MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import { FormField, SelectInput, TextArea, TextInput } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import { formatDateOnly, formatInr } from "@/lib/masters";
import {
  PO_STATUS_LABELS,
  PO_STATUS_TONES,
  PO_TYPE_LABELS,
  calculatePoTotals,
  canCancelPo,
} from "@/lib/procurement";
import { downloadPurchaseOrderPdf } from "@/lib/po-pdf";
import {
  approvePurchaseOrder,
  cancelPurchaseOrder,
  checkFactoryPackagingSufficiency,
  createPurchaseOrder,
  deleteDraftPurchaseOrder,
  getPurchaseOrderDetail,
  getPurchaseOrderPrintData,
  markPurchaseOrderSent,
  replaceDraftPurchaseOrderItems,
  updateDraftPurchaseOrder,
} from "@/modules/procurement/purchase-orders";
import {
  createPurchaseOrderSchema,
  hasAtMostTwoDecimals,
  isValidCalendarDate,
  type PurchaseOrderItemInput,
  type UpdateDraftPurchaseOrderInput,
} from "@/modules/procurement/schemas";
import type {
  FactoryPackagingSufficiency,
  PurchaseOrderDetail,
  PurchaseOrderLineItem,
} from "@/modules/procurement/types";
import type {
  PackagingMaterialListItem,
  ProductListItem,
  SupplierListItem,
} from "@/modules/masters/types";
import type { PoType, StorageLocationRow } from "@/types/database";

export interface PurchaseOrderPrefill {
  supplierId: string;
  productId: string;
  quantity: number;
}

export interface PurchaseOrderDrawerProps {
  open: boolean;
  /** `null` opens the create form; an id loads that PO. */
  poId: string | null;
  startEditing?: boolean;
  prefill?: PurchaseOrderPrefill | null;
  manufacturers: SupplierListItem[];
  products: ProductListItem[];
  packagingMaterials: PackagingMaterialListItem[];
  locations: StorageLocationRow[];
  /** Admin only: create/edit/approve/release/cancel/delete. */
  canManage: boolean;
  onClose: () => void;
  onSaved: (detail: PurchaseOrderDetail) => void;
  onChanged: (detail: PurchaseOrderDetail) => void;
  onDeleted: (id: string) => void;
  /** Opens the Gate 2 GRN drawer for a sent / partially received order. */
  onReceive?: (poId: string) => void;
}

type LineDraft = {
  key: string;
  item_id: string;
  ordered_qty: string;
  unit_price: string;
  gst_pct: string;
  hsn_code: string;
};

let lineSequence = 0;

function nextLineKey(): string {
  lineSequence += 1;
  return `line-${lineSequence}`;
}

function todayIso(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = `${now.getMonth() + 1}`.padStart(2, "0");
  const day = `${now.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function emptyLine(): LineDraft {
  return {
    key: nextLineKey(),
    item_id: "",
    ordered_qty: "1",
    unit_price: "0",
    gst_pct: "18",
    hsn_code: "",
  };
}

function linesFromDetail(items: readonly PurchaseOrderLineItem[]): LineDraft[] {
  return items.map((item) => ({
    key: nextLineKey(),
    item_id: item.item_id,
    ordered_qty: String(item.ordered_qty),
    unit_price: String(item.unit_price),
    gst_pct: String(item.gst_pct),
    hsn_code: item.hsn_code ?? "",
  }));
}

function toItemPayload(line: LineDraft): PurchaseOrderItemInput {
  return {
    item_id: line.item_id,
    ordered_qty: Number(line.ordered_qty),
    unit_price: Number(line.unit_price),
    gst_pct: line.gst_pct.trim() === "" ? 18 : Number(line.gst_pct),
    hsn_code: line.hsn_code.trim() || null,
  };
}

function sameLineItems(
  baseline: readonly PurchaseOrderLineItem[],
  lines: readonly LineDraft[],
): boolean {
  if (baseline.length !== lines.length) {
    return false;
  }

  const byId = new Map(baseline.map((item) => [item.item_id, item]));

  return lines.every((line) => {
    const item = byId.get(line.item_id);

    if (!item) {
      return false;
    }

    return (
      item.ordered_qty === Number(line.ordered_qty) &&
      item.unit_price === Number(line.unit_price) &&
      item.gst_pct === (line.gst_pct.trim() === "" ? 18 : Number(line.gst_pct)) &&
      (item.hsn_code ?? "") === line.hsn_code.trim()
    );
  });
}

/**
 * Create, edit and inspect purchase orders.
 *
 * Draft header/lines are diffed against a rolling baseline so a partial write
 * can be retried safely. Approval is the manual Safety Gate #1 and stays
 * admin-only, matching the RPC.
 */
export function PurchaseOrderDrawer({
  open,
  poId,
  startEditing = false,
  prefill = null,
  manufacturers,
  products,
  packagingMaterials,
  locations,
  canManage,
  onClose,
  onSaved,
  onChanged,
  onDeleted,
  onReceive,
}: PurchaseOrderDrawerProps) {
  const formId = useId();
  const router = useRouter();

  const [detail, setDetail] = useState<PurchaseOrderDetail | null>(null);
  const [loading, setLoading] = useState(poId !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [editing, setEditing] = useState(poId === null);
  const [poType, setPoType] = useState<PoType>("finished_goods");
  const [supplierId, setSupplierId] = useState(prefill?.supplierId ?? "");
  const [deliveryLocationId, setDeliveryLocationId] = useState(locations[0]?.id ?? "");
  const [orderDate, setOrderDate] = useState(todayIso());
  const [expectedDate, setExpectedDate] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>(() =>
    prefill
      ? [
          {
            ...emptyLine(),
            item_id: prefill.productId,
            ordered_qty: String(prefill.quantity),
          },
        ]
      : [emptyLine()],
  );

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [lineErrors, setLineErrors] = useState<Record<string, string>>({});

  const [suff, setSuff] = useState<FactoryPackagingSufficiency | null>(null);
  const [suffLoading, setSuffLoading] = useState(false);
  const [suffError, setSuffError] = useState<string | null>(null);

  const [pdfPending, setPdfPending] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [actionPending, setActionPending] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const itemsMutatedRef = useRef(false);
  const headerMutatedRef = useRef(false);
  /** What the admin saw when this edit session began (line-dirty intent). */
  const openedRef = useRef<PurchaseOrderDetail | null>(null);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hydrate = useCallback((loaded: PurchaseOrderDetail) => {
    openedRef.current = loaded;
    itemsMutatedRef.current = false;
    headerMutatedRef.current = false;
    setFieldErrors({});
    setLineErrors({});
    setError(null);
    setDetail(loaded);
    setPoType(loaded.po_type);
    setSupplierId(loaded.supplier_id);
    setDeliveryLocationId(loaded.delivery_location_id);
    setOrderDate(loaded.order_date);
    setExpectedDate(loaded.expected_delivery_date ?? "");
    setNotes(loaded.notes ?? "");
    setLines(linesFromDetail(loaded.items));
  }, []);

  useEffect(() => {
    if (!poId) {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    getPurchaseOrderDetail(poId)
      .then((result) => {
        if (cancelled) {
          return;
        }

        if (result.error || !result.data) {
          setLoadError(formatMasterError(result.error, "Could not load this purchase order."));
          return;
        }

        hydrate(result.data);
        setEditing(
          Boolean(startEditing) && result.data.status === "draft" && canManage,
        );
      })
      .catch((cause) => {
        if (cancelled) {
          return;
        }

        setLoadError(formatMasterError(cause, "Could not load this purchase order."));
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [poId, startEditing, canManage, reloadToken, hydrate]);

  useEffect(() => {
    if (!poId && !deliveryLocationId && locations.length > 0) {
      setDeliveryLocationId(locations[0].id);
    }
  }, [poId, deliveryLocationId, locations]);

  const items = poType === "finished_goods" ? products : packagingMaterials;
  const itemOptions = items as Array<{ id: string; name: string; is_active?: boolean }>;
  const itemLabel = (id: string): string => {
    const product = products.find((entry) => entry.id === id);

    if (product) {
      return `${product.sku_code} · ${product.name}`;
    }

    const material = packagingMaterials.find((entry) => entry.id === id);

    if (material) {
      return `${material.packaging_code} · ${material.name}`;
    }

    const detailItem = detail?.items.find((entry) => entry.item_id === id);

    return detailItem
      ? `${detailItem.item_code ?? ""} · ${detailItem.item_name ?? ""}`
      : "Unknown item";
  };

  const isFinishedGoods = poType === "finished_goods";

  // Debounced factory-packaging check for the current supplier + line mix.
  const sufficiencyKey = lines
    .map((line) => `${line.item_id}:${line.ordered_qty}`)
    .join("|");

  useEffect(() => {
    if (!editing || !isFinishedGoods || !supplierId) {
      setSuff(null);
      setSuffError(null);
      setSuffLoading(false);
      return;
    }

    const requirements = lines
      .filter(
        (line) =>
          line.item_id &&
          Number.isInteger(Number(line.ordered_qty)) &&
          Number(line.ordered_qty) > 0,
      )
      .map((line) => ({
        product_id: line.item_id,
        ordered_qty: Number(line.ordered_qty),
      }));

    if (requirements.length === 0) {
      setSuff(null);
      setSuffError(null);
      setSuffLoading(false);
      return;
    }

    setSuff(null);
    setSuffError(null);
    setSuffLoading(true);

    let cancelled = false;
    const timer = window.setTimeout(() => {
      checkFactoryPackagingSufficiency({ supplier_id: supplierId, items: requirements })
        .then((result) => {
          if (cancelled) {
            return;
          }

          if (result.error || !result.data) {
            setSuff(null);
            setSuffError(
              formatMasterError(result.error, "Could not check factory packaging."),
            );
            return;
          }

          setSuff(result.data);
          setSuffError(null);
        })
        .catch((cause) => {
          if (!cancelled) {
            setSuff(null);
            setSuffError(formatMasterError(cause, "Could not check factory packaging."));
          }
        })
        .finally(() => {
          if (!cancelled) {
            setSuffLoading(false);
          }
        });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // `lines` is read through the serialised key; price-only edits do not re-check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, isFinishedGoods, supplierId, sufficiencyKey]);

  const totals = calculatePoTotals(
    lines.map((line) => ({
      ordered_qty: Number(line.ordered_qty) || 0,
      unit_price: Number(line.unit_price) || 0,
      gst_pct: line.gst_pct.trim() === "" ? 18 : Number(line.gst_pct) || 0,
    })),
  );

  function updateLine(key: string, patch: Partial<LineDraft>): void {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  function addLine(): void {
    setLines((current) => [...current, emptyLine()]);
  }

  function removeLine(key: string): void {
    setLines((current) => (current.length <= 1 ? current : current.filter((line) => line.key !== key)));
  }

  function validate(): boolean {
    const errors: Record<string, string> = {};
    const rowErrors: Record<string, string> = {};

    if (!supplierId) {
      errors.supplier_id = "Choose a manufacturer.";
    }

    if (!deliveryLocationId) {
      errors.delivery_location_id = "Choose the delivery location.";
    }

    if (!isValidCalendarDate(orderDate)) {
      errors.order_date = "Order date must be a real calendar date.";
    }

    if (expectedDate && !isValidCalendarDate(expectedDate)) {
      errors.expected_delivery_date = "Expected delivery must be a real calendar date.";
    } else if (expectedDate && orderDate && expectedDate < orderDate) {
      errors.expected_delivery_date = "Expected delivery must be on or after the order date.";
    }

    if (lines.length === 0) {
      errors.items = "Add at least one line item.";
    }

    if (notes.trim().length > 2000) {
      errors.notes = "Notes must be 2,000 characters or fewer.";
    }

    const seen = new Set<string>();

    for (const [index, line] of lines.entries()) {
      if (!line.item_id) {
        rowErrors[line.key] = `Line ${index + 1}: choose an item.`;
        continue;
      }

      if (seen.has(line.item_id)) {
        rowErrors[line.key] = `Line ${index + 1}: this item is already on the order.`;
        continue;
      }

      seen.add(line.item_id);

      const quantityValue = Number(line.ordered_qty);
      const priceValue = Number(line.unit_price);
      const gstValue = line.gst_pct.trim() === "" ? 18 : Number(line.gst_pct);

      if (!Number.isInteger(quantityValue) || quantityValue <= 0) {
        rowErrors[line.key] = `Line ${index + 1}: quantity must be a whole number above zero.`;
        continue;
      }

      if (!Number.isFinite(priceValue) || priceValue < 0) {
        rowErrors[line.key] = `Line ${index + 1}: rate must be zero or more.`;
        continue;
      }

      if (priceValue > 99_999_999.99 || !hasAtMostTwoDecimals(priceValue)) {
        rowErrors[line.key] = `Line ${index + 1}: rate allows at most 2 decimals.`;
        continue;
      }

      if (!Number.isFinite(gstValue) || gstValue < 0 || gstValue > 100) {
        rowErrors[line.key] = `Line ${index + 1}: GST must be between 0 and 100.`;
        continue;
      }

      if (!hasAtMostTwoDecimals(gstValue)) {
        rowErrors[line.key] = `Line ${index + 1}: GST allows at most 2 decimals.`;
        continue;
      }

      if (line.hsn_code.trim().length > 20) {
        rowErrors[line.key] = `Line ${index + 1}: HSN must be 20 characters or fewer.`;
      }
    }

    if (Object.keys(rowErrors).length > 0) {
      errors.items = "Fix the highlighted line items.";
    }

    if (!detail) {
      const parsed = createPurchaseOrderSchema.safeParse({
        po_type: "finished_goods",
        supplier_id: supplierId,
        delivery_location_id: deliveryLocationId,
        order_date: orderDate,
        expected_delivery_date: expectedDate || null,
        notes: notes.trim() || null,
        items: lines.map(toItemPayload),
      });

      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const [first] = issue.path;

          if (first === "items" || typeof first === "number") {
            continue;
          }

          const key = String(first);

          if (!errors[key]) {
            errors[key] = issue.message;
          }
        }
      }
    }

    setFieldErrors(errors);
    setLineErrors(rowErrors);

    if (Object.keys(errors).length > 0 || Object.keys(rowErrors).length > 0) {
      setError("Check the highlighted fields and try again.");
      return false;
    }

    return true;
  }

  async function handleCreate(): Promise<void> {
    const result = await createPurchaseOrder({
      po_type: "finished_goods",
      supplier_id: supplierId,
      delivery_location_id: deliveryLocationId,
      order_date: orderDate,
      expected_delivery_date: expectedDate || null,
      notes: notes.trim() || null,
      items: lines.map(toItemPayload),
    });

    if (result.error || !result.data) {
      setError(
        formatMasterError(result.error, "Could not create the purchase order. Please try again."),
      );
      return;
    }

    hydrate(result.data);
    setEditing(false);
    setNotice("Draft created. Approve it to pass Safety Gate #1.");
    onSaved(result.data);
    router.refresh();
  }

  async function handleUpdate(): Promise<void> {
    const baseline = detail;

    if (!baseline) {
      setError("Purchase order details are still loading.");
      return;
    }

    const activeId = baseline.id;
    const opened = openedRef.current ?? baseline;
    // Intent is measured against what the admin opened, not against the
    // header response (which may already contain another admin's newer lines).
    const linesDirty = !sameLineItems(opened.items, lines);
    let latest = baseline;
    const header: UpdateDraftPurchaseOrderInput = {};

    if (orderDate !== baseline.order_date) {
      header.order_date = orderDate;
    }

    const expectedValue = expectedDate || null;

    if (expectedValue !== baseline.expected_delivery_date) {
      header.expected_delivery_date = expectedValue;
    }

    if (deliveryLocationId !== baseline.delivery_location_id) {
      header.delivery_location_id = deliveryLocationId;
    }

    const notesValue = notes.trim() || null;

    if (notesValue !== baseline.notes) {
      header.notes = notesValue;
    }

    // A previous header write may have committed even though its follow-up
    // reload failed. Send the full current header so a revert still reconciles.
    if (Object.keys(header).length === 0 && headerMutatedRef.current) {
      header.order_date = orderDate;
      header.expected_delivery_date = expectedValue;
      header.delivery_location_id = deliveryLocationId;
      header.notes = notesValue;
    }

    if (Object.keys(header).length > 0) {
      // Intent is recorded before the await: the write can commit even when the
      // follow-up detail reload fails, and the retry must still reconcile it.
      headerMutatedRef.current = true;
      const headerResult = await updateDraftPurchaseOrder(activeId, header);

      if (headerResult.error || !headerResult.data) {
        setError(
          formatMasterError(headerResult.error, "Could not update the purchase order."),
        );
        return;
      }

      headerMutatedRef.current = false;
      latest = headerResult.data;
      setDetail(latest);
      onChanged(latest);
    }

    if (linesDirty || itemsMutatedRef.current) {
      itemsMutatedRef.current = true;
      const itemsResult = await replaceDraftPurchaseOrderItems(activeId, lines.map(toItemPayload));

      if (itemsResult.error || !itemsResult.data) {
        setError(
          formatMasterError(itemsResult.error, "Could not update the purchase order lines."),
        );
        return;
      }

      latest = itemsResult.data;
      itemsMutatedRef.current = false;
      setDetail(latest);
      onChanged(latest);
    }

    hydrate(latest);
    setEditing(false);
    setNotice("Draft updated.");
    router.refresh();
  }

  function beginEdit(): void {
    if (!detail) {
      return;
    }

    openedRef.current = detail;
    headerMutatedRef.current = false;
    itemsMutatedRef.current = false;
    setError(null);
    setLineErrors({});
    setFieldErrors({});
    setEditing(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();

    if (pending) {
      return;
    }

    setError(null);
    setNotice(null);

    if (!validate()) {
      return;
    }

    setPending(true);

    try {
      if (detail) {
        await handleUpdate();
      } else {
        await handleCreate();
      }
    } catch (cause) {
      if (!mountedRef.current) {
        return;
      }

      setError(
        formatMasterError(cause, "Could not save the purchase order. Please try again."),
      );
    } finally {
      if (mountedRef.current) {
        setPending(false);
      }
    }
  }

  async function handlePdf(): Promise<void> {
    if (!detail) {
      return;
    }

    setPdfPending(true);
    setError(null);

    try {
      const result = await getPurchaseOrderPrintData(detail.id);

      if (result.error || !result.data) {
        setError(formatMasterError(result.error, "Could not prepare the purchase order PDF."));
        return;
      }

      await downloadPurchaseOrderPdf(result.data);
    } catch (cause) {
      setError(formatMasterError(cause, "Could not generate the purchase order PDF."));
    } finally {
      setPdfPending(false);
    }
  }

  async function runAction(
    action: "approve" | "send" | "cancel" | "delete",
  ): Promise<void> {
    if (!detail || !canManage) {
      return;
    }

    if (action === "approve") {
      const confirmed = window.confirm(
        `Approve ${detail.po_number}? This is Safety Gate #1 and releases the draft as an official order.`,
      );

      if (!confirmed) {
        return;
      }
    }

    if (action === "send") {
      const confirmed = window.confirm(
        `Mark ${detail.po_number} as sent to ${detail.supplier_name ?? "the supplier"}?`,
      );

      if (!confirmed) {
        return;
      }
    }

    if (action === "delete") {
      const confirmed = window.confirm(
        `Delete draft ${detail.po_number}? This cannot be undone.`,
      );

      if (!confirmed) {
        return;
      }
    }

    if (action === "cancel" && !cancelReason.trim()) {
      setError("A cancellation reason is required.");
      return;
    }

    setActionPending(action);
    setError(null);
    setNotice(null);

    try {
      if (action === "delete") {
        const result = await deleteDraftPurchaseOrder(detail.id);

        if (result.error || !result.data) {
          setError(formatMasterError(result.error, "Could not delete the purchase order."));
          return;
        }

        onDeleted(result.data.id);
        router.refresh();
        onClose();
        return;
      }

      const result =
        action === "approve"
          ? await approvePurchaseOrder(detail.id)
          : action === "send"
            ? await markPurchaseOrderSent(detail.id)
            : await cancelPurchaseOrder(detail.id, cancelReason.trim());

      if (result.error || !result.data) {
        setError(
          formatMasterError(
            result.error,
            action === "approve"
              ? "Could not approve the purchase order."
              : action === "send"
                ? "Could not mark the purchase order as sent."
                : "Could not cancel the purchase order.",
          ),
        );
        return;
      }

      setDetail(result.data);
      onChanged(result.data);
      setCancelOpen(false);
      setCancelReason("");
      setNotice(
        action === "approve"
          ? "Purchase order approved (Gate 1)."
          : action === "send"
            ? "Purchase order marked as sent."
            : "Purchase order cancelled.",
      );
      router.refresh();
    } catch (cause) {
      setError(
        formatMasterError(cause, "Could not update the purchase order. Please try again."),
      );
    } finally {
      if (mountedRef.current) {
        setActionPending(null);
      }
    }
  }

  const allLinesValid = lines.every((line) => line.item_id);
  const canEditDraft = canManage && detail?.status === "draft";
  const sufficiencyShortages = (suff?.lines ?? []).filter((line) => line.shortage_qty > 0);

  const title = detail
    ? `PO ${detail.po_number}`
    : editing
      ? "New purchase order"
      : "Purchase order";

  return (
    <SlideOverDrawer
      open={open}
      onClose={() => {
        if (!pending && !actionPending) {
          onClose();
        }
      }}
      closeDisabled={pending || actionPending !== null}
      size="lg"
      eyebrow="Buying · Purchase orders"
      title={title}
      description={
        detail
          ? `${PO_TYPE_LABELS[detail.po_type]} · ${detail.supplier_name ?? "Supplier"}`
          : "Raise a finished-goods purchase order for a manufacturer. Approval is a manual admin gate."
      }
      footer={
        editing ? (
          <>
            <Button
              variant="secondary"
              onClick={() => {
                if (detail) {
                  setEditing(false);
                  hydrate(detail);
                } else {
                  onClose();
                }
              }}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" form={formId} disabled={pending}>
              {pending ? "Saving…" : detail ? "Save draft" : "Create purchase order"}
            </Button>
          </>
        ) : (
          <Button
            variant="secondary"
            onClick={onClose}
            disabled={pending || actionPending !== null}
          >
            Close
          </Button>
        )
      }
    >
      {loading ? (
        <div className="space-y-4" aria-busy="true">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="space-y-2">
              <div className="h-3 w-24 animate-pulse rounded bg-canvas motion-reduce:animate-none" />
              <div className="h-9 w-full animate-pulse rounded-control bg-canvas motion-reduce:animate-none" />
            </div>
          ))}
          <span className="sr-only">Loading purchase order…</span>
        </div>
      ) : loadError ? (
        <div className="space-y-3">
          <InlineNotice tone="critical" title="Could not load this purchase order">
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
      ) : editing ? (
        <form id={formId} onSubmit={handleSubmit} className="space-y-5" noValidate>
          {error ? (
            <InlineNotice tone="critical" title="Could not save the purchase order">
              {error}
            </InlineNotice>
          ) : null}

          {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

          <fieldset disabled={pending} className="m-0 min-w-0 space-y-5 border-0 p-0">
            <DrawerSection
              title="Order details"
              description="Finished-goods orders go to a manufacturer and deliver to the Main Office."
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Manufacturer"
                  htmlFor={`${formId}-supplier`}
                  required
                  error={fieldErrors.supplier_id}
                >
                  <SelectInput
                    id={`${formId}-supplier`}
                    value={supplierId}
                    onChange={(event) => setSupplierId(event.target.value)}
                    disabled={Boolean(detail)}
                  >
                    <option value="">Select manufacturer</option>
                    {manufacturers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                        {supplier.is_active ? "" : " (inactive)"}
                      </option>
                    ))}
                    {detail?.supplier_id &&
                    !manufacturers.some((supplier) => supplier.id === detail.supplier_id) ? (
                      <option value={detail.supplier_id}>
                        {detail.supplier_name ?? "Current manufacturer"}
                      </option>
                    ) : null}
                    {!detail && supplierId &&
                    !manufacturers.some((supplier) => supplier.id === supplierId) ? (
                      <option value={supplierId}>Selected manufacturer</option>
                    ) : null}
                  </SelectInput>
                </FormField>

                <FormField
                  label="Delivery location"
                  htmlFor={`${formId}-delivery`}
                  required
                  error={fieldErrors.delivery_location_id}
                >
                  <SelectInput
                    id={`${formId}-delivery`}
                    value={deliveryLocationId}
                    onChange={(event) => setDeliveryLocationId(event.target.value)}
                  >
                    <option value="">Select location</option>
                    {locations.map((location) => (
                      <option key={location.id} value={location.id}>
                        {location.name}
                      </option>
                    ))}
                    {detail &&
                    !locations.some((location) => location.id === detail.delivery_location_id) ? (
                      <option value={detail.delivery_location_id}>
                        {detail.delivery_location_name ?? "Current delivery location"}
                      </option>
                    ) : null}
                  </SelectInput>
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  label="Order date"
                  htmlFor={`${formId}-order-date`}
                  required
                  error={fieldErrors.order_date}
                >
                  <TextInput
                    id={`${formId}-order-date`}
                    type="date"
                    className="tnum"
                    value={orderDate}
                    onChange={(event) => setOrderDate(event.target.value)}
                  />
                </FormField>

                <FormField
                  label="Expected delivery"
                  htmlFor={`${formId}-expected`}
                  error={fieldErrors.expected_delivery_date}
                >
                  <TextInput
                    id={`${formId}-expected`}
                    type="date"
                    className="tnum"
                    value={expectedDate}
                    onChange={(event) => setExpectedDate(event.target.value)}
                  />
                </FormField>
              </div>

              <FormField label="Notes" htmlFor={`${formId}-notes`} error={fieldErrors.notes}>
                <TextArea
                  id={`${formId}-notes`}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Optional instructions for the manufacturer."
                  maxLength={2000}
                  rows={2}
                />
              </FormField>
            </DrawerSection>

            <DrawerSection
              title="Line items"
              description="Quantities and rates feed the system-owned subtotal, GST and rounded total."
            >
              <div className="space-y-2">
                <div className="hidden grid-cols-[minmax(0,1fr)_78px_96px_64px_76px_32px] items-center gap-2 px-1 text-[10px] font-medium uppercase tracking-wider text-muted sm:grid">
                  <span>Product</span>
                  <span>Qty</span>
                  <span>Rate (₹)</span>
                  <span>GST %</span>
                  <span>HSN</span>
                  <span className="sr-only">Remove</span>
                </div>

                {lines.map((line, index) => (
                  <div key={line.key} className="space-y-1">
                    <div className="grid grid-cols-2 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_78px_96px_64px_76px_32px]">
                      <SelectInput
                        aria-label={`Product for line ${index + 1}`}
                        className="col-span-2 sm:col-span-1"
                        value={line.item_id}
                        onChange={(event) =>
                          updateLine(line.key, { item_id: event.target.value })
                        }
                      >
                        <option value="">Select product</option>
                        {itemOptions.map((item) => (
                          <option
                            key={item.id}
                            value={item.id}
                            disabled={lines.some(
                              (other) =>
                                other.key !== line.key && other.item_id === item.id,
                            )}
                          >
                            {itemLabel(item.id)}
                            {item.is_active === false ? " (inactive)" : ""}
                          </option>
                        ))}
                        {detail &&
                        line.item_id &&
                        !itemOptions.some((item) => item.id === line.item_id) ? (
                          <option value={line.item_id}>{itemLabel(line.item_id)}</option>
                        ) : null}
                      </SelectInput>
                      <TextInput
                        aria-label={`Quantity for line ${index + 1}`}
                        type="number"
                        min={1}
                        step={1}
                        inputMode="numeric"
                        className="tnum"
                        value={line.ordered_qty}
                        onChange={(event) =>
                          updateLine(line.key, { ordered_qty: event.target.value })
                        }
                      />
                      <TextInput
                        aria-label={`Rate for line ${index + 1}`}
                        type="number"
                        min={0}
                        step="0.01"
                        inputMode="decimal"
                        className="tnum"
                        value={line.unit_price}
                        onChange={(event) =>
                          updateLine(line.key, { unit_price: event.target.value })
                        }
                      />
                      <TextInput
                        aria-label={`GST percentage for line ${index + 1}`}
                        type="number"
                        min={0}
                        max={100}
                        step="0.01"
                        inputMode="decimal"
                        className="tnum"
                        value={line.gst_pct}
                        onChange={(event) =>
                          updateLine(line.key, { gst_pct: event.target.value })
                        }
                      />
                      <TextInput
                        aria-label={`HSN code for line ${index + 1}`}
                        value={line.hsn_code}
                        onChange={(event) =>
                          updateLine(line.key, { hsn_code: event.target.value })
                        }
                        maxLength={20}
                        className="tnum"
                        placeholder="HSN"
                      />
                      <button
                        type="button"
                        onClick={() => removeLine(line.key)}
                        disabled={lines.length <= 1}
                        aria-label={`Remove line ${index + 1}`}
                        className="grid size-9 place-items-center rounded-control border border-hairline text-muted transition-colors hover:border-status-critical-line hover:text-status-critical disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <TrashBinMinimalisticIcon aria-hidden="true" size={15} />
                      </button>
                    </div>
                    {lineErrors[line.key] ? (
                      <p className="text-[11px] leading-5 text-status-critical">
                        {lineErrors[line.key]}
                      </p>
                    ) : null}
                  </div>
                ))}

                <Button
                  variant="secondary"
                  size="sm"
                  leadingIcon={AddIcon}
                  onClick={addLine}
                  disabled={itemOptions.length <= lines.length}
                >
                  Add line item
                </Button>

                {fieldErrors.items ? (
                  <p className="text-[11px] leading-5 text-status-critical">
                    {fieldErrors.items}
                  </p>
                ) : null}
              </div>

              <div className="rounded-control border border-hairline bg-canvas p-3">
                <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <TotalMetric label="Subtotal" value={formatInr(totals.subtotal)} />
                  <TotalMetric label="GST" value={formatInr(totals.tax)} />
                  <TotalMetric label="Round off" value={formatInr(totals.roundOff)} />
                  <TotalMetric label="Total" value={formatInr(totals.total)} strong />
                </dl>
                <p className="mt-2 border-t border-hairline pt-2 text-[10px] text-muted">
                  Preview only — the database recalculates totals when the order is saved.
                </p>
              </div>
            </DrawerSection>

            <DrawerSection
              title="Factory packaging check"
              description="Required packaging is expanded from each product's BOM and compared with the manufacturer's factory stock."
            >
              {suffLoading ? (
                <InlineNotice tone="neutral" title="Checking factory packaging…">
                  Comparing the selected products with the factory warehouse.
                </InlineNotice>
              ) : suffError ? (
                <InlineNotice tone="warning" title="Packaging check unavailable">
                  {suffError}
                </InlineNotice>
              ) : suff ? (
                suff.has_shortage ? (
                  <InlineNotice
                    tone="critical"
                    title={`Shortage at ${suff.factory_location_name ?? suff.supplier_name ?? "factory"}`}
                  >
                    <p className="tnum">
                      {sufficiencyShortages
                        .map(
                          (line) =>
                            `${line.shortage_qty} ${line.name ?? line.packaging_code ?? "packaging"}`,
                        )
                        .join(" · ") || "Packaging stock is short for this order."}
                    </p>
                    <ul className="mt-2 space-y-1 text-[11px]">
                      {sufficiencyShortages.map((line) => (
                        <li key={line.packaging_material_id} className="tnum">
                          {line.packaging_code ?? "Material"}: required {line.required_qty}, at
                          factory {line.factory_available_qty}, Main Office{" "}
                          {line.main_office_available_qty}
                        </li>
                      ))}
                    </ul>
                  </InlineNotice>
                ) : (
                  <InlineNotice tone="healthy" title="Factory packaging is sufficient">
                    Every material required by this order is available at the factory.
                  </InlineNotice>
                )
              ) : (
                <p className="text-[11px] leading-5 text-muted">
                  Select a manufacturer and line items to run the check.
                </p>
              )}
            </DrawerSection>
          </fieldset>
        </form>
      ) : detail ? (
        <div className="space-y-5">
          {error ? (
            <InlineNotice tone="critical" title="Could not update the purchase order">
              {error}
            </InlineNotice>
          ) : null}

          {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill
                  tone={PO_STATUS_TONES[detail.status]}
                  label={PO_STATUS_LABELS[detail.status]}
                />
                <MasterBadge>{PO_TYPE_LABELS[detail.po_type]}</MasterBadge>
              </div>
              <p className="text-[11px] text-muted">
                Created {formatDateOnly(detail.created_at)}
                {detail.created_by_name ? ` by ${detail.created_by_name}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canEditDraft ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setNotice(null);
                    beginEdit();
                  }}
                  disabled={pending || actionPending !== null}
                >
                  Edit draft
                </Button>
              ) : null}
              {onReceive &&
              (detail.status === "sent" || detail.status === "partially_received") ? (
                <Button
                  size="sm"
                  leadingIcon={ClipboardCheckIcon}
                  onClick={() => onReceive(detail.id)}
                  disabled={pending || actionPending !== null}
                >
                  Log GRN / Receive Stock
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={DownloadMinimalisticIcon}
                onClick={() => void handlePdf()}
                disabled={pdfPending || actionPending !== null}
              >
                {pdfPending ? "Preparing…" : "Download PO PDF"}
              </Button>
            </div>
          </div>

          <DrawerSection
            title="Order information"
            description="Header fields freeze once the order leaves draft."
          >
            <dl className="grid grid-cols-2 gap-3 text-[12px] sm:grid-cols-3">
              <Detail label="Supplier" value={detail.supplier_name ?? "—"} />
              <Detail label="Delivery" value={detail.delivery_location_name ?? "—"} />
              <Detail
                label="Status"
                value={PO_STATUS_LABELS[detail.status]}
              />
              <Detail label="Order date" value={formatDateOnly(detail.order_date)} />
              <Detail
                label="Expected delivery"
                value={formatDateOnly(detail.expected_delivery_date)}
              />
              <Detail label="Items" value={String(detail.item_count)} />
            </dl>
            {detail.notes ? (
              <p className="rounded-control border border-hairline bg-canvas px-3 py-2 text-[12px] leading-5 text-muted">
                {detail.notes}
              </p>
            ) : null}
          </DrawerSection>

          <DrawerSection
            title="Line items"
            description="Quantities, rates and GST captured at order time."
          >
            <div className="overflow-auto rounded-control border border-hairline">
              <table className="w-full min-w-[560px] border-collapse text-[12px]">
                <caption className="sr-only">Purchase order items</caption>
                <thead className="bg-surface">
                  <tr className="border-b border-hairline">
                    {["#", "Item", "Qty", "Rate", "GST", "Total"].map((heading, index) => (
                      <th
                        key={heading}
                        scope="col"
                        className={cx(
                          "whitespace-nowrap px-3 py-2 text-[10px] font-medium uppercase tracking-wider text-muted",
                          index >= 2 ? "text-end" : "text-start",
                        )}
                      >
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {detail.items.map((item, index) => (
                    <tr key={item.id} className="border-b border-hairline/70 last:border-b-0">
                      <td className="px-3 py-2 text-muted">{index + 1}</td>
                      <td className="px-3 py-2">
                        <p className="font-medium text-ink">{item.item_name ?? "—"}</p>
                        <p className="tnum text-[11px] text-muted">
                          {item.item_code ?? "—"}
                          {item.hsn_code ? ` · HSN ${item.hsn_code}` : ""}
                        </p>
                      </td>
                      <td className="tnum px-3 py-2 text-end text-ink">{item.ordered_qty}</td>
                      <td className="tnum px-3 py-2 text-end text-ink">
                        {formatInr(item.unit_price)}
                      </td>
                      <td className="tnum px-3 py-2 text-end text-muted">{item.gst_pct}%</td>
                      <td className="tnum px-3 py-2 text-end font-medium text-ink">
                        {formatInr(item.line_total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <dl className="ms-auto grid max-w-xs grid-cols-2 gap-2 text-[12px]">
              <dt className="text-muted">Subtotal</dt>
              <dd className="tnum text-end text-ink">{formatInr(detail.subtotal_amount)}</dd>
              <dt className="text-muted">GST</dt>
              <dd className="tnum text-end text-ink">{formatInr(detail.tax_amount)}</dd>
              <dt className="text-muted">Round off</dt>
              <dd className="tnum text-end text-ink">{formatInr(detail.round_off_amount)}</dd>
              <dt className="font-medium text-ink">Total</dt>
              <dd className="tnum text-end font-semibold text-ink">
                {formatInr(detail.total_amount)}
              </dd>
            </dl>
          </DrawerSection>

          <DrawerSection
            title="Safety gate & release"
            description="Approval is manual and admin-only. Released orders are immutable apart from receiving."
          >
            {detail.status === "draft" ? (
              <InlineNotice tone="warning" title="Draft — awaiting Gate 1 approval">
                This order is not official until an admin approves it. Approval requires at least
                one line item.
              </InlineNotice>
            ) : detail.status === "approved" ? (
              <InlineNotice tone="healthy" title="Approved">
                Approved
                {detail.approved_by_name ? ` by ${detail.approved_by_name}` : ""}
                {detail.approved_at ? ` on ${formatDateOnly(detail.approved_at)}` : ""}. Mark it as
                sent once it has been shared with the manufacturer.
              </InlineNotice>
            ) : detail.status === "sent" ? (
              <InlineNotice tone="neutral" title="Sent to manufacturer">
                Awaiting goods receipt. Receiving is handled in the GRN flow (Gate 2).
              </InlineNotice>
            ) : detail.status === "partially_received" ? (
              <InlineNotice tone="warning" title="Partially received">
                Receiving is in progress; only the GRN flow can close this order.
              </InlineNotice>
            ) : detail.status === "closed" ? (
              <InlineNotice tone="healthy" title="Closed">
                This purchase order is fully received and closed.
              </InlineNotice>
            ) : (
              <InlineNotice tone="critical" title="Cancelled">
                {detail.cancellation_reason ?? "This purchase order was cancelled."}
              </InlineNotice>
            )}

            {!canManage ? (
              <p className="text-[11px] leading-5 text-muted">
                Only admins can approve, release or cancel purchase orders.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {detail.status === "draft" ? (
                  <Button
                    onClick={() => void runAction("approve")}
                    disabled={pending || actionPending !== null}
                  >
                    {actionPending === "approve" ? "Approving…" : "Approve PO"}
                  </Button>
                ) : null}

                {detail.status === "approved" ? (
                  <Button
                    onClick={() => void runAction("send")}
                    disabled={pending || actionPending !== null}
                  >
                    {actionPending === "send" ? "Marking…" : "Mark as Sent"}
                  </Button>
                ) : null}

                {canCancelPo(detail.status) ? (
                  <Button
                    variant="secondary"
                    onClick={() => setCancelOpen((current) => !current)}
                    disabled={pending || actionPending !== null}
                  >
                    Cancel PO
                  </Button>
                ) : null}

                {detail.status === "draft" ? (
                  <Button
                    variant="ghost"
                    onClick={() => void runAction("delete")}
                    disabled={pending || actionPending !== null}
                  >
                    {actionPending === "delete" ? "Deleting…" : "Delete draft"}
                  </Button>
                ) : null}
              </div>
            )}

            {cancelOpen && canManage ? (
              <div className="space-y-2 rounded-control border border-hairline bg-canvas p-3">
                <FormField
                  label="Cancellation reason"
                  htmlFor={`${formId}-cancel-reason`}
                  required
                  hint="Stored on the PO for the audit trail."
                >
                  <TextInput
                    id={`${formId}-cancel-reason`}
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    maxLength={500}
                    placeholder="Why is this order being cancelled?"
                  />
                </FormField>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void runAction("cancel")}
                    disabled={actionPending !== null || !cancelReason.trim()}
                  >
                    {actionPending === "cancel" ? "Cancelling…" : "Confirm cancellation"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCancelOpen(false);
                      setCancelReason("");
                    }}
                  >
                    Keep order
                  </Button>
                </div>
              </div>
            ) : null}
          </DrawerSection>
        </div>
      ) : null}
    </SlideOverDrawer>
  );
}

function TotalMetric({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="space-y-0.5">
      <dt className="text-[10px] font-medium uppercase tracking-wider text-muted">{label}</dt>
      <dd className={cx("tnum text-sm", strong ? "font-semibold text-ink" : "text-ink")}>
        {value}
      </dd>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-[10px] font-medium uppercase tracking-wider text-muted">{label}</dt>
      <dd className="text-[12px] text-ink">{value}</dd>
    </div>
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

