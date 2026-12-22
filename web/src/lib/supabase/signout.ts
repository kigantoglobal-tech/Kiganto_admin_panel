import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "./env";
import { NO_STORE, redirectToPath } from "./redirect";
import { LOGIN_PATH } from "./routes";
import { checkSameOrigin } from "./same-origin";
import { createClient } from "./server";

export const SIGN_OUT_REFUSED_MESSAGE =
  "Sign-out was refused because the request did not come from a Kiganto OS page.";

/**
 * POST /auth/signout. Ends this browser's session and sends the person to
 * /login. Scope "local" signs out this device only; ending every session of
 * someone who leaves is the revoke-sessions function (P1-T06).
 *
 * Only a POST from a page of this app is accepted (checkSameOrigin). Any
 * other POST gets 403 and leaves every cookie as it was, so a page on
 * another site, or on another subdomain of the company domain, cannot sign
 * anyone out. A cross-site POST also arrives without the SameSite=Lax auth
 * cookies.
 */
export async function handleSignOut(
  request: NextRequest,
): Promise<NextResponse> {
  const check = checkSameOrigin(request);
  if (!check.allowed) {
    console.warn(`[auth] sign-out refused (${check.reason}).`);
    return new NextResponse(SIGN_OUT_REFUSED_MESSAGE, {
      status: 403,
      headers: {
        "Cache-Control": NO_STORE,
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }

  // Filled with @supabase/ssr's no-cache headers when it clears the cookies.
  const responseHeaders = new Headers();
  if (getSupabaseEnv().configured) {
    try {
      const supabase = await createClient(responseHeaders);
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) {
        console.warn(`[auth] sign-out reported ${error.code ?? error.name}.`);
      }
    } catch (thrown) {
      console.error(
        `[auth] sign-out threw (${thrown instanceof Error ? thrown.name : "unknown"}).`,
      );
    }
  }
  // 303 so the browser follows with a GET.
  return redirectToPath(LOGIN_PATH, { status: 303, headers: responseHeaders });
}
