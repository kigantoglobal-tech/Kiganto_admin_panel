import { parseLoginError } from "@/lib/supabase/routes";
import { LoginAlert } from "./login-alert";
import { loginErrorMessage } from "./messages";

/**
 * Shows the ?error= code from /auth/callback as fixed text. Reads
 * searchParams, so the page renders it inside a Suspense boundary.
 */
export async function LoginError({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const code = parseLoginError((await searchParams).error);
  // "not_configured" is already explained by the notice on the page.
  if (code === null || code === "not_configured") return null;
  return <LoginAlert>{loginErrorMessage(code)}</LoginAlert>;
}
