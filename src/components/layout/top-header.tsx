"use client";

import { useEffect } from "react";
import { MagnifierIcon, MenuDotsIcon } from "@solar-icons/react/linear";

import { WorkspaceSwitcher } from "@/components/layout/workspace-switcher";

export interface TopHeaderProps {
  onOpenMenu: () => void;
  onOpenSearch: () => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

export function TopHeader({ onOpenMenu, onOpenSearch }: TopHeaderProps) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        event.preventDefault();
        onOpenSearch();
        return;
      }

      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      if (isTypingTarget(event.target)) {
        return;
      }
      event.preventDefault();
      onOpenSearch();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onOpenSearch]);

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-hairline bg-canvas/85 px-4 backdrop-blur sm:px-6">
      <button
        type="button"
        onClick={onOpenMenu}
        aria-label="Open navigation"
        className="grid size-8 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-ink lg:hidden"
      >
        <MenuDotsIcon aria-hidden="true" size={20} />
      </button>

      <WorkspaceSwitcher />

      <div className="ms-auto flex items-center gap-2">
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex h-9 items-center gap-2 rounded-lg border border-hairline bg-surface px-3 text-[13px] text-muted transition-colors hover:bg-elevated hover:text-ink"
        >
          <MagnifierIcon aria-hidden="true" size={16} />
          <span className="hidden sm:inline">Search</span>
          <kbd className="hidden rounded-lg bg-canvas px-1.5 py-0.5 text-[10px] text-muted sm:inline">
            /
          </kbd>
        </button>
      </div>
    </header>
  );
}
