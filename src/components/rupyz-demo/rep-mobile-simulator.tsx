"use client";

import { useEffect, useState } from "react";
import type { Icon } from "@solar-icons/react/lib/types";
import {
  AddCircleIcon,
  AddIcon,
  AltArrowLeftIcon,
  BagIcon,
  BatteryFullIcon,
  ChartIcon,
  CheckCircleIcon,
  ClockCircleIcon,
  CloseCircleIcon,
  LockKeyholeIcon,
  MapPointIcon,
  MinusIcon,
  ShopIcon,
  SignalIcon,
  SmartphoneIcon,
  WiFiIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import {
  FormField,
  SelectInput,
  TextArea,
  TextInput,
  ToggleField,
} from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatInr } from "@/lib/masters";
import {
  DEMO_DEFAULT_DISTRIBUTORS,
  DEMO_NO_ORDER_REASONS,
  formatDemoTimestamp,
  resolveDemoOutletRoute,
  type CreateFieldQuoteFromMobilePayload,
  type DemoCatalogSku,
  type DemoOutlet,
  type DemoOutletVisit,
  type DemoRepStatus,
  type LogFieldOutletVisitPayload,
  type OnboardGeoTaggedOutletPayload,
  type RupyzDemoState,
} from "@/lib/rupyz-demo";

type MobileTab = "beat" | "outlet" | "dsr";
type DistanceMode = "salon" | "remote";
type BuyerType = "Salon" | "Wholesale Retailer";

const MOBILE_TABS: readonly { id: MobileTab; label: string; icon: Icon }[] = [
  { id: "beat", label: "Today's Beat", icon: MapPointIcon },
  { id: "outlet", label: "Add Outlet (Geo-Tag)", icon: AddCircleIcon },
  { id: "dsr", label: "My DSR Summary", icon: ChartIcon },
];

const REP_STATUS_LABELS: Record<DemoRepStatus, string> = {
  not_started: "Not Started",
  on_field: "On Field",
  day_ended: "Day Ended",
};

function formatClock(value: string | null): string {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatMobileStatusClock(date: Date): string {
  const hours = date.getHours() % 12 || 12;
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function daysSinceDateOnly(value: string): number {
  const [year, month, day] = value.split("-").map(Number);

  if (!year || !month || !day) {
    return 0;
  }

  const ordered = new Date(year, month - 1, day);
  return Math.max(0, Math.floor((Date.now() - ordered.getTime()) / 86_400_000));
}

function isOutletOverdue(outlet: DemoOutlet): boolean {
  return daysSinceDateOnly(outlet.last_order_date) > outlet.reorder_cycle_days;
}

interface MetricTileProps {
  label: string;
  value: string;
  className?: string;
}

function MetricTile({ label, value, className }: MetricTileProps) {
  return (
    <div className={cx("rounded-xl border border-hairline bg-canvas p-3", className)}>
      <p className="text-[11px] leading-4 text-muted">{label}</p>
      <p className="mt-1 text-[15px] font-semibold tabular-nums text-ink">{value}</p>
    </div>
  );
}

interface NoticeState {
  title: string;
  body: string;
}

export interface RepMobileSimulatorProps {
  state: RupyzDemoState;
  onToggleAttendance: (repId: string) => void;
  onLogVisit: (payload: LogFieldOutletVisitPayload) => void;
  onOnboardOutlet: (payload: OnboardGeoTaggedOutletPayload) => void;
  onCreateQuote: (
    payload: CreateFieldQuoteFromMobilePayload,
  ) => { orderId: string; quoteNumber: string } | null;
  className?: string;
}

/**
 * Simulated `Anita Field .apk` mobile frame. Every action writes through the
 * shared demo store so Anita's manager tables update live beside the phone.
 */
export function RepMobileSimulator({
  state,
  onToggleAttendance,
  onLogVisit,
  onOnboardOutlet,
  onCreateQuote,
  className,
}: RepMobileSimulatorProps) {
  const initialRepId = state.salesReps[0]?.id ?? "";
  const initialBeat =
    state.beats.find((beat) => beat.rep_id === initialRepId) ?? state.beats[0];

  const [selectedRepId, setSelectedRepId] = useState(initialRepId);
  const [mobileTab, setMobileTab] = useState<MobileTab>("beat");
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [statusClock, setStatusClock] = useState("9:30");

  const [selectedOutletId, setSelectedOutletId] = useState<string | null>(null);
  const [distanceMode, setDistanceMode] = useState<DistanceMode>("salon");
  const [noOrderReason, setNoOrderReason] = useState("");
  const [attachShelfPhoto, setAttachShelfPhoto] = useState(false);
  const [visitNote, setVisitNote] = useState("");
  const [visitError, setVisitError] = useState<string | null>(null);
  const [quoteBuilderOpen, setQuoteBuilderOpen] = useState(false);
  const [quoteQuantities, setQuoteQuantities] = useState<Record<string, number>>({});
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const [outletName, setOutletName] = useState("");
  const [buyerType, setBuyerType] = useState<BuyerType>("Salon");
  const [outletPhone, setOutletPhone] = useState("");
  const [outletGstin, setOutletGstin] = useState("");
  const [outletBeatId, setOutletBeatId] = useState(initialBeat?.id ?? "");
  const [outletDistributor, setOutletDistributor] = useState<string>(
    DEMO_DEFAULT_DISTRIBUTORS[0],
  );
  const [gpsPin, setGpsPin] = useState<{ lat: number; lng: number } | null>(null);
  const [outletFormError, setOutletFormError] = useState<string | null>(null);

  useEffect(() => {
    function updateClock() {
      setStatusClock(formatMobileStatusClock(new Date()));
    }

    updateClock();
    const timer = window.setInterval(updateClock, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedRep =
    state.salesReps.find((rep) => rep.id === selectedRepId) ?? state.salesReps[0];

  if (!selectedRep) {
    return null;
  }

  const beat = state.beats.find((item) => item.rep_id === selectedRep.id);
  const beatOutlets = beat
    ? state.outlets.filter((outlet) => outlet.beat_id === beat.id)
    : [];
  const selectedOutlet =
    beatOutlets.find((outlet) => outlet.id === selectedOutletId) ?? null;
  const selectedRepVisits = state.visits.filter(
    (visit: DemoOutletVisit) => visit.rep_name === selectedRep.name,
  );
  const visitedCount = beat?.visited_count ?? 0;
  const totalCount = beat?.outlet_count ?? beatOutlets.length;
  const progressPct =
    totalCount > 0 ? Math.min(100, Math.round((visitedCount / totalCount) * 100)) : 0;
  const targetPct =
    selectedRep.monthly_target > 0
      ? (selectedRep.monthly_achieved / selectedRep.monthly_target) * 100
      : 0;
  const clampedTargetPct = Math.min(100, Math.max(0, Math.round(targetPct)));
  const selectedOutletRoute = selectedOutlet
    ? resolveDemoOutletRoute(selectedOutlet)
    : null;
  const isPrimaryOutlet = selectedOutletRoute?.order_flow === "primary_distributor";
  const quoteCatalog = state.products.filter((product) => product.is_active);
  const quoteLines = quoteCatalog.map((sku) => {
    const availableStock = isPrimaryOutlet
      ? sku.main_office_stock
      : sku.distributor_stock;
    const qty = quoteQuantities[sku.sku_code] ?? 0;
    const freeQty =
      sku.buy_qty && sku.free_qty ? Math.floor(qty / sku.buy_qty) * sku.free_qty : 0;

    return {
      sku,
      availableStock,
      qty,
      freeQty,
      lineTotal: qty * sku.unit_price,
    };
  });
  const quoteBilledUnits = quoteLines.reduce((total, line) => total + line.qty, 0);
  const quoteFreeUnits = quoteLines.reduce((total, line) => total + line.freeQty, 0);
  const quoteNetAmount = quoteLines.reduce((total, line) => total + line.lineTotal, 0);

  function handleRepChange(repId: string): void {
    setSelectedRepId(repId);
    const nextBeat = state.beats.find((item) => item.rep_id === repId);
    if (nextBeat) {
      setOutletBeatId(nextBeat.id);
    }
    setSelectedOutletId(null);
    setDistanceMode("salon");
    setNoOrderReason("");
    setAttachShelfPhoto(false);
    setVisitNote("");
    setVisitError(null);
    setQuoteBuilderOpen(false);
    setQuoteQuantities({});
    setQuoteError(null);
    setNotice(null);
    setOutletFormError(null);
    setGpsPin(null);
  }

  function handleOpenOutlet(outlet: DemoOutlet): void {
    setSelectedOutletId(outlet.id);
    setDistanceMode("salon");
    setNoOrderReason("");
    setAttachShelfPhoto(false);
    setVisitNote("");
    setVisitError(null);
    setQuoteBuilderOpen(false);
    setQuoteQuantities({});
    setQuoteError(null);
    setNotice(null);
  }

  function handleLogNoOrder(): void {
    if (!selectedOutlet) {
      return;
    }

    if (!noOrderReason) {
      setVisitError("Select a mandatory no-order reason before submitting.");
      return;
    }

    onLogVisit({
      outlet_id: selectedOutlet.id,
      rep_id: selectedRep.id,
      outcome: "no_order",
      distance_from_outlet_m: distanceMode === "salon" ? 42 : 310,
      no_order_reason: noOrderReason,
      has_shelf_photo: attachShelfPhoto,
      notes: visitNote.trim() || null,
    });

    setVisitError(null);
    setNoOrderReason("");
    setAttachShelfPhoto(false);
    setVisitNote("");
    setQuoteBuilderOpen(false);
    setQuoteQuantities({});
    setQuoteError(null);
    setNotice({
      title: "Visit logged",
      body: `${selectedOutlet.name} synced to Anita's Visit & Geofence Audit${
        attachShelfPhoto ? " with shelf photo proof." : "."
      }`,
    });
  }

  function adjustQuoteQuantity(sku: DemoCatalogSku, delta: number): void {
    if (!selectedOutlet) {
      return;
    }

    const route = resolveDemoOutletRoute(selectedOutlet);
    const availableStock =
      route.order_flow === "primary_distributor"
        ? sku.main_office_stock
        : sku.distributor_stock;

    setQuoteQuantities((current) => {
      const currentQty = current[sku.sku_code] ?? 0;
      const nextQty = Math.min(availableStock, Math.max(0, currentQty + delta));
      const next = { ...current };

      if (nextQty <= 0) {
        delete next[sku.sku_code];
      } else {
        next[sku.sku_code] = nextQty;
      }

      return next;
    });
    setQuoteError(null);
  }

  function handleSubmitQuote(): void {
    if (!selectedOutlet) {
      return;
    }

    const lines = quoteCatalog
      .map((sku) => ({
        sku_code: sku.sku_code,
        billed_qty: quoteQuantities[sku.sku_code] ?? 0,
      }))
      .filter((line) => line.billed_qty > 0);

    if (lines.length === 0) {
      setQuoteError("Add at least one SKU to submit a quote.");
      return;
    }

    const result = onCreateQuote({
      outlet_id: selectedOutlet.id,
      rep_id: selectedRep.id,
      lines,
      distance_from_outlet_m: distanceMode === "salon" ? 42 : 310,
    });

    if (!result) {
      setQuoteError("Could not submit the quote. Please try again.");
      return;
    }

    setQuoteBuilderOpen(false);
    setQuoteQuantities({});
    setQuoteError(null);
    setVisitError(null);
    setNotice({
      title: "Quote submitted for office approval",
      body: `${result.quoteNumber} for ${selectedOutlet.name} is at the top of Anita's approval queue.`,
    });
  }

  function handleCaptureGps(): void {
    const pinBeat = state.beats.find((item) => item.id === outletBeatId) ?? beat;
    const pinRep =
      state.salesReps.find((rep) => rep.id === pinBeat?.rep_id) ?? selectedRep;
    const base = pinRep.territory_gps;
    const offset = ((state.outlets.length % 3) - 1) * 0.0012;

    setGpsPin({
      lat: Number((base.lat + offset).toFixed(4)),
      lng: Number((base.lng + offset).toFixed(4)),
    });
    setOutletFormError(null);
  }

  function handleOnboardOutlet(): void {
    const name = outletName.trim();
    const phone = outletPhone.trim();
    const gstin = outletGstin.trim();

    if (!name || !phone || !gstin || !outletBeatId || !outletDistributor || !gpsPin) {
      setOutletFormError(
        "Enter outlet name, phone, GSTIN, beat and distributor, then capture a live GPS pin.",
      );
      return;
    }

    const chosenBeat = state.beats.find((item) => item.id === outletBeatId);

    onOnboardOutlet({
      name,
      outlet_type: buyerType,
      phone,
      gstin,
      beat_id: outletBeatId,
      default_distributor_name: outletDistributor,
      latitude: gpsPin.lat,
      longitude: gpsPin.lng,
    });

    setOutletName("");
    setOutletPhone("");
    setOutletGstin("");
    setGpsPin(null);
    setOutletFormError(null);
    setSelectedOutletId(null);
    if (chosenBeat) {
      setSelectedRepId(chosenBeat.rep_id);
    }
    setMobileTab("beat");
    setNotice({
      title: "Outlet onboarded",
      body: `${name} added to ${chosenBeat?.name ?? "the beat"} with Geo-Verified pin and synced to Anita's outlet table.`,
    });
  }

  return (
    <div
      className={cx(
        "relative mx-auto h-[720px] max-h-[82vh] w-[340px] shrink-0 sm:w-[360px]",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="absolute -start-[3px] top-[110px] z-10 h-7 w-[3px] rounded-full bg-[var(--device-button)] shadow-[inset_0_0_0_1px_var(--device-edge)]"
      />
      <span
        aria-hidden="true"
        className="absolute -start-[3px] top-[155px] z-10 h-12 w-[3px] rounded-full bg-[var(--device-button)] shadow-[inset_0_0_0_1px_var(--device-edge)]"
      />
      <span
        aria-hidden="true"
        className="absolute -start-[3px] top-[215px] z-10 h-12 w-[3px] rounded-full bg-[var(--device-button)] shadow-[inset_0_0_0_1px_var(--device-edge)]"
      />
      <span
        aria-hidden="true"
        className="absolute -end-[3px] top-[180px] z-10 h-16 w-[3px] rounded-full bg-[var(--device-button)] shadow-[inset_0_0_0_1px_var(--device-edge)]"
      />

      <div className="relative flex h-full w-full flex-col rounded-[48px] border border-[var(--device-edge)] bg-[var(--device-frame)] p-[3px] shadow-[var(--device-shadow)]">
        <div className="flex h-full w-full flex-col rounded-[45px] bg-[var(--device-bezel)] p-[10px]">
          <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[36px] bg-background">
            <div className="grid shrink-0 select-none grid-cols-[1fr_auto_1fr] items-center gap-2 px-5 pb-1.5 pt-2.5">
              <span className="text-[11px] font-semibold tabular-nums text-ink">
                {statusClock}
              </span>
              <span
                aria-hidden="true"
                className="relative flex h-[26px] w-[92px] items-center justify-end rounded-full bg-[var(--device-island)] px-2.5"
              >
                <span className="size-2 rounded-full bg-[var(--device-button)] ring-1 ring-[var(--device-edge)]" />
              </span>
              <span className="flex items-center justify-end gap-1 text-ink">
                <SignalIcon aria-hidden="true" size={11} />
                <WiFiIcon aria-hidden="true" size={11} />
                <BatteryFullIcon aria-hidden="true" size={12} />
              </span>
            </div>

            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline bg-canvas px-4 py-2.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <SmartphoneIcon aria-hidden="true" size={14} className="shrink-0 text-muted" />
                <p className="truncate text-[11px] font-medium text-ink">
                  Anita Field .apk • Offline-Ready
                </p>
              </div>
              <span className="shrink-0 rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-muted">
                Preview
              </span>
            </div>

        <div className="shrink-0 space-y-2 border-b border-hairline bg-surface px-3 py-3">
          <div className="space-y-1">
            <label
              htmlFor="rep-mobile-switcher"
              className="block text-[11px] font-medium uppercase tracking-wider text-muted"
            >
              Rep Switcher
            </label>
            <SelectInput
              id="rep-mobile-switcher"
              value={selectedRep.id}
              onChange={(event) => handleRepChange(event.target.value)}
            >
              {state.salesReps.map((rep) => (
                <option key={rep.id} value={rep.id}>
                  {rep.name} — {rep.territory}
                </option>
              ))}
            </SelectInput>
          </div>

          <div className="space-y-2 rounded-xl border border-hairline bg-canvas p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusPill
                  tone={selectedRep.status === "on_field" ? "healthy" : "neutral"}
                  label={REP_STATUS_LABELS[selectedRep.status]}
                />
                <span className="flex items-center gap-1 text-[11px] tabular-nums text-muted">
                  <ClockCircleIcon aria-hidden="true" size={14} className="shrink-0" />
                  In {formatClock(selectedRep.start_time)}
                </span>
              </div>
              {selectedRep.start_gps ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-healthy-line bg-status-healthy-soft px-2 py-0.5 text-[10px] font-medium text-status-healthy">
                  <LockKeyholeIcon aria-hidden="true" size={12} className="shrink-0" />
                  GPS Locked
                </span>
              ) : (
                <StatusPill tone="neutral" label="GPS Pending" />
              )}
            </div>

            {selectedRep.start_gps ? (
              <p className="text-[10px] tabular-nums text-muted">
                Start GPS: {selectedRep.start_gps.lat.toFixed(4)},{" "}
                {selectedRep.start_gps.lng.toFixed(4)}
                {selectedRep.end_time
                  ? ` · Out ${formatClock(selectedRep.end_time)}`
                  : ""}
              </p>
            ) : null}

            <Button
              fullWidth
              size="sm"
              leadingIcon={ClockCircleIcon}
              disabled={selectedRep.status === "day_ended"}
              onClick={() => {
                onToggleAttendance(selectedRep.id);
                setNotice(null);
              }}
            >
              {selectedRep.status === "not_started"
                ? "Start Day"
                : selectedRep.status === "on_field"
                  ? "End Day"
                  : "Day Ended"}
            </Button>
          </div>
        </div>

        <div className="device-screen-scroll min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3">
          {notice && !(mobileTab === "beat" && selectedOutlet) ? (
            <InlineNotice tone="healthy" title={notice.title}>
              {notice.body}
            </InlineNotice>
          ) : null}

          {mobileTab === "beat" ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-hairline bg-canvas p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      Today&apos;s Beat
                    </p>
                    <p className="mt-1 text-[13px] font-medium text-ink">
                      {beat?.name ?? "No beat assigned"}
                    </p>
                    <p className="text-[11px] text-muted">
                      {beat ? `${beat.area} · ${beat.day}` : "Select another rep"}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] font-medium tabular-nums text-ink">
                    {visitedCount} / {totalCount} visited
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-surface">
                  <div
                    className={cx(
                      "h-full rounded-full",
                      progressPct >= 100 ? "bg-status-healthy" : "bg-action",
                    )}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>

              {beatOutlets.length === 0 ? (
                <div className="rounded-xl border border-dashed border-hairline bg-canvas p-4 text-center">
                  <p className="text-[12px] font-medium text-ink">No outlets on this beat</p>
                  <p className="mt-1 text-[11px] leading-5 text-muted">
                    Use Add Outlet (Geo-Tag) to onboard a new salon.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {beatOutlets.map((outlet) => {
                    const overdue = isOutletOverdue(outlet);

                    return (
                      <button
                        key={outlet.id}
                        type="button"
                        onClick={() => handleOpenOutlet(outlet)}
                        aria-pressed={selectedOutlet?.id === outlet.id}
                        className={cx(
                          "w-full rounded-xl border px-3 py-2.5 text-start transition-colors",
                          selectedOutlet?.id === outlet.id
                            ? "border-ink/20 bg-elevated"
                            : "border-hairline bg-surface hover:bg-elevated",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-medium text-ink">
                              {outlet.name}
                            </p>
                            <p className="text-[11px] text-muted">
                              {outlet.outlet_type} · {outlet.area}
                            </p>
                          </div>
                          {overdue ? (
                            <StatusPill tone="warning" label="30d Overdue" />
                          ) : null}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {outlet.geo_verified ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-status-healthy-line bg-status-healthy-soft px-2 py-0.5 text-[10px] font-medium text-status-healthy">
                              <LockKeyholeIcon
                                aria-hidden="true"
                                size={12}
                                className="shrink-0"
                              />
                              Geo-Verified
                            </span>
                          ) : (
                            <StatusPill tone="neutral" label="Geo Pending" />
                          )}
                          <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[10px] tabular-nums text-muted">
                            {outlet.rupyz_customer_id}
                          </span>
                        </div>

                        <p className="mt-2 text-[11px] text-muted">
                          Distributor:{" "}
                          <span className="text-ink">
                            {outlet.mapped_distributor ?? "Main Office (Primary)"}
                          </span>
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedOutlet ? (
                <section
                  aria-label={`Checked-in outlet sheet for ${selectedOutlet.name}`}
                  className="space-y-3 rounded-xl border border-hairline bg-canvas p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                        Checked-In Outlet Sheet
                      </p>
                      <p className="mt-1 truncate text-[13px] font-medium text-ink">
                        {selectedOutlet.name}
                      </p>
                      <p className="text-[11px] text-muted">
                        Simulate GPS validation, log a no-order visit or start a quote.
                      </p>
                    </div>
                    <button
                      type="button"
                      aria-label="Close checked-in outlet sheet"
                      onClick={() => {
                        setSelectedOutletId(null);
                        setVisitError(null);
                        setQuoteBuilderOpen(false);
                        setQuoteQuantities({});
                        setQuoteError(null);
                        setNotice(null);
                      }}
                      className="grid size-7 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-ink"
                    >
                      <CloseCircleIcon aria-hidden="true" size={16} />
                    </button>
                  </div>

                  {notice ? (
                    <InlineNotice tone="healthy" title={notice.title}>
                      {notice.body}
                    </InlineNotice>
                  ) : null}

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      Simulated GPS Distance
                    </p>
                    <div
                      role="group"
                      aria-label="Simulated GPS distance"
                      className="grid gap-1.5"
                    >
                      <button
                        type="button"
                        aria-pressed={distanceMode === "salon"}
                        onClick={() => {
                          setDistanceMode("salon");
                          setVisitError(null);
                        }}
                        className={cx(
                          "rounded-lg border px-3 py-2 text-start text-[12px] font-medium transition-colors",
                          distanceMode === "salon"
                            ? "border-status-healthy-line bg-status-healthy-soft text-status-healthy"
                            : "border-hairline bg-surface text-ink hover:bg-elevated",
                        )}
                      >
                        At Salon (42m — In Range)
                      </button>
                      <button
                        type="button"
                        aria-pressed={distanceMode === "remote"}
                        onClick={() => {
                          setDistanceMode("remote");
                          setVisitError(null);
                        }}
                        className={cx(
                          "rounded-lg border px-3 py-2 text-start text-[12px] font-medium transition-colors",
                          distanceMode === "remote"
                            ? "border-status-critical-line bg-status-critical-soft text-status-critical"
                            : "border-hairline bg-surface text-ink hover:bg-elevated",
                        )}
                      >
                        Remote Check-In (310m — Out of Radius)
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] tabular-nums text-muted">
                        {distanceMode === "salon" ? "42m" : "310m"} from outlet · 150m
                        geofence
                      </span>
                      <StatusPill
                        tone={distanceMode === "salon" ? "healthy" : "critical"}
                        label={
                          distanceMode === "salon"
                            ? "In Range"
                            : "Out-of-Radius Flagged"
                        }
                      />
                    </div>
                  </div>

                  {quoteBuilderOpen ? (
                    <div className="space-y-3 border-t border-hairline pt-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                            Mobile Quote Builder
                          </p>
                          <p className="mt-1 truncate text-[13px] font-medium text-ink">
                            {selectedOutlet.name}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant="ghost"
                          leadingIcon={AltArrowLeftIcon}
                          onClick={() => {
                            setQuoteBuilderOpen(false);
                            setQuoteError(null);
                          }}
                        >
                          Back
                        </Button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] font-medium text-ink">
                          {isPrimaryOutlet
                            ? "Primary → Main Office"
                            : `Secondary → ${selectedOutletRoute?.distributor_name ?? "Distributor"}`}
                        </span>
                        <StatusPill
                          tone={distanceMode === "salon" ? "healthy" : "critical"}
                          label={
                            distanceMode === "salon"
                              ? "In Range · 42m"
                              : "Out-of-Radius · 310m"
                          }
                        />
                      </div>

                      <div className="space-y-2">
                        {quoteLines.map(({ sku, availableStock, qty, freeQty }) => (
                          <div
                            key={sku.sku_code}
                            className="space-y-1.5 rounded-xl border border-hairline bg-surface p-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-[12px] font-medium text-ink">
                                  {sku.product_name}
                                </p>
                                <p className="text-[10px] tabular-nums text-muted">
                                  {sku.sku_code} · {formatInr(sku.unit_price)}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Decrease quantity for ${sku.product_name}`}
                                  title={`Decrease ${sku.product_name}`}
                                  disabled={qty <= 0}
                                  onClick={() => adjustQuoteQuantity(sku, -1)}
                                  className="grid size-7 place-items-center rounded-lg border border-hairline bg-canvas text-muted transition-colors hover:bg-elevated hover:text-ink disabled:pointer-events-none disabled:opacity-40"
                                >
                                  <MinusIcon aria-hidden="true" size={14} />
                                </button>
                                <span className="w-7 text-center text-[12px] font-medium tabular-nums text-ink">
                                  {qty}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`Add quantity for ${sku.product_name}`}
                                  title={`Add ${sku.product_name}`}
                                  disabled={qty >= availableStock}
                                  onClick={() => adjustQuoteQuantity(sku, 1)}
                                  className="grid size-7 place-items-center rounded-lg border border-hairline bg-canvas text-muted transition-colors hover:bg-elevated hover:text-ink disabled:pointer-events-none disabled:opacity-40"
                                >
                                  <AddIcon aria-hidden="true" size={14} />
                                </button>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                              <span className="tabular-nums text-muted">
                                Available stock:{" "}
                                <span className="font-medium text-ink">{availableStock}</span>{" "}
                                (
                                {isPrimaryOutlet
                                  ? "Main Office"
                                  : `${selectedOutletRoute?.distributor_name ?? "Distributor"} stock`}
                                )
                              </span>
                              {sku.scheme_code && sku.scheme_name ? (
                                <span className="rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[10px] text-muted">
                                  {sku.scheme_code} · {sku.scheme_name}
                                </span>
                              ) : null}
                            </div>

                            {freeQty > 0 && sku.scheme_code ? (
                              <p className="inline-flex rounded-full border border-status-healthy-line bg-status-healthy-soft px-2 py-0.5 text-[10px] font-medium tabular-nums text-status-healthy">
                                +{freeQty} Free • {sku.scheme_code}
                              </p>
                            ) : null}
                          </div>
                        ))}
                      </div>

                      {quoteError ? (
                        <p role="alert" className="text-[11px] leading-5 text-status-critical">
                          {quoteError}
                        </p>
                      ) : null}

                      <div className="sticky bottom-0 z-10 space-y-2 rounded-xl border border-hairline bg-surface p-2.5 shadow-sm">
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div>
                            <p className="text-[10px] leading-4 text-muted">Billed Units</p>
                            <p className="text-[13px] font-semibold tabular-nums text-ink">
                              {quoteBilledUnits}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] leading-4 text-muted">Free Units</p>
                            <p className="text-[13px] font-semibold tabular-nums text-ink">
                              {quoteFreeUnits}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] leading-4 text-muted">Net Quote ₹</p>
                            <p className="text-[13px] font-semibold tabular-nums text-ink">
                              {formatInr(quoteNetAmount)}
                            </p>
                          </div>
                        </div>
                        <Button
                          fullWidth
                          size="sm"
                          leadingIcon={CheckCircleIcon}
                          disabled={quoteBilledUnits === 0}
                          onClick={handleSubmitQuote}
                        >
                          Submit Quote for Office Approval
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5 border-t border-hairline pt-3">
                      <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                        Log No-Order + Shelf Photo Proof
                      </p>
                      <FormField
                        label="No-Order Reason"
                        htmlFor="rep-no-order-reason"
                        required
                      >
                        <SelectInput
                          id="rep-no-order-reason"
                          value={noOrderReason}
                          onChange={(event) => {
                            setNoOrderReason(event.target.value);
                            setVisitError(null);
                          }}
                        >
                          <option value="">Select a mandatory reason</option>
                          {DEMO_NO_ORDER_REASONS.map((reason) => (
                            <option key={reason} value={reason}>
                              {reason}
                            </option>
                          ))}
                        </SelectInput>
                      </FormField>

                      <ToggleField
                        id="rep-shelf-photo-proof"
                        label="Attach Shelf Photo Proof"
                        description="Simulate a shelf photo attached to this visit audit."
                        checked={attachShelfPhoto}
                        onCheckedChange={setAttachShelfPhoto}
                      />

                      <FormField label="Optional Note" htmlFor="rep-visit-note">
                        <TextArea
                          id="rep-visit-note"
                          value={visitNote}
                          onChange={(event) => setVisitNote(event.target.value)}
                          className="min-h-20"
                          placeholder="Add context for Anita's visit audit"
                        />
                      </FormField>

                      {visitError ? (
                        <p role="alert" className="text-[11px] leading-5 text-status-critical">
                          {visitError}
                        </p>
                      ) : null}

                      <Button
                        fullWidth
                        size="sm"
                        leadingIcon={CheckCircleIcon}
                        onClick={handleLogNoOrder}
                      >
                        Log No-Order Visit
                      </Button>
                      <Button
                        fullWidth
                        size="sm"
                        variant="secondary"
                        leadingIcon={BagIcon}
                        onClick={() => {
                          setQuoteBuilderOpen(true);
                          setQuoteError(null);
                          setNotice(null);
                        }}
                      >
                        Capture Quote
                      </Button>
                    </div>
                  )}
                </section>
              ) : null}
            </div>
          ) : null}

          {mobileTab === "outlet" ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-hairline bg-canvas p-3">
                <div className="flex items-center gap-2">
                  <ShopIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
                  <p className="text-[13px] font-medium text-ink">Add Geo-Tagged Outlet</p>
                </div>
                <p className="mt-1 text-[11px] leading-5 text-muted">
                  Onboard a salon or wholesale retailer with a live GPS pin for Anita&apos;s
                  outlet master.
                </p>
              </div>

              <FormField label="Outlet Name" htmlFor="rep-outlet-name" required>
                <TextInput
                  id="rep-outlet-name"
                  value={outletName}
                  onChange={(event) => setOutletName(event.target.value)}
                  placeholder="Salon or retailer name"
                />
              </FormField>

              <div className="grid grid-cols-2 gap-2">
                <FormField label="Buyer Type" htmlFor="rep-buyer-type">
                  <SelectInput
                    id="rep-buyer-type"
                    value={buyerType}
                    onChange={(event) => setBuyerType(event.target.value as BuyerType)}
                  >
                    <option value="Salon">Salon</option>
                    <option value="Wholesale Retailer">Wholesale Retailer</option>
                  </SelectInput>
                </FormField>
                <FormField label="Phone" htmlFor="rep-outlet-phone" required>
                  <TextInput
                    id="rep-outlet-phone"
                    value={outletPhone}
                    onChange={(event) => setOutletPhone(event.target.value)}
                    inputMode="tel"
                    placeholder="+91"
                  />
                </FormField>
              </div>

              <FormField label="GSTIN" htmlFor="rep-outlet-gstin" required>
                <TextInput
                  id="rep-outlet-gstin"
                  value={outletGstin}
                  onChange={(event) => setOutletGstin(event.target.value)}
                  placeholder="27AAAAA0000A1Z5"
                />
              </FormField>

              <FormField label="Beat" htmlFor="rep-outlet-beat">
                <SelectInput
                  id="rep-outlet-beat"
                  value={outletBeatId}
                  onChange={(event) => {
                    setOutletBeatId(event.target.value);
                    setGpsPin(null);
                    setOutletFormError(null);
                  }}
                >
                  {state.beats.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} · {item.rep_name}
                    </option>
                  ))}
                </SelectInput>
              </FormField>

              <FormField label="Default Distributor" htmlFor="rep-outlet-distributor">
                <SelectInput
                  id="rep-outlet-distributor"
                  value={outletDistributor}
                  onChange={(event) => setOutletDistributor(event.target.value)}
                >
                  {DEMO_DEFAULT_DISTRIBUTORS.map((distributor) => (
                    <option key={distributor} value={distributor}>
                      {distributor}
                    </option>
                  ))}
                </SelectInput>
              </FormField>

              <div className="space-y-2 rounded-xl border border-hairline bg-canvas p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-muted">
                    <MapPointIcon aria-hidden="true" size={14} className="shrink-0" />
                    Live GPS Pin
                  </p>
                  {gpsPin ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-status-healthy-line bg-status-healthy-soft px-2 py-0.5 text-[10px] font-medium text-status-healthy">
                      <LockKeyholeIcon aria-hidden="true" size={12} className="shrink-0" />
                      Geo-Verified
                    </span>
                  ) : (
                    <StatusPill tone="neutral" label="Not Captured" />
                  )}
                </div>
                {gpsPin ? (
                  <p className="text-[12px] font-medium tabular-nums text-ink">
                    {gpsPin.lat.toFixed(4)}, {gpsPin.lng.toFixed(4)}
                  </p>
                ) : (
                  <p className="text-[11px] leading-5 text-muted">
                    Capture a live GPS pin to lock Geo-Verified status.
                  </p>
                )}
                <Button
                  fullWidth
                  size="sm"
                  variant="secondary"
                  leadingIcon={MapPointIcon}
                  onClick={handleCaptureGps}
                >
                  Capture Live GPS Pin
                </Button>
              </div>

              {outletFormError ? (
                <p role="alert" className="text-[11px] leading-5 text-status-critical">
                  {outletFormError}
                </p>
              ) : null}

              <Button
                fullWidth
                leadingIcon={AddCircleIcon}
                onClick={handleOnboardOutlet}
              >
                Onboard Geo-Tagged Outlet
              </Button>
            </div>
          ) : null}

          {mobileTab === "dsr" ? (
            <div className="space-y-3">
              <div className="rounded-xl border border-hairline bg-canvas p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                      My DSR Summary
                    </p>
                    <p className="mt-1 text-[13px] font-medium text-ink">
                      {selectedRep.name}
                    </p>
                    <p className="text-[11px] text-muted">
                      {selectedRep.territory} · {selectedRepVisits.length} visits in audit log
                    </p>
                  </div>
                  <StatusPill
                    tone={selectedRep.status === "on_field" ? "healthy" : "neutral"}
                    label={REP_STATUS_LABELS[selectedRep.status]}
                  />
                </div>
                <p className="mt-2 text-[10px] tabular-nums text-muted">
                  {selectedRep.start_time
                    ? `${formatDemoTimestamp(selectedRep.start_time)} → ${
                        selectedRep.end_time
                          ? formatDemoTimestamp(selectedRep.end_time)
                          : "On shift"
                      }`
                    : "Not punched in yet"}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <MetricTile
                  label="Scheduled Calls"
                  value={String(selectedRep.scheduled_calls)}
                />
                <MetricTile
                  label="Completed Visits"
                  value={String(selectedRep.completed_visits)}
                />
                <MetricTile
                  label="Productive Calls"
                  value={String(selectedRep.productive_calls)}
                />
                <MetricTile
                  label="Lines / Call"
                  value={selectedRep.lines_per_call.toFixed(1)}
                />
                <MetricTile
                  label="Today's Quote Value (₹)"
                  value={formatInr(selectedRep.today_order_value)}
                  className="col-span-2"
                />
              </div>

              <div className="space-y-2 rounded-xl border border-hairline bg-surface p-3">
                <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                  <span className="font-medium text-ink">Monthly Target</span>
                  <span className="text-muted">{Math.round(targetPct)}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-canvas">
                  <div
                    className={cx(
                      "h-full rounded-full",
                      clampedTargetPct >= 100 ? "bg-status-healthy" : "bg-action",
                    )}
                    style={{ width: `${clampedTargetPct}%` }}
                  />
                </div>
                <p className="text-[11px] tabular-nums text-muted">
                  {formatInr(selectedRep.monthly_achieved)} of{" "}
                  {formatInr(selectedRep.monthly_target)} achieved
                </p>
              </div>
            </div>
          ) : null}
        </div>

        <nav
          aria-label="Rep mobile app navigation"
          className="grid shrink-0 grid-cols-3 gap-1 border-t border-hairline bg-canvas p-1.5"
        >
          {MOBILE_TABS.map((tab) => {
            const isActive = mobileTab === tab.id;
            const IconComponent = tab.icon;

            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setMobileTab(tab.id);
                  if (tab.id !== "outlet") {
                    setOutletFormError(null);
                  }
                }}
                className={cx(
                  "flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 text-center text-[10px] font-medium leading-3 transition-colors",
                  isActive
                    ? "bg-action text-action-ink"
                    : "text-muted hover:bg-elevated hover:text-ink",
                )}
              >
                <IconComponent aria-hidden="true" size={16} className="shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <span
          aria-hidden="true"
          className="mx-auto mb-2 mt-1.5 block h-1 w-28 shrink-0 rounded-full bg-foreground/25"
        />
          </div>
        </div>
      </div>
    </div>
  );
}
