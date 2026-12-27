/**
 * The security headers of every answer (P5-T01, docs/07 §7). next.config.ts
 * sends them; scripts/smoke-app.mjs checks them after every staging deploy.
 *
 * Next.js reads next.config.ts at build time, so the Supabase address in the
 * policy is the one the build got, the same one it puts into the browser code
 * (lib/supabase/env.ts).
 *
 * script-src has 'unsafe-inline', and nothing else loose. Why it must
 * (docs/07 §7, "Inline scripts"):
 * - Next.js writes each page's data as inline scripts. Their text is different
 *   for every person, so no hash can allow them.
 * - A nonce differs on every answer, and the shells that cacheComponents
 *   prerenders are the same for everyone, so nonces do not work here
 *   (node_modules/next/dist/docs/app/guides/content-security-policy.md).
 * - Never add a hash or a nonce beside 'unsafe-inline': browsers then ignore
 *   'unsafe-inline' and every page breaks. That is why the hash of
 *   THEME_SCRIPT is not here; theme.test.ts keeps it for later.
 */

export type Header = { key: string; value: string };

/**
 * The two <style> elements of Next.js' own pages: something went wrong, and
 * not found. A test reads them from the installed version and compares.
 */
export const NEXT_STYLE_HASHES = [
  "sha256-Wwucq8eX2r0YFymkQhDXm5hN0+FfSvI3s4JSSaqa4iw=",
  "sha256-Z5XTK23DFuEMs0PwnyZDO9SWxemQ5HxcpVaBNuUJyWY=",
] as const;

type Options = {
  /** NEXT_PUBLIC_SUPABASE_URL. */
  supabaseUrl: string | undefined;
  /** `next dev`: React and the dev server need eval, inline scripts and a socket. */
  development?: boolean;
};

/**
 * Where the browser talks to Supabase: REST, Auth and Storage over https and
 * Realtime over wss, all on the project's one host. Empty when the address is
 * not set or is not http(s): nobody can sign in then either.
 */
export function supabaseSources(url: string | undefined): string[] {
  let parsed: URL;
  try {
    parsed = new URL(url?.trim() ?? "");
  } catch {
    return [];
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return [];
  const socket = parsed.protocol === "https:" ? "wss:" : "ws:";
  return [parsed.origin, `${socket}//${parsed.host}`];
}

export function contentSecurityPolicy({
  supabaseUrl,
  development = false,
}: Options): string {
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": [
      "'self'",
      "'unsafe-inline'",
      ...(development ? ["'unsafe-eval'"] : []),
    ],
    // No onclick="" and the like: only <script> elements may be inline.
    "script-src-attr": ["'none'"],
    // Files only, but for the style="" of a progress bar and of Next.js' own
    // error pages. Browsers without -elem and -attr use style-src.
    "style-src": ["'self'", "'unsafe-inline'"],
    "style-src-elem": [
      "'self'",
      ...(development
        ? ["'unsafe-inline'"]
        : NEXT_STYLE_HASHES.map((hash) => `'${hash}'`)),
    ],
    "style-src-attr": ["'unsafe-inline'"],
    "img-src": ["'self'"],
    "font-src": ["'self'"],
    "connect-src": [
      "'self'",
      ...supabaseSources(supabaseUrl),
      ...(development ? ["ws://127.0.0.1:*", "ws://localhost:*"] : []),
    ],
    // The push service worker (/sw.js) and the app manifest.
    "worker-src": ["'self'"],
    "manifest-src": ["'self'"],
    "object-src": ["'none'"],
    "frame-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(" ")}`)
    .join("; ");
}

/** What the panel never uses, off for itself and for anything inside it. */
const PERMISSIONS_POLICY = [
  "accelerometer",
  "bluetooth",
  "browsing-topics",
  "camera",
  "display-capture",
  "geolocation",
  "gyroscope",
  "hid",
  "magnetometer",
  "microphone",
  "midi",
  "payment",
  "serial",
  "usb",
]
  .map((feature) => `${feature}=()`)
  .join(", ");

export function securityHeaders(options: Options): Header[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    // For browsers that do not know frame-ancestors.
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: PERMISSIONS_POLICY },
    // No page of another site keeps a hold on this window, or this one on
    // theirs. Google sign-in goes there and back in the same window, and a push
    // message opens the panel by its own address, so nothing needs that hold.
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
    // Ignored by browsers on plain http (local), so it only ever applies to
    // https. Two years, and every address below this one.
    {
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains",
    },
  ];
}
