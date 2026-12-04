import type { SupabaseClient } from "@supabase/supabase-js";

import { toSafeActionError } from "@/modules/shared/errors";
import type { Database } from "@/types/database";

export type MastersClient = SupabaseClient<Database>;

/**
 * Server-action guard used by every masters write.
 *
 * The database is the source of truth (RLS + `get_my_role()`), but checking
 * here returns a clean error message and avoids issuing a write that the
 * database would reject anyway.
 */
export async function requireAdmin(client: MastersClient): Promise<string | null> {
  const { data, error } = await client.rpc("get_my_role");

  if (error) {
    return toSafeActionError(error, "Could not verify your role.");
  }

  if (data !== "admin") {
    return "Admin access required.";
  }

  return null;
}
