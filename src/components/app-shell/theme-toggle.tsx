"use client";

import { MoonIcon, SunIcon } from "@solar-icons/react/linear";
import { useEffect, useState } from "react";

const THEME_STORAGE_KEY = "anita-theme";

/**
 * DESIGN.md §5 — the 44×44px `rounded-xl` companion square to the account
 * switcher. Toggles the `.dark` class that `globals.css` keys every token off.
 */
export function ThemeToggle() {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggleTheme() {
    const nextIsDark = !isDark;

    setIsDark(nextIsDark);
    document.documentElement.classList.toggle("dark", nextIsDark);

    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, nextIsDark ? "dark" : "light");
    } catch {
      // Private-mode storage failures must not break the toggle.
    }
  }

  const Icon = isDark ? SunIcon : MoonIcon;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-pressed={isDark}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Light theme" : "Dark theme"}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-elevated text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25"
    >
      <Icon size={18} aria-hidden />
    </button>
  );
}
