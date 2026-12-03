import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/types/database";

export type MastersAccess = {
  role: UserRole | null;
  /** Admin only: create, edit and toggle masters. */
  canManage: boolean;
  /** Admin + editor: the suppliers RLS policy allows reads. */
  canReadSuppliers: boolean;
};

/**
 * Reads the signed-in profile once per masters page. The `(app)` layout already
 * guards the session; this only decides which controls a screen renders. RLS
 * remains the source of truth for every write.
 */
export async function getMastersAccess(): Promise<MastersAccess> {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { role: null, canManage: false, canReadSuppliers: false };
  }

  // `users_self_read` only exposes the caller's own row.
  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  const role = (profile?.role ?? null) as UserRole | null;

  return {
    role,
    canManage: role === "admin",
    canReadSuppliers: role === "admin" || role === "editor",
  };
}
