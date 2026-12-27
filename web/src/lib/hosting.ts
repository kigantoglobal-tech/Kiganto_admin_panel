/**
 * Which host serves this code (P1-T27). One place for the host checks that
 * the test sign-in gate, the import function override, the client IP and the
 * Secure cookie flag rely on, so none of them keys off one host's variables
 * alone.
 *
 * Each host is recognised by the variables it sets itself:
 * - Vercel sets VERCEL ("1") and VERCEL_ENV (production, preview or
 *   development) in every build and function.
 * - Netlify sets NETLIFY ("true") and CONTEXT (production, deploy-preview,
 *   branch-deploy or dev) during the build only. At run time a serverless
 *   function gets only URL, SITE_NAME and SITE_ID
 *   (docs.netlify.com/build/functions/environment-variables, "only the
 *   following variables are available to serverless functions during
 *   runtime"), and an edge function gets none of them but has the `Netlify`
 *   global (docs.netlify.com/build/edge-functions/api, "Netlify global
 *   object"). So the deploy context cannot be read at run time on Netlify.
 *
 * hostOf only names the hosts it knows, so "none" does NOT mean local: any
 * other host also answers "none". Ask runsLocally for that; it needs proof and
 * says no when unsure. When the signals contradict each other the host is
 * "unclear".
 */

type Env = Readonly<Record<string, string | undefined>>;

export type Host = "vercel" | "netlify" | "unclear" | "none";

const isSet = (value: string | undefined) => (value?.trim() ?? "") !== "";

function hasNetlifyGlobal(runtime: unknown): boolean {
  if (typeof runtime !== "object" || runtime === null) return false;
  const netlify = (runtime as { Netlify?: unknown }).Netlify;
  return typeof netlify === "object" && netlify !== null;
}

/** The host, from the variables (and, on Netlify's edge, the global) it sets. */
export function hostOf(
  env: Env = process.env,
  runtime: unknown = globalThis,
): Host {
  const vercel = isSet(env.VERCEL) || isSet(env.VERCEL_ENV);
  const netlify =
    isSet(env.NETLIFY) ||
    isSet(env.CONTEXT) ||
    isSet(env.SITE_ID) ||
    hasNetlifyGlobal(runtime);
  if (vercel && netlify) return "unclear";
  if (vercel) return "vercel";
  if (netlify) return "netlify";
  return "none";
}

/**
 * True only where this app surely runs on a developer's machine or in CI.
 * The test sign-in, the import function override and session cookies without
 * Secure are for there alone. Both must hold; anything else is not local:
 *
 * 1. The app is built for a Supabase on this machine: NEXT_PUBLIC_SUPABASE_URL
 *    is on 127.0.0.1 or localhost. This is proof of "local", so a host this
 *    file does not know (a container, a VPS, any other platform) needs no
 *    entry here: a deploy people can use has a Supabase they can reach.
 *    Unset or malformed is not local.
 * 2. No signal of a host we do know (hostOf), whatever the URL says.
 */
export function runsLocally(
  env: Env = process.env,
  runtime: unknown = globalThis,
): boolean {
  // The literal read is the value fixed by `next build`; a value set later on
  // the server does not change it (see lib/supabase/env.ts).
  const supabaseUrl =
    env === process.env
      ? process.env.NEXT_PUBLIC_SUPABASE_URL
      : env.NEXT_PUBLIC_SUPABASE_URL;
  return isLoopbackUrl(supabaseUrl) && hostOf(env, runtime) === "none";
}

function isLoopbackUrl(value: string | undefined): boolean {
  try {
    const { protocol, hostname } = new URL(value?.trim() ?? "");
    return (
      (protocol === "http:" || protocol === "https:") &&
      (hostname === "127.0.0.1" || hostname === "localhost")
    );
  } catch {
    return false;
  }
}
