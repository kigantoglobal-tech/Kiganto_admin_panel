import type { NextResponse } from "next/server";
import { getSupabaseEnv } from "./env";
import { redirectToPath } from "./redirect";
import { LOGIN_PATH } from "./routes";
import { createClient } from "./server";

/**
 * POST /auth/signout. Ends this browser's session and sends the person to
 * /login. Scope "local" signs out this device only; ending every session of
 * someone who leaves is the revoke-sessions function (P1-T06).
 *
 * The auth cookies are SameSite=Lax, so a cross-site POST arrives without
 * them and signs nobody out.
 */
export async function handleSignOut(): Promise<NextResponse> {
  if (getSupabaseEnv().configured) {
    try {
      const supabase = await createClient();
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
  return redirectToPath(LOGIN_PATH, 303);
}
