import { handleSignOut } from "@/lib/supabase/signout";

// POST only: a GET (a link or a prefetch) must never sign anyone out.
export async function POST() {
  return handleSignOut();
}
