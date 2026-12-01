"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";

import { createClient } from "@/lib/supabase/client";

/** Ends the Supabase session and returns to the sign-in screen. */
export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleSignOut() {
    setPending(true);
    try {
      await createClient().auth.signOut();
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={pending}
      aria-label="Sign out"
      title="Sign out"
      className="grid size-8 shrink-0 place-items-center rounded-control border border-hairline bg-surface text-muted transition-colors hover:text-ink disabled:opacity-50"
    >
      <LogOut aria-hidden="true" className="size-4" />
    </button>
  );
}
