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
 * (private mode, blocked cookies, quota exhaustion) can throw on read or write.
 * Every marker is mirrored into a module-level Map so closing/reopening a drawer
 * in the same tab still preserves the lock when a write fails, while reads keep
 * consulting `sessionStorage` for markers written before the current load.
 * `clearedKeys` prevents a failed `removeItem` from resurrecting a stale marker.
 */
const PREFIX = "uncertain";

const memoryLocks = new Map<string, true>();
const clearedKeys = new Set<string>();

function readStoredLock(key: string): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    return window.sessionStorage.getItem(key) === "1";
  } catch {
    return false;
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

  if (clearedKeys.has(key)) {
    return false;
  }

  if (memoryLocks.has(key)) {
    return true;
  }

  // A marker may still exist from before a page reload or from a write that
  // succeeded earlier. A failed write for some other target must never stop
  // these reads.
  if (readStoredLock(key)) {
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
    clearedKeys.delete(key);
  } else {
    memoryLocks.delete(key);
    clearedKeys.add(key);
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
    // Restricted storage: the Map/clearedKeys mirror keeps this key correct
    // for the rest of the tab without affecting any other marker.
  }
}
