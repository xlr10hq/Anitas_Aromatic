"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PackagePlus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { cx } from "@/lib/cx";
import { LOCATION_TAGS, PRIMARY_NAV } from "@/lib/navigation";
import type { UserRole } from "@/types/database";

export interface SidebarUser {
  fullName: string;
  jobTitle: string;
  role: UserRole;
}

export interface SidebarProps {
  open: boolean;
  onClose: () => void;
  user: SidebarUser;
  onQuickReceive: () => void;
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}

export function Sidebar({ open, onClose, user, onQuickReceive }: SidebarProps) {
  const pathname = usePathname();
  const initials = getInitials(user.fullName);

  return (
    <>
      {open ? (
        <div
          aria-hidden="true"
          onClick={onClose}
          className="animate-overlay-in fixed inset-0 z-40 bg-scrim backdrop-blur-sm lg:hidden"
        />
      ) : null}

      <aside
        data-open={open}
        aria-label="Primary navigation"
        className="sidebar-panel fixed inset-y-0 start-0 z-50 flex w-64 flex-col border-e border-hairline bg-sidebar lg:z-30"
      >
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-hairline px-4">
          <span
            aria-hidden="true"
            className="grid size-7 shrink-0 place-items-center rounded-control border border-hairline bg-elevated text-[11px] font-semibold tracking-wide text-ink"
          >
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-ink">Anita&apos;s Aromatics</p>
            <p className="truncate text-[10px] uppercase tracking-wider text-muted">
              ERP · Inventory · CRM
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="grid size-7 place-items-center rounded-control text-muted transition-colors hover:bg-elevated hover:text-ink lg:hidden"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        <nav aria-label="Modules" className="flex-1 overflow-y-auto px-2.5 py-3">
          <ul className="space-y-0.5">
            {PRIMARY_NAV.map((item) => {
              const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
              const Icon = item.icon;

              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onClose}
                    aria-current={isActive ? "page" : undefined}
                    className={cx(
                      "flex items-center gap-2.5 rounded-control px-2.5 py-2 text-xs font-medium transition-colors",
                      isActive
                        ? "bg-elevated text-ink shadow-sm ring-1 ring-hairline"
                        : "text-muted hover:bg-elevated hover:text-ink",
                    )}
                  >
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="shrink-0 space-y-3 border-t border-hairline p-3">
          <ul aria-label="Active locations" className="flex flex-wrap gap-1">
            {LOCATION_TAGS.map((tag) => (
              <li
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] text-muted"
              >
                <span aria-hidden="true" className="size-1 rounded-full bg-muted" />
                {tag}
              </li>
            ))}
          </ul>

          <Button fullWidth size="sm" leadingIcon={PackagePlus} onClick={onQuickReceive}>
            Quick Receive (Log New GRN)
          </Button>

          <div className="flex items-center gap-2 rounded-control border border-hairline bg-surface p-2">
            <span
              aria-hidden="true"
              className="grid size-7 shrink-0 place-items-center rounded-full border border-hairline bg-elevated text-[10px] font-semibold text-ink"
            >
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-medium text-ink">{user.fullName}</p>
              <p className="truncate text-[10px] text-muted">
                {user.jobTitle} · {ROLE_LABELS[user.role]}
              </p>
            </div>
            <ThemeToggle />
            <SignOutButton />
          </div>
        </div>
      </aside>
    </>
  );
}
