/**
 * The staging-only test sign-in (P1-T06, for e2e). Email and password, for
 * fictional people on kigantoglobal.test only. It never links
 * people.auth_user_id (only a verified Google identity does), so a test
 * account reaches nothing that needs a person until a later task decides how
 * test people are provisioned.
 *
 * It is switched on only where all of these hold. Each layer refuses alone:
 *  1. Web (this file): the server-only setting KIGANTO_TEST_SIGN_IN is "on",
 *     and this cannot be a hosted production deploy on any host
 *     (mayBeHostedProduction in lib/hosting.ts, P1-T27): local and CI, or a
 *     Vercel preview or development deploy. Every Netlify deploy is refused,
 *     because Netlify's deploy context cannot be read at run time, and the
 *     staging site (public, docs/11) is itself a Netlify production deploy.
 *     Checked when the page is built, again per request on the page, in the
 *     proxy, and again in the Server Action. NOT NEXT_PUBLIC_, so it never
 *     reaches the browser.
 *  2. Database (auth_hooks.before_user_created): the email provider may create
 *     an account only on kigantoglobal.test, only for a person in people, and
 *     only when app.environment is local or staging (or not set yet), and the
 *     fictional domain is in allowed_email_domains, which production never
 *     seeds (supabase/reference.sql has kigantoglobal.com only).
 *  3. Supabase Auth settings: the email provider is off in production
 *     (P1-T23 sets the hosted projects).
 */

import { mayBeHostedProduction } from "@/lib/hosting";

export const TEST_EMAIL_DOMAIN = "kigantoglobal.test";

export const TEST_PASSWORD_MIN = 12;
export const TEST_PASSWORD_MAX = 128;

export const TEST_SIGN_IN_OFF_MESSAGE = "Test sign-in is not available here.";
export const TEST_EMAIL_MESSAGE = `Use a test account address ending in @${TEST_EMAIL_DOMAIN}.`;
export const TEST_PASSWORD_MESSAGE = `The password must be ${TEST_PASSWORD_MIN} to ${TEST_PASSWORD_MAX} characters.`;
export const TEST_SIGN_IN_FAILED_MESSAGE =
  "That test account and password did not work.";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * True only where the test sign-in may run. Unset or anything but "on" is
 * off, and so is any deploy that may be hosted production (fail closed).
 */
export function testSignInEnabled(
  env: Env = process.env,
  runtime: unknown = globalThis,
): boolean {
  return (
    env.KIGANTO_TEST_SIGN_IN === "on" && !mayBeHostedProduction(env, runtime)
  );
}

// A plain local part (letters, digits, single dots, hyphens or underscores
// between them; no "+", no quotes) on exactly the fictional domain.
const TEST_EMAIL = /^[a-z0-9]+(?:[._-][a-z0-9]+)*@kigantoglobal\.test$/;

/** The address in lower case if it is a test address, else null. */
export function parseTestEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && TEST_EMAIL.test(email) ? email : null;
}

/** The password if its length is allowed, else null. Never trimmed or logged. */
export function parseTestPassword(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return value.length >= TEST_PASSWORD_MIN && value.length <= TEST_PASSWORD_MAX
    ? value
    : null;
}
