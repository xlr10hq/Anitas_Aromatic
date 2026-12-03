"use client";

import { ClipboardAddIcon } from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";

export interface QuickReceiveDrawerProps {
  open: boolean;
  onClose: () => void;
}

/**
 * Global GRN entry point pinned to the sidebar footer. Sprint 0 ships the
 * drawer shell only — Gate 2 (manual receiving) is wired in the procurement
 * sprint, so "Post receipt" stays disabled rather than faking a stock write.
 */
export function QuickReceiveDrawer({ open, onClose }: QuickReceiveDrawerProps) {
  return (
    <SlideOverDrawer
      open={open}
      onClose={onClose}
      size="lg"
      eyebrow="Receiving"
      title="Quick Receive (Log New GRN)"
      description="Manual Goods Receipt Note — Gate 2 of the three human safety gates."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled>Post receipt</Button>
        </>
      }
    >
      <EmptyState
        icon={ClipboardAddIcon}
        title="GRN capture is not connected yet"
        description="Received quantity, damaged quantity, wastage, batch number, expiry date and batch MRP will be captured here once the procurement server action lands."
      />
    </SlideOverDrawer>
  );
}
