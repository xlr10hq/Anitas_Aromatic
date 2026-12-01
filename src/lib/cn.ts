/**
 * Joins conditional class names without pulling in a dependency.
 * Falsy entries are dropped, so `cn("a", isActive && "b")` stays readable.
 */
export function cn(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}
