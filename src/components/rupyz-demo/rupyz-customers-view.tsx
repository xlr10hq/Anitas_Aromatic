"use client";

import { useMemo, useState } from "react";
import {
  AddCircleIcon,
  AddIcon,
  BagIcon,
  CheckCircleIcon,
  DownloadIcon,
  MagnifierIcon,
  MapPointIcon,
  MinusIcon,
  UploadSquareIcon,
  UsersGroupRoundedIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/ui/data-table";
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
import { StatusPill } from "@/components/ui/status-pill";
import { formatInr } from "@/lib/masters";
import {
  DEMO_DEFAULT_DISTRIBUTORS,
  DEMO_NO_ORDER_REASONS,
  resolveDemoOutletRoute,
  type AddDemoCustomerPayload,
  type CreateFieldQuoteFromMobilePayload,
  type DemoOutlet,
  type LogFieldOutletVisitPayload,
  type RupyzDemoState,
} from "@/lib/rupyz-demo";

export interface RupyzCustomersViewProps {
  state: RupyzDemoState;
  onAddCustomer: (payload: AddDemoCustomerPayload) => void;
  onLogVisit: (payload: LogFieldOutletVisitPayload) => void;
  onCreateQuote: (
    payload: CreateFieldQuoteFromMobilePayload,
  ) => { orderId: string; quoteNumber: string } | null;
}

function daysSinceDateOnly(value: string): number {
  const [year, month, day] = value.split("-").map(Number);

  if (!year || !month || !day) {
    return 0;
  }

  const date = new Date(year, month - 1, day);
  return Math.max(0, Math.floor((Date.now() - date.getTime()) / 86_400_000));
}

function getOutletInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

interface AddCustomerDrawerProps {
  state: RupyzDemoState;
  onClose: () => void;
  onAddCustomer: (payload: AddDemoCustomerPayload) => void;
  onAdded: (name: string) => void;
}

function AddCustomerDrawer({
  state,
  onClose,
  onAddCustomer,
  onAdded,
}: AddCustomerDrawerProps) {
  const defaultBeat = state.beats[0];
  const [name, setName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [city, setCity] = useState("Mumbai");
  const [territory, setTerritory] = useState(defaultBeat?.territory ?? "");
  const [buyerType, setBuyerType] = useState<"Salon" | "Wholesale Retailer">("Salon");
  const [beatId, setBeatId] = useState(defaultBeat?.id ?? "");
  const [distributor, setDistributor] = useState<string>(DEMO_DEFAULT_DISTRIBUTORS[0]);
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(): void {
    if (!name.trim() || !contactPerson.trim() || !whatsapp.trim() || !city.trim() || !beatId) {
      setError("Complete outlet name, contact person, WhatsApp number, city and beat.");
      return;
    }

    onAddCustomer({
      name: name.trim(),
      contact_person: contactPerson.trim(),
      whatsapp_number: whatsapp.trim(),
      city: city.trim(),
      territory: territory.trim(),
      buyer_type: buyerType,
      beat_id: beatId,
      default_distributor_name: distributor,
    });
    onAdded(name.trim());
    onClose();
  }

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Rupyz Customer List"
      title="Add Customer"
      description="Create a prospect outlet ready for field check-in and geo-tagging."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button leadingIcon={AddCircleIcon} onClick={handleSubmit}>
            Add Customer
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Business Name" htmlFor="rupyz-customer-name" required>
          <TextInput
            id="rupyz-customer-name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Salon or store name"
          />
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Contact Person" htmlFor="rupyz-customer-contact" required>
            <TextInput
              id="rupyz-customer-contact"
              value={contactPerson}
              onChange={(event) => setContactPerson(event.target.value)}
              placeholder="Owner name"
            />
          </FormField>
          <FormField label="WhatsApp Number" htmlFor="rupyz-customer-whatsapp" required>
            <TextInput
              id="rupyz-customer-whatsapp"
              value={whatsapp}
              onChange={(event) => setWhatsapp(event.target.value)}
              inputMode="tel"
              placeholder="+91"
            />
          </FormField>
          <FormField label="City" htmlFor="rupyz-customer-city" required>
            <TextInput
              id="rupyz-customer-city"
              value={city}
              onChange={(event) => setCity(event.target.value)}
            />
          </FormField>
          <FormField label="Territory" htmlFor="rupyz-customer-territory">
            <TextInput
              id="rupyz-customer-territory"
              value={territory}
              onChange={(event) => setTerritory(event.target.value)}
            />
          </FormField>
          <FormField label="Buyer Type" htmlFor="rupyz-customer-buyer-type">
            <SelectInput
              id="rupyz-customer-buyer-type"
              value={buyerType}
              onChange={(event) =>
                setBuyerType(event.target.value as "Salon" | "Wholesale Retailer")
              }
            >
              <option value="Salon">Salon</option>
              <option value="Wholesale Retailer">Wholesale Retailer</option>
            </SelectInput>
          </FormField>
          <FormField label="Beat" htmlFor="rupyz-customer-beat" required>
            <SelectInput
              id="rupyz-customer-beat"
              value={beatId}
              onChange={(event) => {
                setBeatId(event.target.value);
                const beat = state.beats.find((item) => item.id === event.target.value);
                if (beat) {
                  setTerritory(beat.territory);
                }
              }}
            >
              {state.beats.map((beat) => (
                <option key={beat.id} value={beat.id}>
                  {beat.name} · {beat.assigned_rep_name}
                </option>
              ))}
            </SelectInput>
          </FormField>
        </div>
        <FormField label="Default Distributor" htmlFor="rupyz-customer-distributor">
          <SelectInput
            id="rupyz-customer-distributor"
            value={distributor}
            onChange={(event) => setDistributor(event.target.value)}
          >
            {DEMO_DEFAULT_DISTRIBUTORS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </SelectInput>
        </FormField>
        {error ? (
          <p role="alert" className="text-[11px] leading-5 text-status-critical">
            {error}
          </p>
        ) : null}
      </div>
    </SlideOverDrawer>
  );
}

interface CheckInDrawerProps {
  outlet: DemoOutlet;
  repId: string;
  onClose: () => void;
  onLogVisit: (payload: LogFieldOutletVisitPayload) => void;
  onLogged: (outletName: string) => void;
}

function CheckInDrawer({
  outlet,
  repId,
  onClose,
  onLogVisit,
  onLogged,
}: CheckInDrawerProps) {
  const [distanceMode, setDistanceMode] = useState<"salon" | "remote">("salon");
  const [reason, setReason] = useState("");
  const [attachPhoto, setAttachPhoto] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(): void {
    if (!reason) {
      setError("Select a mandatory no-order reason.");
      return;
    }

    onLogVisit({
      outlet_id: outlet.id,
      rep_id: repId,
      outcome: "no_order",
      distance_from_outlet_m: distanceMode === "salon" ? 42 : 310,
      no_order_reason: reason,
      has_shelf_photo: attachPhoto,
      notes: note.trim() || null,
    });
    onLogged(outlet.name);
    onClose();
  }

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Customer Check-In"
      title="Check-In Sheet"
      description={`${outlet.name} · ${outlet.contact_person}`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button leadingIcon={CheckCircleIcon} onClick={handleSubmit}>
            Log No-Order Visit
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <section className="rounded-xl border border-hairline bg-canvas p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-muted">Outlet</p>
              <p className="mt-1 text-[13px] font-medium text-ink">{outlet.name}</p>
              <p className="text-[11px] text-muted">
                {outlet.area} · {outlet.beat_name}
              </p>
            </div>
            <StatusPill
              tone={outlet.geo_verified ? "healthy" : "neutral"}
              label={outlet.geo_verified ? "Geo-Verified" : "Geo Pending"}
            />
          </div>
        </section>

        <div className="space-y-2">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Simulated GPS Distance
          </p>
          <div role="group" aria-label="Check-in GPS distance" className="grid gap-1.5">
            <button
              type="button"
              aria-pressed={distanceMode === "salon"}
              onClick={() => {
                setDistanceMode("salon");
                setError(null);
              }}
              className={
                distanceMode === "salon"
                  ? "rounded-lg border border-status-healthy-line bg-status-healthy-soft px-3 py-2 text-start text-[12px] font-medium text-status-healthy"
                  : "rounded-lg border border-hairline bg-surface px-3 py-2 text-start text-[12px] font-medium text-ink hover:bg-elevated"
              }
            >
              At Salon (42m — In Range)
            </button>
            <button
              type="button"
              aria-pressed={distanceMode === "remote"}
              onClick={() => {
                setDistanceMode("remote");
                setError(null);
              }}
              className={
                distanceMode === "remote"
                  ? "rounded-lg border border-status-critical-line bg-status-critical-soft px-3 py-2 text-start text-[12px] font-medium text-status-critical"
                  : "rounded-lg border border-hairline bg-surface px-3 py-2 text-start text-[12px] font-medium text-ink hover:bg-elevated"
              }
            >
              Remote Check-In (310m — Out of Radius)
            </button>
          </div>
        </div>

        <FormField label="No-Order Reason" htmlFor="rupyz-checkin-reason" required>
          <SelectInput
            id="rupyz-checkin-reason"
            value={reason}
            onChange={(event) => {
              setReason(event.target.value);
              setError(null);
            }}
          >
            <option value="">Select mandatory reason</option>
            {DEMO_NO_ORDER_REASONS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </SelectInput>
        </FormField>

        <ToggleField
          id="rupyz-checkin-photo"
          label="Attach Shelf Photo Proof"
          description="Simulate a shelf photo attached to this visit audit."
          checked={attachPhoto}
          onCheckedChange={setAttachPhoto}
        />

        <FormField label="Optional Note" htmlFor="rupyz-checkin-note">
          <TextArea
            id="rupyz-checkin-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className="min-h-20"
            placeholder="Add context for the visit audit"
          />
        </FormField>

        {error ? (
          <p role="alert" className="text-[11px] leading-5 text-status-critical">
            {error}
          </p>
        ) : null}
      </div>
    </SlideOverDrawer>
  );
}

interface TelephonicQuoteDrawerProps {
  outlet: DemoOutlet;
  state: RupyzDemoState;
  onClose: () => void;
  onCreateQuote: (
    payload: CreateFieldQuoteFromMobilePayload,
  ) => { orderId: string; quoteNumber: string } | null;
  onSubmitted: (quoteNumber: string, outletName: string) => void;
}

function TelephonicQuoteDrawer({
  outlet,
  state,
  onClose,
  onCreateQuote,
  onSubmitted,
}: TelephonicQuoteDrawerProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);
  const route = resolveDemoOutletRoute(outlet);
  const isPrimary = route.order_flow === "primary_distributor";
  const activeProducts = state.products.filter((product) => product.is_active);
  const beat = state.beats.find((item) => item.id === outlet.beat_id);
  const rep =
    state.salesReps.find((item) => item.id === beat?.rep_id) ??
    state.salesReps.find((item) => item.territory === outlet.territory) ??
    state.salesReps[0];

  const lines = activeProducts.map((product) => {
    const availableStock = isPrimary
      ? product.main_office_stock
      : product.distributor_stock;
    const qty = quantities[product.sku_code] ?? 0;
    const freeQty =
      product.buy_qty && product.free_qty
        ? Math.floor(qty / product.buy_qty) * product.free_qty
        : 0;

    return {
      product,
      availableStock,
      qty,
      freeQty,
      lineTotal: qty * product.unit_price,
    };
  });
  const billedUnits = lines.reduce((total, line) => total + line.qty, 0);
  const freeUnits = lines.reduce((total, line) => total + line.freeQty, 0);
  const netAmount = lines.reduce((total, line) => total + line.lineTotal, 0);

  function adjustQuantity(skuCode: string, delta: number, max: number): void {
    setQuantities((current) => {
      const nextQty = Math.min(max, Math.max(0, (current[skuCode] ?? 0) + delta));
      const next = { ...current };

      if (nextQty <= 0) {
        delete next[skuCode];
      } else {
        next[skuCode] = nextQty;
      }

      return next;
    });
    setError(null);
  }

  function handleSubmit(): void {
    if (!rep) {
      setError("No field rep is available to book this telephonic quote.");
      return;
    }

    const payloadLines = activeProducts
      .map((product) => ({
        sku_code: product.sku_code,
        billed_qty: quantities[product.sku_code] ?? 0,
      }))
      .filter((line) => line.billed_qty > 0);

    if (payloadLines.length === 0) {
      setError("Add at least one SKU to submit a telephonic quote.");
      return;
    }

    const result = onCreateQuote({
      outlet_id: outlet.id,
      rep_id: rep.id,
      lines: payloadLines,
      distance_from_outlet_m: 0,
      check_in_at: new Date().toISOString(),
      notes: `Telephonic order captured for ${outlet.name} via ${route.distributor_name}.`,
    });

    if (!result) {
      setError("Could not submit the telephonic quote. Please try again.");
      return;
    }

    onSubmitted(result.quoteNumber, outlet.name);
    onClose();
  }

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Customer Desk"
      title="Telephonic Quote Builder"
      description={`${outlet.name} · ${outlet.contact_person} · ${outlet.whatsapp_number}`}
      size="lg"
      footer={
        <>
          <div className="me-auto text-start tabular-nums">
            <p className="text-[10px] uppercase tracking-wider text-muted">
              Net Quote ₹ · {billedUnits} billed / {freeUnits} free
            </p>
            <p className="text-[15px] font-semibold text-ink">{formatInr(netAmount)}</p>
          </div>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button leadingIcon={BagIcon} onClick={handleSubmit}>
            Submit Quote for Office Approval
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-canvas p-3">
          <span className="inline-flex rounded-full border border-hairline bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink">
            {isPrimary
              ? "Primary → Main Office"
              : `Secondary → ${route.distributor_name}`}
          </span>
          <span className="text-[11px] text-muted">
            Booked for {rep?.name ?? "Field Rep"} · {outlet.territory}
          </span>
        </div>

        <div className="space-y-2">
          {lines.map(({ product, availableStock, qty, freeQty }) => (
            <div
              key={product.sku_code}
              className="space-y-1.5 rounded-xl border border-hairline bg-surface p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-ink">{product.product_name}</p>
                  <p className="text-[11px] tabular-nums text-muted">
                    {product.sku_code} · {formatInr(product.buyer_price)}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-label={`Decrease ${product.product_name}`}
                    disabled={qty <= 0}
                    onClick={() => adjustQuantity(product.sku_code, -1, availableStock)}
                    className="grid size-7 place-items-center rounded-lg border border-hairline bg-canvas text-muted hover:bg-elevated hover:text-ink disabled:pointer-events-none disabled:opacity-40"
                  >
                    <MinusIcon aria-hidden="true" size={14} />
                  </button>
                  <span className="w-7 text-center text-[12px] font-medium tabular-nums text-ink">
                    {qty}
                  </span>
                  <button
                    type="button"
                    aria-label={`Increase ${product.product_name}`}
                    disabled={qty >= availableStock}
                    onClick={() => adjustQuantity(product.sku_code, 1, availableStock)}
                    className="grid size-7 place-items-center rounded-lg border border-hairline bg-canvas text-muted hover:bg-elevated hover:text-ink disabled:pointer-events-none disabled:opacity-40"
                  >
                    <AddIcon aria-hidden="true" size={14} />
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                <span className="tabular-nums text-muted">
                  Available stock:{" "}
                  <span className="font-medium text-ink">{availableStock}</span> (
                  {isPrimary ? "Main Office" : `${route.distributor_name} stock`})
                </span>
                {product.scheme_code ? (
                  <span className="rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[10px] text-muted">
                    {product.scheme_code} · {product.scheme_name}
                  </span>
                ) : null}
              </div>
              {freeQty > 0 && product.scheme_code ? (
                <p className="inline-flex rounded-full border border-status-healthy-line bg-status-healthy-soft px-2 py-0.5 text-[10px] font-medium tabular-nums text-status-healthy">
                  +{freeQty} Free • {product.scheme_code}
                </p>
              ) : null}
            </div>
          ))}
        </div>

        {error ? (
          <p role="alert" className="text-[11px] leading-5 text-status-critical">
            {error}
          </p>
        ) : null}
      </div>
    </SlideOverDrawer>
  );
}

/** Rupyz Customer List with Check-In and Telephonic Order drawers. */
export function RupyzCustomersView({
  state,
  onAddCustomer,
  onLogVisit,
  onCreateQuote,
}: RupyzCustomersViewProps) {
  const [search, setSearch] = useState("");
  const [territoryFilter, setTerritoryFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");
  const [overdueFilter, setOverdueFilter] = useState("all");
  const [toast, setToast] = useState<string | null>(null);
  const [checkInOutlet, setCheckInOutlet] = useState<DemoOutlet | null>(null);
  const [telephonicOutlet, setTelephonicOutlet] = useState<DemoOutlet | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const territories = useMemo(
    () => Array.from(new Set(state.outlets.map((outlet) => outlet.territory))),
    [state.outlets],
  );
  const cities = useMemo(
    () => Array.from(new Set(state.outlets.map((outlet) => outlet.city))),
    [state.outlets],
  );
  const normalizedSearch = search.trim().toLowerCase();
  const filteredOutlets = state.outlets.filter((outlet) => {
    if (territoryFilter !== "all" && outlet.territory !== territoryFilter) {
      return false;
    }
    if (cityFilter !== "all" && outlet.city !== cityFilter) {
      return false;
    }
    const overdue = daysSinceDateOnly(outlet.last_order_date) > outlet.reorder_cycle_days;
    if (overdueFilter === "overdue" && !overdue) {
      return false;
    }
    if (overdueFilter === "current" && overdue) {
      return false;
    }
    if (normalizedSearch) {
      return [
        outlet.name,
        outlet.contact_person,
        outlet.whatsapp_number,
        outlet.territory,
        outlet.city,
        outlet.rupyz_customer_id,
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedSearch);
    }
    return true;
  });

  const checkInRepId = (() => {
    if (!checkInOutlet) {
      return state.salesReps[0]?.id ?? "";
    }

    const beat = state.beats.find((item) => item.id === checkInOutlet.beat_id);
    return (
      state.salesReps.find((rep) => rep.id === beat?.rep_id)?.id ??
      state.salesReps.find((rep) => rep.territory === checkInOutlet.territory)?.id ??
      state.salesReps[0]?.id ??
      ""
    );
  })();

  const columns: DataTableColumn<DemoOutlet>[] = [
    {
      id: "customer",
      header: "Customer",
      sticky: true,
      cell: (outlet) => {
        const overdue =
          daysSinceDateOnly(outlet.last_order_date) > outlet.reorder_cycle_days;

        return (
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-hairline bg-canvas text-[10px] font-semibold text-muted">
              {getOutletInitials(outlet.name)}
            </span>
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5">
                <p className="max-w-[220px] truncate font-medium text-ink">{outlet.name}</p>
                {overdue ? <StatusPill tone="warning" label="30d Overdue" /> : null}
              </div>
              <p className="text-[11px] tabular-nums text-muted">
                {outlet.beat_name} · {outlet.rupyz_customer_id}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      id: "checkIn",
      header: "Check In",
      cell: (outlet) => (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setCheckInOutlet(outlet);
          }}
          className="inline-flex items-center gap-1 rounded-full bg-action px-3 py-1 text-[11px] font-medium text-action-ink transition-colors hover:bg-action-hover"
        >
          <MapPointIcon aria-hidden="true" size={14} className="shrink-0" />
          Check In
        </button>
      ),
    },
    {
      id: "telephonicOrder",
      header: "Telephonic Order",
      cell: (outlet) => (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setTelephonicOutlet(outlet);
          }}
          className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-3 py-1 text-[11px] font-medium text-ink transition-colors hover:bg-elevated"
        >
          <BagIcon aria-hidden="true" size={14} className="shrink-0" />
          Telephonic Order
        </button>
      ),
    },
    {
      id: "contactPerson",
      header: "Contact Person",
      cell: (outlet) => <span className="text-[12px] text-ink">{outlet.contact_person}</span>,
    },
    {
      id: "whatsapp",
      header: "WhatsApp Number",
      cell: (outlet) => (
        <span className="text-[12px] tabular-nums text-ink">{outlet.whatsapp_number}</span>
      ),
    },
    {
      id: "territory",
      header: "Territory",
      cell: (outlet) => <span className="text-[12px] text-ink">{outlet.territory}</span>,
    },
    {
      id: "city",
      header: "City",
      cell: (outlet) => (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            setCityFilter(outlet.city);
          }}
          className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:bg-elevated"
        >
          {outlet.city}
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-[20px] font-normal leading-tight tracking-[-0.02em] text-ink">
            Customer List (<span className="tabular-nums">{state.outlets.length}</span>)
          </h2>
          <span className="inline-flex rounded-full border border-hairline bg-surface px-2.5 py-1 text-[11px] font-medium text-muted">
            Demo view • Full Rupyz export: 2,837 outlets
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={DownloadIcon}
            onClick={() =>
              setToast(`Demo export prepared for ${state.outlets.length} customers.`)
            }
          >
            Export
          </Button>
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={UploadSquareIcon}
            onClick={() =>
              setToast("Customer bulk upload is preview-only in this demo.")
            }
          >
            Bulk
          </Button>
          <Button
            size="sm"
            leadingIcon={AddCircleIcon}
            onClick={() => setAddOpen(true)}
          >
            + Add Customer
          </Button>
        </div>
      </div>

      {toast ? <InlineNotice tone="neutral" title={toast} /> : null}

      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-hairline bg-surface p-3">
        <div className="relative min-w-[200px] flex-1">
          <MagnifierIcon
            aria-hidden="true"
            size={16}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search customer, contact, WhatsApp or Rupyz ID"
            aria-label="Search customers"
            className="h-9 w-full rounded-lg border border-hairline bg-canvas ps-9 pe-3 text-[13px] text-ink placeholder:text-muted focus:border-ink/30 focus-visible:outline-none"
          />
        </div>
        <div className="w-[150px]">
          <SelectInput
            aria-label="Filter by territory"
            value={territoryFilter}
            onChange={(event) => setTerritoryFilter(event.target.value)}
          >
            <option value="all">All Territories</option>
            {territories.map((territory) => (
              <option key={territory} value={territory}>
                {territory}
              </option>
            ))}
          </SelectInput>
        </div>
        <div className="w-[140px]">
          <SelectInput
            aria-label="Filter by city"
            value={cityFilter}
            onChange={(event) => setCityFilter(event.target.value)}
          >
            <option value="all">All Cities</option>
            {cities.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </SelectInput>
        </div>
        <div className="w-[150px]">
          <SelectInput
            aria-label="Filter by overdue status"
            value={overdueFilter}
            onChange={(event) => setOverdueFilter(event.target.value)}
          >
            <option value="all">All Reorder</option>
            <option value="overdue">30d Overdue</option>
            <option value="current">Current</option>
          </SelectInput>
        </div>
      </div>

      <DataTable
        label="Rupyz customer list"
        columns={columns}
        rows={filteredOutlets}
        getRowId={(outlet) => outlet.id}
        emptyState={
          <EmptyState
            icon={UsersGroupRoundedIcon}
            title="No customers match these filters"
            description="Clear the search or territory/city/overdue filters, or add a customer."
          />
        }
        pageSize={10}
      />

      {checkInOutlet ? (
        <CheckInDrawer
          outlet={checkInOutlet}
          repId={checkInRepId}
          onClose={() => setCheckInOutlet(null)}
          onLogVisit={onLogVisit}
          onLogged={(name) =>
            setToast(`${name} check-in logged — synced to Staff → Visit & Geofence Audit.`)
          }
        />
      ) : null}

      {telephonicOutlet ? (
        <TelephonicQuoteDrawer
          outlet={telephonicOutlet}
          state={state}
          onClose={() => setTelephonicOutlet(null)}
          onCreateQuote={onCreateQuote}
          onSubmitted={(quoteNumber, outletName) =>
            setToast(
              `Telephonic quote ${quoteNumber} for ${outletName} added to Orders → Pending Admin Approval.`,
            )
          }
        />
      ) : null}

      {addOpen ? (
        <AddCustomerDrawer
          state={state}
          onClose={() => setAddOpen(false)}
          onAddCustomer={onAddCustomer}
          onAdded={(name) => setToast(`${name} added to the customer list.`)}
        />
      ) : null}
    </div>
  );
}
