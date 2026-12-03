import type { Metadata } from "next";
import type { ReactNode } from "react";

import { MastersNav } from "@/components/masters/masters-nav";

export const metadata: Metadata = {
  title: "Masters",
};

/**
 * Shared masters frame: the segmented sub-navigation. Each master page owns
 * its own `PageHeader`, toolbar and data surface.
 */
export default function MastersLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-muted">
          Masters
        </p>
        <MastersNav />
      </header>
      <div>{children}</div>
    </div>
  );
}
