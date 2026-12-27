"use server";

import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { pathSchema, type SignResult, SIGNED_URL_SECONDS } from "./signing";

/**
 * A short-lived download link for one attached file (P1-T09 report 0.2 item
 * 3, security I-5). Signed on the server, as the signed-in person: Storage
 * signs only what its select policy lets that person read, so someone who
 * cannot read the remark gets "denied". The link is made when the person
 * clicks the file, expires after 60 seconds, forces a download
 * (Content-Disposition: attachment) and is never stored, cached or logged:
 * it goes back to the browser once, which opens it at once.
 */
export async function signAttachment(path: unknown): Promise<SignResult> {
  try {
    await requireMe();
  } catch (error) {
    if (error instanceof MeUnavailableError) return { status: "error" };
    throw error;
  }
  const parsed = pathSchema.safeParse(path);
  if (!parsed.success) return { status: "denied" };

  const supabase = await createClient();
  const { data, error } = await supabase.storage
    .from("attachments")
    .createSignedUrl(parsed.data, SIGNED_URL_SECONDS, { download: true });
  // Storage answers "not found" for a file the person may not read: the same
  // answer either way, and no message from it is shown or logged (G-06).
  if (error || !data?.signedUrl) return { status: "denied" };
  return { status: "ok", url: data.signedUrl };
}
