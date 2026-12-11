/* Minimal Next.js navigation stub for Vitest. Tests override via vi.mock. */
export function useRouter() {
  return {
    push: () => undefined,
    replace: () => undefined,
    refresh: () => undefined,
    prefetch: () => undefined,
    back: () => undefined,
  };
}

export function usePathname(): string {
  return "/";
}

export function useSearchParams(): URLSearchParams {
  return new URLSearchParams();
}

export function redirect(): never {
  throw new Error("redirect() is not implemented in the test stub.");
}

export function notFound(): never {
  throw new Error("notFound() is not implemented in the test stub.");
}
