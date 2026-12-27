import { describeMissingEnv } from "@/lib/supabase/env";
import type { LoginErrorCode } from "@/lib/supabase/routes";

/** Fixed text for each ?error= code on /login (docs/09: plain words, sentence case). */
export function loginErrorMessage(
  code: Exclude<LoginErrorCode, "not_configured"> | "unknown",
): string {
  switch (code) {
    case "missing_code":
      return "Sign-in did not finish because the link back from Google was incomplete. Try again.";
    case "exchange_failed":
      return "Sign-in did not finish. The sign-in link may have expired. Try again.";
    case "provider":
      return "Google did not complete the sign-in. Use your company Google account, then try again.";
    case "not_allowed":
      // One text for every refusal (wrong domain, not set up, left the
      // company), so the page does not reveal which it was.
      return "This account cannot sign in to Kiganto OS. Use your company Google account. If you have just joined, or think this is a mistake, ask HR to check your access.";
    case "unknown":
      return "Sign-in did not work. Try again.";
  }
}

/** Shown when the Supabase settings are missing: details for developers, a short note in production. */
export function notConfiguredMessage(missing: readonly string[]): string {
  if (process.env.NODE_ENV === "production") {
    return "Sign-in is not set up on this server yet. Contact IT.";
  }
  return describeMissingEnv(missing);
}

export const GOOGLE_OFF_MESSAGE =
  "Google sign-in is not switched on here yet. Ask IT to finish the Google sign-in setup.";

export const AUTH_UNREACHABLE_MESSAGE =
  "Could not reach the sign-in service. Check your connection and try again.";

/** Never the provider's own words: they are for developers, and could name what is set up here. */
export const SIGN_IN_START_FAILED_MESSAGE =
  "Google sign-in could not start. Try again. If it keeps failing, contact IT.";
