import type { CookieOptionsWithName } from "@supabase/ssr";
import { onHostedDeploy } from "@/lib/hosting";

/**
 * Options for every Supabase auth cookie. The server, proxy and browser
 * clients all pass these, so a cookie is written the same way wherever the
 * session is refreshed.
 *
 * - `secure` whenever the page was served over https, so the browser never
 *   sends the session over plain http. Local http on 127.0.0.1 keeps working.
 * - `sameSite: "lax"`: "strict" would drop the PKCE verifier cookie on the
 *   redirect back from Google.
 * - No `httpOnly`: the browser client reads the session from document.cookie
 *   (@supabase/ssr design; the security review accepted this as L-4).
 *
 * The 400-day lifetime is @supabase/ssr's default and is left as it is.
 */
export function authCookieOptions({
  https,
}: {
  https: boolean;
}): CookieOptionsWithName {
  return { path: "/", sameSite: "lax", secure: https };
}

/**
 * Whether a request reached the app over https.
 *
 * Behind a host (Vercel, Netlify, or any proxy that ends TLS) the app itself is spoken to over
 * http, and `X-Forwarded-Proto` carries the scheme the browser used. Next.js
 * sets that header itself when no proxy did, and builds the request URL from
 * it, so either one saying https counts.
 */
export function isHttpsRequest(
  headers: Pick<Headers, "get">,
  url?: string | URL,
): boolean {
  const forwarded = headers.get("x-forwarded-proto");
  if (
    forwarded
      ?.split(",")
      .some((proto) => proto.trim().toLowerCase() === "https")
  ) {
    return true;
  }
  if (url === undefined) return false;
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Whether the auth cookies are always Secure here: on any hosted deploy
 * (Vercel or Netlify, any context, or when unclear: lib/hosting.ts), whatever
 * `X-Forwarded-Proto` says (P1-T23, P1-T06a security R2-L1, P1-T27). A hosted
 * deploy is reached over https, and a Secure cookie is never sent over plain
 * http, so this is the safe side. Local `next dev` and CI set no host signal.
 */
export function alwaysSecureCookies(
  env: Readonly<Record<string, string | undefined>> = process.env,
  runtime: unknown = globalThis,
): boolean {
  return onHostedDeploy(env, runtime);
}

/** Whether this page was loaded over https (browser only; false elsewhere). */
export function isHttpsPage(): boolean {
  return typeof window !== "undefined" && window.location.protocol === "https:";
}
