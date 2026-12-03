const DEFAULT_NEXT_PATH = "/dashboard";
const INVALID_NEXT_PATH = "/";

/**
 * Returns a safe, same-origin relative path for the post-login redirect.
 *
 * Browsers treat a backslash as `/` for special URL schemes, so `/\evil.com`
 * is a protocol-relative redirect even though it does not start with `//`.
 * The parsed URL is checked as well, so any form that the URL parser resolves
 * to another origin is rejected. Invalid input falls back to `/`.
 */
export function safeNextPath(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;

  if (!raw) {
    return DEFAULT_NEXT_PATH;
  }

  // Control characters can be stripped by browsers, e.g. `"/\t/evil.com"`.
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    return INVALID_NEXT_PATH;
  }

  // Raw or percent-encoded backslashes: browsers may normalize them to `/`.
  if (/\\|%5c/i.test(raw)) {
    return INVALID_NEXT_PATH;
  }

  // Only rooted, relative paths; reject scheme-relative URLs.
  if (!raw.startsWith("/") || raw.startsWith("//")) {
    return INVALID_NEXT_PATH;
  }

  try {
    const base = "http://internal.invalid";
    const parsed = new URL(raw, base);

    if (parsed.origin !== base || !parsed.pathname.startsWith("/")) {
      return INVALID_NEXT_PATH;
    }

    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return INVALID_NEXT_PATH;
  }
}
