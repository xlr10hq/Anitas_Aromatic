"use client";

import { useState } from "react";
import {
  AddCircleIcon,
  CheckCircleIcon,
  StarIcon,
  UserCheckIcon,
  WalletIcon,
} from "@solar-icons/react/linear";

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
  TextArea,
  TextInput,
} from "@/components/ui/form-controls";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatDateOnly, formatInr } from "@/lib/masters";
import {
  getDemoTodayDateOnly,
  type AddDemoLeadPayload,
  type DemoLead,
  type DemoLeadSource,
  type DemoLeadStage,
  type DemoPaymentEntry,
  type DemoPaymentMode,
  type DemoPaymentStatus,
  type DemoSalesTarget,
  type RecordDemoPaymentPayload,
  type RupyzDemoState,
} from "@/lib/rupyz-demo";

function progressPct(achieved: number, target: number): number {
  if (!Number.isFinite(target) || target <= 0) {
    return 0;
  }

  return Math.round((achieved / target) * 100);
}

function ProgressBar({ achieved, target }: { achieved: number; target: number }) {
  const rawPct = progressPct(achieved, target);
  const clamped = Math.max(0, Math.min(100, rawPct));

  return (
    <div className="min-w-[120px] space-y-1">
      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
        <span className="font-medium text-ink">{rawPct}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-canvas">
        <div
          className={cx(
            "h-full rounded-full",
            clamped >= 100 ? "bg-status-healthy" : "bg-action",
          )}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

/** Target vs achievement table with progress bars. */
export function RupyzTargetView({ state }: { state: RupyzDemoState }) {
  const columns: DataTableColumn<DemoSalesTarget>[] = [
    {
      id: "rep",
      header: "Rep & Territory",
      cell: (target) => (
        <div className="space-y-0.5">
          <p className="font-medium text-ink">{target.rep_name}</p>
          <p className="text-[11px] text-muted">
            {target.territory} · {target.month_label}
          </p>
        </div>
      ),
    },
    {
      id: "targetValue",
      header: "₹ Target",
      align: "end",
      cell: (target) => (
        <span className="tabular-nums text-ink">{formatInr(target.target_value)}</span>
      ),
    },
    {
      id: "achievedValue",
      header: "₹ Achieved",
      align: "end",
      cell: (target) => (
        <span className="font-medium tabular-nums text-ink">
          {formatInr(target.achieved_value)}
        </span>
      ),
    },
    {
      id: "pct",
      header: "% Achieved",
      cell: (target) => (
        <ProgressBar achieved={target.achieved_value} target={target.target_value} />
      ),
    },
    {
      id: "orderCount",
      header: "Order Count",
      align: "end",
      cell: (target) => (
        <span className="tabular-nums text-ink">
          <span className="font-medium">{target.order_count_achieved}</span> /{" "}
          {target.order_count_target}
        </span>
      ),
    },
    {
      id: "activeOutlets",
      header: "Active Outlets",
      align: "end",
      cell: (target) => (
        <span className="tabular-nums text-ink">
          <span className="font-medium">{target.active_outlets_achieved}</span> /{" "}
          {target.active_outlets_target}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[20px] font-normal leading-tight tracking-[-0.02em] text-ink">
          Target vs Achievement
        </h2>
        <p className="text-[12px] text-muted">
          Territory targets for {state.targets[0]?.month_label ?? "the current month"}.
        </p>
      </div>
      <DataTable
        label="Rupyz sales targets"
        columns={columns}
        rows={state.targets}
        getRowId={(target) => target.id}
        getSearchText={(target) => `${target.rep_name} ${target.territory} ${target.month_label}`}
        searchPlaceholder="Search rep or territory"
        emptyState={
          <EmptyState
            icon={StarIcon}
            title="No targets configured"
            description="Rep and territory targets will appear here."
          />
        }
        pageSize={10}
      />
    </div>
  );
}

interface RecordPaymentDrawerProps {
  state: RupyzDemoState;
  onClose: () => void;
  onRecordPayment: (payload: RecordDemoPaymentPayload) => void;
  onRecorded: (receiptLabel: string) => void;
}

function RecordPaymentDrawer({
  state,
  onClose,
  onRecordPayment,
  onRecorded,
}: RecordPaymentDrawerProps) {
  const [outletName, setOutletName] = useState(state.outlets[0]?.name ?? "");
  const [repName, setRepName] = useState(state.salesReps[0]?.name ?? "");
  const [paymentDate, setPaymentDate] = useState(getDemoTodayDateOnly());
  const [mode, setMode] = useState<DemoPaymentMode>("UPI");
  const [referenceNo, setReferenceNo] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(): void {
    const parsedAmount = Number(amount);

    if (!outletName || !repName || !referenceNo.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Select outlet and rep, enter reference number and a valid amount.");
      return;
    }

    onRecordPayment({
      outlet_name: outletName,
      rep_name: repName,
      payment_date: paymentDate || getDemoTodayDateOnly(),
      mode,
      reference_no: referenceNo.trim(),
      amount: parsedAmount,
      notes: notes.trim() || null,
    });
    onRecorded(`${formatInr(parsedAmount)} payment for ${outletName}`);
    onClose();
  }

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Rupyz Payment"
      title="Record Payment"
      description="Log a field collection for office verification."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button leadingIcon={WalletIcon} onClick={handleSubmit}>
            Record Payment
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Outlet" htmlFor="rupyz-payment-outlet" required>
            <SelectInput
              id="rupyz-payment-outlet"
              value={outletName}
              onChange={(event) => setOutletName(event.target.value)}
            >
              {state.outlets.map((outlet) => (
                <option key={outlet.id} value={outlet.name}>
                  {outlet.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Sales Rep" htmlFor="rupyz-payment-rep" required>
            <SelectInput
              id="rupyz-payment-rep"
              value={repName}
              onChange={(event) => setRepName(event.target.value)}
            >
              {state.salesReps.map((rep) => (
                <option key={rep.id} value={rep.name}>
                  {rep.name}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Payment Date" htmlFor="rupyz-payment-date">
            <TextInput
              id="rupyz-payment-date"
              type="date"
              value={paymentDate}
              onChange={(event) => setPaymentDate(event.target.value)}
            />
          </FormField>
          <FormField label="Mode" htmlFor="rupyz-payment-mode">
            <SelectInput
              id="rupyz-payment-mode"
              value={mode}
              onChange={(event) => setMode(event.target.value as DemoPaymentMode)}
            >
              <option value="UPI">UPI</option>
              <option value="Cheque">Cheque</option>
              <option value="NEFT">NEFT</option>
              <option value="Cash">Cash</option>
            </SelectInput>
          </FormField>
          <FormField label="Reference No." htmlFor="rupyz-payment-ref" required>
            <TextInput
              id="rupyz-payment-ref"
              value={referenceNo}
              onChange={(event) => setReferenceNo(event.target.value)}
              placeholder="UPI / cheque / NEFT reference"
            />
          </FormField>
          <FormField label="Amount (₹)" htmlFor="rupyz-payment-amount" required>
            <TextInput
              id="rupyz-payment-amount"
              type="number"
              min={0}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="14284"
            />
          </FormField>
        </div>
        <FormField label="Notes" htmlFor="rupyz-payment-notes">
          <TextArea
            id="rupyz-payment-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="min-h-20"
            placeholder="Optional collection context"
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

const PAYMENT_STATUS_LABELS: Record<DemoPaymentStatus, string> = {
  verified: "Verified",
  pending_verification: "Pending Verification",
  bounced: "Bounced",
};

const PAYMENT_STATUS_TONES: Record<DemoPaymentStatus, "healthy" | "warning" | "critical"> = {
  verified: "healthy",
  pending_verification: "warning",
  bounced: "critical",
};

export interface RupyzPaymentViewProps {
  state: RupyzDemoState;
  onRecordPayment: (payload: RecordDemoPaymentPayload) => void;
  onVerifyPayment: (paymentId: string) => void;
}

/** Payment collections summary, register and 1-click receipt verification. */
export function RupyzPaymentView({
  state,
  onRecordPayment,
  onVerifyPayment,
}: RupyzPaymentViewProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const verifiedTotal = state.payments
    .filter((payment) => payment.status === "verified")
    .reduce((total, payment) => total + payment.amount, 0);
  const pendingTotal = state.payments
    .filter((payment) => payment.status === "pending_verification")
    .reduce((total, payment) => total + payment.amount, 0);
  const bouncedTotal = state.payments
    .filter((payment) => payment.status === "bounced")
    .reduce((total, payment) => total + payment.amount, 0);

  const columns: DataTableColumn<DemoPaymentEntry>[] = [
    {
      id: "receipt",
      header: "Receipt No.",
      cell: (payment) => (
        <span className="text-[12px] font-medium tabular-nums text-ink">
          {payment.receipt_no}
        </span>
      ),
    },
    {
      id: "outlet",
      header: "Outlet",
      cell: (payment) => <span className="text-[12px] text-ink">{payment.outlet_name}</span>,
    },
    {
      id: "rep",
      header: "Rep",
      cell: (payment) => <span className="text-[12px] text-ink">{payment.rep_name}</span>,
    },
    {
      id: "date",
      header: "Date",
      cell: (payment) => (
        <span className="text-[12px] tabular-nums text-ink">
          {formatDateOnly(payment.payment_date)}
        </span>
      ),
    },
    {
      id: "mode",
      header: "Mode",
      cell: (payment) => (
        <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
          {payment.mode}
        </span>
      ),
    },
    {
      id: "reference",
      header: "Reference",
      cell: (payment) => (
        <span className="text-[11px] tabular-nums text-muted">{payment.reference_no}</span>
      ),
    },
    {
      id: "amount",
      header: "Amount (₹)",
      align: "end",
      cell: (payment) => (
        <span className="font-medium tabular-nums text-ink">
          {formatInr(payment.amount)}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      cell: (payment) => (
        <StatusPill
          tone={PAYMENT_STATUS_TONES[payment.status]}
          label={PAYMENT_STATUS_LABELS[payment.status]}
        />
      ),
    },
    {
      id: "action",
      header: "Action",
      cell: (payment) =>
        payment.status === "pending_verification" ? (
          <Button
            size="sm"
            leadingIcon={CheckCircleIcon}
            onClick={() => {
              onVerifyPayment(payment.id);
              setToast(`${payment.receipt_no} verified for ${formatInr(payment.amount)}.`);
            }}
          >
            Verify Receipt
          </Button>
        ) : (
          <span className="text-[11px] text-muted">
            {payment.status === "verified" ? "Verified" : "No action"}
          </span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-normal leading-tight tracking-[-0.02em] text-ink">
            Payment Collections
          </h2>
          <p className="text-[12px] text-muted">
            Field receipts and office verification queue.
          </p>
        </div>
        <Button size="sm" leadingIcon={AddCircleIcon} onClick={() => setAddOpen(true)}>
          + Record Payment
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-hairline bg-surface p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Verified ₹
          </p>
          <p className="mt-1.5 text-xl font-semibold tabular-nums text-status-healthy">
            {formatInr(verifiedTotal)}
          </p>
        </div>
        <div className="rounded-2xl border border-hairline bg-surface p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Pending Verification ₹
          </p>
          <p className="mt-1.5 text-xl font-semibold tabular-nums text-status-warning">
            {formatInr(pendingTotal)}
          </p>
        </div>
        <div className="rounded-2xl border border-hairline bg-surface p-4">
          <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
            Bounced ₹
          </p>
          <p className="mt-1.5 text-xl font-semibold tabular-nums text-status-critical">
            {formatInr(bouncedTotal)}
          </p>
        </div>
      </div>

      {toast ? <InlineNotice tone="healthy" title={toast} /> : null}

      <DataTable
        label="Rupyz payment collections"
        columns={columns}
        rows={state.payments}
        getRowId={(payment) => payment.id}
        getSearchText={(payment) =>
          [
            payment.receipt_no,
            payment.outlet_name,
            payment.rep_name,
            payment.mode,
            payment.reference_no,
            payment.status,
          ].join(" ")
        }
        searchPlaceholder="Search receipt, outlet, rep, mode or reference"
        emptyState={
          <EmptyState
            icon={WalletIcon}
            title="No payment entries"
            description="Record a field payment to see it in the verification queue."
          />
        }
        pageSize={10}
      />

      {addOpen ? (
        <RecordPaymentDrawer
          state={state}
          onClose={() => setAddOpen(false)}
          onRecordPayment={onRecordPayment}
          onRecorded={(label) => setToast(`${label} recorded and queued for verification.`)}
        />
      ) : null}
    </div>
  );
}

interface AddLeadDrawerProps {
  state: RupyzDemoState;
  onClose: () => void;
  onAddLead: (payload: AddDemoLeadPayload) => void;
  onAdded: (name: string) => void;
}

const LEAD_SOURCES: readonly DemoLeadSource[] = [
  "Field Visit",
  "Instagram",
  "Justdial",
  "Referral",
];

function AddLeadDrawer({
  state,
  onClose,
  onAddLead,
  onAdded,
}: AddLeadDrawerProps) {
  const [businessName, setBusinessName] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [city, setCity] = useState("Mumbai");
  const [buyerType, setBuyerType] = useState<"Salon" | "Wholesale Retailer">("Salon");
  const [source, setSource] = useState<DemoLeadSource>("Field Visit");
  const [assignedRep, setAssignedRep] = useState(state.salesReps[0]?.name ?? "");
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(): void {
    if (!businessName.trim() || !contactPerson.trim() || !whatsapp.trim() || !city.trim()) {
      setError("Enter business name, contact person, WhatsApp number and city.");
      return;
    }

    onAddLead({
      business_name: businessName.trim(),
      contact_person: contactPerson.trim(),
      whatsapp_number: whatsapp.trim(),
      city: city.trim(),
      buyer_type: buyerType,
      source,
      assigned_rep_name: assignedRep,
    });
    onAdded(businessName.trim());
    onClose();
  }

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Rupyz Lead"
      title="Add Lead"
      description="Capture a prospective salon or wholesale retailer."
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button leadingIcon={AddCircleIcon} onClick={handleSubmit}>
            Add Lead
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <FormField label="Business Name" htmlFor="rupyz-lead-business" required>
          <TextInput
            id="rupyz-lead-business"
            value={businessName}
            onChange={(event) => setBusinessName(event.target.value)}
            placeholder="Salon or wholesale business"
          />
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="Contact Person" htmlFor="rupyz-lead-contact" required>
            <TextInput
              id="rupyz-lead-contact"
              value={contactPerson}
              onChange={(event) => setContactPerson(event.target.value)}
            />
          </FormField>
          <FormField label="WhatsApp Number" htmlFor="rupyz-lead-whatsapp" required>
            <TextInput
              id="rupyz-lead-whatsapp"
              value={whatsapp}
              onChange={(event) => setWhatsapp(event.target.value)}
              inputMode="tel"
              placeholder="+91"
            />
          </FormField>
          <FormField label="City" htmlFor="rupyz-lead-city" required>
            <TextInput
              id="rupyz-lead-city"
              value={city}
              onChange={(event) => setCity(event.target.value)}
            />
          </FormField>
          <FormField label="Buyer Type" htmlFor="rupyz-lead-buyer-type">
            <SelectInput
              id="rupyz-lead-buyer-type"
              value={buyerType}
              onChange={(event) =>
                setBuyerType(event.target.value as "Salon" | "Wholesale Retailer")
              }
            >
              <option value="Salon">Salon</option>
              <option value="Wholesale Retailer">Wholesale Retailer</option>
            </SelectInput>
          </FormField>
          <FormField label="Source" htmlFor="rupyz-lead-source">
            <SelectInput
              id="rupyz-lead-source"
              value={source}
              onChange={(event) => setSource(event.target.value as DemoLeadSource)}
            >
              {LEAD_SOURCES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </SelectInput>
          </FormField>
          <FormField label="Assigned Rep" htmlFor="rupyz-lead-rep">
            <SelectInput
              id="rupyz-lead-rep"
              value={assignedRep}
              onChange={(event) => setAssignedRep(event.target.value)}
            >
              {state.salesReps.map((rep) => (
                <option key={rep.id} value={rep.name}>
                  {rep.name} — {rep.territory}
                </option>
              ))}
            </SelectInput>
          </FormField>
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

const LEAD_STAGE_LABELS: Record<DemoLeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  sample_sent: "Sample Sent",
  converted: "Converted",
};

const LEAD_STAGE_TONES: Record<
  DemoLeadStage,
  "healthy" | "warning" | "critical" | "neutral"
> = {
  new: "neutral",
  contacted: "warning",
  sample_sent: "warning",
  converted: "healthy",
};

const LEAD_FILTER_TABS: readonly DataTableTab<DemoLead>[] = [
  { id: "all", label: "All" },
  { id: "new", label: "New", predicate: (lead) => lead.stage === "new" },
  {
    id: "contacted",
    label: "Contacted",
    predicate: (lead) => lead.stage === "contacted",
  },
  {
    id: "sample_sent",
    label: "Sample Sent",
    predicate: (lead) => lead.stage === "sample_sent",
  },
  {
    id: "converted",
    label: "Converted",
    predicate: (lead) => lead.stage === "converted",
  },
];

export interface RupyzLeadViewProps {
  state: RupyzDemoState;
  onAddLead: (payload: AddDemoLeadPayload) => void;
  onConvertLead: (leadId: string) => void;
}

/** Lead pipeline with stage pills and 1-click conversion to Customer List. */
export function RupyzLeadView({
  state,
  onAddLead,
  onConvertLead,
}: RupyzLeadViewProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const columns: DataTableColumn<DemoLead>[] = [
    {
      id: "leadCode",
      header: "Lead Code",
      cell: (lead) => (
        <span className="text-[12px] font-medium tabular-nums text-ink">
          {lead.lead_code}
        </span>
      ),
    },
    {
      id: "business",
      header: "Business & Contact",
      cell: (lead) => (
        <div className="space-y-0.5">
          <p className="font-medium text-ink">{lead.business_name}</p>
          <p className="text-[11px] text-muted">{lead.contact_person}</p>
        </div>
      ),
    },
    {
      id: "whatsapp",
      header: "WhatsApp Number",
      cell: (lead) => (
        <span className="text-[12px] tabular-nums text-ink">{lead.whatsapp_number}</span>
      ),
    },
    {
      id: "city",
      header: "City",
      cell: (lead) => <span className="text-[12px] text-ink">{lead.city}</span>,
    },
    {
      id: "buyerType",
      header: "Buyer Type",
      cell: (lead) => (
        <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
          {lead.buyer_type}
        </span>
      ),
    },
    {
      id: "source",
      header: "Source",
      cell: (lead) => (
        <span className="inline-flex rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[11px] font-medium text-muted">
          {lead.source}
        </span>
      ),
    },
    {
      id: "rep",
      header: "Assigned Rep",
      cell: (lead) => <span className="text-[12px] text-ink">{lead.assigned_rep_name}</span>,
    },
    {
      id: "stage",
      header: "Stage",
      cell: (lead) => (
        <StatusPill
          tone={LEAD_STAGE_TONES[lead.stage]}
          label={LEAD_STAGE_LABELS[lead.stage]}
        />
      ),
    },
    {
      id: "action",
      header: "Action",
      cell: (lead) =>
        lead.stage === "converted" ? (
          <span className="text-[11px] text-muted">Converted</span>
        ) : (
          <Button
            size="sm"
            leadingIcon={UserCheckIcon}
            onClick={() => {
              onConvertLead(lead.id);
              setToast(
                `${lead.business_name} converted — added to Customer List with Geo Verified pending.`,
              );
            }}
          >
            Convert to Customer
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-normal leading-tight tracking-[-0.02em] text-ink">
            Lead Pipeline
          </h2>
          <p className="text-[12px] text-muted">
            Prospective salons and wholesale retailers ·{" "}
            <span className="tabular-nums">{state.leads.length}</span> leads
          </p>
        </div>
        <Button size="sm" leadingIcon={AddCircleIcon} onClick={() => setAddOpen(true)}>
          + Add Lead
        </Button>
      </div>

      {toast ? <InlineNotice tone="healthy" title={toast} /> : null}

      <DataTable
        label="Rupyz lead pipeline"
        columns={columns}
        rows={state.leads}
        getRowId={(lead) => lead.id}
        getSearchText={(lead) =>
          [
            lead.lead_code,
            lead.business_name,
            lead.contact_person,
            lead.whatsapp_number,
            lead.city,
            lead.assigned_rep_name,
            lead.source,
          ].join(" ")
        }
        searchPlaceholder="Search lead, business, contact, city or rep"
        tabs={LEAD_FILTER_TABS}
        defaultTabId="all"
        tabVariant="pills"
        emptyState={
          <EmptyState
            icon={StarIcon}
            title="No leads match this filter"
            description="Choose another stage filter or add a new prospect lead."
          />
        }
        pageSize={10}
      />

      {addOpen ? (
        <AddLeadDrawer
          state={state}
          onClose={() => setAddOpen(false)}
          onAddLead={onAddLead}
          onAdded={(name) => setToast(`${name} added to the lead pipeline.`)}
        />
      ) : null}
    </div>
  );
}
