/**
 * The visitor's IP address, forwarded to Supabase from the server and proxy
 * clients (P1-T23, P1-T06 security L-2).
 *
 * Why: the Google code exchange (/auth/callback) and the test sign-in run on
 * the web server, so Supabase Auth would otherwise record the server's address
 * in auth.sessions.ip, which becomes the audit_log `sign_in` IP
 * (auth_hooks.record_sign_in). Supabase Auth takes the first valid
 * X-Forwarded-For entry, and the hosted platform appends its own hops after
 * the value it receives, so the value sent here comes first.
 *
 * Only Vercel's own header is trusted: `x-vercel-forwarded-for` is set by
 * Vercel's edge and cannot be chosen by the browser. A client-supplied
 * X-Forwarded-For is never read or passed on. Off Vercel (local `next dev`,
 * CI) nothing is forwarded.
 *
 * The secret-key-only `sb-forwarded-for` header is not used: the secret key
 * never belongs in web/ (CLAUDE.md G-05).
 *
 * Residual (documented in docs/11-staging-setup.md): anyone can still call
 * Supabase Auth directly with their own X-Forwarded-For, so audit_log.ip stays
 * advisory (P5-T01); a staff member could only misstate their own sign-in.
 */

type Env = Readonly<Record<string, string | undefined>>;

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

/** The visitor's address as Vercel saw it, or null off Vercel or when unusable. */
export function vercelClientIp(
  headers: Pick<Headers, "get">,
  env: Env = process.env,
): string | null {
  if (env.VERCEL !== "1") return null;
  const first = headers.get("x-vercel-forwarded-for")?.split(",")[0];
  return parseIp(first);
}

/** Headers for createServerClient's `global.headers`: empty unless on Vercel. */
export function clientIpHeaders(
  headers: Pick<Headers, "get">,
  env: Env = process.env,
): Record<string, string> {
  const ip = vercelClientIp(headers, env);
  return ip === null ? {} : { "X-Forwarded-For": ip };
}
