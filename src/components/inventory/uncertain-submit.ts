/**
 * Session-scoped lock for an ambiguous mutating submission.
 *
 * A thrown transport error may mean the server committed the write even though
 * the browser never received the response. Persisting the lock per target keeps
 * the reconciliation gate active across drawer close/reopen and field edits.
 * Only a clean success or the explicit "confirmed already posted" action clears
 * it.
 *
 * `sessionStorage` is the cross-reload source of truth, but restricted storage
 * (private mode, blocked cookies) can throw on read or write. Every operation is
 * mirrored into a module-level Map so closing/reopening a drawer in the same
 * tab still preserves the lock when storage is unavailable.
 */
const PREFIX = "uncertain";

const memoryLocks = new Map<string, true>();

/** Flips once any storage access throws; reads then trust the Map only. */
let storageUnavailable = false;

type StoredLock = "present" | "absent" | "unavailable";

function readStoredLock(key: string): StoredLock {
  if (typeof window === "undefined") {
    return "unavailable";
  }

  try {
    return window.sessionStorage.getItem(key) === "1" ? "present" : "absent";
  } catch {
    storageUnavailable = true;
    return "unavailable";
  }
}

export function uncertainStorageKey(parts: ReadonlyArray<string | number | null | undefined>): string {
  return `${PREFIX}_${parts
    .filter((part): part is string | number => part !== null && part !== undefined && part !== "")
    .join("_")}`;
}

export function hasUncertainSubmission(key: string | null): boolean {
  if (!key) {
    return false;
  }

  // The Map is authoritative within this tab: it survives storage failures and
  // is only ever cleared through setUncertainSubmission(). sessionStorage adds
  // persistence across reloads.
  if (memoryLocks.has(key)) {
    return true;
  }

  if (storageUnavailable) {
    return false;
  }

  const stored = readStoredLock(key);

  if (stored === "present") {
    memoryLocks.set(key, true);
    return true;
  }

  return false;
}

export function setUncertainSubmission(key: string | null, uncertain: boolean): void {
  if (!key) {
    return;
  }

  if (uncertain) {
    memoryLocks.set(key, true);
  } else {
    memoryLocks.delete(key);
  }

  if (typeof window === "undefined") {
    return;
  }

  try {
    if (uncertain) {
      window.sessionStorage.setItem(key, "1");
    } else {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Restricted storage: the module-level Map keeps the lock for this tab.
    storageUnavailable = true;
  }
}
