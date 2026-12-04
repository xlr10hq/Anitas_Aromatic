import type { SupabaseClient } from "@supabase/supabase-js";

import { toSafeActionError } from "@/modules/shared/errors";
import type { Database, UserRole } from "@/types/database";

export type ProcurementClient = SupabaseClient<Database>;

/** Roles that may read / write procurement data. */
export const PROCUREMENT_READ_ROLES: readonly UserRole[] = ["admin", "editor"];
export const PROCUREMENT_WRITE_ROLES: readonly UserRole[] = ["admin", "editor"];
export const PROCUREMENT_ADMIN_ROLES: readonly UserRole[] = ["admin"];

function deniedMessage(allowed: readonly UserRole[]): string {
  if (allowed.length === 1 && allowed[0] === "admin") {
    return "Admin access required.";
  }

  return "Admin or editor access required.";
}

export type ProcurementRoleResult =
  | { role: UserRole; error: null }
  | { role: null; error: string };

/**
 * Resolves the caller's role through `get_my_role()` and checks it against the
 * allowed set.
 *
 * RLS and the RPCs remain the source of truth; this only produces a clean
 * message and skips a write the database would reject anyway.
 */
export async function requireProcurementRole(
  client: ProcurementClient,
  allowed: readonly UserRole[],
): Promise<ProcurementRoleResult> {
  const { data, error } = await client.rpc("get_my_role");

  if (error) {
    return { role: null, error: toSafeActionError(error, "Could not verify your role.") };
  }

  if (!data) {
    return { role: null, error: deniedMessage(allowed) };
  }

  if (!allowed.includes(data)) {
    return { role: null, error: deniedMessage(allowed) };
  }

  return { role: data, error: null };
}
