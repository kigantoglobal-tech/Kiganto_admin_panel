import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// Next.js 16 proxy (formerly middleware): refresh the Supabase session and
// send signed-out visitors to /login. The rules are in lib/supabase/routes.ts.
export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    // Every page and route handler, except:
    // - build output (/_next/static/...) and image optimisation (/_next/image);
    // - the named public files, matched exactly;
    // - image files at the top level of public/ and of public/icons/.
    // An image name deeper down (/brands/acme.png) still goes through the
    // proxy, so a future page with a dotted slug cannot skip it.
    // Keep in step with isPublicPath in lib/supabase/routes.ts.
    "/((?!_next/static/|_next/image$|favicon\\.ico$|robots\\.txt$|sitemap\\.xml$|manifest\\.webmanifest$|sw\\.js$|(?:icons/)?[^/]+\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
