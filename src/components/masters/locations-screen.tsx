"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import {
  BuildingsIcon,
  FactoryIcon,
  MapPointIcon,
  TruckIcon,
} from "@solar-icons/react/bold-duotone";
import { PenIcon, AddIcon } from "@solar-icons/react/linear";

import { ActiveIndicator, MasterBadge } from "@/components/masters/badges";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  FormField,
  SelectInput,
  TextArea,
  TextInput,
  ToggleField,
} from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { cx } from "@/lib/cx";
import { formatMasterError } from "@/lib/format-master-error";
import {
  formatDate,
  LOCATION_TYPE_LABELS,
  LOCATION_TYPE_OPTIONS,
} from "@/lib/masters";
import {
  createStorageLocation,
  toggleStorageLocationActive,
  updateStorageLocation,
} from "@/modules/masters/locations";
import type { LocationType, StorageLocationRow } from "@/types/database";

const TYPE_ICONS = {
  main_office: BuildingsIcon,
  manufacturer: FactoryIcon,
  distributor: TruckIcon,
} as const;

interface TypeTab {
  id: string;
  label: string;
  match: (row: StorageLocationRow) => boolean;
}

const TYPE_TABS: readonly TypeTab[] = [
  { id: "all", label: "All", match: () => true },
  { id: "main_office", label: "Main Office", match: (row) => row.location_type === "main_office" },
  { id: "manufacturer", label: "Manufacturer", match: (row) => row.location_type === "manufacturer" },
  { id: "distributor", label: "Distributor", match: (row) => row.location_type === "distributor" },
];

export interface LocationsScreenProps {
  initialRows: StorageLocationRow[];
  initialError: string | null;
  canManage: boolean;
}

type DrawerState = { mode: "create" } | { mode: "edit"; row: StorageLocationRow } | null;

export function LocationsScreen({ initialRows, initialError, canManage }: LocationsScreenProps) {
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState(initialError);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [activeTabId, setActiveTabId] = useState("all");
  const [activeOnly, setActiveOnly] = useState(true);
  const [pendingToggleId, setPendingToggleId] = useState<string | null>(null);

  const activeTab = TYPE_TABS.find((tab) => tab.id === activeTabId) ?? TYPE_TABS[0];

  const visibleRows = useMemo(() => {
    return rows.filter((row) => {
      if (activeOnly && !row.is_active) {
        return false;
      }
      return activeTab.match(row);
    });
  }, [rows, activeOnly, activeTab]);

  function openCreate() {
    setNotice(null);
    setDrawer({ mode: "create" });
  }

  function handleSaved(saved: StorageLocationRow, mode: "create" | "edit") {
    setRows((current) => {
      const next =
        mode === "create"
          ? [...current, saved]
          : current.map((row) => (row.id === saved.id ? saved : row));

      return next.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    });
    setDrawer(null);
    setError(null);
    setNotice(mode === "create" ? "Storage location added." : "Storage location updated.");
  }

  async function handleToggle(row: StorageLocationRow) {
    setPendingToggleId(row.id);
    setNotice(null);
    setActionError(null);

    try {
      const result = await toggleStorageLocationActive(row.id, !row.is_active);

      if (result.error || !result.data) {
        setActionError(
          formatMasterError(
            result.error,
            "Could not change the location status. Please try again.",
          ),
        );
        return;
      }

      const saved = result.data;
      setRows((current) => current.map((item) => (item.id === saved.id ? saved : item)));
      setNotice(saved.is_active ? "Storage location activated." : "Storage location deactivated.");
    } catch (error) {
      setActionError(
        formatMasterError(error, "Could not change the location status. Please try again."),
      );
    } finally {
      setPendingToggleId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Storage Locations"
        description="Main office, factory warehouses and distributor consignments. Creating a Manufacturer supplier provisions its Factory Warehouse automatically."
        actions={
          canManage ? (
            <Button leadingIcon={AddIcon} onClick={openCreate}>
              Add Location
            </Button>
          ) : null
        }
      />

      {error ? (
        <InlineNotice tone="critical" title="Could not load storage locations">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      {actionError ? (
        <InlineNotice tone="critical" title="Could not update the location">
          {actionError}
        </InlineNotice>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter by location type"
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-hairline bg-surface p-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {TYPE_TABS.map((tab) => {
            const isActive = tab.id === activeTabId;
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => setActiveTabId(tab.id)}
                className={cx(
                  "shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors",
                  isActive
                    ? "bg-action text-action-ink"
                    : "text-muted hover:bg-elevated hover:text-ink",
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <label className="flex shrink-0 cursor-pointer select-none items-center gap-2 rounded-full border border-hairline bg-surface px-3 py-1.5 text-[11px] font-medium text-muted">
          <input
            type="checkbox"
            checked={activeOnly}
            onChange={(event) => setActiveOnly(event.target.checked)}
            className="peer sr-only"
          />
          <span
            aria-hidden="true"
            className={cx(
              "relative h-3.5 w-6 rounded-full transition-colors",
              activeOnly ? "bg-action" : "bg-hairline",
            )}
          >
            <span
              className={cx(
                "absolute top-0.5 size-2.5 rounded-full bg-action-ink transition-all",
                activeOnly ? "start-3" : "start-0.5",
              )}
            />
          </span>
          Active only
        </label>
      </div>

      {visibleRows.length === 0 ? (
        <div className="rounded-card border border-hairline bg-surface">
          <EmptyState
            icon={MapPointIcon}
            title={rows.length === 0 ? "No storage locations yet" : "No locations match"}
            description={
              rows.length === 0
                ? "Add the main office, a factory warehouse or a distributor consignment to start tracking stock by location."
                : "Try a different location type, or include inactive sites."
            }
            action={
              rows.length === 0 && canManage ? (
                <Button leadingIcon={AddIcon} onClick={openCreate}>
                  Add Location
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleRows.map((row) => (
            <LocationCard
              key={row.id}
              row={row}
              canManage={canManage}
              pending={pendingToggleId === row.id}
              onEdit={() => {
                setNotice(null);
                setDrawer({ mode: "edit", row });
              }}
              onToggle={() => handleToggle(row)}
            />
          ))}
        </div>
      )}

      {drawer ? (
        <LocationDrawer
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

interface LocationCardProps {
  row: StorageLocationRow;
  canManage: boolean;
  pending: boolean;
  onEdit: () => void;
  onToggle: () => void;
}

function LocationCard({ row, canManage, pending, onEdit, onToggle }: LocationCardProps) {
  const TypeIcon = TYPE_ICONS[row.location_type];

  return (
    <article className="flex flex-col rounded-2xl border border-hairline bg-surface p-4 transition-colors hover:border-ink/15">
      <div className="flex min-w-0 items-start gap-3">
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-full bg-canvas text-ink"
        >
          <TypeIcon size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13px] font-medium text-ink">{row.name}</h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <MasterBadge>{LOCATION_TYPE_LABELS[row.location_type]}</MasterBadge>
            <ActiveIndicator active={row.is_active} />
          </div>
        </div>
      </div>

      <p className="mt-3 line-clamp-2 min-h-10 text-[13px] leading-5 text-muted">
        {row.address?.trim() || "No address recorded."}
      </p>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-hairline pt-3">
        <span className="tnum text-[11px] text-muted">
          Updated {formatDate(row.updated_at)}
        </span>

        {canManage ? (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Edit ${row.name}`}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
            >
              <PenIcon aria-hidden="true" size={14} />
              Edit
            </button>
            <button
              type="button"
              onClick={onToggle}
              disabled={pending}
              className="rounded-lg px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink disabled:opacity-50"
            >
              {pending ? "Saving…" : row.is_active ? "Deactivate" : "Activate"}
            </button>
          </div>
        ) : (
          <span className="shrink-0 text-[11px] text-muted">Read only</span>
        )}
      </div>
    </article>
  );
}

interface LocationDrawerProps {
  open: boolean;
  row: StorageLocationRow | null;
  onClose: () => void;
  onSaved: (row: StorageLocationRow, mode: "create" | "edit") => void;
}

function LocationDrawer({ open, row, onClose, onSaved }: LocationDrawerProps) {
  const formId = useId();
  const nameId = useId();
  const typeId = useId();
  const cityId = useId();
  const addressId = useId();
  const activeId = useId();
  const isEdit = row !== null;
  const mountedRef = useRef(true);
  const savedRef = useRef(false);

  const [name, setName] = useState(row?.name ?? "");
  const [locationType, setLocationType] = useState<LocationType>(
    row?.location_type ?? "main_office",
  );
  const [city, setCity] = useState(row?.city ?? "");
  const [address, setAddress] = useState(row?.address ?? "");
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
      setError("Location name is required.");
      return;
    }

    setPending(true);
    setError(null);

    const input = {
      name: name.trim(),
      location_type: locationType,
      city: city.trim() || null,
      address: address.trim() || null,
      is_active: isActive,
    };

    try {
      const result = row
        ? await updateStorageLocation(row.id, input)
        : await createStorageLocation(input);

      if (!mountedRef.current || savedRef.current) {
        return;
      }

      if (result.error || !result.data) {
        setError(
          formatMasterError(
            result.error,
            "Could not save the storage location. Please try again.",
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
        formatMasterError(cause, "Could not save the storage location. Please try again."),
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
      eyebrow="Masters · Locations"
      title={isEdit ? "Edit storage location" : "Add storage location"}
      description={
        isEdit
          ? "Update the location name, type or address. Stock history stays attached to this record."
          : "Create a physical or logical location that can hold stock."
      }
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add Location"}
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

        <FormField label="Name" htmlFor={nameId} required>
          <TextInput
            id={nameId}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Main Office, Pune Factory"
            maxLength={200}
            autoFocus
          />
        </FormField>

        <FormField
          label="Location type"
          htmlFor={typeId}
          hint="Factory Warehouses are also provisioned automatically for Manufacturer suppliers."
          required
        >
          <SelectInput
            id={typeId}
            value={locationType}
            onChange={(event) => setLocationType(event.target.value as LocationType)}
          >
            {LOCATION_TYPE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
        </FormField>

        <FormField label="City" htmlFor={cityId}>
          <TextInput
            id={cityId}
            value={city}
            onChange={(event) => setCity(event.target.value)}
            placeholder="e.g. Pune"
            maxLength={120}
          />
        </FormField>

        <FormField label="Address" htmlFor={addressId}>
          <TextArea
            id={addressId}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Street, area, landmark and PIN code"
            maxLength={500}
          />
        </FormField>

        <ToggleField
          id={activeId}
          label="Active location"
          description="Inactive locations stay in stock history but are hidden from new movements."
          checked={isActive}
          onCheckedChange={setIsActive}
        />
      </form>
    </SlideOverDrawer>
  );
}
