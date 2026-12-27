import type { NextRequest } from "next/server";
import { handleSignOut } from "@/lib/supabase/signout";

// POST only: a GET (a link or a prefetch) must never sign anyone out.
// handleSignOut refuses a POST that does not come from a page of this app.
export async function POST(request: NextRequest) {
  return handleSignOut(request);
}
