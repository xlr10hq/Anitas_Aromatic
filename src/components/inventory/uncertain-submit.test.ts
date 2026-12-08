import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";

import {
  hasUncertainSubmission,
  setUncertainSubmission,
  uncertainStorageKey,
} from "./uncertain-submit.ts";

function withWindow(t: TestContext, value: object | undefined) {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value });
  t.after(() => {
    if (original) {
      Object.defineProperty(globalThis, "window", original);
    } else {
      Reflect.deleteProperty(globalThis, "window");
    }
  });
}

function storageWindow(entries: Map<string, string>) {
  return {
    sessionStorage: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => entries.set(key, value),
      removeItem: (key: string) => entries.delete(key),
    },
  };
}

test("an incomplete target omits blank parts without discarding a numeric zero", () => {
  assert.equal(
    uncertainStorageKey(["adjustment", "", null, "office", undefined, 0]),
    uncertainStorageKey(["adjustment", "office", 0]),
  );
  assert.notEqual(
    uncertainStorageKey(["adjustment", "office", 0]),
    uncertainStorageKey(["adjustment", "office"]),
  );
});

test("a lock survives reopening and clearing it does not unlock other actions or targets", (t) => {
  const entries = new Map<string, string>();
  withWindow(t, storageWindow(entries));

  const grn = uncertainStorageKey(["grn", "po-42"]);
  const otherGrn = uncertainStorageKey(["grn", "po-43"]);
  const transfer = uncertainStorageKey(["transfer", "po-42"]);
  assert.equal(hasUncertainSubmission(grn), false);

  setUncertainSubmission(grn, true);
  assert.equal(hasUncertainSubmission(otherGrn), false);
  assert.equal(hasUncertainSubmission(transfer), false);
  setUncertainSubmission(otherGrn, true);
  setUncertainSubmission(transfer, true);

  const reopenedGrn = uncertainStorageKey(["grn", "po-42"]);
  assert.equal(hasUncertainSubmission(reopenedGrn), true);
  setUncertainSubmission(reopenedGrn, false);

  assert.equal(hasUncertainSubmission(grn), false);
  assert.equal(entries.has(grn), false);
  assert.equal(hasUncertainSubmission(otherGrn), true);
  assert.equal(hasUncertainSubmission(transfer), true);
});

test("null and empty targets do not touch session storage", (t) => {
  const getStorage = t.mock.fn(() => {
    throw new Error("sessionStorage should not be accessed");
  });
  withWindow(t, Object.defineProperty({}, "sessionStorage", { get: getStorage }));

  for (const target of [null, ""]) {
    assert.equal(hasUncertainSubmission(target), false);
    setUncertainSubmission(target, true);
    setUncertainSubmission(target, false);
  }
  assert.equal(getStorage.mock.callCount(), 0);
});

test("non-marker session data does not lock a target", (t) => {
  const key = uncertainStorageKey(["kit", "kit-1"]);
  withWindow(t, storageWindow(new Map([[key, "0"]])));

  assert.equal(hasUncertainSubmission(key), false);
});

test("the storage helpers are safe during server rendering", (t) => {
  withWindow(t, undefined);
  const key = uncertainStorageKey(["grn", "po-42"]);

  assert.equal(hasUncertainSubmission(key), false);
  assert.doesNotThrow(() => setUncertainSubmission(key, true));
  assert.doesNotThrow(() => setUncertainSubmission(key, false));
});

test("denied session storage access still keeps the lock in memory", (t) => {
  withWindow(t, {
    get sessionStorage() {
      throw new DOMException("Storage is disabled", "SecurityError");
    },
  });
  const key = uncertainStorageKey(["grn", "po-42"]);

  assert.equal(hasUncertainSubmission(key), false);
  assert.doesNotThrow(() => setUncertainSubmission(key, true));
  assert.equal(hasUncertainSubmission(key), true);
  assert.doesNotThrow(() => setUncertainSubmission(key, false));
  assert.equal(hasUncertainSubmission(key), false);
});

test("quota errors when recording an in-flight lock fall back to the in-memory lock", (t) => {
  const key = uncertainStorageKey(["grn", "po-42"]);
  const storage = storageWindow(new Map()).sessionStorage;
  withWindow(t, {
    sessionStorage: {
      ...storage,
      setItem() {
        throw new DOMException("No space left", "QuotaExceededError");
      },
    },
  });

  assert.doesNotThrow(() => setUncertainSubmission(key, true));
  // sessionStorage could not persist it, but the module-level Map keeps the
  // gate for this tab so a reopened drawer still requires reconciliation.
  assert.equal(hasUncertainSubmission(key), true);
  assert.doesNotThrow(() => setUncertainSubmission(key, false));
  assert.equal(hasUncertainSubmission(key), false);
});

test("a failed write never hides pre-existing markers for another target", (t) => {
  const entries = new Map<string, string>();
  const keyA = uncertainStorageKey(["transfer", "po-88-a"]);
  const keyB = uncertainStorageKey(["grn", "po-88-b"]);
  entries.set(keyB, "1");

  withWindow(t, {
    sessionStorage: {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem() {
        throw new DOMException("No space left", "QuotaExceededError");
      },
      removeItem() {
        throw new DOMException("Storage is read-only", "SecurityError");
      },
    },
  });

  assert.equal(hasUncertainSubmission(keyA), false);
  assert.doesNotThrow(() => setUncertainSubmission(keyA, true));
  assert.equal(hasUncertainSubmission(keyA), true);

  // B was recorded before this load (in-memory cache empty); the failed write
  // for A must not disable the fallback read and skip B's reconciliation.
  assert.equal(hasUncertainSubmission(keyB), true);

  // A failed removeItem must not let B's stale storage marker come back.
  assert.doesNotThrow(() => setUncertainSubmission(keyB, false));
  assert.equal(hasUncertainSubmission(keyB), false);

  // Clearing B leaves A's in-memory marker and its lock intact.
  assert.equal(hasUncertainSubmission(keyA), true);
});
