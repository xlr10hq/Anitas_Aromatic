"use client";

import { Moon, Sun } from "lucide-react";

import { toggleTheme } from "@/lib/theme";

/**
 * Flicker-free toggle: the blocking <head> script paints the stored theme
 * before first paint, and the icons swap through the `.dark` class so the
 * button has no hydration-visible state.
 */
export function ThemeToggle() {
  return (
    <button
      type="button"
      onClick={() => toggleTheme()}
      aria-label="Toggle light and dark theme"
      title="Toggle theme"
      className="grid size-8 shrink-0 place-items-center rounded-control border border-hairline bg-surface text-muted transition-colors hover:text-ink"
    >
      <Moon aria-hidden="true" className="size-4 dark:hidden" />
      <Sun aria-hidden="true" className="hidden size-4 dark:block" />
    </button>
  );
}
