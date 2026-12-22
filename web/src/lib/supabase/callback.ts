import type { NextRequest, NextResponse } from "next/server";
import { getSupabaseEnv } from "./env";
import { redirectToPath } from "./redirect";
import {
  AUTH_HOOK_REFUSAL,
  loginPath,
  safeNextPath,
  type LoginErrorCode,
} from "./routes";
import { createClient } from "./server";

/**
 * True when Supabase Auth refused the account itself: the sign-in hook's
 * refusal (wrong domain, not in people, exited), or a banned account (an
 * exited person whose sessions were ended). Anything else is a provider error.
 */
export function isAccountRefusal(params: URLSearchParams): boolean {
  return (
    params.get("error_code") === "user_banned" ||
    params.get("error_description") === AUTH_HOOK_REFUSAL
  );
}

/**
 * GET /auth/callback. Supabase Auth sends the browser here after Google with
 * ?code= (PKCE flow). Exchange the code for a session cookie, then go to the
 * validated ?next= path, or "/".
 *
 * Every answer is a redirect that no cache keeps (redirectToPath).
 *
 * Every failure goes to /login with a fixed error code. Error text from the
 * URL is never passed on, so this route cannot be used to show someone
 * else's message on the sign-in page.
 */
export async function handleAuthCallback(
  request: NextRequest,
): Promise<NextResponse> {
  const params = request.nextUrl.searchParams;
  const next = safeNextPath(params.get("next"));
  // Filled with @supabase/ssr's no-cache headers if it writes cookies.
  const responseHeaders = new Headers();
  const toLogin = (error: LoginErrorCode) =>
    redirectToPath(loginPath({ next, error }), { headers: responseHeaders });

  // Supabase Auth reports a refused or cancelled sign-in with ?error=.
  if (params.has("error") || params.has("error_code")) {
    return toLogin(isAccountRefusal(params) ? "not_allowed" : "provider");
  }
  const code = params.get("code");
  if (!code) return toLogin("missing_code");
  if (!getSupabaseEnv().configured) return toLogin("not_configured");

  try {
    const supabase = await createClient(responseHeaders);
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      console.warn(
        `[auth] callback: code exchange failed (${error.code ?? error.name}).`,
      );
      return toLogin("exchange_failed");
    }
  } catch (thrown) {
    console.error(
      `[auth] callback: code exchange threw (${thrown instanceof Error ? thrown.name : "unknown"}).`,
    );
    return toLogin("exchange_failed");
  }

  return redirectToPath(next, { headers: responseHeaders });
}
