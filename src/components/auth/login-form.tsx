"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { EyeClosedIcon, EyeIcon, LoginIcon } from "@solar-icons/react/linear";

import { Button } from "@/components/ui/button";
import { cx } from "@/lib/cx";
import { createClient } from "@/lib/supabase/client";

export interface LoginFormProps {
  /** Already validated same-origin path, e.g. `/masters?tab=suppliers`. */
  nextPath: string;
}

const INVALID_CREDENTIALS = "Email or password is incorrect.";

export function LoginForm({ nextPath }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }

    setPending(true);

    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        setError(
          signInError.message.toLowerCase().includes("invalid login credentials")
            ? INVALID_CREDENTIALS
            : signInError.message,
        );
        setPending(false);
        return;
      }

      // Stay pending until the App Router finishes the redirect.
      router.replace(nextPath);
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not reach Supabase. Check NEXT_PUBLIC_SUPABASE_URL and the anon key.",
      );
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <label htmlFor="email" className="block text-xs font-medium text-ink">
          Work email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="name@anitasaromatics.com"
          className="h-9 w-full rounded-lg border border-hairline bg-surface px-3 text-[13px] text-ink placeholder:text-muted focus:border-ink/30 focus-visible:outline-none"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="password" className="block text-xs font-medium text-ink">
          Password
        </label>
        <div className="relative">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            className="h-9 w-full rounded-lg border border-hairline bg-surface px-3 pe-10 text-[13px] text-ink placeholder:text-muted focus:border-ink/30 focus-visible:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowPassword((current) => !current)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            className="absolute end-1.5 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-ink"
          >
            {showPassword ? (
              <EyeClosedIcon aria-hidden="true" size={16} />
            ) : (
              <EyeIcon aria-hidden="true" size={16} />
            )}
          </button>
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className={cx(
            "rounded-lg border border-status-critical-line bg-status-critical-soft px-3 py-2 text-xs leading-5 text-status-critical",
          )}
        >
          {error}
        </p>
      ) : null}

      <Button type="submit" fullWidth leadingIcon={LoginIcon} disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
