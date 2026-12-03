"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogoutIcon } from "@solar-icons/react/linear";

import { cx } from "@/lib/cx";
import { createClient } from "@/lib/supabase/client";

const GENERIC_ERROR = "Could not sign out. Please try again.";

export interface SignOutButtonProps {
  /** `menu` renders a full-width popover row; `icon` is the compact square. */
  variant?: "icon" | "menu";
}

/** Ends the Supabase session and returns to the sign-in screen. */
export function SignOutButton({ variant = "icon" }: SignOutButtonProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignOut() {
    setPending(true);
    setError(null);

    try {
      const { error: signOutError } = await createClient().auth.signOut();

      if (signOutError) {
        setError(signOutError.message || GENERIC_ERROR);
        return;
      }

      router.replace("/login");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : GENERIC_ERROR);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleSignOut}
        disabled={pending}
        aria-label={pending ? "Signing out…" : "Sign out"}
        title={pending ? "Signing out…" : "Sign out"}
        className={cx(
          "transition-colors disabled:opacity-50",
          variant === "menu"
            ? "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-start text-[13px] font-medium text-muted hover:bg-elevated hover:text-ink"
            : "grid size-8 place-items-center rounded-lg border border-hairline bg-surface text-muted hover:text-ink",
        )}
      >
        <LogoutIcon aria-hidden="true" size={16} className="shrink-0" />
        {variant === "menu" ? <span>{pending ? "Signing out…" : "Sign out"}</span> : null}
      </button>

      {error ? (
        <p
          role="alert"
          className="absolute bottom-full end-0 z-10 mb-2 w-48 rounded-lg border border-status-critical-line bg-status-critical-soft px-2.5 py-2 text-[11px] leading-4 text-status-critical shadow-sm"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
