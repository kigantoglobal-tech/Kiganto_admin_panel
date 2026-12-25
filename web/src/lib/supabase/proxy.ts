import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { clientIpHeaders } from "./client-ip";
import {
  alwaysSecureCookies,
  authCookieOptions,
  isHttpsRequest,
} from "./cookies";
import { describeMissingEnv, getSupabaseEnv } from "./env";
import { NO_STORE } from "./redirect";
import { testSignInEnabled } from "@/app/(auth)/login/test/gate";
import { decideRoute, isAuthPath, isTestSignInPath } from "./routes";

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
 * Where the test sign-in is off at run time (every Netlify deploy, P1-T27),
 * /login/test is a 404 from here. The page checks too, but with Cache Components its
 * request-time check runs after the shell is sent, so the status would stay
 * 200 (node_modules/next/dist/docs/.../loading.md, "Status codes").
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
  if (isTestSignInPath(request.nextUrl.pathname) && !testSignInEnabled()) {
    return new NextResponse("404: This page could not be found.", {
      status: 404,
      headers: {
        "Cache-Control": NO_STORE,
        "Content-Type": "text/plain; charset=utf-8",
        "X-Robots-Tag": "noindex",
      },
    });
  }
  if (isAuthPath(request.nextUrl.pathname)) return response;

  if (env.configured) {
    const supabase = createServerClient(env.url, env.publishableKey, {
      // Secure on https and always on a hosted deploy, whatever
      // X-Forwarded-Proto says (P1-T23, P1-T27); the visitor's address as
      // Vercel saw it. On Netlify the proxy is an edge function, which gets
      // no Netlify headers, so it forwards none (client-ip.ts).
      cookieOptions: authCookieOptions({
        https:
          isHttpsRequest(request.headers, request.url) || alwaysSecureCookies(),
      }),
      global: {
        headers: clientIpHeaders(request.headers, process.env, "proxy"),
      },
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
