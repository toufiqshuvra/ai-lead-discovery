import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { cookies, headers } from "next/headers";

export async function createClient() {
  const cookieStore = await cookies();
  const requestHeaders = await headers();
  const authorization = requestHeaders.get("authorization");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error("Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");

  return createServerClient(url, key, {
    ...(authorization ? { global: { headers: { Authorization: authorization } } } : {}),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll: ((cookiesToSet) => {
        try {
          cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
        } catch {
          // Server Components cannot write cookies; middleware refreshes the session.
        }
      }) satisfies SetAllCookies,
    },
  });
}

export type SessionUser = { id: string; email?: string };

/**
 * Resolves the signed-in user for Server Components by verifying the session JWT
 * locally against the project's cached signing keys (no Auth server round trip
 * when asymmetric JWT keys are enabled). Database access is still enforced by RLS.
 * Use `supabase.auth.getUser()` in mutation routes that need a server-side check.
 */
export async function getSessionUser(supabase: Awaited<ReturnType<typeof createClient>>): Promise<SessionUser | null> {
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : undefined };
}
