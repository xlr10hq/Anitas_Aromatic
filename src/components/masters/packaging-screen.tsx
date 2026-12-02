"use client";

import { useId, useState, type FormEvent } from "react";
import Link from "next/link";
import {
  Package,
  Pencil,
  Plus,
  SearchX,
} from "lucide-react";

import { ActiveIndicator, MasterBadge } from "@/components/masters/badges";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  type DataTableColumn,
  type DataTableTab,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FormField,
  SelectInput,
  TextInput,
  ToggleField,
} from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import {
  PACKAGING_CATEGORY_LABELS,
  PACKAGING_CATEGORY_OPTIONS,
  PACKAGING_FILTER_CATEGORIES,
  SUPPLIER_TYPE_LABELS,
} from "@/lib/masters";
import {
  createPackagingMaterial,
  updatePackagingMaterial,
} from "@/modules/masters/packaging";
import type {
  PackagingMaterialListItem,
  SupplierListItem,
} from "@/modules/masters/types";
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
  ].join(" ");
}

export interface PackagingScreenProps {
  initialRows: PackagingMaterialListItem[];
  initialSuppliers: SupplierListItem[];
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
  initialError,
  canManage,
}: PackagingScreenProps) {
  const [rows, setRows] = useState(initialRows);
  const [suppliers] = useState(initialSuppliers);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);

  const columns: DataTableColumn<PackagingMaterialListItem>[] = [
    {
      id: "sku",
      header: "SKU",
      cell: (row) => (
        <span className="tnum text-xs font-medium uppercase text-ink">
          {row.packaging_code}
        </span>
      ),
    },
    {
      id: "name",
      header: "Name",
      cell: (row) => (
        <span className="block max-w-[260px] truncate font-medium text-ink">
          {row.name}
        </span>
      ),
    },
    {
      id: "category",
      header: "Category",
      cell: (row) => (
        <div className="flex items-center gap-1.5">
          <MasterBadge>{PACKAGING_CATEGORY_LABELS[row.category]}</MasterBadge>
          <ActiveIndicator active={row.is_active} className="px-1.5" />
        </div>
      ),
    },
    {
      id: "uom",
      header: "UoM",
      cell: (row) => <span className="text-xs text-muted">{row.unit_of_measure}</span>,
    },
    {
      id: "reorder",
      header: "Reorder level",
      align: "end",
      cell: (row) => <span className="tnum text-xs text-ink">{row.reorder_point}</span>,
    },
    {
      id: "supplier",
      header: "Primary supplier",
      cell: (row) => (
        <span className="block max-w-[220px] truncate text-xs text-muted">
          {row.default_supplier_name ?? "—"}
        </span>
      ),
    },
  ];

  if (canManage) {
    columns.push({
      id: "actions",
      header: "",
      align: "end",
      cell: (row) => (
        <button
          type="button"
          onClick={() => {
            setNotice(null);
            setDrawer({ mode: "edit", row });
          }}
          aria-label={`Edit ${row.name}`}
          className="inline-flex items-center gap-1 rounded-control px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
        >
          <Pencil aria-hidden="true" className="size-3" />
          Edit
        </button>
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
    setNotice(
      mode === "create" ? "Packaging material added." : "Packaging material updated.",
    );
  }

  const emptyState =
    rows.length === 0 ? (
      <EmptyState
        icon={Package}
        title="No packaging materials yet"
        description="Add bottles, caps, labels or outer boxes so purchase orders and stock balances can track them."
        action={
          canManage ? (
            <Button leadingIcon={Plus} onClick={openCreate}>
              Add material
            </Button>
          ) : undefined
        }
      />
    ) : (
      <EmptyState
        icon={SearchX}
        title="No packaging materials match"
        description="Try a different category chip or search term."
      />
    );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold tracking-tight text-ink">
            Packaging Materials
          </h2>
          <p className="max-w-2xl text-xs leading-5 text-muted">
            Bottles, caps, labels and outer boxes, with a primary supplier and reorder
            level used by procurement.
          </p>
        </div>
        {canManage ? (
          <Button leadingIcon={Plus} onClick={openCreate}>
            Add material
          </Button>
        ) : null}
      </div>

      {error ? (
        <InlineNotice tone="critical" title="Could not load packaging materials">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      <DataTable
        label="Packaging materials"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getSearchText={getSearchText}
        searchPlaceholder="Search by SKU, name, category or supplier"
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
  onClose: () => void;
  onSaved: (row: PackagingMaterialListItem, mode: "create" | "edit") => void;
}

function PackagingDrawer({
  open,
  row,
  suppliers,
  onClose,
  onSaved,
}: PackagingDrawerProps) {
  const formId = useId();
  const skuId = useId();
  const nameId = useId();
  const categoryId = useId();
  const uomId = useId();
  const reorderId = useId();
  const supplierId = useId();
  const activeId = useId();
  const isEdit = row !== null;

  const [packagingCode, setPackagingCode] = useState(row?.packaging_code ?? "");
  const [name, setName] = useState(row?.name ?? "");
  const [category, setCategory] = useState<PackagingCategory>(row?.category ?? "bottle");
  const [unitOfMeasure, setUnitOfMeasure] = useState(row?.unit_of_measure ?? "pcs");
  const [reorderLevel, setReorderLevel] = useState(
    row ? String(row.reorder_point) : "0",
  );
  const [defaultSupplierId, setDefaultSupplierId] = useState(
    row?.default_supplier_id ?? "",
  );
  const [isActive, setIsActive] = useState(row?.is_active ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!packagingCode.trim()) {
      setError("SKU is required.");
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

      if (result.error || !result.data) {
        setError(result.error ?? "Could not save the packaging material.");
        setPending(false);
        return;
      }

      onSaved(result.data, row ? "edit" : "create");
    } catch {
      setError("Something went wrong while saving. Please try again.");
      setPending(false);
    }
  }

  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      size="lg"
      eyebrow="Masters · Packaging"
      title={isEdit ? "Edit packaging material" : "Add packaging material"}
      description={
        isEdit
          ? "Update the SKU, category, reorder level or primary supplier."
          : "Add a packaging item that can be received, stocked and consumed against production."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add material"}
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

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="SKU" htmlFor={skuId} required>
            <TextInput
              id={skuId}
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

          <FormField label="Reorder level" htmlFor={reorderId} hint="Whole units">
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
            suppliers.length === 0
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

        {suppliers.length === 0 ? (
          <p className="text-[11px] leading-5 text-muted">
            Add a packaging supplier first, then return here to link it as the primary
            supplier.{" "}
            <Link
              href="/masters/suppliers"
              className="font-medium text-ink underline decoration-hairline underline-offset-2 hover:decoration-ink"
            >
              Go to Suppliers
            </Link>
          </p>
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
