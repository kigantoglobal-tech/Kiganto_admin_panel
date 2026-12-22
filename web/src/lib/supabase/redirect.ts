import { NextResponse } from "next/server";

/**
 * A redirect with a relative Location header, for route handlers.
 *
 * NextRequest reports 127.0.0.1 as "localhost", so `new URL(path,
 * request.url)` would send a local browser to another host and leave the
 * session cookie it just received behind. A relative Location keeps the
 * browser on the host it used. Only same-origin paths are allowed: anything
 * else becomes "/".
 */
export function redirectToPath(
  path: string,
  status: 303 | 307 = 307,
): NextResponse {
  const sameOrigin =
    path.startsWith("/") && !path.startsWith("//") && !path.includes("\\");
  return new NextResponse(null, {
    status,
    headers: { Location: sameOrigin ? path : "/" },
  });
}
