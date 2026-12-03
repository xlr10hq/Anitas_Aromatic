"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { BoxMinimalisticIcon, TagHorizontalIcon } from "@solar-icons/react/bold-duotone";
import { MagnifierSlashIcon, PenIcon, AddIcon } from "@solar-icons/react/linear";

import { ActiveIndicator, MasterBadge } from "@/components/masters/badges";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn, type DataTableTab } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField, SelectInput, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { formatMasterError } from "@/lib/format-master-error";
import {
  PACKAGING_CATEGORY_LABELS,
  PACKAGING_CATEGORY_OPTIONS,
  PACKAGING_FILTER_CATEGORIES,
  SUPPLIER_TYPE_LABELS,
} from "@/lib/masters";
import {
  createPackagingMaterial,
  togglePackagingMaterialActive,
  updatePackagingMaterial,
} from "@/modules/masters/packaging";
import type { PackagingMaterialListItem, SupplierListItem } from "@/modules/masters/types";
import type { PackagingCategory } from "@/types/database";

const TABS: readonly DataTableTab<PackagingMaterialListItem>[] = [
  { id: "all", label: "All" },
  ...PACKAGING_FILTER_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    predicate: (row: PackagingMaterialListItem) => row.category === category.id,
  })),
];

function getSearchText(row: PackagingMaterialListItem): string {
  return [
    row.packaging_code,
    row.name,
    PACKAGING_CATEGORY_LABELS[row.category],
    row.unit_of_measure,
    String(row.reorder_point),
    row.default_supplier_name,
  ]
    .filter(Boolean)
    .join(" ");
}

export interface PackagingScreenProps {
  initialRows: PackagingMaterialListItem[];
  initialSuppliers: SupplierListItem[];
  /** Sanitized message when the supplier picker list failed to load. */
  initialSupplierError: string | null;
  initialError: string | null;
  canManage: boolean;
}

type DrawerState =
  | { mode: "create" }
  | { mode: "edit"; row: PackagingMaterialListItem }
  | null;

export function PackagingScreen({
  initialRows,
  initialSuppliers,
  initialSupplierError,
  initialError,
  canManage,
}: PackagingScreenProps) {
  const [rows, setRows] = useState(initialRows);
  const [suppliers] = useState(initialSuppliers);
  const [supplierError] = useState(initialSupplierError);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [pendingToggleId, setPendingToggleId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const columns: DataTableColumn<PackagingMaterialListItem>[] = [
    {
      id: "code",
      header: "Packaging Code",
      cell: (row) => (
        <span className="tnum text-[13px] font-medium uppercase text-ink">
          {row.packaging_code}
        </span>
      ),
    },
    {
      id: "name",
      header: "Material Name",
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-2">
          <span className="block max-w-[220px] truncate text-[13px] font-medium text-ink">
            {row.name}
          </span>
          <MasterBadge>{PACKAGING_CATEGORY_LABELS[row.category]}</MasterBadge>
        </div>
      ),
    },
    {
      id: "uom",
      header: "UoM",
      cell: (row) => <span className="text-[13px] text-muted">{row.unit_of_measure}</span>,
    },
    {
      id: "reorder",
      header: "Reorder Alert Level",
      align: "end",
      cell: (row) =>
        row.reorder_point > 0 ? (
          <div className="flex items-center justify-end gap-2">
            <span className="tnum text-[13px] text-ink">
              ≤ {row.reorder_point} {row.unit_of_measure}
            </span>
            <StatusPill tone="warning" label="Alert" />
          </div>
        ) : (
          <StatusPill tone="neutral" label="Not set" />
        ),
    },
    {
      id: "supplier",
      header: "Primary Supplier",
      cell: (row) => (
        <span className="block max-w-[200px] truncate text-[13px] text-muted">
          {row.default_supplier_name ?? "—"}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => <ActiveIndicator active={row.is_active} />,
    },
  ];

  if (canManage) {
    columns.push({
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setDrawer({ mode: "edit", row });
            }}
            aria-label={`Edit ${row.name}`}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
          >
            <PenIcon aria-hidden="true" size={14} />
            Edit
          </button>
          <button
            type="button"
            onClick={() => handleToggle(row)}
            disabled={pendingToggleId === row.id}
            className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink disabled:opacity-50"
          >
            {pendingToggleId === row.id ? "Saving…" : row.is_active ? "Deactivate" : "Activate"}
          </button>
        </div>
      ),
    });
  }

  function openCreate() {
    setNotice(null);
    setDrawer({ mode: "create" });
  }

  function handleSaved(saved: PackagingMaterialListItem, mode: "create" | "edit") {
    setRows((current) => {
      const next =
        mode === "create"
          ? [...current, saved]
          : current.map((row) => (row.id === saved.id ? saved : row));

      return next.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    });
    setDrawer(null);
    setError(null);
    setNotice(mode === "create" ? "Packaging material added." : "Packaging material updated.");
  }

  async function handleToggle(row: PackagingMaterialListItem) {
    setPendingToggleId(row.id);
    setNotice(null);
    setActionError(null);

    try {
      const result = await togglePackagingMaterialActive(row.id, !row.is_active);

      if (result.error || !result.data) {
        setActionError(
          formatMasterError(
            result.error,
            "Could not change the packaging material status. Please try again.",
          ),
        );
        return;
      }

      const saved = result.data;
      setRows((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      setNotice(saved.is_active ? "Packaging material activated." : "Packaging material deactivated.");
    } catch (error) {
      setActionError(
        formatMasterError(
          error,
          "Could not change the packaging material status. Please try again.",
        ),
      );
    } finally {
      setPendingToggleId(null);
    }
  }

  const emptyState =
    rows.length === 0 ? (
      <EmptyState
        icon={TagHorizontalIcon}
        title="No packaging materials yet"
        description="Add bottles, caps, labels or outer boxes so purchase orders and stock balances can track them."
        action={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Packaging Material
            </Button>
          ) : undefined
        }
      />
    ) : (
      <EmptyState
        icon={MagnifierSlashIcon}
        title="No packaging materials match"
        description="Try a different category chip or search term."
      />
    );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Packaging Materials"
        description="Bottles, caps, labels and outer boxes, with a primary supplier and reorder level used by procurement."
        actions={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Packaging Material
            </Button>
          ) : null
        }
      />

      {error ? (
        <InlineNotice tone="critical" title="Could not load packaging materials">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      {actionError ? (
        <InlineNotice tone="critical" title="Could not update the packaging material">
          {actionError}
        </InlineNotice>
      ) : null}

      {supplierError ? (
        <InlineNotice tone="warning" title="Supplier list unavailable">
          {supplierError} You can still edit packaging records, but the primary supplier picker
          may be incomplete.
        </InlineNotice>
      ) : null}

      <DataTable
        label="Packaging materials"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getSearchText={getSearchText}
        searchPlaceholder="Search by code, name, category or supplier"
        tabs={TABS}
        defaultTabId="all"
        tabVariant="pills"
        emptyState={emptyState}
      />

      {drawer ? (
        <PackagingDrawer
          key={drawer.mode === "edit" ? drawer.row.id : "new"}
          open
          row={drawer.mode === "edit" ? drawer.row : null}
          suppliers={suppliers}
          supplierError={supplierError}
          onClose={() => setDrawer(null)}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}

interface PackagingDrawerProps {
  open: boolean;
  row: PackagingMaterialListItem | null;
  suppliers: SupplierListItem[];
  supplierError: string | null;
  onClose: () => void;
  onSaved: (row: PackagingMaterialListItem, mode: "create" | "edit") => void;
}

function PackagingDrawer({
  open,
  row,
  suppliers,
  supplierError,
  onClose,
  onSaved,
}: PackagingDrawerProps) {
  const formId = useId();
  const codeId = useId();
  const nameId = useId();
  const categoryId = useId();
  const uomId = useId();
  const reorderId = useId();
  const supplierId = useId();
  const activeId = useId();
  const isEdit = row !== null;
  const mountedRef = useRef(true);
  const savedRef = useRef(false);

  const [packagingCode, setPackagingCode] = useState(row?.packaging_code ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [category, setCategory] = useState<PackagingCategory>(row?.category ?? "bottle");
  const [unitOfMeasure, setUnitOfMeasure] = useState(row?.unit_of_measure ?? "pcs");
  const [reorderLevel, setReorderLevel] = useState(row ? String(row.reorder_point) : "0");
  const [defaultSupplierId, setDefaultSupplierId] = useState(row?.default_supplier_id ?? "");
  const [isActive, setIsActive] = useState(row?.is_active ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingRef = useRef(pending);
  pendingRef.current = pending;

  const handleClose = useCallback(() => {
    if (pendingRef.current) {
      return;
    }
    onClose();
  }, [onClose]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!packagingCode.trim()) {
      setError("Packaging code is required.");
      return;
    }

    if (!name.trim()) {
      setError("Material name is required.");
      return;
    }

    const reorderRaw = reorderLevel.trim();
    const reorderPoint = reorderRaw === "" ? 0 : Number(reorderRaw);

    if (!Number.isInteger(reorderPoint) || reorderPoint < 0) {
      setError("Reorder level must be a whole number, 0 or more.");
      return;
    }

    setPending(true);
    setError(null);

    const input = {
      packaging_code: packagingCode.trim(),
      name: name.trim(),
      category,
      unit_of_measure: unitOfMeasure.trim() || "pcs",
      reorder_point: reorderPoint,
      default_supplier_id: defaultSupplierId || null,
      is_active: isActive,
    };

    try {
      const result = row
        ? await updatePackagingMaterial(row.id, input)
        : await createPackagingMaterial(input);

      if (!mountedRef.current || savedRef.current) {
        return;
      }

      if (result.error || !result.data) {
        setError(
          formatMasterError(
            result.error,
            "Could not save the packaging material. Please try again.",
          ),
        );
        setPending(false);
        return;
      }

      savedRef.current = true;
      onSaved(result.data, row ? "edit" : "create");
    } catch (cause) {
      if (!mountedRef.current || savedRef.current) {
        return;
      }
      setError(
        formatMasterError(cause, "Could not save the packaging material. Please try again."),
      );
      setPending(false);
    }
  }

  return (
    <SlideOverDrawer
      open={open}
      onClose={handleClose}
      closeDisabled={pending}
      size="md"
      eyebrow="Masters · Packaging"
      title={isEdit ? "Edit packaging material" : "Add packaging material"}
      description={
        isEdit
          ? "Update the code, category, reorder level or primary supplier."
          : "Add a packaging item that can be received, stocked and consumed against production."
      }
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add Packaging Material"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <InlineNotice tone="critical" title="Could not save">
            {error}
          </InlineNotice>
        ) : null}

        {supplierError ? (
          <InlineNotice tone="warning" title="Supplier list unavailable">
            {supplierError} The primary supplier picker may be incomplete until suppliers load.
          </InlineNotice>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Packaging code" htmlFor={codeId} required>
            <TextInput
              id={codeId}
              value={packagingCode}
              onChange={(event) => setPackagingCode(event.target.value.toUpperCase())}
              placeholder="e.g. BTL-30ML-AMBER"
              maxLength={60}
              className="tnum uppercase"
              autoFocus
            />
          </FormField>

          <FormField label="Category" htmlFor={categoryId} required>
            <SelectInput
              id={categoryId}
              value={category}
              onChange={(event) => setCategory(event.target.value as PackagingCategory)}
            >
              {PACKAGING_CATEGORY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SelectInput>
          </FormField>
        </div>

        <FormField label="Material name" htmlFor={nameId} required>
          <TextInput
            id={nameId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. 30 ml amber glass bottle"
            maxLength={200}
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Unit of measure" htmlFor={uomId} hint="e.g. pcs, ml, g, rolls">
            <TextInput
              id={uomId}
              value={unitOfMeasure}
              onChange={(event) => setUnitOfMeasure(event.target.value)}
              placeholder="pcs"
              maxLength={20}
            />
          </FormField>

          <FormField label="Reorder alert level" htmlFor={reorderId} hint="Whole units">
            <TextInput
              id={reorderId}
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={reorderLevel}
              onChange={(event) => setReorderLevel(event.target.value)}
              placeholder="0"
              className="tnum"
            />
          </FormField>
        </div>

        <FormField
          label="Primary supplier"
          htmlFor={supplierId}
          hint={
            supplierError
              ? "Supplier list could not be loaded; try again after the next refresh."
              : suppliers.length === 0
                ? "No suppliers available yet."
                : "Used as the default supplier for reorder suggestions."
          }
        >
          <SelectInput
            id={supplierId}
            value={defaultSupplierId}
            onChange={(event) => setDefaultSupplierId(event.target.value)}
          >
            <option value="">No default supplier</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name} · {SUPPLIER_TYPE_LABELS[supplier.supplier_type]}
              </option>
            ))}
          </SelectInput>
        </FormField>

        {!supplierError && suppliers.length === 0 ? (
          <div className="flex items-start gap-2.5 rounded-lg bg-canvas px-3 py-2.5">
            <BoxMinimalisticIcon aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-muted" />
            <p className="text-[11px] leading-5 text-muted">
              Add a packaging supplier first, then return here to link it as the primary supplier.{" "}
              <Link
                href="/masters/suppliers"
                className="font-medium text-ink underline decoration-hairline underline-offset-2 hover:decoration-ink"
              >
                Go to Suppliers
              </Link>
            </p>
          </div>
        ) : null}

        <ToggleField
          id={activeId}
          label="Active material"
          description="Inactive materials stay in stock history but are unavailable for new purchase orders."
          checked={isActive}
          onCheckedChange={setIsActive}
        />
      </form>
    </SlideOverDrawer>
  );
}
