import type { SupabaseClient } from "@supabase/supabase-js";

import { toSafeActionError } from "@/modules/shared/errors";
import type { Database, UserRole } from "@/types/database";

export type DistributorsClient = SupabaseClient<Database>;

/** Distributor claims / B2B tracker are staff-only: viewers have no access. */
export const DISTRIBUTOR_READ_ROLES: readonly UserRole[] = ["admin", "editor"];
export const DISTRIBUTOR_SETTLEMENT_ROLES: readonly UserRole[] = ["admin"];

function deniedMessage(allowed: readonly UserRole[]): string {
  if (allowed.length === 1 && allowed[0] === "admin") {
    return "Admin access required.";
  }

  return "Admin or editor access required.";
}

export type DistributorsRoleResult =
  | { role: UserRole; error: null }
  | { role: null; error: string };

/**
 * Resolves the caller's role through `get_my_role()` and checks it against the
 * allowed set.
 *
 * RLS and the RPCs remain the source of truth; this only produces a clean
 * message and skips a write the database would reject anyway.
 */
export async function requireDistributorsRole(
  client: DistributorsClient,
  allowedRoles: readonly UserRole[],
): Promise<DistributorsRoleResult> {
  const { data, error } = await client.rpc("get_my_role");

  if (error) {
    return { role: null, error: toSafeActionError(error, "Could not verify your role.") };
  }

  if (!data || !allowedRoles.includes(data)) {
    return { role: null, error: deniedMessage(allowedRoles) };
  }

  return { role: data, error: null };
}
