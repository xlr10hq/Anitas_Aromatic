/**
 * Minimal class-name joiner. Components never merge conflicting Tailwind
 * classes, so a plain filter/join is enough — no extra dependency needed.
 */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}
