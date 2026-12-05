"use client";

import { LogGrnDrawer } from "@/components/buying/log-grn-drawer";

export interface QuickReceiveDrawerProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Global Gate 2 entry point pinned to the sidebar footer. It is the same
 * `LogGrnDrawer` used by Buying → Purchase Orders, so receiving behaves
 * identically from anywhere in the app.
 */
export function QuickReceiveDrawer({ open, onClose }: QuickReceiveDrawerProps) {
  return <LogGrnDrawer open={open} initialPoId={null} onClose={onClose} />;
}
