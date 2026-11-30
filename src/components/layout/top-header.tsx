"use client";

import { useEffect, useState } from "react";
import { Menu, Search } from "lucide-react";

import { CommandPalette } from "@/components/layout/command-palette";
import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";

export interface TopHeaderProps {
  onOpenMenu: () => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function TopHeader({ onOpenMenu }: TopHeaderProps) {
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isTypingTarget(event.target)) {
        return;
      }
      event.preventDefault();
      setSearchOpen(true);
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-hairline bg-canvas/85 px-4 backdrop-blur sm:px-6">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Open navigation"
        className="grid size-8 place-items-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink lg:hidden"
      >
        <Menu aria-hidden="true" className="size-4" />
      </button>

      <WorkspaceSwitcher />

      <div className="ms-auto flex items-center gap-2">
        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="flex h-8 items-center gap-2 rounded-control border border-hairline bg-surface px-2.5 text-xs text-muted transition-colors hover:bg-elevated hover:text-ink"
        >
          <Search aria-hidden="true" className="size-3.5" />
          <span className="hidden sm:inline">Search</span>
          <kbd className="hidden rounded border border-hairline bg-canvas px-1.5 py-0.5 text-[10px] text-muted sm:inline">
            /
          </kbd>
        </button>
      </div>

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </header>
  );
}
