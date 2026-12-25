import type { NextConfig } from "next";

/**
 * Baseline security headers (P1-T27). `next start` sends them on every
 * response. Netlify applies them after the proxy, which is an edge function
 * there, so the proxy's own answers (redirects, the /login/test 404) and files
 * from its CDN (/sw.js, /_next/static) may lack them. The smoke check fails
 * without them on /login and warns about the others.
 *
 * They live here, not in a host's config, so they hold on any host: Netlify
 * applies its own netlify.toml headers only to files it serves itself, never
 * to a server-rendered page or a function ("custom headers won't be applied to
 * that content", docs.netlify.com/manage/routing/headers). Staging is public
 * on Netlify's free plan, so the sign-in page must not be framable.
 *
 * The full CSP (script and connect sources, the THEME_SCRIPT hash) is
 * P5-T01's; it must keep `frame-ancestors 'none'`. scripts/smoke-app.mjs
 * checks these after every staging deploy.
 */
export const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Ignored by browsers on plain http (local), so it only ever applies to https.
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
] as const;

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: [...SECURITY_HEADERS] }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
