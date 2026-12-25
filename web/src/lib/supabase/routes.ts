/**
 * Routing rules for signed-out visitors. Pure functions with no Next.js or
 * Supabase imports, so Vitest covers them directly.
 *
 * These redirects are a convenience only: access is enforced by RLS in
 * Postgres (CLAUDE.md G-04).
 */

export const HOME_PATH = "/";
export const LOGIN_PATH = "/login";
export const CALLBACK_PATH = "/auth/callback";
export const SIGNOUT_PATH = "/auth/signout";
/** The test sign-in page (local and CI only), app/(auth)/login/test. */
export const TEST_SIGN_IN_PATH = "/login/test";

/**
 * Error codes /login understands. Text from the URL is never shown as is.
 * "not_allowed": the sign-in hook refused the account (wrong domain, not in
 * people, exited), or Supabase Auth refused a banned (exited) account.
 */
export const LOGIN_ERROR_CODES = [
  "missing_code",
  "exchange_failed",
  "provider",
  "not_configured",
  "not_allowed",
] as const;
export type LoginErrorCode = (typeof LOGIN_ERROR_CODES)[number];

/**
 * The message of the database sign-in hook's one refusal (auth_hooks.refusal()
 * in supabase/migrations/*_13_auth_hook.sql). Supabase Auth passes it back as
 * ?error_description=. It is only compared, never shown: /login shows its own
 * fixed text for "not_allowed". callback.test.ts checks the migration holds
 * the same text; the F1 e2e uses it too.
 */
export const AUTH_HOOK_REFUSAL =
  "This account is not allowed to sign in to Kiganto OS. Use your company Google account, or ask HR to check your access.";

/**
 * Public static files. The proxy matcher (src/proxy.ts) skips the same
 * files; this is the backstop, so keep the two in step.
 */
const STATIC_FILES = new Set([
  "/favicon.ico",
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/sw.js",
]);
/** Image files at the top level of public/ and of public/icons/ only. */
const STATIC_IMAGE = /^\/(?:icons\/)?[^/]+\.(?:svg|png|jpg|jpeg|gif|webp|ico)$/;
/** Next.js internals: build output, image optimisation, dev reloads. */
const NEXT_INTERNALS = "/_next/";

const MAX_NEXT_LENGTH = 2048;
const PLACEHOLDER_ORIGIN = "http://next.invalid";

/** Sign-in pages and auth route handlers: /login, /login/*, /auth/*. */
export function isAuthPath(pathname: string): boolean {
  return (
    pathname === LOGIN_PATH ||
    pathname.startsWith(`${LOGIN_PATH}/`) ||
    pathname === "/auth" ||
    pathname.startsWith("/auth/")
  );
}

/**
 * The test sign-in page and anything below it. Where the test sign-in is off,
 * the proxy answers these with a 404 before the page starts streaming.
 */
export function isTestSignInPath(pathname: string): boolean {
  return (
    pathname === TEST_SIGN_IN_PATH ||
    pathname.startsWith(`${TEST_SIGN_IN_PATH}/`)
  );
}

/** Paths anyone may open without a session. Everything else needs one. */
export function isPublicPath(pathname: string): boolean {
  return (
    isAuthPath(pathname) ||
    STATIC_FILES.has(pathname) ||
    STATIC_IMAGE.test(pathname) ||
    pathname.startsWith(NEXT_INTERNALS)
  );
}

/**
 * Returns `raw` as a same-origin path (path, query and hash) that is safe to
 * redirect to after sign-in, or "/" when it is not. Rejects absolute and
 * protocol-relative URLs, backslashes, control characters, paths that
 * normalise to "//host" (such as "/.//evil.com") and the sign-in pages
 * themselves (no loops).
 */
export function safeNextPath(raw: string | null | undefined): string {
  if (typeof raw !== "string" || raw.length === 0) return HOME_PATH;
  if (raw.length > MAX_NEXT_LENGTH) return HOME_PATH;
  if (!raw.startsWith("/") || raw.startsWith("//")) return HOME_PATH;
  if (hasUnsafeCharacter(raw)) return HOME_PATH;

  let url: URL;
  try {
    url = new URL(raw, PLACEHOLDER_ORIGIN);
  } catch {
    return HOME_PATH;
  }
  if (url.origin !== PLACEHOLDER_ORIGIN) return HOME_PATH;

  const path = `${url.pathname}${url.search}${url.hash}`;
  if (path.startsWith("//")) return HOME_PATH;
  if (isAuthPath(url.pathname)) return HOME_PATH;
  return path;
}

/** "/login", with a safe `next` (omitted when it is "/") and an error code. */
export function loginPath(
  options: { next?: string | null; error?: LoginErrorCode } = {},
): string {
  const params = new URLSearchParams();
  const next = safeNextPath(options.next);
  if (next !== HOME_PATH) params.set("next", next);
  if (options.error) params.set("error", options.error);
  const query = params.toString();
  return query ? `${LOGIN_PATH}?${query}` : LOGIN_PATH;
}

/** The OAuth `redirectTo`: this site's /auth/callback, carrying a safe `next`. */
export function callbackUrl(origin: string, next?: string | null): string {
  const url = new URL(CALLBACK_PATH, origin);
  const safeNext = safeNextPath(next);
  if (safeNext !== HOME_PATH) url.searchParams.set("next", safeNext);
  return url.toString();
}

export type RouteDecision =
  { action: "continue" } | { action: "redirect"; location: string };

/**
 * The proxy's decision for one request: signed-out visitors to a non-public
 * path go to /login, keeping the requested path and query (deep links such
 * as ?thread= and ?alert=) in `next`.
 */
export function decideRoute(request: {
  pathname: string;
  search: string;
  signedIn: boolean;
}): RouteDecision {
  if (request.signedIn || isPublicPath(request.pathname)) {
    return { action: "continue" };
  }
  return {
    action: "redirect",
    location: loginPath({ next: `${request.pathname}${request.search}` }),
  };
}

/** Reads ?error= on /login: a known code, "unknown" for anything else, or null. */
export function parseLoginError(
  raw: string | string[] | null | undefined,
): LoginErrorCode | "unknown" | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  return (LOGIN_ERROR_CODES as readonly string[]).includes(value)
    ? (value as LoginErrorCode)
    : "unknown";
}

function hasUnsafeCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    // Control characters (URL parsers drop tabs and newlines, which can turn
    // "/\t/evil.com" into "//evil.com") and backslashes (read as "/").
    if (code < 0x20 || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}
