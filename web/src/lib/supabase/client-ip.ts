/**
 * The visitor's IP address, forwarded to Supabase from the server and proxy
 * clients (P1-T23, P1-T06 security L-2; host-neutral since P1-T27).
 *
 * Why: the Google code exchange (/auth/callback) and the test sign-in run on
 * the web server, so Supabase Auth would otherwise record the server's address
 * in auth.sessions.ip, which becomes the audit_log `sign_in` IP
 * (auth_hooks.record_sign_in). Supabase Auth takes the first valid
 * X-Forwarded-For entry, and the hosted platform appends its own hops after
 * the value it receives, so the value sent here comes first.
 *
 * Only the host's own header is trusted, and only on that host (lib/hosting.ts):
 * - Vercel (VERCEL is "1"): `x-vercel-forwarded-for`, set by Vercel's edge.
 * - Netlify: `x-nf-client-connection-ip`, in serverless functions only (Server
 *   Components, Server Actions, Route Handlers: server.ts). Sources, checked
 *   2026-12-24: Netlify's docs do not list this header; they document
 *   `context.ip` for functions (docs.netlify.com/build/functions/api, "ip"),
 *   which the Next.js adapter does not pass on. Netlify staff name the header
 *   as the one client-IP header Netlify guarantees
 *   (answers.netlify.com/t/11203, "We make no guarantees on anything except
 *   X-Nf-Client-Connection-Ip"); Netlify's function runtime itself fills
 *   `context.ip` from this header (@netlify/serverless-functions-api,
 *   NFClientConnectionIP); and Netlify's own local emulators replace any
 *   client-sent value with the socket address on every request
 *   (github.com/netlify/primitives packages/functions/dev/src/main.ts,
 *   github.com/netlify/cli src/lib/functions/server.ts). That the live
 *   platform replaces a forged value is not documented; docs/11 step 11.5
 *   confirms the honest case.
 * - Never in the proxy on Netlify. The proxy runs as a Netlify edge function,
 *   and "Netlify doesn't add specific headers to edge function requests"
 *   (docs.netlify.com/build/edge-functions/api), so a value there could only
 *   have come from the browser.
 * A client-supplied X-Forwarded-For or X-Real-IP is never read or passed on.
 * Locally, in CI, or when the host is unclear, nothing is forwarded.
 *
 * The secret-key-only `sb-forwarded-for` header is not used: the secret key
 * never belongs in web/ (CLAUDE.md G-05).
 *
 * Residual (documented in docs/11-staging-setup.md): anyone can still call
 * Supabase Auth directly with their own X-Forwarded-For, so audit_log.ip stays
 * advisory (P5-T01); a staff member could only misstate their own sign-in.
 */

import { hostOf } from "@/lib/hosting";

type Env = Readonly<Record<string, string | undefined>>;

/** Where the Supabase client runs: a serverless function, or the proxy. */
export type IpCaller = "server" | "proxy";

const IPV4 =
  /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
// Hex groups and colons, optionally ending in a dotted IPv4; no zone id, no
// brackets, no port. Loose on group counts, strict on characters, so nothing
// but an address can reach the header.
const IPV6 =
  /^[0-9a-f]{0,4}(?::[0-9a-f]{0,4}){2,7}(?::\d{1,3}(?:\.\d{1,3}){3})?$/i;

/** The value if it is a plain IPv4 or IPv6 address, in lower case; else null. */
export function parseIp(value: string | null | undefined): string | null {
  const ip = value?.trim() ?? "";
  if (ip.length === 0 || ip.length > 45) return null;
  if (IPV4.test(ip)) return ip;
  if (ip.includes(":") && IPV6.test(ip)) return ip.toLowerCase();
  return null;
}

/**
 * The visitor's address as the host saw it, or null when this is not a host
 * whose header can be trusted here, or the value is not a single address.
 */
export function hostClientIp(
  headers: Pick<Headers, "get">,
  env: Env = process.env,
  caller: IpCaller = "server",
  runtime: unknown = globalThis,
): string | null {
  switch (hostOf(env, runtime)) {
    case "vercel":
      if (env.VERCEL !== "1") return null;
      return parseIp(headers.get("x-vercel-forwarded-for")?.split(",")[0]);
    case "netlify":
      if (caller !== "server") return null;
      // One address, never a list: Netlify sets it to the connecting client.
      return parseIp(headers.get("x-nf-client-connection-ip"));
    case "unclear":
    case "none":
      return null;
  }
}

/** Headers for createServerClient's `global.headers`: empty unless the host's header is usable. */
export function clientIpHeaders(
  headers: Pick<Headers, "get">,
  env: Env = process.env,
  caller: IpCaller = "server",
  runtime: unknown = globalThis,
): Record<string, string> {
  const ip = hostClientIp(headers, env, caller, runtime);
  return ip === null ? {} : { "X-Forwarded-For": ip };
}
