import { connection } from "next/server";

/**
 * Says that the caller is signed in, and nothing else: the proxy sends a
 * signed-out request to /login before it gets here (lib/connection.ts).
 */
export async function GET() {
  // Per request: a stored answer would say so to everybody.
  await connection();
  return new Response(null, {
    status: 204,
    headers: { "Cache-Control": "no-store" },
  });
}
