import { NextResponse } from "next/server";

/** Kept out of every cache: these answers can set or clear the session. */
export const NO_STORE = "private, no-store";

/**
 * A redirect with a relative Location header, for route handlers.
 *
 * NextRequest reports 127.0.0.1 as "localhost", so `new URL(path,
 * request.url)` would send a local browser to another host and leave the
 * session cookie it just received behind. A relative Location keeps the
 * browser on the host it used. Only same-origin paths are allowed: anything
 * else becomes "/".
 *
 * The response is never cached. `headers` adds the cache headers
 * @supabase/ssr asked for when it wrote cookies (see server.ts); its
 * Cache-Control is stricter than the default and replaces it.
 */
export function redirectToPath(
  path: string,
  { status = 307, headers }: { status?: 303 | 307; headers?: Headers } = {},
): NextResponse {
  const sameOrigin =
    path.startsWith("/") && !path.startsWith("//") && !path.includes("\\");
  const response = new NextResponse(null, { status });
  response.headers.set("Cache-Control", NO_STORE);
  headers?.forEach((value, name) => {
    response.headers.set(name, value);
  });
  response.headers.set("Location", sameOrigin ? path : "/");
  return response;
}
