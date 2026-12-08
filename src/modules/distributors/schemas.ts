import { z, type ZodError } from "zod";

import { uuidSchema } from "@/types/database";

// ---------------------------------------------------------------------------
// IST calendar helpers (Cloudflare Workers never default to IST)
// ---------------------------------------------------------------------------
const IST_DATE_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Current date in Asia/Kolkata as `YYYY-MM-DD`. */
export function currentIstDate(): string {
  return IST_DATE_FORMATTER.format(new Date());
}

/** Current IST month as `YYYY-MM-01`. */
export function currentIstMonthStart(): string {
  return `${currentIstDate().slice(0, 7)}-01`;
}

/** `YYYY-MM-DD` -> `YYYY-MM`. */
export function monthKey(date: string): string {
  return date.slice(0, 7);
}

/** Adds whole calendar days to a `YYYY-MM-DD` string. */
export function addCalendarDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

/** Whole calendar days from `from` to `to` (`to - from`). */
export function diffCalendarDays(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = from.split("-").map(Number);
  const [toYear, toMonth, toDay] = to.split("-").map(Number);
  const fromMs = Date.UTC(fromYear, fromMonth - 1, fromDay);
  const toMs = Date.UTC(toYear, toMonth - 1, toDay);

  return Math.round((toMs - fromMs) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Claim month
// ---------------------------------------------------------------------------
const CLAIM_MONTH_REGEX = /^(\d{4})-(0[1-9]|1[0-2])(?:-01)?$/;

/**
 * Accepts `YYYY-MM` or `YYYY-MM-01` and normalizes both to `YYYY-MM-01`.
 * Any other day-of-month is rejected so a month filter can never be ambiguous.
 */
export const claimMonthSchema = z
  .string()
  .trim()
  .regex(CLAIM_MONTH_REGEX, "Use YYYY-MM or YYYY-MM-01")
  .transform((value) => (value.length === 7 ? `${value}-01` : value));

export const claimStatusFilterSchema = z.enum(["all", "pending", "settled"]);

export type ClaimMonthInput = z.infer<typeof claimMonthSchema>;

// ---------------------------------------------------------------------------
// Filters / inputs
// ---------------------------------------------------------------------------
const limitSchema = z.number().int().min(1).max(500).optional();
const offsetSchema = z.number().int().min(0).optional();

export const monthlyClaimsFilterSchema = z.object({
  claim_month: claimMonthSchema.optional(),
  buyer_id: uuidSchema.optional(),
  status: claimStatusFilterSchema.optional(),
  search: z.string().trim().max(200).optional(),
});

export type MonthlyClaimsFilter = z.infer<typeof monthlyClaimsFilterSchema>;

export const settlementsFilterSchema = z.object({
  buyer_id: uuidSchema.optional(),
  claim_month: claimMonthSchema.optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type SettlementsFilter = z.infer<typeof settlementsFilterSchema>;

export const settleDistributorClaimSchema = z
  .object({
    buyer_id: uuidSchema,
    claim_month: claimMonthSchema,
    payment_reference: z
      .string()
      .trim()
      .min(1, "A payment reference is required")
      .max(160, "Payment reference must be 160 characters or fewer"),
    notes: z
      .string()
      .trim()
      .max(2000, "Notes must be 2000 characters or fewer")
      .transform((value) => (value === "" ? null : value))
      .nullable()
      .optional(),
  })
  .strict();

export type SettleDistributorClaimInput = z.infer<typeof settleDistributorClaimSchema>;

export const b2bReorderBuyerTypeSchema = z.enum([
  "distributor",
  "wholesale_retailer",
  "salon",
]);

export const b2bReorderBucketSchema = z.enum([
  "overdue",
  "due_soon",
  "on_track",
  "never_ordered",
]);

export const b2bReorderTrackerFilterSchema = z.object({
  buyer_type: b2bReorderBuyerTypeSchema.optional(),
  bucket: b2bReorderBucketSchema.optional(),
  area_beat: z.string().trim().max(120).optional(),
  search: z.string().trim().max(200).optional(),
  limit: limitSchema,
  offset: offsetSchema,
});

export type B2bReorderTrackerFilter = z.infer<typeof b2bReorderTrackerFilterSchema>;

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
