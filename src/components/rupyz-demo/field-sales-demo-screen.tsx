"use client";

import { useEffect, useState } from "react";
import type { Icon } from "@solar-icons/react/lib/types";
import {
  BagCheckIcon as BagCheckBoldIcon,
  ChatRoundCheckIcon as ChatRoundCheckBoldIcon,
  ClockCircleIcon as ClockCircleBoldIcon,
  UsersGroupRoundedIcon as UsersGroupRoundedBoldIcon,
} from "@solar-icons/react/bold-duotone";
import {
  BillListIcon,
  CameraIcon,
  ChatRoundCheckIcon,
  CheckCircleIcon,
  DocumentTextIcon,
  RefreshCircleIcon,
  SmartphoneIcon,
  UserCheckIcon,
} from "@solar-icons/react/linear";

import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  type DataTableColumn,
  type DataTableTab,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/empty-state";
import { InlineNotice } from "@/components/ui/inline-notice";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatInr } from "@/lib/masters";
import {
  addDemoCustomer,
  addDemoLead,
  addDemoProduct,
  approveFieldQuote,
  assignBeatPlanDay,
  convertLeadToCustomer,
  createDemoBeat,
  createFieldQuoteFromMobile,
  DEMO_APPROVERS,
  formatDemoTimestamp,
  getDemoTodayDateOnly,
  loadRupyzDemoState,
  logFieldOutletVisit,
  onboardGeoTaggedOutlet,
  recordDemoPayment,
  resetRupyzDemoState,
  RUPYZ_FLOW_LABELS,
  RUPYZ_STAGE_LABELS,
  RUPYZ_STAGE_TONES,
  saveRupyzDemoState,
  simulateCustomerAcceptQuote,
  simulateCustomerRequestChanges,
  toggleRepAttendance,
  updateFieldQuoteQuantities,
  verifyDemoPayment,
  type AddDemoCustomerPayload,
  type AddDemoLeadPayload,
  type AddDemoProductPayload,
  type CreateDemoBeatPayload,
  type CreateFieldQuoteFromMobilePayload,
  type DemoApprover,
  type DemoFieldOrder,
  type DemoSalesRep,
  type DemoOutletVisit,
  type LogFieldOutletVisitPayload,
  type OnboardGeoTaggedOutletPayload,
  type RecordDemoPaymentPayload,
  type RupyzDemoState,
} from "@/lib/rupyz-demo";

import { QuoteReviewDrawer } from "./quote-review-drawer";
import { RepMobileSimulator } from "./rep-mobile-simulator";
import {
  RupyzLeadView,
  RupyzPaymentView,
  RupyzTargetView,
} from "./rupyz-commercial-views";
import {
  RupyzBeatsView,
  type RupyzBeatPlanImportRow,
} from "./rupyz-beats-view";
import { RupyzCustomersView } from "./rupyz-customers-view";
import { RupyzOverviewHub, type RupyzSectionId } from "./rupyz-overview-hub";
import { RupyzProductsView } from "./rupyz-products-view";
import { ShelfPhotoDrawer } from "./shelf-photo-drawer";

const RUPYZ_SECTIONS: readonly { id: RupyzSectionId; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "products", label: "Products" },
  { id: "beat", label: "Beat" },
  { id: "target", label: "Target" },
  { id: "staff", label: "Staff" },
  { id: "customer", label: "Customer" },
  { id: "orders", label: "Orders" },
  { id: "payment", label: "Payment" },
  { id: "lead", label: "Lead" },
];

const STAFF_SUB_TABS: readonly { id: "dsr" | "visits"; label: string }[] = [
  { id: "dsr", label: "DSR & Attendance" },
  { id: "visits", label: "Visit & Geofence Audit" },
];

const ORDER_FILTER_TABS: readonly DataTableTab<DemoFieldOrder>[] = [
  { id: "all", label: "All" },
  {
    id: "pending",
    label: "Pending Admin Approval",
    predicate: (order) => order.approval_stage === "pending_admin_approval",
  },
  {
    id: "sent",
    label: "Sent on WhatsApp",
    predicate: (order) => order.approval_stage === "quote_sent_whatsapp",
  },
  {
    id: "confirmed",
    label: "Approved Orders",
    predicate: (order) => order.approval_stage === "order_confirmed",
  },
  {
    id: "changes",
    label: "Changes Requested",
    predicate: (order) => order.approval_stage === "changes_requested",
  },
];

function formatTimeOnly(value: string | null): string {
  if (!value) {
    return "Active";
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

function getWhatsAppIndicator(order: DemoFieldOrder): {
  label: string;
  sent: boolean;
} {
  if (order.whatsapp_confirmation_sent_at) {
    return { label: "Confirmation Sent", sent: true };
  }

  if (order.whatsapp_quote_sent_at) {
    return { label: "Quote Sent", sent: true };
  }

  return { label: "Not sent", sent: false };
}

interface KpiCardProps {
  label: string;
  value: string;
  detail: string;
  icon: Icon;
  iconClassName: string;
}

function KpiCard({ label, value, detail, icon: IconComponent, iconClassName }: KpiCardProps) {
  return (
    <div className="rounded-2xl border border-hairline bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[11px] font-medium uppercase tracking-wider text-muted">{label}</p>
        <span
          aria-hidden="true"
          className={cx("grid size-5 shrink-0 place-items-center rounded-md", iconClassName)}
        >
          <IconComponent size={13} />
        </span>
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-[-0.02em] text-ink tabular-nums">
        {value}
      </p>
      <p className="mt-1 text-[11px] leading-4 text-muted tabular-nums">{detail}</p>
    </div>
  );
}

export function FieldSalesDemoScreen() {
  const [state, setState] = useState<RupyzDemoState | null>(null);
  const [actingAdminId, setActingAdminId] = useState(DEMO_APPROVERS[0].id);
  const [activeSection, setActiveSection] = useState<RupyzSectionId>("overview");
  const [staffTab, setStaffTab] = useState<"dsr" | "visits">("dsr");
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const [showMobileSimulator, setShowMobileSimulator] = useState(true);

  useEffect(() => {
    setState(loadRupyzDemoState());
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && !window.matchMedia("(min-width: 1280px)").matches) {
      setShowMobileSimulator(false);
    }
  }, []);

  useEffect(() => {
    if (state) {
      saveRupyzDemoState(state);
    }
  }, [state]);

  const actingAdmin: DemoApprover =
    DEMO_APPROVERS.find((approver) => approver.id === actingAdminId) ??
    DEMO_APPROVERS[0] ?? {
      id: "anita-golani",
      name: "Anita Golani",
      role: "Founder",
    };

  function handleApprove(orderId: string, approver: DemoApprover): void {
    setState((current) =>
      current ? approveFieldQuote(current, orderId, approver) : current,
    );
  }

  function handleAcceptQuote(orderId: string): void {
    setState((current) =>
      current ? simulateCustomerAcceptQuote(current, orderId) : current,
    );
  }

  function handleRequestChanges(orderId: string, note: string): void {
    setState((current) =>
      current ? simulateCustomerRequestChanges(current, orderId, note) : current,
    );
  }

  function handleUpdateQuantity(
    orderId: string,
    skuCode: string,
    billedQty: number,
    freeQty: number,
  ): void {
    setState((current) =>
      current
        ? updateFieldQuoteQuantities(current, orderId, skuCode, billedQty, freeQty)
        : current,
    );
  }

  function handleToggleAttendance(repId: string): void {
    setState((current) =>
      current ? toggleRepAttendance(current, repId) : current,
    );
  }

  function handleLogVisit(payload: LogFieldOutletVisitPayload): void {
    setState((current) =>
      current ? logFieldOutletVisit(current, payload) : current,
    );
  }

  function handleOnboardOutlet(payload: OnboardGeoTaggedOutletPayload): void {
    setState((current) =>
      current ? onboardGeoTaggedOutlet(current, payload) : current,
    );
  }

  function handleCreateMobileQuote(
    payload: CreateFieldQuoteFromMobilePayload,
  ): { orderId: string; quoteNumber: string } | null {
    if (!state) {
      return null;
    }

    const nextState = createFieldQuoteFromMobile(state, payload);

    if (nextState === state) {
      return null;
    }

    const created = nextState.orders[0];

    if (!created) {
      return null;
    }

    setState(nextState);
    setActiveSection("orders");
    setSelectedOrderId(created.id);

    return { orderId: created.id, quoteNumber: created.quote_number };
  }

  function handleAddProduct(payload: AddDemoProductPayload): void {
    setState((current) =>
      current ? addDemoProduct(current, payload) : current,
    );
  }

  function handleAddCustomer(payload: AddDemoCustomerPayload): void {
    setState((current) =>
      current ? addDemoCustomer(current, payload) : current,
    );
  }

  function handleCreateBeat(payload: CreateDemoBeatPayload): void {
    setState((current) =>
      current ? createDemoBeat(current, payload) : current,
    );
  }

  function handleAssignBeatPlanDay(
    beatId: string,
    day: string,
    repId: string,
  ): void {
    setState((current) =>
      current ? assignBeatPlanDay(current, beatId, day, repId) : current,
    );
  }

  function handleImportBeats(rows: CreateDemoBeatPayload[]): void {
    setState((current) =>
      current
        ? rows.reduce((next, row) => createDemoBeat(next, row), current)
        : current,
    );
  }

  function handleImportBeatPlans(rows: RupyzBeatPlanImportRow[]): void {
    setState((current) =>
      current
        ? rows.reduce(
            (next, row) =>
              assignBeatPlanDay(next, row.beatId, row.day, row.repId),
            current,
          )
        : current,
    );
  }

  function handleRecordPayment(payload: RecordDemoPaymentPayload): void {
    setState((current) =>
      current ? recordDemoPayment(current, payload) : current,
    );
  }

  function handleVerifyPayment(paymentId: string): void {
    setState((current) =>
      current ? verifyDemoPayment(current, paymentId) : current,
    );
  }

  function handleAddLead(payload: AddDemoLeadPayload): void {
    setState((current) =>
      current ? addDemoLead(current, payload) : current,
    );
  }

  function handleConvertLead(leadId: string): void {
    setState((current) =>
      current ? convertLeadToCustomer(current, leadId) : current,
    );
  }

  function handleResetDemo(): void {
    setState(resetRupyzDemoState());
    setSelectedOrderId(null);
    setSelectedVisitId(null);
    setActiveSection("overview");
    setStaffTab("dsr");
  }

  const header = (
    <PageHeader
      eyebrow="Rupyz Replacement Module (Preview)"
      title="Field Sales & Distribution"
      description="Field rep attendance, beat routing, outlet geo-tagging, and Quote → WhatsApp → Confirmed Order workflow"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={showMobileSimulator ? "primary" : "secondary"}
            leadingIcon={SmartphoneIcon}
            aria-pressed={showMobileSimulator}
            onClick={() => setShowMobileSimulator((current) => !current)}
          >
            Rep Mobile App (.apk Preview)
          </Button>
          <div className="flex items-center gap-1.5">
            <UserCheckIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
            <label
              htmlFor="rupyz-acting-admin"
              className="text-[11px] font-medium uppercase tracking-wider text-muted"
            >
              Acting Admin
            </label>
            <select
              id="rupyz-acting-admin"
              value={actingAdminId}
              onChange={(event) => setActingAdminId(event.target.value)}
              className="h-9 rounded-lg border border-hairline bg-surface px-2.5 text-[13px] font-medium text-ink focus:border-ink/30 focus-visible:outline-none"
            >
              {DEMO_APPROVERS.map((approver) => (
                <option key={approver.id} value={approver.id}>
                  {approver.name} — {approver.role}
                </option>
              ))}
            </select>
          </div>
          <Button
            variant="secondary"
            leadingIcon={RefreshCircleIcon}
            onClick={handleResetDemo}
            disabled={!state}
          >
            Reset Demo
          </Button>
        </div>
      }
    />
  );

  if (!state) {
    return (
      <div className="space-y-5">
        {header}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((slot) => (
            <div
              key={slot}
              className="h-24 animate-pulse rounded-2xl border border-hairline bg-surface motion-reduce:animate-none"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-2xl border border-hairline bg-surface motion-reduce:animate-none" />
      </div>
    );
  }

  const today = getDemoTodayDateOnly();
  const orders = state.orders;
  const pendingQuotes = orders.filter(
    (order) => order.approval_stage === "pending_admin_approval",
  );
  const changeRequests = orders.filter(
    (order) => order.approval_stage === "changes_requested",
  );
  const awaitingWhatsApp = orders.filter(
    (order) => order.approval_stage === "quote_sent_whatsapp",
  );
  const confirmedToday = orders.filter(
    (order) =>
      order.approval_stage === "order_confirmed" && order.order_date === today,
  );
  const confirmedTodayValue = confirmedToday.reduce(
    (total, order) => total + order.net_amount,
    0,
  );
  const activeReps = state.salesReps.filter((rep) => rep.status === "on_field");
  const pendingApprovalTotal = pendingQuotes.length + changeRequests.length;

  const selectedOrder =
    orders.find((order) => order.id === selectedOrderId) ?? null;
  const selectedVisit =
    state.visits.find((visit) => visit.id === selectedVisitId) ?? null;

  const orderColumns: DataTableColumn<DemoFieldOrder>[] = [
    {
      id: "quote",
      header: "Quote / Order #",
      cell: (order) => (
        <div className="space-y-0.5">
          <p className="font-medium tabular-nums text-ink">
            {order.order_number ?? order.quote_number}
          </p>
          <p className="text-[11px] tabular-nums text-muted">
            {order.order_number ? order.quote_number : order.rupyz_order_id}
          </p>
        </div>
      ),
    },
    {
      id: "outlet",
      header: "Outlet & Flow",
      cell: (order) => (
        <div className="space-y-1">
          <p className="font-medium text-ink">{order.outlet_name}</p>
          <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
            {RUPYZ_FLOW_LABELS[order.order_flow]}
          </span>
        </div>
      ),
    },
    {
      id: "rep",
      header: "Sales Rep",
      cell: (order) => <span className="text-ink">{order.rep_name}</span>,
    },
    {
      id: "units",
      header: "Units & Scheme",
      cell: (order) => (
        <div className="space-y-1">
          <p className="tabular-nums text-ink">
            <span className="font-medium">{order.billed_units}</span> +{" "}
            <span className="font-medium">{order.free_units}</span>{" "}
            <span className="text-[11px] text-muted">billed + free</span>
          </p>
          {order.scheme_code ? (
            <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium tabular-nums text-ink">
              {order.scheme_code}
            </span>
          ) : (
            <span className="text-[11px] text-muted">No scheme</span>
          )}
        </div>
      ),
    },
    {
      id: "amount",
      header: "Net Amount (₹)",
      align: "end",
      cell: (order) => (
        <span className="font-medium tabular-nums text-ink">
          {formatInr(order.net_amount)}
        </span>
      ),
    },
    {
      id: "stage",
      header: "Stage & WhatsApp Status",
      cell: (order) => {
        const indicator = getWhatsAppIndicator(order);

        return (
          <div className="space-y-1">
            <StatusPill
              tone={RUPYZ_STAGE_TONES[order.approval_stage]}
              label={RUPYZ_STAGE_LABELS[order.approval_stage]}
            />
            <p
              className={cx(
                "flex items-center gap-1 text-[11px] font-medium",
                indicator.sent ? "text-status-healthy" : "text-muted",
              )}
            >
              <ChatRoundCheckIcon aria-hidden="true" size={14} className="shrink-0" />
              <span>{indicator.label}</span>
            </p>
          </div>
        );
      },
    },
    {
      id: "approvedBy",
      header: "Approved By",
      cell: (order) => {
        if (!order.approved_by_name) {
          return <span className="text-[12px] text-muted">Awaiting Admin</span>;
        }

        return (
          <div className="space-y-1">
            <p className="font-medium text-ink">{order.approved_by_name}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              {order.approved_by_role ? (
                <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
                  {order.approved_by_role}
                </span>
              ) : null}
              <span className="text-[11px] tabular-nums text-muted">
                {formatDemoTimestamp(order.approved_at)}
              </span>
            </div>
          </div>
        );
      },
    },
    {
      id: "action",
      header: "Action",
      cell: (order) => {
        if (
          order.approval_stage === "pending_admin_approval" ||
          order.approval_stage === "changes_requested"
        ) {
          return (
            <Button
              size="sm"
              leadingIcon={CheckCircleIcon}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedOrderId(order.id);
              }}
            >
              Review & Approve
            </Button>
          );
        }

        if (order.approval_stage === "quote_sent_whatsapp") {
          return (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={ChatRoundCheckIcon}
              onClick={(event) => {
                event.stopPropagation();
                setSelectedOrderId(order.id);
              }}
            >
              WhatsApp Preview
            </Button>
          );
        }

        return (
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={DocumentTextIcon}
            onClick={(event) => {
              event.stopPropagation();
              setSelectedOrderId(order.id);
            }}
          >
            View Order
          </Button>
        );
      },
    },
  ];

  const repColumns: DataTableColumn<DemoSalesRep>[] = [
    {
      id: "rep",
      header: "Sales Rep",
      cell: (rep) => (
        <div className="space-y-0.5">
          <p className="font-medium text-ink">{rep.name}</p>
          <p className="text-[11px] tabular-nums text-muted">{rep.phone}</p>
        </div>
      ),
    },
    {
      id: "territory",
      header: "Territory",
      cell: (rep) => (
        <div className="space-y-1">
          <p className="text-ink">{rep.territory}</p>
          <StatusPill
            tone={rep.status === "on_field" ? "healthy" : "neutral"}
            label={
              rep.status === "on_field"
                ? "On Field"
                : rep.status === "day_ended"
                  ? "Day Ended"
                  : "Not Started"
            }
          />
        </div>
      ),
    },
    {
      id: "punch",
      header: "Punch In / Out",
      cell: (rep) => (
        <div className="space-y-0.5 tabular-nums text-ink">
          <p>
            <span className="text-muted">In</span>{" "}
            {rep.start_time ? formatTimeOnly(rep.start_time) : "—"}
          </p>
          <p>
            <span className="text-muted">Out</span>{" "}
            {rep.end_time
              ? formatTimeOnly(rep.end_time)
              : rep.status === "on_field"
                ? "Active"
                : "—"}
          </p>
        </div>
      ),
    },
    {
      id: "visits",
      header: "Completed Visits",
      align: "end",
      cell: (rep) => (
        <span className="font-medium tabular-nums text-ink">
          {rep.completed_visits}
        </span>
      ),
    },
    {
      id: "calls",
      header: "Productive Calls",
      align: "end",
      cell: (rep) => (
        <div>
          <p className="font-medium tabular-nums text-ink">
            {rep.productive_calls} / {rep.scheduled_calls}
          </p>
          <p className="text-[11px] text-muted">productive / scheduled</p>
        </div>
      ),
    },
    {
      id: "lines",
      header: "Lines / Call",
      align: "end",
      cell: (rep) => (
        <span className="tabular-nums text-ink">{rep.lines_per_call.toFixed(1)}</span>
      ),
    },
    {
      id: "orderValue",
      header: "Order Value (₹)",
      align: "end",
      cell: (rep) => (
        <span className="font-medium tabular-nums text-ink">
          {formatInr(rep.today_order_value)}
        </span>
      ),
    },
    {
      id: "target",
      header: "Monthly Target Progress",
      cell: (rep) => {
        const rawPct = (rep.monthly_achieved / rep.monthly_target) * 100;
        const clampedPct = Math.min(100, Math.max(0, Math.round(rawPct)));

        return (
          <div className="min-w-[170px] space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
              <span className="font-medium text-ink">{Math.round(rawPct)}%</span>
              <span className="text-muted">
                {formatInr(rep.monthly_achieved)} / {formatInr(rep.monthly_target)}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-canvas">
              <div
                className={cx(
                  "h-full rounded-full",
                  clampedPct >= 100 ? "bg-status-healthy" : "bg-action",
                )}
                style={{ width: `${clampedPct}%` }}
              />
            </div>
          </div>
        );
      },
    },
  ];

  const visitColumns: DataTableColumn<DemoOutletVisit>[] = [
    {
      id: "outlet",
      header: "Outlet & Rep",
      cell: (visit) => (
        <div className="space-y-0.5">
          <p className="font-medium text-ink">{visit.outlet_name}</p>
          <p className="text-[11px] text-muted">{visit.rep_name}</p>
        </div>
      ),
    },
    {
      id: "checkin",
      header: "Check-in / Check-out",
      cell: (visit) => (
        <div className="space-y-0.5 tabular-nums text-ink">
          <p>{formatDemoTimestamp(visit.check_in_at)}</p>
          <p className="text-[11px] text-muted">
            Out {formatDemoTimestamp(visit.checked_out_at)}
          </p>
        </div>
      ),
    },
    {
      id: "distance",
      header: "Check-in Distance",
      cell: (visit) => {
        const outOfRadius = visit.geofence_status === "out_of_range";

        return (
          <div className="space-y-1">
            <p className="font-medium tabular-nums text-ink">
              {visit.distance_from_outlet_m}m
            </p>
            <StatusPill
              tone={outOfRadius ? "critical" : "healthy"}
              label={outOfRadius ? "Out-of-Radius Flagged" : "Within Radius"}
            />
          </div>
        );
      },
    },
    {
      id: "outcome",
      header: "Outcome",
      cell: (visit) => (
        <StatusPill
          tone={
            visit.outcome === "order_captured" || visit.outcome === "order_booked"
              ? "healthy"
              : "warning"
          }
          label={
            visit.outcome === "order_captured"
              ? "Order Captured"
              : visit.outcome === "order_booked"
                ? "Order Booked"
                : visit.outcome === "follow_up"
                  ? "Follow-Up"
                  : "No Order"
          }
        />
      ),
    },
    {
      id: "reason",
      header: "No-Order Reason",
      cell: (visit) =>
        visit.no_order_reason ? (
          <span
            className="block max-w-[240px] truncate text-[12px] text-muted"
            title={visit.no_order_reason}
          >
            {visit.no_order_reason}
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      id: "photo",
      header: "Shelf Photo",
      cell: (visit) =>
        visit.has_shelf_photo ? (
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={CameraIcon}
            onClick={() => setSelectedVisitId(visit.id)}
          >
            View Shelf Photo
          </Button>
        ) : (
          <span className="text-[11px] text-muted">No photo</span>
        ),
    },
  ];

  return (
    <div className="space-y-5">
      {header}

      <div
        className={cx(
          "grid gap-5",
          showMobileSimulator && "xl:grid-cols-[minmax(0,1fr)_390px]",
        )}
      >
        <div className="min-w-0 space-y-5">
          <InlineNotice tone="warning" title="Simulated demo data — no backend schema changes">
            Field reps, outlet geo-tags, products, quotes, payments and leads are seeded in
            this browser&apos;s sessionStorage. Office approvals and customer replies are
            simulated locally; use Reset Demo to restore the fixtures.
          </InlineNotice>

          <div className="overflow-x-auto pb-1">
            <div
              role="group"
              aria-label="Rupyz modules"
              className="inline-flex min-w-max items-center gap-1 rounded-full border border-hairline bg-surface p-1"
            >
              {RUPYZ_SECTIONS.map((section) => {
                const isActive = activeSection === section.id;

                return (
                  <button
                    key={section.id}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => {
                      setActiveSection(section.id);
                      if (section.id === "staff") {
                        setStaffTab("dsr");
                      }
                    }}
                    className={cx(
                      "whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors",
                      isActive
                        ? "bg-action text-action-ink"
                        : "text-muted hover:bg-elevated hover:text-ink",
                    )}
                  >
                    {section.label}
                  </button>
                );
              })}
            </div>
          </div>

          {activeSection === "overview" ? (
            <RupyzOverviewHub
              state={state}
              onNavigate={(section) => {
                if (section === "staff") {
                  setStaffTab("dsr");
                }
                setActiveSection(section);
              }}
            />
          ) : null}

          {activeSection === "products" ? (
            <RupyzProductsView state={state} onAddProduct={handleAddProduct} />
          ) : null}

          {activeSection === "beat" ? (
            <RupyzBeatsView
              state={state}
              onCreateBeat={handleCreateBeat}
              onAssignBeatPlanDay={handleAssignBeatPlanDay}
              onImportBeats={handleImportBeats}
              onImportBeatPlans={handleImportBeatPlans}
            />
          ) : null}

          {activeSection === "target" ? <RupyzTargetView state={state} /> : null}

          {activeSection === "staff" ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-[20px] font-normal leading-tight tracking-[-0.02em] text-ink">
                  Staff
                </h2>
                <p className="text-[12px] text-muted">
                  Field attendance, daily sales report and visit geofence audit.
                </p>
              </div>

              <div
                role="group"
                aria-label="Staff sub-views"
                className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-hairline bg-surface p-1"
              >
                {STAFF_SUB_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    aria-pressed={staffTab === tab.id}
                    onClick={() => setStaffTab(tab.id)}
                    className={cx(
                      "whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] font-medium transition-colors",
                      staffTab === tab.id
                        ? "bg-action text-action-ink"
                        : "text-muted hover:bg-elevated hover:text-ink",
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {staffTab === "dsr" ? (
                <DataTable
                  label="Daily sales report and attendance"
                  columns={repColumns}
                  rows={state.salesReps}
                  getRowId={(rep) => rep.id}
                  getSearchText={(rep) => `${rep.name} ${rep.territory} ${rep.phone}`}
                  searchPlaceholder="Search reps or territories"
                  emptyState={
                    <EmptyState
                      icon={UsersGroupRoundedBoldIcon}
                      title="No attendance logged"
                      description="Field rep punch times and DSR metrics will appear here."
                    />
                  }
                  pageSize={10}
                />
              ) : (
                <DataTable
                  label="Visit and geofence audit"
                  columns={visitColumns}
                  rows={state.visits}
                  getRowId={(visit) => visit.id}
                  getSearchText={(visit) =>
                    [
                      visit.outlet_name,
                      visit.rep_name,
                      visit.no_order_reason ?? "",
                      visit.notes ?? "",
                      `${visit.distance_from_outlet_m}m`,
                    ].join(" ")
                  }
                  searchPlaceholder="Search outlets, reps or no-order reasons"
                  emptyState={
                    <EmptyState
                      icon={CameraIcon}
                      title="No visits audited"
                      description="Check-in distances, geofence flags and shelf photos will appear here."
                    />
                  }
                  pageSize={10}
                />
              )}
            </div>
          ) : null}

          {activeSection === "customer" ? (
            <RupyzCustomersView
              state={state}
              onAddCustomer={handleAddCustomer}
              onLogVisit={handleLogVisit}
              onCreateQuote={handleCreateMobileQuote}
            />
          ) : null}

          {activeSection === "orders" ? (
            <div className="space-y-4">
              <div>
                <h2 className="text-[20px] font-normal leading-tight tracking-[-0.02em] text-ink">
                  Field Orders &amp; Quote Approvals
                </h2>
                <p className="text-[12px] text-muted">
                  Click any row to open the horizontal approval drawer, WhatsApp preview and
                  Distributor Load Sheet.
                </p>
              </div>

              <div
                className={cx(
                  "grid gap-3 sm:grid-cols-2",
                  showMobileSimulator ? "2xl:grid-cols-4" : "xl:grid-cols-4",
                )}
              >
                <KpiCard
                  label="Active Reps on Field"
                  value={String(activeReps.length)}
                  detail={`${activeReps.length} of ${state.salesReps.length} reps punched in today`}
                  icon={UsersGroupRoundedBoldIcon}
                  iconClassName="bg-canvas text-ink"
                />
                <KpiCard
                  label="Pending Quote Approvals"
                  value={String(pendingApprovalTotal)}
                  detail={`${pendingQuotes.length} new · ${changeRequests.length} changes requested`}
                  icon={ClockCircleBoldIcon}
                  iconClassName="bg-status-warning-soft text-status-warning"
                />
                <KpiCard
                  label="Awaiting Customer WhatsApp"
                  value={String(awaitingWhatsApp.length)}
                  detail={`${awaitingWhatsApp.length} approved ${awaitingWhatsApp.length === 1 ? "quote" : "quotes"} awaiting reply`}
                  icon={ChatRoundCheckBoldIcon}
                  iconClassName="bg-canvas text-ink"
                />
                <KpiCard
                  label="Confirmed Orders Today"
                  value={String(confirmedToday.length)}
                  detail={`${formatInr(confirmedTodayValue)} booked today`}
                  icon={BagCheckBoldIcon}
                  iconClassName="bg-status-healthy-soft text-status-healthy"
                />
              </div>

              <DataTable
                label="Field orders and quote approvals"
                columns={orderColumns}
                rows={state.orders}
                getRowId={(order) => order.id}
                getSearchText={(order) =>
                  [
                    order.quote_number,
                    order.order_number ?? "",
                    order.rupyz_order_id,
                    order.outlet_name,
                    order.rep_name,
                    order.customer_phone,
                    order.approved_by_name ?? "",
                    order.scheme_code ?? "",
                  ].join(" ")
                }
                searchPlaceholder="Search quotes, orders, outlets, reps or approvers"
                tabs={ORDER_FILTER_TABS}
                defaultTabId="all"
                tabVariant="pills"
                onRowClick={(order) => setSelectedOrderId(order.id)}
                emptyState={
                  <EmptyState
                    icon={BillListIcon}
                    title="No quotes match this filter"
                    description="Adjust the sub-filter or reset the demo to restore the seeded quote pipeline."
                  />
                }
                pageSize={10}
              />
            </div>
          ) : null}

          {activeSection === "payment" ? (
            <RupyzPaymentView
              state={state}
              onRecordPayment={handleRecordPayment}
              onVerifyPayment={handleVerifyPayment}
            />
          ) : null}

          {activeSection === "lead" ? (
            <RupyzLeadView
              state={state}
              onAddLead={handleAddLead}
              onConvertLead={handleConvertLead}
            />
          ) : null}
        </div>

        {showMobileSimulator ? (
          <aside
            aria-label="Field rep mobile app simulator"
            className="min-w-0 xl:sticky xl:top-6 xl:self-start"
          >
            <div className="space-y-2.5">
              <p className="text-center text-[10px] font-medium tracking-[0.16em] text-muted">
                REP MOBILE APP (.apk PREVIEW)
              </p>
              <RepMobileSimulator
                state={state}
                onToggleAttendance={handleToggleAttendance}
                onLogVisit={handleLogVisit}
                onOnboardOutlet={handleOnboardOutlet}
                onCreateQuote={handleCreateMobileQuote}
              />
            </div>
          </aside>
        ) : null}
      </div>

      <QuoteReviewDrawer
        order={selectedOrder}
        outlet={
          selectedOrder
            ? (state.outlets.find((outlet) => outlet.name === selectedOrder.outlet_name) ??
              null)
            : null
        }
        actingAdmin={actingAdmin}
        onClose={() => setSelectedOrderId(null)}
        onApprove={handleApprove}
        onAcceptQuote={handleAcceptQuote}
        onRequestChanges={handleRequestChanges}
        onUpdateQuantity={handleUpdateQuantity}
      />

      <ShelfPhotoDrawer
        visit={selectedVisit}
        onClose={() => setSelectedVisitId(null)}
      />
    </div>
  );
}
