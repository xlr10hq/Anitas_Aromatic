"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  BuildingsIcon,
  FactoryIcon,
  TruckIcon,
} from "@solar-icons/react/bold-duotone";
import { MagnifierSlashIcon, PenIcon, AddIcon } from "@solar-icons/react/linear";

import { ActiveIndicator, MasterBadge } from "@/components/masters/badges";
import { MastersAccessRestricted } from "@/components/masters/access-restricted";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn, type DataTableTab } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { FormField, SelectInput, TextInput, ToggleField } from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { formatMasterError } from "@/lib/format-master-error";
import {
  formatLeadTime,
  SUPPLIER_TYPE_LABELS,
  SUPPLIER_TYPE_OPTIONS,
} from "@/lib/masters";
import { createSupplier, toggleSupplierActive, updateSupplier } from "@/modules/masters/suppliers";
import type { SupplierListItem } from "@/modules/masters/types";
import type { SupplierType } from "@/types/database";

const TABS: readonly DataTableTab<SupplierListItem>[] = [
  { id: "all", label: "All" },
  {
    id: "manufacturer",
    label: "Manufacturer",
    predicate: (row) => row.supplier_type === "manufacturer",
  },
  {
    id: "packaging_supplier",
    label: "Packaging Supplier",
    predicate: (row) => row.supplier_type === "packaging_supplier",
  },
];

function getSearchText(row: SupplierListItem): string {
  return [
    row.name,
    SUPPLIER_TYPE_LABELS[row.supplier_type],
    row.gstin,
    row.contact_name,
    row.contact_email,
    row.phone,
    row.linked_location_name,
    formatLeadTime(row.lead_time_days),
  ]
    .filter(Boolean)
    .join(" ");
}

export interface SuppliersScreenProps {
  initialRows: SupplierListItem[];
  initialError: string | null;
  canManage: boolean;
  canReadSuppliers: boolean;
}

type DrawerState = { mode: "create" } | { mode: "edit"; row: SupplierListItem } | null;

export function SuppliersScreen({
  initialRows,
  initialError,
  canManage,
  canReadSuppliers,
}: SuppliersScreenProps) {
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [pendingToggleId, setPendingToggleId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const columns: DataTableColumn<SupplierListItem>[] = [
    {
      id: "name",
      header: "Supplier Name",
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-2">
          <span className="block max-w-[220px] truncate text-[13px] font-medium text-ink">
            {row.name}
          </span>
          <MasterBadge>{SUPPLIER_TYPE_LABELS[row.supplier_type]}</MasterBadge>
        </div>
      ),
    },
    {
      id: "gstin",
      header: "GSTIN",
      cell: (row) => <span className="tnum text-[13px] text-muted">{row.gstin ?? "—"}</span>,
    },
    {
      id: "contact",
      header: "Contact",
      cell: (row) => {
        const secondary = [row.contact_email, row.phone].filter(Boolean).join(" · ");

        return (
          <div className="max-w-[240px]">
            <p className="truncate text-[13px] text-ink">
              {row.contact_name ?? row.contact_email ?? row.phone ?? "—"}
            </p>
            {row.contact_name && secondary ? (
              <p className="tnum truncate text-[11px] text-muted">{secondary}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "lead",
      header: "Lead Time",
      align: "end",
      cell: (row) => (
        <span className="tnum text-[13px] text-ink">{formatLeadTime(row.lead_time_days)}</span>
      ),
    },
    {
      id: "location",
      header: "Linked Location",
      cell: (row) =>
        row.linked_location_name ? (
          <span className="inline-flex items-center gap-1.5 text-[13px] text-ink">
            <FactoryIcon aria-hidden="true" size={14} className="text-muted" />
            <span className="max-w-[200px] truncate">{row.linked_location_name}</span>
          </span>
        ) : (
          <span className="text-[13px] text-muted">—</span>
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

  function handleSaved(saved: SupplierListItem, mode: "create" | "edit") {
    setRows((current) => {
      const next =
        mode === "create"
          ? [...current, saved]
          : current.map((row) => (row.id === saved.id ? saved : row));

      return next.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    });
    setDrawer(null);
    setError(null);

    if (saved.supplier_type === "manufacturer") {
      setNotice(
        mode === "create"
          ? "Supplier added. Its Factory Warehouse is now available under Storage Locations."
          : "Supplier updated. The linked Factory Warehouse is in sync.",
      );
    } else {
      setNotice(mode === "create" ? "Supplier added." : "Supplier updated.");
    }
  }

  async function handleToggle(row: SupplierListItem) {
    setPendingToggleId(row.id);
    setNotice(null);
    setActionError(null);

    try {
      const result = await toggleSupplierActive(row.id, !row.is_active);

      if (result.error || !result.data) {
        setActionError(
          formatMasterError(result.error, "Could not change the supplier status. Please try again."),
        );
        return;
      }

      const saved = result.data;
      setRows((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      setNotice(saved.is_active ? "Supplier activated." : "Supplier deactivated.");
    } catch (error) {
      setActionError(
        formatMasterError(error, "Could not change the supplier status. Please try again."),
      );
    } finally {
      setPendingToggleId(null);
    }
  }

  const emptyState =
    rows.length === 0 ? (
      <EmptyState
        icon={TruckIcon}
        title="No suppliers yet"
        description="Add a contract manufacturer or a packaging supplier to start raising purchase orders."
        action={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Supplier
            </Button>
          ) : undefined
        }
      />
    ) : (
      <EmptyState
        icon={MagnifierSlashIcon}
        title="No suppliers match"
        description="Try a different category or search term."
      />
    );

  if (!canReadSuppliers) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Suppliers"
          description="Contract manufacturers and packaging suppliers. Supplier records are limited to Admin and Editor roles."
        />
        <MastersAccessRestricted
          title="Supplier data is restricted"
          description="Viewers can see storage locations and packaging materials, but supplier records are limited to Admin and Editor roles."
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Suppliers"
        description="Contract manufacturers and packaging suppliers. Manufacturer records own a Factory Warehouse storage location that is created and renamed automatically."
        actions={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Supplier
            </Button>
          ) : null
        }
      />

      {error ? (
        <InlineNotice tone="critical" title="Could not load suppliers">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      {actionError ? (
        <InlineNotice tone="critical" title="Could not update the supplier">
          {actionError}
        </InlineNotice>
      ) : null}

      <DataTable
        label="Suppliers"
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getSearchText={getSearchText}
        searchPlaceholder="Search by name, GSTIN, contact or factory"
        tabs={TABS}
        defaultTabId="all"
        tabVariant="pills"
        emptyState={emptyState}
      />

      {drawer ? (
        <SupplierDrawer
          key={drawer.mode === "edit" ? drawer.row.id : "new"}
          open
          row={drawer.mode === "edit" ? drawer.row : null}
          onClose={() => setDrawer(null)}
          onSaved={handleSaved}
        />
      ) : null}
    </div>
  );
}

interface SupplierDrawerProps {
  open: boolean;
  row: SupplierListItem | null;
  onClose: () => void;
  onSaved: (row: SupplierListItem, mode: "create" | "edit") => void;
}

function SupplierDrawer({ open, row, onClose, onSaved }: SupplierDrawerProps) {
  const formId = useId();
  const nameId = useId();
  const typeId = useId();
  const gstinId = useId();
  const contactNameId = useId();
  const contactEmailId = useId();
  const phoneId = useId();
  const leadTimeId = useId();
  const activeId = useId();
  const isEdit = row !== null;
  const typeLocked = row?.supplier_type === "manufacturer";
  const mountedRef = useRef(true);
  const savedRef = useRef(false);

  const [name, setName] = useState(row?.name ?? "");
  const [supplierType, setSupplierType] = useState<SupplierType>(
    row?.supplier_type ?? "manufacturer",
  );
  const [gstin, setGstin] = useState(row?.gstin ?? "");
  const [contactName, setContactName] = useState(row?.contact_name ?? "");
  const [contactEmail, setContactEmail] = useState(row?.contact_email ?? "");
  const [phone, setPhone] = useState(row?.phone ?? "");
  const [leadTimeDays, setLeadTimeDays] = useState(
    row?.lead_time_days == null ? "" : String(row.lead_time_days),
  );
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

    if (!name.trim()) {
      setError("Supplier name is required.");
      return;
    }

    const leadTimeRaw = leadTimeDays.trim();
    const leadTime = leadTimeRaw === "" ? undefined : Number(leadTimeRaw);

    if (leadTime !== undefined && (!Number.isInteger(leadTime) || leadTime < 0)) {
      setError("Lead time must be a whole number of days, 0 or more.");
      return;
    }

    setPending(true);
    setError(null);

    const input = {
      name: name.trim(),
      supplier_type: supplierType,
      gstin: gstin.trim() || null,
      contact_name: contactName.trim() || null,
      contact_email: contactEmail.trim() || null,
      phone: phone.trim() || null,
      lead_time_days: leadTime,
      is_active: isActive,
    };

    try {
      const result = row ? await updateSupplier(row.id, input) : await createSupplier(input);

      if (!mountedRef.current || savedRef.current) {
        return;
      }

      if (result.error || !result.data) {
        setError(formatMasterError(result.error, "Could not save the supplier. Please try again."));
        setPending(false);
        return;
      }

      savedRef.current = true;
      onSaved(result.data, row ? "edit" : "create");
    } catch (cause) {
      if (!mountedRef.current || savedRef.current) {
        return;
      }
      setError(formatMasterError(cause, "Could not save the supplier. Please try again."));
      setPending(false);
    }
  }

  return (
    <SlideOverDrawer
      open={open}
      onClose={handleClose}
      closeDisabled={pending}
      size="md"
      eyebrow="Masters · Suppliers"
      title={isEdit ? "Edit supplier" : "Add supplier"}
      description={
        isEdit
          ? "Update contact, GSTIN and lead time details. Manufacturer warehouses follow the supplier name."
          : "Add a contract manufacturer or packaging supplier to the purchase network."
      }
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add Supplier"}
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

        <FormField label="Supplier name" htmlFor={nameId} required>
          <TextInput
            id={nameId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Aroma Naturals Manufacturing"
            maxLength={200}
            autoFocus
          />
        </FormField>

        <FormField
          label="Supplier type"
          htmlFor={typeId}
          hint={
            typeLocked
              ? "Manufacturer suppliers own a Factory Warehouse, so this type cannot be changed."
              : "A Manufacturer insert creates an active Factory Warehouse storage location."
          }
          required
        >
          <SelectInput
            id={typeId}
            value={supplierType}
            onChange={(event) => setSupplierType(event.target.value as SupplierType)}
            disabled={typeLocked}
          >
            {SUPPLIER_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
        </FormField>

        {supplierType === "manufacturer" ? (
          <div className="flex items-start gap-2.5 rounded-lg bg-canvas px-3 py-2.5">
            <BuildingsIcon aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-muted" />
            <div className="min-w-0 space-y-1">
              <p className="text-xs font-medium text-ink">Factory Warehouse will be provisioned</p>
              <p className="text-[11px] leading-5 text-muted">
                {row?.linked_location_name
                  ? `Linked location: ${row.linked_location_name}. Renaming this supplier renames that warehouse.`
                  : "Saving creates an active Factory Warehouse named after this supplier and keeps it in sync."}
              </p>
            </div>
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="GSTIN" htmlFor={gstinId} hint="15 characters, optional">
            <TextInput
              id={gstinId}
              value={gstin}
              onChange={(event) => setGstin(event.target.value.toUpperCase())}
              placeholder="27AAECS1234F1Z5"
              maxLength={15}
              className="tnum uppercase"
            />
          </FormField>

          <FormField
            label="Lead time (days)"
            htmlFor={leadTimeId}
            hint={isEdit ? "Leave blank to keep the current lead time." : "Defaults to 7 days when left blank."}
          >
            <TextInput
              id={leadTimeId}
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={leadTimeDays}
              onChange={(event) => setLeadTimeDays(event.target.value)}
              placeholder="7"
              className="tnum"
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Contact name" htmlFor={contactNameId}>
            <TextInput
              id={contactNameId}
              value={contactName}
              onChange={(event) => setContactName(event.target.value)}
              placeholder="e.g. Priya Sharma"
              maxLength={200}
            />
          </FormField>

          <FormField label="Phone" htmlFor={phoneId}>
            <TextInput
              id={phoneId}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="+91 98765 43210"
              maxLength={30}
              className="tnum"
            />
          </FormField>
        </div>

        <FormField label="Contact email" htmlFor={contactEmailId}>
          <TextInput
            id={contactEmailId}
            type="email"
            value={contactEmail}
            onChange={(event) => setContactEmail(event.target.value)}
            placeholder="orders@supplier.example"
            maxLength={255}
          />
        </FormField>

        <ToggleField
          id={activeId}
          label="Active supplier"
          description="Inactive suppliers stay in purchase history but are unavailable for new orders."
          checked={isActive}
          onCheckedChange={setIsActive}
        />
      </form>
    </SlideOverDrawer>
  );
}
