import { z, type ZodError } from "zod";

// ---------------------------------------------------------------------------
// Global search input
// ---------------------------------------------------------------------------
/**
 * `query` is trimmed; `limit_per_group` caps every one of the eight groups
 * individually (never the total). Defaults to 5 hits per group.
 */
export const globalSearchInputSchema = z.object({
  query: z
    .string()
    .trim()
    .min(1, "Enter at least 1 character to search")
    .max(120, "Search terms must be 120 characters or fewer"),
  limit_per_group: z
    .number()
    .int("Limit per group must be a whole number")
    .min(1, "Limit per group must be at least 1")
    .max(20, "Limit per group cannot exceed 20")
    .default(5),
});

export type GlobalSearchInput = z.input<typeof globalSearchInputSchema>;

export type GlobalSearchParsedInput = z.infer<typeof globalSearchInputSchema>;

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
