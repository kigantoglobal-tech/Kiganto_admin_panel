/**
 * Supabase settings for the web app (CLAUDE.md G-05): only the project URL and
 * the publishable (anon) key ever belong in web/.
 *
 * Both are NEXT_PUBLIC_, so Next.js inlines them at build time: they must be
 * set when `next build` runs. Keep the `process.env.NEXT_PUBLIC_...` reads
 * below literal (no destructuring), or Next.js cannot inline them.
 */

export type SupabaseEnv =
  | { configured: true; url: string; publishableKey: string }
  | { configured: false; missing: string[] };

/** Thrown when the Supabase settings are missing or are not safe to use. */
export class SupabaseConfigError extends Error {
  override name = "SupabaseConfigError";
}

const PUBLISHABLE_PREFIX = "sb_publishable_";

/**
 * Reads the Supabase settings. Returns `configured: false` with the missing
 * names when either is unset (the app then treats everyone as signed out).
 * Throws when a value is set but wrong, so a bad key never reaches a browser
 * silently: the sign-in page is prerendered, so this also fails the build.
 */
export function getSupabaseEnv(): SupabaseEnv {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

  const missing: string[] = [];
  if (!url) missing.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!publishableKey) missing.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  if (missing.length > 0) return { configured: false, missing };

  if (!isHttpUrl(url)) {
    throw new SupabaseConfigError(
      "NEXT_PUBLIC_SUPABASE_URL must be an http or https URL, for example the API URL from `supabase status`.",
    );
  }
  if (!isPublishableKey(publishableKey)) {
    // Never echo the value: it may be a secret (G-06).
    throw new SupabaseConfigError(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not a publishable key. Use the publishable key (it starts with sb_publishable_) or the legacy anon key. The secret key must never be in web/ (CLAUDE.md G-05).",
    );
  }
  return { configured: true, url, publishableKey };
}

/** Like getSupabaseEnv, but throws a clear error when the settings are missing. */
export function requireSupabaseEnv(): { url: string; publishableKey: string } {
  const env = getSupabaseEnv();
  if (!env.configured) {
    throw new SupabaseConfigError(describeMissingEnv(env.missing));
  }
  return { url: env.url, publishableKey: env.publishableKey };
}

/** A plain explanation of missing settings, for developers and server logs. */
export function describeMissingEnv(missing: readonly string[]): string {
  const names = missing.join(" and ");
  const verb = missing.length === 1 ? "is" : "are";
  return `Sign-in is not set up: ${names} ${verb} not set. Copy web/.env.example to web/.env.local, fill in the values from \`supabase status\`, and restart the dev server.`;
}

function isHttpUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

/** Allow-list: the new publishable key, or a legacy JWT whose role is anon. */
function isPublishableKey(key: string): boolean {
  if (key.startsWith(PUBLISHABLE_PREFIX)) {
    return key.length > PUBLISHABLE_PREFIX.length;
  }
  return jwtRole(key) === "anon";
}

function jwtRole(token: string): string | null {
  const parts = token.split(".");
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload: unknown = JSON.parse(atob(padded));
    if (typeof payload !== "object" || payload === null) return null;
    const role = (payload as { role?: unknown }).role;
    return typeof role === "string" ? role : null;
  } catch {
    return null;
  }
}
