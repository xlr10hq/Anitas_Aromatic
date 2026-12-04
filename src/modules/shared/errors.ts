/**
 * Safe error translation for Server Actions.
 *
 * PostgREST leaks table names, constraint names and RLS policy details in
 * `error.message`. Those messages are fine for logs but never for the UI, so
 * every action funnels its failure through `toSafeActionError()`.
 *
 * `P0001`/`22023` are the codes our own migrations raise on purpose: those
 * messages are written for humans and are passed through (trimmed and capped).
 * Everything else becomes a short, generic sentence plus the fallback copy the
 * caller supplied.
 */

/** Messages our migrations raise deliberately and the UI may show verbatim. */
const MAX_DOMAIN_MESSAGE_LENGTH = 300;

/** SQLSTATE -> user-facing copy. */
const SQLSTATE_MESSAGES: Record<string, string> = {
  "23505": "A record with these details already exists.",
  "23503": "This record is still referenced by other data and cannot be changed.",
  "42501": "You do not have permission to perform this action.",
  "22023": "Some of the submitted values are invalid.",
  "22P02": "Some of the submitted values are invalid.",
  "23514": "Some of the submitted values are invalid.",
  "23502": "A required field is missing.",
  "P0001": "This action is not allowed.",
  "PGRST116": "The requested record could not be found.",
  "PGRST301": "Your session has expired. Please sign in again.",
};

export type SafeErrorLike = {
  message?: string | null;
  code?: string | null;
  details?: string | null;
  hint?: string | null;
};

/** Domain messages raised by our own RPCs (kept verbatim, trimmed). */
const DOMAIN_MESSAGE_PREFIXES = [
  "Permission denied",
  "Insufficient stock",
  "Insufficient available stock",
  "Invalid reservation",
  "Cannot ",
  "Only ",
  "Purchase order",
  "Packaging material",
  "Packaging transfers",
  "Packaging stock",
  "A purchase order",
  "A cancellation reason",
  "A packaging transfer",
  "ordered_qty",
  "unit_price",
  "gst_pct",
  "Duplicate line item",
  "Each line",
  "Item ",
  "Item type",
  "Supplier ",
  "Storage location ",
  "Batch ",
  "Opening balance",
  "Opening stock",
  "Default manufacturer",
  "Combo kits",
  "Kit-only items",
  "Idempotent",
  "Could not lock",
  "D2C buyers",
  "Base discount",
  "Opening balance movements",
];

function extractSqlState(error: SafeErrorLike): string | null {
  if (typeof error.code === "string" && error.code.length > 0) {
    return error.code;
  }

  const message = typeof error.message === "string" ? error.message : "";

  // PostgREST embeds the SQLSTATE in the message for some proxies:
  // "… (SQLSTATE 42501)" / "… (code: 23505)".
  const match = /(?:SQLSTATE|code:?)\s*([0-9A-Z]{5})/i.exec(message);
  return match ? match[1].toUpperCase() : null;
}

function looksLikeDomainMessage(message: string): boolean {
  return DOMAIN_MESSAGE_PREFIXES.some((prefix) => message.startsWith(prefix));
}

/** Constraint / table / policy identifiers must never reach the UI. */
function leaksInternals(message: string): boolean {
  return (
    /_fkey\b/.test(message) ||
    /\bpublic\./.test(message) ||
    /\brow-level security\b/i.test(message) ||
    /\brelation\s+"/i.test(message) ||
    /\bviolates\b/i.test(message) ||
    /\bconstraint\b/i.test(message) ||
    /\bcolumn\b/i.test(message) ||
    /\bsyntax error\b/i.test(message) ||
    /\bpg_/.test(message)
  );
}

function cleanDomainMessage(message: string, allowAny: boolean): string | null {
  const trimmed = message.trim();

  if (trimmed.length === 0) {
    return null;
  }

  if (leaksInternals(trimmed)) {
    return null;
  }

  if (!allowAny && !looksLikeDomainMessage(trimmed)) {
    return null;
  }

  return trimmed.length > MAX_DOMAIN_MESSAGE_LENGTH
    ? `${trimmed.slice(0, MAX_DOMAIN_MESSAGE_LENGTH - 1)}…`
    : trimmed;
}

/**
 * Converts any thrown value or PostgREST/Supabase error into safe UI copy.
 *
 * @param error    The caught value (`unknown`) or a `{ message, code }` object.
 * @param fallback Copy used when no specific, safe message is available.
 */
export function toSafeActionError(error: unknown, fallback: string): string {
  if (typeof error === "string") {
    return cleanDomainMessage(error, false) ?? fallback;
  }

  if (!error || typeof error !== "object") {
    return fallback;
  }

  const candidate = error as SafeErrorLike;
  const sqlState = extractSqlState(candidate);
  const message = typeof candidate.message === "string" ? candidate.message : "";

  // `P0001` / `22023` are the codes our own migrations raise deliberately, so
  // their text is written for humans. Anything that still looks like a raw
  // Postgres diagnostic (constraint names, relation names, …) is dropped.
  if (sqlState === "P0001" || sqlState === "22023") {
    const domain = cleanDomainMessage(message, true);

    if (domain) {
      return domain;
    }

    return SQLSTATE_MESSAGES[sqlState] ?? fallback;
  }

  if (sqlState && SQLSTATE_MESSAGES[sqlState]) {
    return SQLSTATE_MESSAGES[sqlState];
  }

  // No SQLSTATE: only pass through a message that is recognisably ours.
  const domain = cleanDomainMessage(message, false);

  if (domain) {
    return domain;
  }

  return fallback;
}
