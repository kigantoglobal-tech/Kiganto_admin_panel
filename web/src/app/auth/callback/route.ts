import type { NextRequest } from "next/server";
import { handleAuthCallback } from "@/lib/supabase/callback";

// Supabase Auth returns here after Google sign-in (see lib/supabase/callback.ts).
export async function GET(request: NextRequest) {
  return handleAuthCallback(request);
}
