/**
 * Cross-screen quick actions owned by the app shell. The dashboard dispatches
 * this event instead of mounting a second GRN drawer instance.
 */
export const OPEN_QUICK_RECEIVE_EVENT = "anita:open-quick-receive";

export function requestQuickReceive(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(OPEN_QUICK_RECEIVE_EVENT));
  }
}
