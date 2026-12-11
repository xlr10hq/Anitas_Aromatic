import { afterEach, describe, expect, it, vi } from "vitest";

import {
  hasUncertainSubmission,
  setUncertainSubmission,
  uncertainStorageKey,
} from "@/components/inventory/uncertain-submit";

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe("uncertain-submit lock", () => {
  it("persists a lock across close/reopen for the exact target only", () => {
    const grn = uncertainStorageKey(["grn", "po-42"]);
    const otherGrn = uncertainStorageKey(["grn", "po-43"]);
    const transfer = uncertainStorageKey(["transfer", "po-42"]);

    expect(hasUncertainSubmission(grn)).toBe(false);

    setUncertainSubmission(grn, true);
    expect(hasUncertainSubmission(grn)).toBe(true);
    expect(hasUncertainSubmission(otherGrn)).toBe(false);
    expect(hasUncertainSubmission(transfer)).toBe(false);

    setUncertainSubmission(grn, false);
    expect(hasUncertainSubmission(grn)).toBe(false);
    expect(window.sessionStorage.getItem(grn)).toBeNull();
  });

  it("keeps in-memory locks when sessionStorage writes throw, while persisted keys still read", () => {
    const keyA = uncertainStorageKey(["order_create", "buyer-a", "2026-12-11"]);
    const keyB = uncertainStorageKey(["order_create", "buyer-b", "2026-12-11"]);
    window.sessionStorage.setItem(keyB, "1");

    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("No space left", "QuotaExceededError");
      });

    expect(() => setUncertainSubmission(keyA, true)).not.toThrow();
    expect(hasUncertainSubmission(keyA)).toBe(true);
    expect(hasUncertainSubmission(keyB)).toBe(true);

    setUncertainSubmission(keyA, false);
    expect(hasUncertainSubmission(keyA)).toBe(false);
    expect(hasUncertainSubmission(keyB)).toBe(true);

    setItem.mockRestore();
  });

  it("isolates lock keys and preserves a numeric zero part", () => {
    expect(
      uncertainStorageKey(["adjustment", "", null, "office", undefined, 0]),
    ).toBe(uncertainStorageKey(["adjustment", "office", 0]));
    expect(uncertainStorageKey(["adjustment", "office", 0])).not.toBe(
      uncertainStorageKey(["adjustment", "office"]),
    );

    const target = uncertainStorageKey(["kit", "kit-1"]);
    setUncertainSubmission(target, true);
    expect(hasUncertainSubmission(target)).toBe(true);
    expect(hasUncertainSubmission(uncertainStorageKey(["kit", "kit-2"]))).toBe(
      false,
    );
  });

  it("ignores null/empty keys without touching storage", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem");

    expect(hasUncertainSubmission(null)).toBe(false);
    expect(hasUncertainSubmission("")).toBe(false);
    setUncertainSubmission(null, true);
    setUncertainSubmission("", false);

    expect(getItem).not.toHaveBeenCalled();
    getItem.mockRestore();
  });
});
