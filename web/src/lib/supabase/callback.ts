import type { NextRequest, NextResponse } from "next/server";
import { getSupabaseEnv } from "./env";
import { redirectToPath } from "./redirect";
import { loginPath, safeNextPath, type LoginErrorCode } from "./routes";
import { createClient } from "./server";

/**
 * GET /auth/callback. Supabase Auth sends the browser here after Google with
 * ?code= (PKCE flow). Exchange the code for a session cookie, then go to the
 * validated ?next= path, or "/".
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
  const toLogin = (error: LoginErrorCode) =>
    redirectToPath(loginPath({ next, error }));

  // Supabase Auth reports a refused or cancelled sign-in with ?error=.
  if (params.has("error") || params.has("error_code")) {
    return toLogin("provider");
  }
  const code = params.get("code");
  if (!code) return toLogin("missing_code");
  if (!getSupabaseEnv().configured) return toLogin("not_configured");

  try {
    const supabase = await createClient();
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

  return redirectToPath(next);
}
