import {
  BoxMinimalisticIcon as BoxMinimalisticBoldDuotoneIcon,
  ClockCircleIcon as ClockCircleBoldDuotoneIcon,
  LayersIcon as LayersBoldDuotoneIcon,
  UsersGroupRoundedIcon as UsersGroupRoundedBoldDuotoneIcon,
} from "@solar-icons/react/bold-duotone";
import { ArrowRightIcon, ClockCircleIcon, LayersIcon } from "@solar-icons/react/linear";
import Link from "next/link";
import type { ReactNode } from "react";

import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/cn";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const EXPIRY_WINDOW_DAYS = 60;
const numberFormatter = new Intl.NumberFormat("en-IN");

function toIsoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function formatCount(value: number | null): string {
  return value === null ? "—" : numberFormatter.format(value);
}

function countOf(result: { count: number | null; error: unknown }): number | null {
  return result.error ? null : (result.count ?? 0);
}

type MetricCardProps = {
  label: string;
  hint: string;
  value: number | null;
  icon: ReactNode;
  toneClassName?: string;
};

/** DESIGN.md §3.3 — 20×20px `rounded-md` soft-tinted badge beside the KPI. */
function MetricCard({ label, hint, value, icon, toneClassName }: MetricCardProps) {
  return (
    <article className="rounded-2xl border border-hairline bg-surface p-4">
      <div className="flex items-center gap-2">
        <span
          className={cn(
            "flex h-5 w-5 items-center justify-center rounded-md bg-canvas text-muted",
            toneClassName,
          )}
        >
          {icon}
        </span>
        <p className="text-[11px] uppercase tracking-wider text-muted">{label}</p>
      </div>
      <p className="mt-3 text-[28px] font-medium leading-none tabular-nums tracking-[-0.02em] text-ink">
        {formatCount(value)}
      </p>
      <p className="mt-2 text-[13px] text-muted">{hint}</p>
    </article>
  );
}

type PanelProps = {
  title: string;
  caption: string;
  icon: ReactNode;
  children: ReactNode;
};

/** DESIGN.md §3.3 — 28×28px `rounded-full` solid badge on card headers. */
function Panel({ title, caption, icon, children }: PanelProps) {
  return (
    <section className="rounded-2xl border border-hairline bg-surface">
      <header className="flex items-center gap-2.5 border-b border-hairline px-4 py-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-action text-action-foreground">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="truncate text-[13px] font-medium text-ink">{title}</h2>
          <p className="text-[11px] uppercase tracking-wider text-muted">{caption}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

export default async function DashboardPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let fullName: string | null = null;

  if (user) {
    const { data: profile } = await supabase
      .from("users")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();

    fullName = profile?.full_name ?? null;
  }

  const now = new Date();
  const todayIso = toIsoDay(now);
  const expiryCutoffIso = toIsoDay(new Date(now.getTime() + EXPIRY_WINDOW_DAYS * DAY_IN_MS));

  const [
    productsResult,
    packagingResult,
    suppliersResult,
    locationsResult,
    ledgerResult,
    packagingLinksResult,
    batchesResult,
    expiringBatchesResult,
    expiredBatchesResult,
  ] = await Promise.all([
    supabase.from("products").select("id", { count: "exact", head: true }),
    supabase.from("packaging_materials").select("id", { count: "exact", head: true }),
    supabase.from("suppliers").select("id", { count: "exact", head: true }),
    supabase.from("storage_locations").select("id", { count: "exact", head: true }),
    supabase.from("stock_balances").select("id", { count: "exact", head: true }),
    supabase.from("product_packaging_links").select("id", { count: "exact", head: true }),
    supabase.from("batches").select("id", { count: "exact", head: true }),
    supabase
      .from("batches")
      .select("id", { count: "exact", head: true })
      .gte("expiry_date", todayIso)
      .lte("expiry_date", expiryCutoffIso),
    supabase.from("batches").select("id", { count: "exact", head: true }).lt("expiry_date", todayIso),
  ]);

  const productCount = countOf(productsResult);
  const expiringCount = countOf(expiringBatchesResult);
  const expiredCount = countOf(expiredBatchesResult);
  const totalBatches = countOf(batchesResult);
  const healthyBatches =
    totalBatches === null || expiringCount === null || expiredCount === null
      ? null
      : Math.max(totalBatches - expiringCount - expiredCount, 0);

  const firstName = fullName?.trim().split(/\s+/)[0] ?? user?.email?.split("@")[0] ?? "there";
  const istHour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      hour12: false,
      timeZone: "Asia/Kolkata",
    }).format(now),
  );
  const greeting = istHour < 12 ? "Good Morning" : istHour < 17 ? "Good Afternoon" : "Good Evening";
  const dateLabel = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(now);

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[28px] font-normal leading-tight tracking-[-0.02em] text-ink">
          {greeting}, {firstName}
        </h1>
        <p className="mt-1 text-[13px] text-muted">{dateLabel} · Main Office</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          label="Products"
          hint="Active in the masters catalogue"
          value={productCount}
          icon={<BoxMinimalisticBoldDuotoneIcon size={13} aria-hidden />}
        />
        <MetricCard
          label="Packaging SKUs"
          hint="BOM components tracked"
          value={countOf(packagingResult)}
          icon={<LayersBoldDuotoneIcon size={13} aria-hidden />}
        />
        <MetricCard
          label="Suppliers"
          hint="Manufacturers and packaging vendors"
          value={countOf(suppliersResult)}
          icon={<UsersGroupRoundedBoldDuotoneIcon size={13} aria-hidden />}
        />
        <MetricCard
          label={`Expiring ≤ ${EXPIRY_WINDOW_DAYS}d`}
          hint="Batches to move or discount"
          value={expiringCount}
          icon={<ClockCircleBoldDuotoneIcon size={13} aria-hidden />}
          toneClassName={
            expiringCount && expiringCount > 0
              ? "bg-status-warning/10 text-status-warning"
              : undefined
          }
        />
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Expiry watch" caption={`Next ${EXPIRY_WINDOW_DAYS} days`} icon={<ClockCircleIcon size={16} aria-hidden />}>
          <ul className="divide-y divide-hairline">
            <li className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-[13px] text-ink">Expiring soon</span>
              <StatusPill tone={expiringCount && expiringCount > 0 ? "warning" : "healthy"}>
                {formatCount(expiringCount)}
              </StatusPill>
            </li>
            <li className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-[13px] text-ink">Already expired</span>
              <StatusPill tone={expiredCount && expiredCount > 0 ? "critical" : "healthy"}>
                {formatCount(expiredCount)}
              </StatusPill>
            </li>
            <li className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="text-[13px] text-ink">Healthy batches</span>
              <StatusPill tone="neutral" showDot={false}>
                {formatCount(healthyBatches)}
              </StatusPill>
            </li>
          </ul>
        </Panel>

        <Panel title="Inventory footprint" caption="Ledger snapshot" icon={<LayersIcon size={16} aria-hidden />}>
          <dl className="divide-y divide-hairline">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="text-[13px] text-ink">Storage locations</dt>
              <dd className="text-[13px] tabular-nums text-muted">{formatCount(countOf(locationsResult))}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="text-[13px] text-ink">Stock ledger entries</dt>
              <dd className="text-[13px] tabular-nums text-muted">{formatCount(countOf(ledgerResult))}</dd>
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <dt className="text-[13px] text-ink">Packaging BOM links</dt>
              <dd className="text-[13px] tabular-nums text-muted">
                {formatCount(countOf(packagingLinksResult))}
              </dd>
            </div>
          </dl>
        </Panel>
      </div>

      {productCount === 0 ? (
        <EmptyState
          icon={<BoxMinimalisticBoldDuotoneIcon size={16} aria-hidden />}
          title="No products in the catalogue yet"
          description="Add products, packaging materials, and BOM links from Masters to unlock stock, procurement, and dispatch signals."
          action={
            <Link
              href="/masters"
              className="inline-flex items-center gap-1.5 rounded-lg bg-action px-3 py-2 text-[13px] font-medium text-action-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25"
            >
              Open Masters
              <ArrowRightIcon size={16} aria-hidden />
            </Link>
          }
        />
      ) : null}
    </div>
  );
}
