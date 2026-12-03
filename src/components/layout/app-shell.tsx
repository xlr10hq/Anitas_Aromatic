"use client";

import type { ReactNode } from "react";
import { useState } from "react";

import { CommandPalette } from "@/components/layout/command-palette";
import { QuickReceiveDrawer } from "@/components/layout/quick-receive-drawer";
import { Sidebar, type SidebarUser } from "@/components/layout/sidebar";
import { TopHeader } from "@/components/layout/top-header";

export interface AppShellProps {
  user: SidebarUser;
  children: ReactNode;
}

/**
 * Persistent monochrome shell: 268px rail, sticky header, global command
 * palette and the GRN drawer. All `(app)` routes render through it.
 */
export function AppShell({ user, children }: AppShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [quickReceiveOpen, setQuickReceiveOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  return (
    <div className="min-h-dvh bg-canvas">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:border focus:border-hairline focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:text-ink"
      >
        Skip to content
      </a>

      <Sidebar
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        user={user}
        onQuickReceive={() => {
          setMobileNavOpen(false);
          setQuickReceiveOpen(true);
        }}
        onOpenSearch={() => {
          setMobileNavOpen(false);
          setSearchOpen(true);
        }}
      />

      <div className="flex min-h-dvh flex-col lg:ps-[268px]">
        <TopHeader
          onOpenMenu={() => setMobileNavOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
        />
        <main id="main" className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      <QuickReceiveDrawer open={quickReceiveOpen} onClose={() => setQuickReceiveOpen(false)} />
      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
