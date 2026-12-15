"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { CommandPalette } from "@/components/layout/command-palette";
import { QuickReceiveDrawer } from "@/components/layout/quick-receive-drawer";
import { Sidebar, type SidebarUser } from "@/components/layout/sidebar";
import { TopHeader } from "@/components/layout/top-header";
import { cx } from "@/lib/cx";
import { OPEN_QUICK_RECEIVE_EVENT } from "@/lib/quick-actions";

export interface AppShellProps {
  user: SidebarUser;
  children: ReactNode;
}

const SIDEBAR_COLLAPSED_KEY = "anita_erp_sidebar_collapsed";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  return (
    target.isContentEditable ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
  );
}

/**
 * Persistent monochrome shell: collapsible 268px/72px rail, sticky header,
 * global command palette and the GRN drawer. All `(app)` routes render through it.
 */
export function AppShell({ user, children }: AppShellProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [quickReceiveOpen, setQuickReceiveOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarPrefsReady, setSidebarPrefsReady] = useState(false);

  useEffect(() => {
    let storedCollapsed = false;

    try {
      const stored = window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
      storedCollapsed = stored === "true" || stored === "1";
    } catch {
      // Storage can be unavailable; keep the expanded default.
    }

    setSidebarCollapsed(storedCollapsed);
    setSidebarPrefsReady(true);
  }, []);

  useEffect(() => {
    if (!sidebarPrefsReady) {
      return;
    }

    try {
      window.localStorage.setItem(
        SIDEBAR_COLLAPSED_KEY,
        sidebarCollapsed ? "true" : "false",
      );
    } catch {
      // Ignore blocked storage and keep the in-memory preference.
    }
  }, [sidebarCollapsed, sidebarPrefsReady]);

  useEffect(() => {
    if (!sidebarPrefsReady) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
        return;
      }

      if (event.key.toLowerCase() !== "b") {
        return;
      }

      if (isTypingTarget(event.target)) {
        return;
      }

      event.preventDefault();
      setSidebarCollapsed((current) => !current);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sidebarPrefsReady]);

  useEffect(() => {
    function handleQuickReceive() {
      setQuickReceiveOpen(true);
    }

    window.addEventListener(OPEN_QUICK_RECEIVE_EVENT, handleQuickReceive);
    return () => window.removeEventListener(OPEN_QUICK_RECEIVE_EVENT, handleQuickReceive);
  }, []);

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
        collapsed={sidebarCollapsed}
        onToggleCollapsed={() =>
          setSidebarCollapsed((current) => !current)
        }
        onQuickReceive={() => {
          setMobileNavOpen(false);
          setQuickReceiveOpen(true);
        }}
        onOpenSearch={() => {
          setMobileNavOpen(false);
          setSearchOpen(true);
        }}
      />

      <div
        className={cx(
          "flex min-h-dvh min-w-0 flex-col transition-[padding-inline-start] duration-200 ease-out motion-reduce:transition-none",
          sidebarCollapsed ? "lg:ps-[72px]" : "lg:ps-[268px]",
        )}
      >
        <TopHeader
          onOpenMenu={() => setMobileNavOpen(true)}
          onOpenSearch={() => setSearchOpen(true)}
        />
        <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          {children}
        </main>
      </div>

      <QuickReceiveDrawer open={quickReceiveOpen} onClose={() => setQuickReceiveOpen(false)} />
      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
