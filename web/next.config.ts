import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

/**
 * Security headers (P1-T27, P5-T01): what they are and why is in
 * src/lib/security-headers.ts. `next start` sends them on every response.
 * Netlify applies them after the proxy, which is an edge function there, so
 * the proxy's own answers (redirects, the /login/test 404) and files from its
 * CDN (/sw.js, /_next/static) may lack them. The smoke check fails without
 * them on /login and warns about the others.
 *
 * They live here, not in a host's config, so they hold on any host: Netlify
 * applies its own netlify.toml headers only to files it serves itself, never
 * to a server-rendered page or a function ("custom headers won't be applied to
 * that content", docs.netlify.com/manage/routing/headers). Staging is public
 * on Netlify's free plan, so the sign-in page must not be framable.
 */
const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({
          supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
          development: process.env.NODE_ENV === "development",
        }),
      },
    ];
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
