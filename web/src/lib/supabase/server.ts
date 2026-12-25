import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import { clientIpHeaders } from "./client-ip";
import {
  alwaysSecureCookies,
  authCookieOptions,
  isHttpsRequest,
} from "./cookies";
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
 *
 * Cookies are Secure on https and always on a hosted deploy (P1-T23,
 * P1-T27). On Vercel and Netlify the visitor's address, as the host saw it,
 * goes to Supabase as X-Forwarded-For, so the sign-in that happens here
 * (Google code exchange, test sign-in) records the visitor's IP, not the
 * server's (client-ip.ts).
 */
export async function createClient(responseHeaders?: Headers) {
  const { url, publishableKey } = requireSupabaseEnv();
  const cookieStore = await cookies();
  const requestHeaders = await headers();

  return createServerClient(url, publishableKey, {
    cookieOptions: authCookieOptions({
      https: isHttpsRequest(requestHeaders) || alwaysSecureCookies(),
    }),
    global: { headers: clientIpHeaders(requestHeaders, process.env, "server") },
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
