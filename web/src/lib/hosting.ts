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
 * Fail closed: anything that looks like a host counts as hosted, and when the
 * signals contradict each other the answer is "unclear", treated as hosted
 * production. Local `next dev`, `next start` and CI set none of these.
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

/** True on any hosted deploy (any host, any context), and when unclear. */
export function onHostedDeploy(
  env: Env = process.env,
  runtime: unknown = globalThis,
): boolean {
  return hostOf(env, runtime) !== "none";
}

/**
 * The host-neutral production flag. False only where this is surely not a
 * hosted production deploy:
 * - local and CI (no host): false;
 * - Vercel: false only for VERCEL_ENV preview or development, so production,
 *   and a missing or unknown VERCEL_ENV, count as production;
 * - Netlify: always true. The deploy context is not readable at run time
 *   (see above), so a production deploy cannot be told from a preview, and
 *   the staging site is itself a production deploy (`netlify deploy --prod`);
 * - unclear: true.
 */
export function mayBeHostedProduction(
  env: Env = process.env,
  runtime: unknown = globalThis,
): boolean {
  switch (hostOf(env, runtime)) {
    case "none":
      return false;
    case "vercel":
      return env.VERCEL_ENV !== "preview" && env.VERCEL_ENV !== "development";
    case "netlify":
    case "unclear":
      return true;
  }
}
