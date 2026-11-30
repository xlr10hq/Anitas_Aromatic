/**
 * Theme contract shared by the blocking <head> script, the toggle and any
 * future settings surface.
 *
 * The `.dark` class on <html> is the single source of truth: globals.css swaps
 * every token from it, so no component needs to know which theme is active.
 */

export const THEME_STORAGE_KEY = "anita-theme";

export type Theme = "light" | "dark";

export function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark";
}

/**
 * Runs before first paint to avoid a light flash on a dark reload.
 * Kept as a plain string so it can be inlined into <head> without shipping a
 * client bundle for it.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var key="${THEME_STORAGE_KEY}";var stored=window.localStorage.getItem(key);var dark=stored==="dark"||(stored!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var root=document.documentElement;root.classList.toggle("dark",dark);root.dataset.theme=dark?"dark":"light";}catch(_){document.documentElement.dataset.theme="light";}})();`;

/** Reads the theme that is currently painted. Safe to call only in the browser. */
export function readActiveTheme(): Theme {
  return document.documentElement.classList.contains("dark") ? "dark" : "light";
}

/** Paints a theme and remembers it for the next visit. */
export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.dataset.theme = theme;

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Private mode / storage disabled: the theme still applies for this page.
  }
}

/** Flips the painted theme and returns the new value. */
export function toggleTheme(): Theme {
  const next: Theme = readActiveTheme() === "dark" ? "light" : "dark";
  applyTheme(next);
  return next;
}
