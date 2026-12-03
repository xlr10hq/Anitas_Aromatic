import Link from "next/link";
import { ArrowRightUpIcon, PulseIcon } from "@solar-icons/react/linear";

import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusPill } from "@/components/ui/status-pill";
import { PRIMARY_NAV } from "@/lib/navigation";

const MODULES = PRIMARY_NAV.filter((item) => item.href !== "/dashboard");

export default function DashboardPage() {
  return (
    <div className="space-y-5">
      <PageHeader
        title="Dashboard"
        description="Sprint 0 ships the shell, tokens and primitives. Stock health, reorder pressure and claims appear as each module lands."
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section aria-labelledby="modules-heading" className="rounded-card border border-hairline bg-surface">
          <div className="border-b border-hairline px-4 py-3">
            <h2 id="modules-heading" className="text-xs font-semibold text-ink">
              Modules
            </h2>
            <p className="text-[11px] text-muted">Six destinations, one rail.</p>
          </div>
          <ul className="grid gap-2 p-3 sm:grid-cols-2">
            {MODULES.map((entry) => (
              <li key={entry.href}>
                <Link
                  href={entry.href}
                  className="group flex h-full items-start gap-3 rounded-control border border-hairline p-3 transition-colors hover:bg-elevated"
                >
                  <span
                    aria-hidden="true"
                    className="grid size-8 shrink-0 place-items-center rounded-lg bg-canvas text-muted transition-colors group-hover:text-ink"
                  >
                    <entry.icon size={16} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 text-xs font-medium text-ink">
                      {entry.label}
                      <ArrowRightUpIcon
                        aria-hidden="true"
                        size={14}
                        className="text-muted opacity-0 transition-opacity group-hover:opacity-100"
                      />
                    </span>
                    <span className="mt-0.5 block text-[11px] leading-4 text-muted">
                      {entry.description}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <div className="space-y-4">
          <section
            aria-labelledby="status-key-heading"
            className="rounded-card border border-hairline bg-surface p-4"
          >
            <h2 id="status-key-heading" className="text-xs font-semibold text-ink">
              Status key
            </h2>
            <p className="mt-0.5 text-[11px] leading-4 text-muted">
              Colour is reserved for operational signals.
            </p>
            <ul className="mt-3 space-y-2">
              <li className="flex items-center justify-between gap-2">
                <StatusPill tone="healthy" label="Healthy" />
                <span className="text-[11px] text-muted">Stock above reorder point</span>
              </li>
              <li className="flex items-center justify-between gap-2">
                <StatusPill tone="warning" label="Low / expiring" />
                <span className="text-[11px] text-muted">≤ 60 days to expiry</span>
              </li>
              <li className="flex items-center justify-between gap-2">
                <StatusPill tone="critical" label="Out / overdue" />
                <span className="text-[11px] text-muted">Zero stock, past due</span>
              </li>
            </ul>
          </section>

          <section aria-labelledby="activity-heading" className="rounded-card border border-hairline bg-surface">
            <div className="border-b border-hairline px-4 py-3">
              <h2 id="activity-heading" className="text-xs font-semibold text-ink">
                Activity
              </h2>
            </div>
            <EmptyState
              icon={PulseIcon}
              title="Nothing recorded yet"
              description="Stock movements, purchase orders and dispatches will stream here once the ledger and modules are connected."
              className="py-8"
            />
          </section>
        </div>
      </div>
    </div>
  );
}
