import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { describeMissingEnv, getSupabaseEnv } from "./env";
import { decideRoute } from "./routes";

let warnedNotConfigured = false;

/**
 * Called by src/proxy.ts (Next.js 16's name for middleware) on every page and
 * route handler request. Refreshes the Supabase session cookie, then sends
 * signed-out visitors to /login with the requested path in `next`.
 *
 * This is a convenience redirect: pages still read as the person and RLS
 * decides what they see (CLAUDE.md G-04).
 */
export async function updateSession(
  request: NextRequest,
): Promise<NextResponse> {
  const env = getSupabaseEnv();
  let response = NextResponse.next({ request });
  let signedIn = false;

  if (env.configured) {
    const supabase = createServerClient(env.url, env.publishableKey, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
          for (const [key, value] of Object.entries(headers)) {
            response.headers.set(key, value);
          }
        },
      },
    });

    // Keep this call straight after createServerClient: getClaims validates
    // the access token and refreshes an expired session, writing the new
    // cookies through setAll above. Any failure counts as signed out.
    try {
      const { data, error } = await supabase.auth.getClaims();
      signedIn = !error && typeof data?.claims?.sub === "string";
    } catch {
      signedIn = false;
    }
  } else if (!warnedNotConfigured) {
    warnedNotConfigured = true;
    console.warn(
      `[auth] ${describeMissingEnv(env.missing)} Until then every visitor is treated as signed out.`,
    );
  }

  const decision = decideRoute({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    signedIn,
  });
  if (decision.action === "continue") return response;

  const redirect = NextResponse.redirect(
    new URL(decision.location, request.url),
  );
  // Keep any cookie the refresh wrote or cleared, so a dead session is not
  // retried on the next request, and keep the redirect out of shared caches.
  for (const cookie of response.cookies.getAll()) {
    redirect.cookies.set(cookie);
  }
  redirect.headers.set("Cache-Control", "private, no-store");
  return redirect;
}
