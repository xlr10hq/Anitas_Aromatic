"use client";

import {
  CameraIcon,
  ClockCircleIcon,
  MapPointIcon,
  NotesMinimalisticIcon,
} from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StatusPill } from "@/components/ui/status-pill";
import { cx } from "@/lib/cx";
import { formatDemoTimestamp, type DemoOutletVisit } from "@/lib/rupyz-demo";

export interface ShelfPhotoDrawerProps {
  visit: DemoOutletVisit | null;
  onClose: () => void;
}

/** Simulated shelf-photo preview used by the Visit & Geofence Audit tab. */
export function ShelfPhotoDrawer({ visit, onClose }: ShelfPhotoDrawerProps) {
  if (!visit) {
    return null;
  }

  const isOutOfRadius = visit.geofence_status === "out_of_range";
  const shelfSlots =
    visit.shelf_photo_sku_count > 0
      ? Array.from({ length: Math.min(8, visit.shelf_photo_sku_count) })
      : visit.has_shelf_photo
        ? Array.from({ length: 4 })
        : [];
  const outcomeLabel =
    visit.outcome === "order_captured"
      ? "Order captured"
      : visit.outcome === "follow_up"
        ? "Follow-up"
        : "No order";

  return (
    <SlideOverDrawer
      open
      onClose={onClose}
      eyebrow="Visit & Geofence Audit"
      title="Shelf Photo Preview"
      description={`${visit.outlet_name} · ${visit.rep_name}`}
      size="md"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-4">
        <section className="rounded-xl border border-hairline bg-canvas p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wider text-muted">
                Outlet
              </p>
              <p className="mt-1 text-[13px] font-medium text-ink">{visit.outlet_name}</p>
              <p className="text-[11px] text-muted">Visited by {visit.rep_name}</p>
            </div>
            <StatusPill
              tone={isOutOfRadius ? "critical" : "healthy"}
              label={isOutOfRadius ? "Out-of-radius flagged" : "Within radius"}
            />
          </div>

          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-muted">Check-in</dt>
              <dd className="flex items-center gap-1.5 text-[12px] tabular-nums text-ink">
                <ClockCircleIcon aria-hidden="true" size={14} className="shrink-0 text-muted" />
                {formatDemoTimestamp(visit.check_in_at)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-muted">Check-out</dt>
              <dd className="text-[12px] tabular-nums text-ink">
                {formatDemoTimestamp(visit.checked_out_at)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-muted">
                Check-in distance
              </dt>
              <dd className="flex items-center gap-1.5 text-[12px] tabular-nums text-ink">
                <MapPointIcon aria-hidden="true" size={14} className="shrink-0 text-muted" />
                {visit.distance_from_outlet_m}m{" "}
                <span className="text-muted">
                  (allowed {visit.geofence_radius_m}m)
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-wider text-muted">Outcome</dt>
              <dd className="text-[12px] text-ink">{outcomeLabel}</dd>
            </div>
          </dl>
        </section>

        {visit.no_order_reason ? (
          <InlineNotice tone="warning" title="No-order reason">
            {visit.no_order_reason}
          </InlineNotice>
        ) : null}

        {visit.notes ? (
          <InlineNotice tone="neutral" title="Rep notes">
            {visit.notes}
          </InlineNotice>
        ) : null}

        <section className="overflow-hidden rounded-xl border border-hairline bg-surface">
          <div className="flex items-center justify-between gap-2 border-b border-hairline bg-canvas px-4 py-2.5">
            <div className="flex items-center gap-2">
              <CameraIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
              <p className="text-[12px] font-medium text-ink">
                {visit.has_shelf_photo ? "Shelf photo proof" : "No shelf photo attached"}
              </p>
            </div>
            <p className="text-[11px] tabular-nums text-muted">
              {visit.shelf_photo_sku_count} SKUs ·{" "}
              {formatDemoTimestamp(visit.shelf_photo_captured_at)}
            </p>
          </div>

          <div className="bg-canvas p-4">
            <div className="rounded-xl border border-hairline bg-surface p-3">
              {shelfSlots.length > 0 ? (
                <div className="space-y-3">
                  <div className="flex items-end gap-2">
                    {shelfSlots.slice(0, 4).map((_, index) => (
                      <div key={`top-${index}`} className="flex flex-1 flex-col items-center gap-1">
                        <div
                          className={cx(
                            "flex w-full items-start justify-center rounded-t-lg border border-hairline pt-2",
                            index % 2 === 0 ? "h-16 bg-elevated" : "h-12 bg-surface",
                          )}
                        >
                          <span className="h-4 w-2 rounded-full bg-hairline" />
                        </div>
                        <span className="h-1.5 w-full rounded-full bg-hairline" />
                      </div>
                    ))}
                  </div>
                  <div className="h-px bg-hairline" />
                  <div className="flex items-end gap-2">
                    {shelfSlots.slice(4, 8).map((_, index) => (
                      <div key={`bottom-${index}`} className="flex flex-1 flex-col items-center gap-1">
                        <div
                          className={cx(
                            "flex w-full items-start justify-center rounded-t-lg border border-hairline pt-2",
                            index % 2 === 0 ? "h-12 bg-surface" : "h-16 bg-elevated",
                          )}
                        >
                          <span className="h-4 w-2 rounded-full bg-hairline" />
                        </div>
                        <span className="h-1.5 w-full rounded-full bg-hairline" />
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-2 py-10 text-center">
                  <CameraIcon aria-hidden="true" size={20} className="text-muted" />
                  <p className="text-[12px] font-medium text-ink">
                    No shelf display captured
                  </p>
                  <p className="max-w-xs text-[11px] leading-5 text-muted">
                    The rep captured an exterior verification photo at the outlet.
                  </p>
                </div>
              )}
              <div className="mt-3 flex items-start gap-2 border-t border-hairline pt-3">
                <NotesMinimalisticIcon
                  aria-hidden="true"
                  size={16}
                  className="mt-0.5 shrink-0 text-muted"
                />
                <p className="text-[12px] leading-5 text-muted">{visit.shelf_photo_caption}</p>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-muted">
              Demo placeholder visual — no photo upload or storage backend is connected.
            </p>
          </div>
        </section>
      </div>
    </SlideOverDrawer>
  );
}
