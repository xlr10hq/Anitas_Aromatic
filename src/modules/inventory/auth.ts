import type { SupabaseClient } from "@supabase/supabase-js";

import { toSafeActionError } from "@/modules/shared/errors";
import type { Database, UserRole } from "@/types/database";

export type InventoryClient = SupabaseClient<Database>;

/** Roles that may read / write inventory data. */
export const INVENTORY_READ_ROLES: readonly UserRole[] = ["admin", "editor", "viewer"];
export const INVENTORY_WRITE_ROLES: readonly UserRole[] = ["admin", "editor"];

function deniedMessage(allowed: readonly UserRole[]): string {
  if (allowed.length === 1 && allowed[0] === "admin") {
    return "Admin access required.";
  }

  return "Admin or editor access required.";
}

export type InventoryRoleResult =
  | { role: UserRole; error: null }
  | { role: null; error: string };

/**
 * Resolves the caller's role through `get_my_role()` and checks it against the
 * allowed set.
 *
 * RLS and the RPCs remain the source of truth; this only produces a clean
 * message and skips a write the database would reject anyway.
 */
export async function requireInventoryRole(
  client: InventoryClient,
  allowed: readonly UserRole[],
): Promise<InventoryRoleResult> {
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
