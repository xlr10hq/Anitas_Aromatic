import { z, type ZodError } from "zod";

// ---------------------------------------------------------------------------
// Global search input
// ---------------------------------------------------------------------------
/**
 * Strips ASCII control characters (0x00–0x1F and 0x7F) and trims, while keeping
 * every literal punctuation character (`%`, `_`, `(`, `)`, `*`, `,`).
 *
 * This mirrors `public.global_search()`'s `[[:cntrl:]]` normalization, so a
 * 120-character term with an embedded tab validates exactly like it does in
 * SQL and operator SKUs such as `8906127050060(1)` keep their characters.
 */
export function normalizeGlobalSearchQuery(raw: string): string {
  return raw.replace(/[\u0000-\u001f\u007f]/g, "").trim();
}

/**
 * `query` is normalized (control characters stripped, then trimmed) before the
 * length rules run; `limit_per_group` caps every one of the eight groups
 * individually (never the total). Defaults to 5 hits per group.
 */
export const globalSearchInputSchema = z.object({
  query: z
    .string()
    .transform(normalizeGlobalSearchQuery)
    .pipe(
      z
        .string()
        .min(1, "Enter at least 1 character to search")
        .max(120, "Search terms must be 120 characters or fewer"),
    ),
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
