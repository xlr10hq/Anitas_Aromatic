import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

type LockModule = typeof import("./uncertain-submit.ts");

let instance = 0;
function loadLocks(): Promise<LockModule> {
  // Each instance starts with an empty in-memory cache and can simulate a reload.
  return import(`./uncertain-submit.ts?instance=${++instance}`);
}

let hasUncertainSubmission: LockModule["hasUncertainSubmission"];
let setUncertainSubmission: LockModule["setUncertainSubmission"];
let uncertainStorageKey: LockModule["uncertainStorageKey"];

beforeEach(async () => {
  ({ hasUncertainSubmission, setUncertainSubmission, uncertainStorageKey } = await loadLocks());
});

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

test("a new module instance restores a persisted lock and observes its removal after posting", async (t) => {
  const key = uncertainStorageKey(["transfer", "office", "depot", "soap", "batch-1"]);
  withWindow(t, storageWindow(new Map()));

  setUncertainSubmission(key, true);

  const reopened = await loadLocks();
  assert.equal(reopened.hasUncertainSubmission(key), true);
  reopened.setUncertainSubmission(key, false);

  const afterPosting = await loadLocks();
  assert.equal(afterPosting.hasUncertainSubmission(key), false);
});

test("a restored lock remains readable if storage fails while checking a different target", (t) => {
  const key = uncertainStorageKey(["adjustment", "office", "soap"]);
  const nextTarget = uncertainStorageKey(["adjustment", "office", "other"]);
  const storage = storageWindow(new Map([[key, "1"]])).sessionStorage;
  let blocked = false;
  withWindow(t, {
    sessionStorage: {
      ...storage,
      getItem(target: string) {
        if (blocked) throw new DOMException("Storage is disabled", "SecurityError");
        return storage.getItem(target);
      },
    },
  });

  assert.equal(hasUncertainSubmission(key), true);
  blocked = true;
  assert.equal(hasUncertainSubmission(nextTarget), false);
  assert.equal(hasUncertainSubmission(key), true);

  setUncertainSubmission(key, false);
  assert.equal(hasUncertainSubmission(key), false);
});
