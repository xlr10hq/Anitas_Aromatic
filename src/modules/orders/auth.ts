import type { SupabaseClient } from "@supabase/supabase-js";

import { toSafeActionError } from "@/modules/shared/errors";
import type { Database, UserRole } from "@/types/database";

export type OrdersClient = SupabaseClient<Database>;

/** Orders are staff-only: viewers have no access at all. */
export const ORDER_STAFF_ROLES: readonly UserRole[] = ["admin", "editor"];

export type OrdersRoleResult =
  | { role: UserRole; error: null }
  | { role: null; error: string };

/**
 * Resolves the caller's role through `get_my_role()` and requires admin/editor.
 *
 * RLS and the RPCs remain the source of truth; this only produces a clean
 * message and skips a write the database would reject anyway.
 */
export async function requireOrdersRole(
  client: OrdersClient,
): Promise<OrdersRoleResult> {
  const { data, error } = await client.rpc("get_my_role");

  if (error) {
    return { role: null, error: toSafeActionError(error, "Could not verify your role.") };
  }

  if (!data || !ORDER_STAFF_ROLES.includes(data)) {
    return { role: null, error: "Admin or editor access required." };
  }

  return { role: data, error: null };
}
