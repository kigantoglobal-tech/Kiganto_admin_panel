import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { authCookieOptions, isHttpsRequest } from "./cookies";
import { requireSupabaseEnv } from "./env";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * It acts as the signed-in person, with the publishable key only, so RLS
 * applies to every query (CLAUDE.md G-04, G-05). Create one per request.
 *
 * When @supabase/ssr writes auth cookies it also asks for headers that keep
 * the response out of every cache. A Route Handler that builds its own
 * response passes `responseHeaders`, gets those headers copied into it, and
 * puts them on its response (redirectToPath does). Server Components and
 * Server Actions cannot set response headers.
 */
export async function createClient(responseHeaders?: Headers) {
  const { url, publishableKey } = requireSupabaseEnv();
  const cookieStore = await cookies();
  const requestHeaders = await headers();

  return createServerClient(url, publishableKey, {
    cookieOptions: authCookieOptions({
      https: isHttpsRequest(requestHeaders),
    }),
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet, cacheHeaders) {
        for (const [name, value] of Object.entries(cacheHeaders)) {
          responseHeaders?.set(name, value);
        }
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Server Components cannot set cookies. The proxy (src/proxy.ts)
          // refreshes the session on every request, so this is safe to skip.
        }
      },
    },
  });
}
