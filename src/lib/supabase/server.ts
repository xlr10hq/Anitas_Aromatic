import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import type { Database } from "@/types/database";

/**
 * Server-side Supabase client (Server Components, Server Actions, route
 * handlers).
 *
 * Sessions are read from and refreshed into the request cookies, so all
 * queries run as the signed-in user and RLS applies. This is the client that
 * calls `rpc("exec_stock_movement", ...)`; the service-role key is deliberately
 * never used here.
 *
 * `cookies()` is async in the Next 16 API that vinext implements.
 */
export async function createClient() {
  const cookieStore = await cookies();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error(
      "Supabase is not configured: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see .env.local.example).",
    );
  }

  return createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot write cookies. This is safe to ignore:
          // `src/middleware.ts` refreshes the session on every request.
        }
      },
    },
  });
}
