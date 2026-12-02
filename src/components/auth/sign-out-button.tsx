"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

const GENERIC_ERROR = "Could not sign out. Please try again.";

/** Ends the Supabase session and returns to the sign-in screen. */
export function SignOutButton() {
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
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={handleSignOut}
        disabled={pending}
        aria-label={pending ? "Signing out…" : "Sign out"}
        title={pending ? "Signing out…" : "Sign out"}
        className="grid size-8 place-items-center rounded-control border border-hairline bg-surface text-muted transition-colors hover:text-ink disabled:opacity-50"
      >
        <LogOut aria-hidden="true" className="size-4" />
      </button>

      {error ? (
        <p
          role="alert"
          className="absolute bottom-full end-0 z-10 mb-2 w-48 rounded-control border border-status-critical-line bg-status-critical-soft px-2.5 py-2 text-[10px] leading-4 text-status-critical shadow-sm"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
