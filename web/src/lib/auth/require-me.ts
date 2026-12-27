import { io } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabaseEnv } from "@/lib/supabase/env";
import { loginPath } from "@/lib/supabase/routes";
import { createClient } from "@/lib/supabase/server";
import { getMe, type Me } from "./me";

/** The page for a session with no person behind it (app/no-access). */
export const NO_ACCESS_PATH = "/no-access";

/**
 * The signed-in person, or a redirect: to /login when the request has no
 * session, and to /no-access when the session has no person (not linked, or
 * exited). MeUnavailableError (the database could not answer) goes on to the
 * caller, so the error boundary shows it.
 *
 * Call it first in every page, Server Function and data loader under (app),
 * before anything is rendered or read. The (app) layout checks too, but a
 * layout does not stop the page below it from rendering or from reaching the
 * RSC payload (P1-T08 security L-1); require-me.test.ts fails for a page that
 * does not call it.
 *
 * Request time only: `io()` keeps it out of prerenders (the session check
 * reads the clock), and it must never run inside "use cache", where cookies
 * cannot be read.
 */
export async function requireMe(options: { next?: string } = {}): Promise<Me> {
  await io();
  const me = await getMe();
  if (me !== null) return me;
  redirect(
    (await hasSession()) ? NO_ACCESS_PATH : loginPath({ next: options.next }),
  );
}

/** Whether the request carries a valid session at all (signed in), person or not. */
async function hasSession(): Promise<boolean> {
  if (!getSupabaseEnv().configured) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  return !error && typeof data?.claims?.sub === "string";
}
