import type { ReactNode } from "react";
import { redirect } from "next/navigation";

import { AppShell, type AppShellProps } from "@/components/layout/app-shell";
import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/database";

function fallbackName(email: string | undefined): string {
  const localPart = email?.split("@")[0]?.trim();
  return localPart && localPart.length > 0 ? localPart : "Signed-in user";
}

export default async function AppGroupLayout({ children }: { children: ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  // `users_self_read` RLS allows reading only the caller's own profile row.
  const { data: profile } = await supabase
    .from("users")
    .select("full_name, job_title, role")
    .eq("id", user.id)
    .maybeSingle();

  const shellUser: AppShellProps["user"] = {
    fullName: profile?.full_name?.trim() || fallbackName(user.email),
    jobTitle: profile?.job_title?.trim() || "Staff",
    role: (profile?.role ?? "viewer") as UserRole,
  };

  return <AppShell user={shellUser}>{children}</AppShell>;
}
