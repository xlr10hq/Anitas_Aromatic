"use client";

import { useId, useState, type FormEvent } from "react";
import {
  Building2,
  Factory,
  MapPin,
  Pencil,
  Plus,
  Truck,
  type LucideIcon,
} from "lucide-react";

import { ActiveIndicator, MasterBadge } from "@/components/masters/badges";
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
import { LOCATION_TYPE_LABELS, LOCATION_TYPE_OPTIONS } from "@/lib/masters";
import { createStorageLocation, updateStorageLocation } from "@/modules/masters/locations";
import type { LocationType, StorageLocationRow } from "@/types/database";

const TYPE_ICONS: Record<LocationType, LucideIcon> = {
  main_office: Building2,
  manufacturer: Factory,
  distributor: Truck,
};

export interface LocationsScreenProps {
  initialRows: StorageLocationRow[];
  initialError: string | null;
  canManage: boolean;
}

type DrawerState =
  | { mode: "create" }
  | { mode: "edit"; row: StorageLocationRow }
  | null;

export function LocationsScreen({
  initialRows,
  initialError,
  canManage,
}: LocationsScreenProps) {
  const [rows, setRows] = useState(initialRows);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [drawer, setDrawer] = useState<DrawerState>(null);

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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-semibold tracking-tight text-ink">
            Storage Locations
          </h2>
          <p className="max-w-2xl text-xs leading-5 text-muted">
            Main office, factory warehouses and distributor consignments. Creating a
            Manufacturer supplier provisions its Factory Warehouse automatically.
          </p>
        </div>
        {canManage ? (
          <Button leadingIcon={Plus} onClick={openCreate}>
            Add location
          </Button>
        ) : null}
      </div>

      {error ? (
        <InlineNotice tone="critical" title="Could not load storage locations">
          {error}
        </InlineNotice>
      ) : null}

      {notice ? <InlineNotice tone="healthy" title={notice} /> : null}

      {rows.length === 0 ? (
        <div className="rounded-card border border-hairline bg-surface">
          <EmptyState
            icon={MapPin}
            title="No storage locations yet"
            description="Add the main office, a factory warehouse or a distributor consignment to start tracking stock by location."
            action={
              canManage ? (
                <Button leadingIcon={Plus} onClick={openCreate}>
                  Add location
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((row) => (
            <LocationCard
              key={row.id}
              row={row}
              canManage={canManage}
              onEdit={() => {
                setNotice(null);
                setDrawer({ mode: "edit", row });
              }}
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
  onEdit: () => void;
}

function LocationCard({ row, canManage, onEdit }: LocationCardProps) {
  const Icon = TYPE_ICONS[row.location_type];

  return (
    <article className="group flex flex-col rounded-card border border-hairline bg-surface p-4 transition-[transform,box-shadow,border-color] duration-200 hover:-translate-y-0.5 hover:border-ink/15 hover:shadow-sm motion-reduce:transform-none">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-control border border-hairline bg-canvas text-muted transition-colors group-hover:text-ink">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium text-ink">{row.name}</h3>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <MasterBadge>{LOCATION_TYPE_LABELS[row.location_type]}</MasterBadge>
            <ActiveIndicator active={row.is_active} />
          </div>
        </div>
      </div>

      <p className="mt-3 min-h-10 line-clamp-2 text-xs leading-5 text-muted">
        {row.address?.trim() || "No address recorded."}
      </p>

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-hairline pt-3">
        <span className="inline-flex min-w-0 items-center gap-1 text-[11px] text-muted">
          <MapPin aria-hidden="true" className="size-3 shrink-0" />
          <span className="truncate">{row.city?.trim() || "—"}</span>
        </span>
        {canManage ? (
          <button
            type="button"
            onClick={onEdit}
            aria-label={`Edit ${row.name}`}
            className="inline-flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:bg-canvas hover:text-ink"
          >
            <Pencil aria-hidden="true" className="size-3" />
            Edit
          </button>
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

  const [name, setName] = useState(row?.name ?? "");
  const [locationType, setLocationType] = useState<LocationType>(
    row?.location_type ?? "main_office",
  );
  const [city, setCity] = useState(row?.city ?? "");
  const [address, setAddress] = useState(row?.address ?? "");
  const [isActive, setIsActive] = useState(row?.is_active ?? true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

      if (result.error || !result.data) {
        setError(result.error ?? "Could not save the storage location.");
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
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : isEdit ? "Save changes" : "Add location"}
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
