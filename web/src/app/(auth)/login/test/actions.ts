"use server";

import { redirect } from "next/navigation";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { safeNextPath } from "@/lib/supabase/routes";
import { createClient } from "@/lib/supabase/server";
import {
  parseTestEmail,
  parseTestPassword,
  TEST_EMAIL_DOMAIN,
  TEST_EMAIL_MESSAGE,
  TEST_PASSWORD_MESSAGE,
  TEST_SIGN_IN_FAILED_MESSAGE,
  TEST_SIGN_IN_OFF_MESSAGE,
  testSignInEnabled,
} from "./gate";

export type TestSignInState = { error: string | null };

/**
 * Signs in an existing test account with its password (see gate.ts for where
 * this may run). It only signs in: it never creates an account and never
 * links people.auth_user_id. The password goes to Supabase Auth and nowhere
 * else (CLAUDE.md G-07).
 */
export async function testSignIn(
  _previous: TestSignInState,
  form: FormData,
): Promise<TestSignInState> {
  // Checked on every call: a Server Action can be posted to directly.
  if (!testSignInEnabled() || !getSupabaseEnv().configured) {
    return { error: TEST_SIGN_IN_OFF_MESSAGE };
  }

  const email = parseTestEmail(form.get("email"));
  if (email === null) return { error: TEST_EMAIL_MESSAGE };
  const password = parseTestPassword(form.get("password"));
  if (password === null) return { error: TEST_PASSWORD_MESSAGE };

  let signedIn = false;
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (!error) {
      // Belt and braces: the account must really be a test account.
      const user = data.user;
      const onTestDomain =
        user?.email?.toLowerCase().endsWith(`@${TEST_EMAIL_DOMAIN}`) ?? false;
      if (onTestDomain && user?.app_metadata?.provider === "email") {
        signedIn = true;
      } else {
        await supabase.auth.signOut({ scope: "local" });
      }
    }
  } catch {
    // Network or configuration failure: same answer, nothing echoed.
  }
  if (!signedIn) return { error: TEST_SIGN_IN_FAILED_MESSAGE };

  // Outside the try: redirect() works by throwing.
  redirect(safeNextPath(String(form.get("next") ?? "")));
}
