"use client";

import {
  AltArrowDownIcon,
  LogoutIcon,
  MapPointIcon,
  ShieldUserIcon,
} from "@solar-icons/react/linear";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/cn";

import { ACTIVE_LOCATION_NAME, ROLE_LABELS } from "./navigation";

type AccountSwitcherProps = {
  fullName: string | null;
  jobTitle: string | null;
  role: keyof typeof ROLE_LABELS;
  email: string;
};

function getInitials(fullName: string | null, email: string): string {
  const words = (fullName ?? "").trim().split(/\s+/).filter(Boolean);

  if (words.length > 0) {
    return words
      .slice(0, 2)
      .map((word) => word[0]?.toUpperCase() ?? "")
      .join("");
  }

  return email.slice(0, 2).toUpperCase();
}

/**
 * DESIGN.md §5 — the left half of the split footer. `flex-1`, `rounded-xl`,
 * contrasting surface, with a 32px initials badge, name + job title, and a
 * chevron that opens the location / sign-out popover.
 */
export function AccountSwitcher({ fullName, jobTitle, role, email }: AccountSwitcherProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  async function handleSignOut() {
    setIsSigningOut(true);
    setError(null);

    const { error: signOutError } = await createClient().auth.signOut();

    if (signOutError) {
      setError(signOutError.message);
      setIsSigningOut(false);

      return;
    }

    setIsOpen(false);
    router.replace("/login");
    router.refresh();
  }

  const displayName = fullName ?? email;
  const displayTitle = jobTitle ?? ROLE_LABELS[role];

  return (
    <div ref={containerRef} className="relative flex-1">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={cn(
          "flex w-full items-center gap-2 rounded-xl bg-elevated p-1.5 text-left transition-colors",
          "hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25",
        )}
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-action text-[11px] font-semibold text-action-foreground">
          {getInitials(fullName, email)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium leading-tight text-ink">
            {displayName}
          </span>
          <span className="block truncate text-[11px] text-muted">{displayTitle}</span>
        </span>
        <AltArrowDownIcon
          size={16}
          aria-hidden
          className={cn("shrink-0 text-muted transition-transform", isOpen && "rotate-180")}
        />
      </button>

      {isOpen ? (
        <div
          role="dialog"
          aria-label="Account and location"
          className="absolute bottom-full left-0 right-0 z-20 mb-2 rounded-xl border border-hairline bg-surface p-2 shadow-lg"
        >
          <div className="flex items-start gap-2 rounded-lg px-2 py-2">
            <MapPointIcon size={16} aria-hidden className="mt-0.5 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-muted">Active location</p>
              <p className="truncate text-[13px] font-medium text-ink">{ACTIVE_LOCATION_NAME}</p>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg px-2 py-2">
            <ShieldUserIcon size={16} aria-hidden className="mt-0.5 shrink-0 text-muted" />
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider text-muted">Access</p>
              <p className="truncate text-[13px] font-medium text-ink">{ROLE_LABELS[role]}</p>
            </div>
          </div>

          {error ? (
            <p role="alert" className="px-2 pb-1 text-[11px] text-status-critical">
              {error}
            </p>
          ) : null}

          <div className="my-1 border-t border-hairline" />

          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[13px] font-medium text-status-critical transition-colors hover:bg-status-critical/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-status-critical/30 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogoutIcon size={16} aria-hidden />
            {isSigningOut ? "Signing out…" : "Sign Out"}
          </button>
        </div>
      ) : null}
    </div>
  );
}
