import type { ReactNode } from "react";

import { AppShell, type AppShellProps } from "@/components/layout/app-shell";

/**
 * Sprint 0 static profile. The Supabase session replaces these props when auth
 * wiring lands — the shell already types `role` against the database enum.
 */
const SHELL_USER: AppShellProps["user"] = {
  fullName: "Anita's Aromatics",
  jobTitle: "Founder",
  role: "admin",
};

export default function AppGroupLayout({ children }: { children: ReactNode }) {
  return <AppShell user={SHELL_USER}>{children}</AppShell>;
}
