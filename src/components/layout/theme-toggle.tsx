"use client";

import { MoonIcon, SunIcon } from "@solar-icons/react/linear";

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
      className="grid size-11 shrink-0 place-items-center rounded-xl bg-surface text-muted transition-colors hover:bg-elevated hover:text-ink"
    >
      <MoonIcon aria-hidden="true" size={20} className="dark:hidden" />
      <SunIcon aria-hidden="true" size={20} className="hidden dark:block" />
    </button>
  );
}
