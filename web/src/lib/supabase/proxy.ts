import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authCookieOptions, isHttpsRequest } from "./cookies";
import { describeMissingEnv, getSupabaseEnv } from "./env";
import { NO_STORE } from "./redirect";
import { decideRoute, isAuthPath } from "./routes";

let warnedNotConfigured = false;

/**
 * Called by src/proxy.ts (Next.js 16's name for middleware) on every page and
 * route handler request. Refreshes the Supabase session cookie, then sends
 * signed-out visitors to /login with the requested path in `next`.
 *
 * The sign-in page and the auth route handlers (/login, /auth/*) are let
 * through without touching the session. They need none, and the callback
 * and sign-out handlers write the auth cookies themselves, so a refused
 * sign-out (403) changes no cookie and nothing here can remove the PKCE
 * verifier on the way back from Google.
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

  if (!env.configured && !warnedNotConfigured) {
    warnedNotConfigured = true;
    console.warn(
      `[auth] ${describeMissingEnv(env.missing)} Until then every visitor is treated as signed out.`,
    );
  }
  if (isAuthPath(request.nextUrl.pathname)) return response;

  if (env.configured) {
    const supabase = createServerClient(env.url, env.publishableKey, {
      cookieOptions: authCookieOptions({
        https: isHttpsRequest(request.headers, request.url),
      }),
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
  redirect.headers.set("Cache-Control", NO_STORE);
  return redirect;
}
