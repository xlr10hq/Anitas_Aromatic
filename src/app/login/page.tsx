import type { Metadata } from "next";

import { LoginForm } from "@/components/auth/login-form";
import { ThemeToggle } from "@/components/layout/theme-toggle";

export const metadata: Metadata = {
  title: "Sign in",
};

/** Same-origin guard: blocks `//evil.com` and absolute URLs from `?next=`. */
function safeNextPath(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) {
    return "/dashboard";
  }
  return raw;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <section
        aria-hidden="true"
        className="hidden flex-col justify-between border-e border-hairline bg-sidebar p-10 lg:flex"
      >
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-control border border-hairline bg-elevated text-xs font-semibold text-ink">
            AA
          </span>
          <div>
            <p className="text-sm font-semibold text-ink">Anita&apos;s Aromatics</p>
            <p className="text-[10px] uppercase tracking-wider text-muted">ERP · Inventory · CRM</p>
          </div>
        </div>

        <div className="max-w-sm space-y-4">
          <h1 className="text-2xl font-semibold leading-8 tracking-tight text-ink">
            Stock, procurement and B2B, in one ledger.
          </h1>
          <p className="text-xs leading-5 text-muted">
            Sign in with your testing-project account. Your role — admin, editor or viewer — decides
            what the ledger and masters will let you do.
          </p>
          <ul className="space-y-2 text-xs text-muted">
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-muted" />
              Append-only stock movements, never direct balance edits.
            </li>
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-muted" />
              Gate 1 PO approval and Gate 2 GRN receiving.
            </li>
            <li className="flex items-start gap-2">
              <span aria-hidden="true" className="mt-1.5 size-1 shrink-0 rounded-full bg-muted" />
              FEFO dispatch, monthly claims and the 30-day reorder tracker.
            </li>
          </ul>
        </div>

        <p className="text-[10px] leading-4 text-muted">
          Testing environment only — anita-aromatics-testing. Never point this screen at
          production.
        </p>
      </section>

      <section className="flex items-center justify-center px-5 py-12 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-2.5 lg:hidden">
            <span className="grid size-8 place-items-center rounded-control border border-hairline bg-elevated text-xs font-semibold text-ink">
              AA
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">Anita&apos;s Aromatics</p>
              <p className="text-[10px] uppercase tracking-wider text-muted">ERP · Inventory · CRM</p>
            </div>
          </div>

          <div className="rounded-card border border-hairline bg-surface p-6">
            <div className="mb-6 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold tracking-tight text-ink">Sign in</h2>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Use the email and password created in the testing Supabase project.
                </p>
              </div>
              <ThemeToggle />
            </div>

            <LoginForm nextPath={safeNextPath(params.next)} />
          </div>

          <p className="mt-5 text-[11px] leading-5 text-muted">
            No self sign-up: accounts are provisioned by an admin. If sign-in fails with a
            configuration error, the Worker is missing NEXT_PUBLIC_SUPABASE_URL or the anon key.
          </p>
        </div>
      </section>
    </main>
  );
}
