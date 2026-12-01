import Link from "next/link";

import { AccountSwitcher } from "./account-switcher";
import { ModuleGrid } from "./module-grid";
import { QUICK_ACTIONS, ROLE_LABELS } from "./navigation";
import { ThemeToggle } from "./theme-toggle";

export type SidebarUser = {
  fullName: string | null;
  jobTitle: string | null;
  role: keyof typeof ROLE_LABELS;
  email: string;
};

/**
 * DESIGN.md §5 — persistent left rail: brand, 2×3 module grid, compact Quick
 * Actions, then the two-part split account switcher + theme toggle footer.
 */
export function Sidebar({ user }: { user: SidebarUser }) {
  return (
    <aside className="flex shrink-0 flex-col gap-5 bg-sidebar px-3 py-3 lg:sticky lg:top-0 lg:h-screen lg:w-[252px] lg:border-r lg:border-hairline">
      <Link
        href="/"
        className="flex items-center gap-2.5 rounded-lg px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25"
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-action text-[12px] font-semibold tracking-wide text-action-foreground">
          AA
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[13px] font-medium leading-tight text-ink">
            Anita&apos;s Aromatics
          </span>
          <span className="block truncate text-[11px] text-muted">ERP &amp; Inventory</span>
        </span>
      </Link>

      <ModuleGrid />

      <section aria-labelledby="quick-actions-heading" className="hidden lg:block">
        <h2
          id="quick-actions-heading"
          className="px-1 pb-1.5 text-[11px] uppercase tracking-wider text-muted"
        >
          Quick actions
        </h2>
        <ul className="flex flex-col gap-0.5">
          {QUICK_ACTIONS.map(({ href, label, icon: Icon }) => (
            <li key={`${href}-${label}`}>
              <Link
                href={href}
                className="flex items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] text-muted transition-colors hover:bg-elevated hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-action/25"
              >
                <Icon size={16} aria-hidden className="shrink-0" />
                <span className="truncate">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-auto flex items-center gap-2 lg:pt-2">
        <AccountSwitcher
          fullName={user.fullName}
          jobTitle={user.jobTitle}
          role={user.role}
          email={user.email}
        />
        <ThemeToggle />
      </div>
    </aside>
  );
}
