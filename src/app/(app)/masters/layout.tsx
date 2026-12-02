import type { ReactNode } from "react";

import { MastersNav } from "@/components/masters/masters-nav";

/**
 * Shared masters frame: one frosted sticky header and a segmented sub-nav.
 * Each master page owns its section heading, toolbar and data surface.
 */
export default function MastersLayout({ children }: { children: ReactNode }) {
  return (
    <div className="space-y-6">
      <header className="relative sticky top-14 z-20 -mx-4 border-b border-hairline/80 bg-canvas/75 px-4 py-3 backdrop-blur-xl before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-linear-to-r before:from-transparent before:via-hairline before:to-transparent sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8 xl:py-4">
        <div className="mx-auto flex max-w-[1480px] flex-col gap-3 xl:flex-row xl:items-end xl:justify-between xl:gap-4">
          <div className="min-w-0 space-y-1">
            <p className="hidden text-[11px] font-medium uppercase tracking-[0.18em] text-muted xl:block">
              Master data
            </p>
            <h1 className="text-base font-semibold tracking-tight text-ink xl:text-lg">
              Masters
            </h1>
            <p className="hidden max-w-2xl text-xs leading-5 text-muted xl:block">
              Storage locations, suppliers and packaging materials — the records every
              stock movement, purchase order and dispatch depends on.
            </p>
          </div>
          <MastersNav />
        </div>
      </header>

      <div className="mx-auto max-w-[1480px]">{children}</div>
    </div>
  );
}
