import { createBrowserClient } from "@supabase/ssr";
import { authCookieOptions, isHttpsPage } from "./cookies";
import { requireSupabaseEnv } from "./env";

/**
 * Supabase client for Client Components, with the publishable key only
 * (CLAUDE.md G-05). The session lives in cookies shared with the server,
 * written with the same options (Secure on an https page).
 */
export function createClient() {
  const { url, publishableKey } = requireSupabaseEnv();
  return createBrowserClient(url, publishableKey, {
    cookieOptions: authCookieOptions({ https: isHttpsPage() }),
  });
}

export type GoogleSignInAvailability = "on" | "off" | "unknown" | "unreachable";

/**
 * Asks Supabase Auth whether Google sign-in is switched on, so a switched-off
 * provider gets a plain message on /login instead of a raw error page from
 * the auth server. Supabase Auth still decides: "unknown" lets sign-in go on.
 */
export async function googleSignInAvailability(): Promise<GoogleSignInAvailability> {
  const { url, publishableKey } = requireSupabaseEnv();
  let response: Response;
  try {
    response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: { apikey: publishableKey },
      cache: "no-store",
    });
  } catch {
    return "unreachable";
  }
  if (!response.ok) return "unknown";
  try {
    const body = (await response.json()) as {
      external?: { google?: unknown };
    } | null;
    const google = body?.external?.google;
    if (google === true) return "on";
    if (google === false) return "off";
    return "unknown";
  } catch {
    return "unknown";
  }
}
