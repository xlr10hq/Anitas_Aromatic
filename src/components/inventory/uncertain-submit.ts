/**
 * Session-scoped lock for an ambiguous mutating submission.
 *
 * A thrown transport error may mean the server committed the write even though
 * the browser never received the response. Persisting the lock per target keeps
 * the reconciliation gate active across drawer close/reopen and field edits.
 * Only an explicit operator acknowledgement or a clean success clears it.
 */
const PREFIX = "uncertain";

function storageAvailable(): boolean {
  return typeof window !== "undefined";
}

export function uncertainStorageKey(parts: ReadonlyArray<string | number | null | undefined>): string {
  return `${PREFIX}_${parts
    .filter((part): part is string | number => part !== null && part !== undefined && part !== "")
    .join("_")}`;
}

export function hasUncertainSubmission(key: string | null): boolean {
  if (!key || !storageAvailable()) {
    return false;
  }

  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function setUncertainSubmission(key: string | null, uncertain: boolean): void {
  if (!key || !storageAvailable()) {
    return;
  }

  try {
    if (uncertain) {
      window.sessionStorage.setItem(key, "1");
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable (private mode); the in-memory gate still applies.
  }
}
