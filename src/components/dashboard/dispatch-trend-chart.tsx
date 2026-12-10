"use client";

import { useEffect, useId, useMemo, useState } from "react";

import { cx } from "@/lib/cx";
import { formatDateOnly, formatInr } from "@/lib/masters";
import type { DashboardDailyTrendPoint } from "@/modules/dashboard/types";

type Granularity = "daily" | "weekly" | "monthly";

interface ChartPoint {
  key: string;
  label: string;
  revenue: number;
  orders: number;
  b2b: number;
  marketplace: number;
}

const GRANULARITIES: ReadonlyArray<{ id: Granularity; label: string }> = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
];

const CHART_WIDTH = 100;
const CHART_HEIGHT = 44;
const TOP = 4;
const REVENUE_HEIGHT = 27;
const ORDER_BASE = 42;
const ORDER_HEIGHT = 8;

function monthLabel(value: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}-01T00:00:00Z`));
}

function aggregate(
  points: readonly DashboardDailyTrendPoint[],
  granularity: Granularity,
): ChartPoint[] {
  if (granularity === "daily") {
    return points.map((point) => ({
      key: point.date,
      label: formatDateOnly(point.date),
      revenue: point.net_revenue,
      orders: point.dispatched_orders,
      b2b: point.b2b_revenue,
      marketplace: point.marketplace_revenue,
    }));
  }

  if (granularity === "monthly") {
    const map = new Map<string, ChartPoint>();

    for (const point of points) {
      const key = point.date.slice(0, 7);
      const current = map.get(key);

      if (current) {
        current.revenue += point.net_revenue;
        current.orders += point.dispatched_orders;
        current.b2b += point.b2b_revenue;
        current.marketplace += point.marketplace_revenue;
      } else {
        map.set(key, {
          key,
          label: monthLabel(key),
          revenue: point.net_revenue,
          orders: point.dispatched_orders,
          b2b: point.b2b_revenue,
          marketplace: point.marketplace_revenue,
        });
      }
    }

    return Array.from(map.values());
  }

  const weekly: ChartPoint[] = [];

  for (let start = 0; start < points.length; start += 7) {
    const chunk = points.slice(start, start + 7);

    if (chunk.length === 0) {
      continue;
    }

    weekly.push({
      key: chunk[0].date,
      label: `Week of ${formatDateOnly(chunk[0].date)}`,
      revenue: chunk.reduce((sum, point) => sum + point.net_revenue, 0),
      orders: chunk.reduce((sum, point) => sum + point.dispatched_orders, 0),
      b2b: chunk.reduce((sum, point) => sum + point.b2b_revenue, 0),
      marketplace: chunk.reduce((sum, point) => sum + point.marketplace_revenue, 0),
    });
  }

  return weekly;
}

export interface DispatchTrendChartProps {
  points: readonly DashboardDailyTrendPoint[];
}

/** Lightweight responsive SVG trend chart; no chart dependency on the Worker. */
export function DispatchTrendChart({ points }: DispatchTrendChartProps) {
  const [granularity, setGranularity] = useState<Granularity>("daily");
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const gradientId = useId();

  const data = useMemo(() => aggregate(points, granularity), [points, granularity]);
  const maxRevenue = Math.max(1, ...data.map((point) => point.revenue));
  const maxOrders = Math.max(1, ...data.map((point) => point.orders));
  const totalRevenue = data.reduce((sum, point) => sum + point.revenue, 0);
  const totalOrders = data.reduce((sum, point) => sum + point.orders, 0);

  useEffect(() => {
    setActiveIndex(null);
  }, [granularity]);

  const coordinates = data.map((point, index) => {
    const x = data.length <= 1 ? 50 : (index / (data.length - 1)) * CHART_WIDTH;
    const revenueY = TOP + (1 - point.revenue / maxRevenue) * REVENUE_HEIGHT;
    const orderHeight = (point.orders / maxOrders) * ORDER_HEIGHT;

    return { x, revenueY, orderHeight };
  });

  const linePath = coordinates
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.revenueY}`)
    .join(" ");

  const areaPath =
    coordinates.length === 0
      ? ""
      : `M 0 ${TOP + REVENUE_HEIGHT} ${coordinates
          .map((point) => `L ${point.x} ${point.revenueY}`)
          .join(" ")} L 100 ${TOP + REVENUE_HEIGHT} Z`;

  const activePoint = activeIndex === null ? null : data[activeIndex];
  const activeCoordinate = activeIndex === null ? null : coordinates[activeIndex];
  const slotWidth = data.length > 0 ? CHART_WIDTH / data.length : CHART_WIDTH;

  return (
    <section
      aria-labelledby="dispatch-trend-heading"
      className="rounded-card border border-hairline bg-surface"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-4 py-3">
        <div>
          <h2 id="dispatch-trend-heading" className="text-[13px] font-semibold text-ink">
            Dispatched revenue &amp; order volume
          </h2>
          <p className="mt-0.5 text-[11px] text-muted">
            Daily series in IST; every quiet day is a zero, not a gap.
          </p>
        </div>
        <div
          role="group"
          aria-label="Trend granularity"
          className="flex w-fit items-center gap-1 rounded-full border border-hairline bg-canvas p-1"
        >
          {GRANULARITIES.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={granularity === item.id}
              onClick={() => setGranularity(item.id)}
              className={cx(
                "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                granularity === item.id
                  ? "bg-elevated text-ink shadow-sm"
                  : "text-muted hover:text-ink",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3 px-4 py-3">
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-muted">
          <div>
            <dt className="uppercase tracking-wider">Revenue</dt>
            <dd className="tnum text-[16px] font-semibold text-ink">
              {formatInr(totalRevenue)}
            </dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider">Dispatched orders</dt>
            <dd className="tnum text-[16px] font-semibold text-ink">{totalOrders}</dd>
          </div>
          <div>
            <dt className="uppercase tracking-wider">Avg / bucket</dt>
            <dd className="tnum text-[16px] font-semibold text-ink">
              {data.length === 0 ? "—" : formatInr(totalRevenue / data.length)}
            </dd>
          </div>
        </dl>

        {data.length === 0 ? (
          <div className="rounded-control border border-hairline bg-canvas px-4 py-10 text-center text-[12px] text-muted">
            No dispatch trend for this window yet.
          </div>
        ) : (
          <div className="relative">
            <svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              preserveAspectRatio="none"
              role="img"
              aria-label="Dispatched revenue and order volume trend"
              className="h-44 w-full overflow-visible"
            >
              <defs className="text-action">
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="currentColor" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              <g className="text-action">
                <path d={areaPath} fill={`url(#${gradientId})`} />
                <path
                  d={linePath}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="0.55"
                  vectorEffect="non-scaling-stroke"
                />
              </g>

              <g className="text-muted">
                {coordinates.map((point, index) => (
                  <rect
                    key={data[index].key}
                    x={point.x - Math.min(0.45, slotWidth * 0.25)}
                    y={ORDER_BASE - point.orderHeight}
                    width={Math.max(0.25, Math.min(0.9, slotWidth * 0.5))}
                    height={point.orderHeight}
                    rx="0.15"
                    fill="currentColor"
                    opacity="0.5"
                  />
                ))}
              </g>

              <g className="text-action">
                {coordinates.map((point, index) => (
                  <circle
                    key={data[index].key}
                    cx={point.x}
                    cy={point.revenueY}
                    r="0.7"
                    fill="currentColor"
                    opacity={activeIndex === index ? 1 : 0.55}
                  />
                ))}
              </g>

              {data.map((point, index) => {
                const left = index * slotWidth;

                return (
                  <rect
                    key={`hit-${point.key}`}
                    x={left}
                    y="0"
                    width={slotWidth}
                    height={CHART_HEIGHT}
                    fill="transparent"
                    tabIndex={0}
                    role="img"
                    aria-label={`${point.label}: ${formatInr(point.revenue)}, ${point.orders} orders`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseLeave={() => setActiveIndex(null)}
                    onFocus={() => setActiveIndex(index)}
                    onBlur={() => setActiveIndex(null)}
                  />
                );
              })}
            </svg>

            {activePoint && activeCoordinate ? (
              <div
                className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 -translate-y-full rounded-control border border-hairline bg-surface px-2.5 py-1.5 shadow-drawer"
                style={{
                  left: `${Math.min(92, Math.max(8, (activeCoordinate.x / CHART_WIDTH) * 100))}%`,
                }}
              >
                <p className="whitespace-nowrap text-[11px] font-medium text-ink">
                  {activePoint.label}
                </p>
                <p className="tnum whitespace-nowrap text-[11px] text-muted">
                  {formatInr(activePoint.revenue)} · {activePoint.orders} orders
                </p>
                <p className="tnum whitespace-nowrap text-[10px] text-muted">
                  B2B {formatInr(activePoint.b2b)} · Marketplace{" "}
                  {formatInr(activePoint.marketplace)}
                </p>
              </div>
            ) : null}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full bg-action" />
            Revenue (line)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-1 rounded-sm bg-muted opacity-60" />
            Order volume (bars)
          </span>
        </div>
      </div>
    </section>
  );
}
