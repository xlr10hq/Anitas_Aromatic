/**
 * Converts raw Supabase/PostgREST/Postgres errors into user-facing copy.
 *
 * Server actions in `src/modules/**` still pass `error.message` through
 * verbatim, so screens must never render a raw string: table names, constraint
 * names and RLS policy text are implementation detail, not UI copy.
 */

const DUPLICATE_PATTERNS = [
  "duplicate key",
  "unique constraint",
  "already exists",
  "23505",
];

const REFERENCE_PATTERNS = [
  "foreign key",
  "violates foreign key constraint",
  "still referenced",
  "referenced by",
  "23503",
];

const PERMISSION_PATTERNS = [
  "row-level security",
  "row level security",
  "permission denied",
  "not authorized",
  "unauthorized",
  "admin access required",
  "jwt",
  "42501",
];

const NETWORK_PATTERNS = [
  "failed to fetch",
  "fetcherror",
  "networkerror",
  "network error",
  "fetch failed",
  "load failed",
  "econnrefused",
  "etimedout",
  "enotfound",
];

function containsAny(haystack: string, needles: readonly string[]): boolean {
  return needles.some((needle) => haystack.includes(needle));
}

function toMessage(rawError: unknown): string {
  if (typeof rawError === "string") {
    return rawError;
  }

  if (rawError instanceof Error) {
    return rawError.message;
  }

  if (rawError && typeof rawError === "object" && "message" in rawError) {
    const message = (rawError as { message?: unknown }).message;
    return typeof message === "string" ? message : "";
  }

  return "";
}

export function formatMasterError(rawError: unknown, fallback: string): string {
  const message = toMessage(rawError).trim();

  if (!message) {
    return fallback;
  }

  const normalized = message.toLowerCase();

  if (containsAny(normalized, NETWORK_PATTERNS)) {
    return "Network error while contacting the server. Please try again.";
  }

  if (containsAny(normalized, PERMISSION_PATTERNS)) {
    return "You do not have permission to perform this action.";
  }

  if (containsAny(normalized, DUPLICATE_PATTERNS)) {
    return "A record with this code or name already exists.";
  }

  if (containsAny(normalized, REFERENCE_PATTERNS)) {
    return "This record is referenced by existing stock or products and cannot be removed.";
  }

  // Domain messages written by the server actions are already safe, actionable
  // copy (validation, "not found", "manufacturer cannot be downgraded"). Keep
  // them; only the raw database vocabulary falls through to the fallback.
  const looksRaw =
    /(_key|_fkey|_pkey|violates|constraint "|column "|relation "|schema "|invalid input syntax|rpc |rls\b|pgrst|postgrest|supabase)/i.test(
      message,
    );

  if (looksRaw) {
    return fallback;
  }

  return message;
}
