import { z, type ZodError } from "zod";

// ---------------------------------------------------------------------------
// Dashboard summary filter
// ---------------------------------------------------------------------------
/**
 * `trend_days` drives the continuous daily trend series (and every period KPI
 * such as `dispatched_period_net_revenue`). Defaults to the last 30 days.
 */
export const dashboardSummaryFilterSchema = z.object({
  trend_days: z
    .number()
    .int("Trend days must be a whole number")
    .min(1, "Trend days must be at least 1")
    .max(365, "Trend days cannot exceed 365")
    .default(30),
});

export type DashboardSummaryFilter = z.input<typeof dashboardSummaryFilterSchema>;

export type DashboardSummaryFilterParsed = z.infer<
  typeof dashboardSummaryFilterSchema
>;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
export function formatZodError(error: ZodError): string {
  return error.issues
    .map((issue) =>
      issue.path.length > 0 ? `${issue.path.join(".")}: ${issue.message}` : issue.message,
    )
    .join("; ");
}
