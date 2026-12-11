import type { Metadata } from "next";

import { DashboardScreen } from "@/components/dashboard/dashboard-screen";
import { formatMasterError } from "@/lib/format-master-error";
import { DASHBOARD_RANGES, type DashboardRange } from "@/lib/dashboard";
import { getDashboardSummary } from "@/modules/dashboard/summary";

export const metadata: Metadata = {
  title: "Dashboard",
};

const SUMMARY_FALLBACK = "Could not load the executive dashboard.";

interface DashboardPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function firstValue(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? "") : (value ?? "");
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const params = await searchParams;
  const rawRange = Number(firstValue(params.range));
  const range: DashboardRange = (DASHBOARD_RANGES as readonly number[]).includes(rawRange)
    ? (rawRange as DashboardRange)
    : 30;

  const result = await getDashboardSummary({ trend_days: range }).catch(
    (): { data: null; error: string } => ({ data: null, error: SUMMARY_FALLBACK }),
  );

  return (
    <DashboardScreen
      summary={result.data}
      range={range}
      error={
        result.error ? formatMasterError(result.error, SUMMARY_FALLBACK) : null
      }
    />
  );
}
