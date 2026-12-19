"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  AltArrowDownIcon,
  AltArrowLeftIcon,
  AltArrowRightIcon,
  ClipboardAddIcon,
  CloseIcon,
  MagnifierIcon,
  MapPointIcon,
  RouteIcon,
  UploadSquareIcon,
} from "@solar-icons/react/linear";

import { SignOutButton } from "@/components/auth/sign-out-button";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { cx } from "@/lib/cx";
import { PRIMARY_NAV, WORKSPACES } from "@/lib/navigation";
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
  onOpenSearch: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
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

/**
 * BoardUI rail: 2x3 module tile grid, quick actions, and the split account
 * switcher (profile popover + 44px theme toggle) from DESIGN.md §5. On desktop
 * it can collapse to a 72px icon rail with a persisted preference.
 */
export function Sidebar({
  open,
  onClose,
  user,
  onQuickReceive,
  onOpenSearch,
  collapsed,
  onToggleCollapsed,
}: SidebarProps) {
  const pathname = usePathname();
  const initials = getInitials(user.fullName);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const isCollapsed = collapsed && !open;

  useEffect(() => {
    if (!accountOpen) {
      return;
    }

    function handlePointerDown(event: MouseEvent) {
      if (!accountRef.current?.contains(event.target as Node)) {
        setAccountOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setAccountOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [accountOpen]);

  const activeLocation = WORKSPACES[0];
  const fieldSalesActive =
    pathname === "/field-sales" || pathname.startsWith("/field-sales/");
  const onboardingActive =
    pathname === "/onboarding" || pathname.startsWith("/onboarding/");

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
        data-collapsed={isCollapsed}
        aria-label="Primary navigation"
        className={cx(
          "sidebar-panel fixed inset-y-0 start-0 z-50 flex flex-col border-e border-hairline bg-sidebar transition-[width] duration-200 ease-out motion-reduce:transition-none lg:z-30",
          isCollapsed ? "w-[268px] lg:w-[72px]" : "w-[268px] lg:w-[268px]",
        )}
      >
        {isCollapsed ? (
          <div className="flex shrink-0 flex-col items-center gap-1.5 border-b border-hairline px-2 py-2">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-xl bg-action text-[11px] font-semibold tracking-wide text-action-ink"
            >
              {initials}
            </span>
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label="Expand sidebar"
              title="Expand sidebar (Ctrl+B)"
              className="grid size-7 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-ink"
            >
              <AltArrowRightIcon aria-hidden="true" size={16} />
            </button>
          </div>
        ) : (
          <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-hairline px-4">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-xl bg-action text-[11px] font-semibold tracking-wide text-action-ink"
            >
              {initials}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium text-ink">Anita&apos;s Aromatics</p>
              <p className="truncate text-[11px] text-muted">ERP · Inventory · CRM</p>
            </div>
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label="Collapse sidebar"
              title="Collapse sidebar (Ctrl+B)"
              className="hidden size-7 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-ink lg:grid"
            >
              <AltArrowLeftIcon aria-hidden="true" size={16} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close navigation"
              className="grid size-7 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-ink lg:hidden"
            >
              <CloseIcon aria-hidden="true" size={16} />
            </button>
          </div>
        )}

        {isCollapsed ? (
          <div className="flex flex-1 flex-col items-center gap-4 overflow-y-auto px-2 py-3">
            <nav aria-label="Modules">
              <ul className="flex flex-col items-center gap-1.5">
                {PRIMARY_NAV.map((item) => {
                  const isActive =
                    pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onClose}
                        aria-current={isActive ? "page" : undefined}
                        aria-label={item.label}
                        title={item.label}
                        className={cx(
                          "grid size-11 place-items-center rounded-xl transition-colors",
                          isActive
                            ? "bg-action text-action-ink"
                            : "bg-surface text-muted hover:bg-elevated hover:text-ink",
                        )}
                      >
                        <Icon aria-hidden="true" size={20} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <div aria-hidden="true" className="h-px w-8 shrink-0 bg-hairline" />

            <ul className="flex flex-col items-center gap-1.5">
              {user.role !== "viewer" ? (
                <li>
                  <button
                    type="button"
                    onClick={onQuickReceive}
                    aria-label="Quick Receive"
                    title="Quick Receive"
                    className="grid size-10 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-ink"
                  >
                    <ClipboardAddIcon aria-hidden="true" size={16} className="shrink-0" />
                  </button>
                </li>
              ) : null}
              <li>
                <button
                  type="button"
                  onClick={onOpenSearch}
                  aria-label="Search"
                  title="Search (/)"
                  className="grid size-10 place-items-center rounded-lg text-muted transition-colors hover:bg-elevated hover:text-ink"
                >
                  <MagnifierIcon aria-hidden="true" size={16} className="shrink-0" />
                </button>
              </li>
              <li>
                <Link
                  href="/field-sales"
                  onClick={onClose}
                  aria-label="Rupyz Field Demo"
                  title="Rupyz Field Demo"
                  className={cx(
                    "grid size-10 place-items-center rounded-lg transition-colors",
                    fieldSalesActive
                      ? "bg-elevated text-ink"
                      : "text-muted hover:bg-elevated hover:text-ink",
                  )}
                >
                  <RouteIcon aria-hidden="true" size={16} className="shrink-0" />
                </Link>
              </li>
              {user.role === "admin" ? (
                <li>
                  <Link
                    href="/onboarding"
                    onClick={onClose}
                    aria-label="Bulk onboarding"
                    title="Bulk onboarding"
                    className={cx(
                      "grid size-10 place-items-center rounded-lg transition-colors",
                      onboardingActive
                        ? "bg-elevated text-ink"
                        : "text-muted hover:bg-elevated hover:text-ink",
                    )}
                  >
                    <UploadSquareIcon aria-hidden="true" size={16} className="shrink-0" />
                  </Link>
                </li>
              ) : null}
            </ul>
          </div>
        ) : (
          <div className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
            <nav aria-label="Modules">
              <p className="px-1 pb-2 text-[11px] font-medium uppercase tracking-wider text-muted">
                Modules
              </p>
              <ul className="grid grid-cols-3 gap-1.5">
                {PRIMARY_NAV.map((item) => {
                  const isActive =
                    pathname === item.href || pathname.startsWith(`${item.href}/`);
                  const Icon = item.icon;

                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={onClose}
                        aria-current={isActive ? "page" : undefined}
                        className={cx(
                          "flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-xl px-1.5 py-2.5 text-center transition-colors",
                          isActive
                            ? "bg-action text-action-ink"
                            : "bg-surface text-muted hover:bg-elevated hover:text-ink",
                        )}
                      >
                        <Icon aria-hidden="true" size={20} />
                        <span className="text-[11px] font-medium leading-3.5">
                          {item.tileLabel}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>

            <div>
              <p className="px-1 pb-2 text-[11px] font-medium uppercase tracking-wider text-muted">
                Quick actions
              </p>
              <ul className="space-y-0.5">
                {user.role !== "viewer" ? (
                  <li>
                    <button
                      type="button"
                      onClick={onQuickReceive}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-[13px] font-medium text-muted transition-colors hover:bg-elevated hover:text-ink"
                    >
                      <ClipboardAddIcon aria-hidden="true" size={16} className="shrink-0" />
                      <span className="truncate">Quick Receive</span>
                    </button>
                  </li>
                ) : null}
                <li>
                  <button
                    type="button"
                    onClick={onOpenSearch}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-[13px] font-medium text-muted transition-colors hover:bg-elevated hover:text-ink"
                  >
                    <MagnifierIcon aria-hidden="true" size={16} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate">Search</span>
                    <kbd className="rounded-lg bg-canvas px-1.5 py-0.5 text-[10px] text-muted">
                      /
                    </kbd>
                  </button>
                </li>
                <li>
                  <Link
                    href="/field-sales"
                    onClick={onClose}
                    className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-[13px] font-medium text-muted transition-colors hover:bg-elevated hover:text-ink"
                  >
                    <RouteIcon aria-hidden="true" size={16} className="shrink-0" />
                    <span className="truncate">Rupyz Field Demo</span>
                  </Link>
                </li>
                {user.role === "admin" ? (
                  <li>
                    <Link
                      href="/onboarding"
                      onClick={onClose}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-start text-[13px] font-medium text-muted transition-colors hover:bg-elevated hover:text-ink"
                    >
                      <UploadSquareIcon aria-hidden="true" size={16} className="shrink-0" />
                      <span className="truncate">Bulk onboarding</span>
                    </Link>
                  </li>
                ) : null}
              </ul>
            </div>
          </div>
        )}

        {isCollapsed ? (
          <div className="flex shrink-0 flex-col items-center gap-2 border-t border-hairline p-2">
            <div ref={accountRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((current) => !current)}
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                aria-label={`Account menu for ${user.fullName}`}
                title={`${user.fullName} · ${user.jobTitle}`}
                className="grid size-8 place-items-center rounded-full bg-surface text-[11px] font-semibold text-ink transition-colors hover:bg-elevated"
              >
                {initials}
              </button>

              {accountOpen ? (
                <div
                  role="menu"
                  aria-label="Account"
                  className="animate-pop-in absolute bottom-full start-0 z-50 mb-2 w-60 overflow-hidden rounded-xl border border-hairline bg-surface p-1 shadow-drawer"
                >
                  <p className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-muted">
                    Active location
                  </p>
                  <div className="flex items-center gap-2 rounded-lg px-2.5 py-2">
                    <MapPointIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">
                        {activeLocation.label}
                      </span>
                      <span className="block truncate text-[11px] text-muted">
                        {activeLocation.detail}
                      </span>
                    </span>
                  </div>
                  <div className="my-1 h-px bg-hairline" />
                  <div className="px-2.5 pb-1 text-[11px] text-muted">
                    {user.fullName} · {user.jobTitle}
                  </div>
                  <SignOutButton variant="menu" />
                </div>
              ) : null}
            </div>

            <ThemeToggle />
          </div>
        ) : (
          <div className="flex shrink-0 items-stretch gap-2 border-t border-hairline p-3">
            <div ref={accountRef} className="relative min-w-0 flex-1">
              <button
                type="button"
                onClick={() => setAccountOpen((current) => !current)}
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                className="flex w-full items-center gap-2 rounded-xl bg-surface px-2 py-1.5 text-start transition-colors hover:bg-elevated"
              >
                <span
                  aria-hidden="true"
                  className="grid size-8 shrink-0 place-items-center rounded-full bg-elevated text-[11px] font-semibold text-ink"
                >
                  {initials}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-4 text-ink">
                    {user.fullName}
                  </span>
                  <span className="block truncate text-[11px] leading-4 text-muted">
                    {user.jobTitle} · {ROLE_LABELS[user.role]}
                  </span>
                </span>
                <AltArrowDownIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
              </button>

              {accountOpen ? (
                <div
                  role="menu"
                  aria-label="Account"
                  className="animate-pop-in absolute bottom-full start-0 z-40 mb-2 w-full overflow-hidden rounded-xl border border-hairline bg-surface p-1 shadow-drawer"
                >
                  <p className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-muted">
                    Active location
                  </p>
                  <div className="flex items-center gap-2 rounded-lg px-2.5 py-2">
                    <MapPointIcon aria-hidden="true" size={16} className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">
                        {activeLocation.label}
                      </span>
                      <span className="block truncate text-[11px] text-muted">
                        {activeLocation.detail}
                      </span>
                    </span>
                  </div>
                  <div className="my-1 h-px bg-hairline" />
                  <SignOutButton variant="menu" />
                </div>
              ) : null}
            </div>

            <ThemeToggle />
          </div>
        )}
      </aside>
    </>
  );
}
