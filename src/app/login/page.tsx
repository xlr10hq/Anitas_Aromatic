"use client";

import {
  BoxIcon,
  CartLargeIcon,
  DangerCircleIcon,
  EyeClosedIcon,
  EyeIcon,
  LoginIcon,
  TruckIcon,
} from "@solar-icons/react/linear";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";

import { createClient } from "@/lib/supabase/client";

/**
 * Only same-origin, absolute paths are valid post-login destinations.
 * `//evil.example`, `/\\evil`, and protocol-bearing values fall back to `/`.
 */
function resolveNextPath(rawNext: string | null): string {
  if (!rawNext) {
    return "/";
  }

  const candidate = rawNext.trim();

  if (!candidate.startsWith("/") || candidate.startsWith("//") || candidate.startsWith("/\\")) {
    return "/";
  }

  // Reject control characters and whitespace that could smuggle a second URL.
  if (/[\u0000-\u001f\u007f\s]/.test(candidate)) {
    return "/";
  }

  return candidate;
}

const HIGHLIGHTS = [
  { icon: BoxIcon, label: "Multi-location stock ledger" },
  { icon: CartLargeIcon, label: "Approval-gated purchase orders" },
  { icon: TruckIcon, label: "FEFO dispatch and B2B reorder tracking" },
];

function LoginScreen() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = resolveNextPath(searchParams.get("next"));

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const { error: signInError } = await createClient().auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setError(signInError.message);
        setIsSubmitting(false);

        return;
      }

      router.replace(nextPath);
      router.refresh();
    } catch {
      setError("Sign-in is unavailable right now. Check your connection and try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-canvas">
      <aside className="hidden w-[38%] max-w-[520px] flex-col justify-between bg-sidebar p-10 lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-action text-[12px] font-semibold tracking-wide text-action-foreground">
            AA
          </span>
          <span>
            <span className="block text-[13px] font-medium leading-tight text-ink">
              Anita&apos;s Aromatics
            </span>
            <span className="block text-[11px] text-muted">ERP &amp; Inventory</span>
          </span>
        </div>

        <div className="flex flex-col gap-6">
          <p className="max-w-[340px] text-[28px] font-normal leading-[1.2] tracking-[-0.02em] text-ink">
            Stock, procurement, and B2B orders in one ledger.
          </p>
          <ul className="flex flex-col gap-3">
            {HIGHLIGHTS.map(({ icon: Icon, label }) => (
              <li key={label} className="flex items-center gap-2.5 text-[13px] text-muted">
                <Icon size={16} aria-hidden className="shrink-0 text-ink" />
                {label}
              </li>
            ))}
          </ul>
        </div>

        <p className="text-[11px] text-muted">
          Contract-manufactured aromatics &amp; cosmetics · India
        </p>
      </aside>

      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-[420px]">
          <div className="rounded-2xl border border-hairline bg-surface p-6 sm:p-8">
            <div className="flex items-center gap-2.5 lg:hidden">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-action text-[12px] font-semibold tracking-wide text-action-foreground">
                AA
              </span>
              <span className="text-[13px] font-medium text-ink">Anita&apos;s Aromatics</span>
            </div>

            <h1 className="mt-5 text-[28px] font-normal leading-tight tracking-[-0.02em] text-ink lg:mt-0">
              Welcome back
            </h1>
            <p className="mt-1 text-[13px] text-muted">
              Sign in with your Anita&apos;s Aromatics staff account.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="text-[11px] uppercase tracking-wider text-muted"
                >
                  Email
                </label>
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@anitasaromatics.com"
                  className="mt-1 w-full rounded-lg border border-hairline bg-canvas px-3 py-2.5 text-[13px] text-ink placeholder:text-muted focus:border-action focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="text-[11px] uppercase tracking-wider text-muted"
                >
                  Password
                </label>
                <div className="relative mt-1">
                  <input
                    id="login-password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-hairline bg-canvas py-2.5 pl-3 pr-10 text-[13px] text-ink placeholder:text-muted focus:border-action focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    aria-pressed={showPassword}
                    className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center justify-center rounded-md p-1 text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25"
                  >
                    {showPassword ? (
                      <EyeClosedIcon size={16} aria-hidden />
                    ) : (
                      <EyeIcon size={16} aria-hidden />
                    )}
                  </button>
                </div>
              </div>

              {error ? (
                <p
                  role="alert"
                  className="flex items-start gap-2 rounded-lg bg-status-critical/10 px-3 py-2 text-[12px] text-status-critical"
                >
                  <DangerCircleIcon size={16} aria-hidden className="mt-0.5 shrink-0" />
                  {error}
                </p>
              ) : null}

              <button
                type="submit"
                disabled={isSubmitting}
                className="mt-1 flex h-10 items-center justify-center gap-2 rounded-lg bg-action text-[13px] font-medium text-action-foreground transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <LoginIcon size={16} aria-hidden />
                {isSubmitting ? "Signing in…" : "Sign In"}
              </button>
            </form>
          </div>

          <p className="mt-4 text-center text-[11px] text-muted">
            Access is limited to authorised Anita&apos;s Aromatics staff.
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-canvas" />}>
      <LoginScreen />
    </Suspense>
  );
}
