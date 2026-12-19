"use client";

import {
  AltArrowRightIcon,
  BagIcon,
  BillListIcon,
  BoxIcon,
  ClockCircleIcon,
  StarIcon,
  UserCheckIcon,
  UsersGroupRoundedIcon,
  WalletIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { formatInr } from "@/lib/masters";
import type { RupyzDemoState } from "@/lib/rupyz-demo";

export type RupyzSectionId =
  | "overview"
  | "products"
  | "beat"
  | "target"
  | "staff"
  | "customer"
  | "orders"
  | "payment"
  | "lead";

export interface RupyzOverviewHubProps {
  state: RupyzDemoState;
  onNavigate: (section: RupyzSectionId) => void;
}

/** "Start your day" landing hub for the Rupyz field sales demo. */
export function RupyzOverviewHub({ state, onNavigate }: RupyzOverviewHubProps) {
  const activeProducts = state.products.filter((product) => product.is_active);
  const onFieldCount = state.salesReps.filter(
    (rep) => rep.status === "on_field",
  ).length;
  const dayEndedCount = state.salesReps.filter(
    (rep) => rep.status === "day_ended",
  ).length;
  const notStartedCount = state.salesReps.filter(
    (rep) => rep.status === "not_started",
  ).length;
  const pendingQuotes = state.orders.filter(
    (order) =>
      order.approval_stage === "pending_admin_approval" ||
      order.approval_stage === "changes_requested",
  );
  const pendingPayments = state.payments.filter(
    (payment) => payment.status === "pending_verification",
  );
  const pendingPaymentTotal = pendingPayments.reduce(
    (total, payment) => total + payment.amount,
    0,
  );
  const newLeads = state.leads.filter((lead) => lead.stage === "new").length;

  const totalCustomers = state.beats.reduce(
    (total, beat) => total + beat.customer_count,
    0,
  );
  const totalTc = state.beats.reduce((total, beat) => total + beat.tc, 0);
  const totalPc = state.beats.reduce((total, beat) => total + beat.pc, 0);
  const totalBeatOrderValue = state.beats.reduce(
    (total, beat) => total + beat.order_value,
    0,
  );

  const quickCards = [
    {
      id: "products" as const,
      label: "Products",
      metric: `${activeProducts.length} active · ${state.products.length} SKUs`,
      icon: BoxIcon,
    },
    {
      id: "customer" as const,
      label: "Customer",
      metric: `${state.outlets.length} outlets · ${state.outlets.filter((outlet) => outlet.geo_verified).length} geo-verified`,
      icon: UsersGroupRoundedIcon,
    },
    {
      id: "staff" as const,
      label: "Staff",
      metric: `${onFieldCount} on field · ${notStartedCount} not started`,
      icon: UserCheckIcon,
    },
    {
      id: "orders" as const,
      label: "Orders",
      metric: `${pendingQuotes.length} pending approval · ${state.orders.length} total`,
      icon: BillListIcon,
    },
    {
      id: "payment" as const,
      label: "Payment",
      metric: `${formatInr(pendingPaymentTotal)} pending verification`,
      icon: WalletIcon,
    },
    {
      id: "lead" as const,
      label: "Lead",
      metric: `${newLeads} new · ${state.leads.length} total leads`,
      icon: StarIcon,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
        <section className="space-y-3">
          <div className="space-y-1">
            <h2 className="text-[22px] font-normal leading-tight tracking-[-0.02em] text-ink">
              Start your day
            </h2>
            <p className="text-[13px] leading-5 text-muted">
              Track your daily field sales, beats, quotes, and collections
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {quickCards.map((card) => {
              const Icon = card.icon;

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onNavigate(card.id)}
                  className="group flex min-h-[104px] flex-col justify-between gap-3 rounded-2xl border border-hairline bg-surface p-4 text-start transition-colors hover:bg-elevated"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon
                        aria-hidden="true"
                        size={20}
                        className="shrink-0 text-muted transition-colors group-hover:text-ink"
                      />
                      <p className="text-[13px] font-medium text-ink">{card.label}</p>
                    </div>
                    <AltArrowRightIcon
                      aria-hidden="true"
                      size={16}
                      className="shrink-0 text-muted"
                    />
                  </div>
                  <p className="text-[11px] leading-4 text-muted tabular-nums">
                    {card.metric}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        <div className="space-y-3">
          <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheckIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
                <h3 className="text-[13px] font-medium text-ink">Staffs Today Status</h3>
              </div>
              <span className="text-[11px] tabular-nums text-muted">
                {state.salesReps.length} reps
              </span>
            </div>

            <ul className="space-y-2">
              <li className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas px-3 py-2">
                <div className="flex items-center gap-2">
                  <StatusPill tone="healthy" label="On Field / Started" />
                </div>
                <span className="text-[13px] font-semibold tabular-nums text-ink">
                  {onFieldCount}
                </span>
              </li>
              <li className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas px-3 py-2">
                <StatusPill tone="neutral" label="Day Ended" />
                <span className="text-[13px] font-semibold tabular-nums text-ink">
                  {dayEndedCount}
                </span>
              </li>
              <li className="flex items-center justify-between gap-2 rounded-xl border border-hairline bg-canvas px-3 py-2">
                <StatusPill tone="neutral" label="Not Started" />
                <span className="text-[13px] font-semibold tabular-nums text-ink">
                  {notStartedCount}
                </span>
              </li>
            </ul>

            <Button
              fullWidth
              size="sm"
              variant="secondary"
              trailingIcon={AltArrowRightIcon}
              onClick={() => onNavigate("staff")}
            >
              View Staff
            </Button>
          </section>

          <section className="space-y-3 rounded-2xl border border-hairline bg-surface p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BagIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
                <h3 className="text-[13px] font-medium text-ink">Beat Analytics</h3>
              </div>
              <span className="text-[11px] tabular-nums text-muted">
                {state.beats.length} beats
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-hairline bg-canvas px-3 py-2">
                <dt className="text-[10px] uppercase tracking-wider text-muted">Active Beats</dt>
                <dd className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  {state.beats.length}
                </dd>
              </div>
              <div className="rounded-xl border border-hairline bg-canvas px-3 py-2">
                <dt className="text-[10px] uppercase tracking-wider text-muted">Total Customers</dt>
                <dd className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  {totalCustomers}
                </dd>
              </div>
              <div className="rounded-xl border border-hairline bg-canvas px-3 py-2">
                <dt className="text-[10px] uppercase tracking-wider text-muted">
                  Total Calls (TC)
                </dt>
                <dd className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  {totalTc}
                </dd>
              </div>
              <div className="rounded-xl border border-hairline bg-canvas px-3 py-2">
                <dt className="text-[10px] uppercase tracking-wider text-muted">
                  Productive Calls (PC)
                </dt>
                <dd className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  {totalPc}
                </dd>
              </div>
              <div className="col-span-2 rounded-xl border border-hairline bg-canvas px-3 py-2">
                <dt className="text-[10px] uppercase tracking-wider text-muted">
                  Today&apos;s Order Value (₹)
                </dt>
                <dd className="mt-0.5 text-[14px] font-semibold tabular-nums text-ink">
                  {formatInr(totalBeatOrderValue)}
                </dd>
              </div>
            </dl>

            <Button
              fullWidth
              size="sm"
              variant="secondary"
              trailingIcon={AltArrowRightIcon}
              onClick={() => onNavigate("beat")}
            >
              View Beats
            </Button>
          </section>
        </div>
      </div>

      {pendingQuotes.length > 0 ? (
        <button
          type="button"
          onClick={() => onNavigate("orders")}
          className="flex w-full flex-wrap items-center justify-between gap-3 rounded-2xl border border-status-warning-line bg-status-warning-soft px-4 py-3 text-start transition-colors hover:bg-elevated"
        >
          <span className="flex items-center gap-2">
            <ClockCircleIcon
              aria-hidden="true"
              size={16}
              className="shrink-0 text-status-warning"
            />
            <span className="text-[12px] font-medium text-ink">
              <span className="tabular-nums">{pendingQuotes.length}</span>{" "}
              {pendingQuotes.length === 1 ? "quote" : "quotes"} awaiting Anita /
              Devendra approval
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-status-warning">
            Open Orders
            <AltArrowRightIcon aria-hidden="true" size={14} />
          </span>
        </button>
      ) : null}
    </div>
  );
}
