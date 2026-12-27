import {
  type CalendarStatus,
  loadCalendarStatus,
} from "@/app/(app)/calendar/_lib/data";
import type { CallMeeting } from "@/app/(app)/sales/_lib/data";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";

/** An account review (docs/02 F7): a call of the kind account_review on the brand. RLS decides who reads it. */
export interface AccountReview {
  id: string;
  status: EnumValue<"call_status">;
  scheduled_at: string;
  held_at: string | null;
  summary: string | null;
  next_action: string | null;
  owner: string | null;
  meeting_id: string | null;
  meeting: CallMeeting | null;
  updated_at: string;
}

export const REVIEWS_SHOWN = 6;

/** The planned reviews and the last ones, newest first. Null when they could not be read. */
export async function loadReviews(brandId: string): Promise<{
  rows: AccountReview[];
  cut: boolean;
  calendar: CalendarStatus | null;
} | null> {
  await requireMe();
  const db = await createClient();
  const { data, error } = await db
    .from("calls")
    .select(
      "id, status, scheduled_at, held_at, notes, next_action, updated_at, meeting_id, " +
        "owner:people!calls_owner_id_fkey(full_name, display_name), " +
        "meeting:meetings!calls_meeting_id_fkey(id, title, status, meet_url, gcal_synced_at, gcal_error)",
    )
    .eq("brand_id", brandId)
    .eq("kind", "account_review")
    .neq("status", "cancelled")
    .order("scheduled_at", { ascending: false })
    .limit(REVIEWS_SHOWN + 1);
  if (error || !data) return null;
  const rows = (
    data as unknown as (Omit<AccountReview, "summary" | "owner"> & {
      notes: { summary?: unknown } | null;
      owner: { full_name: string; display_name: string | null } | null;
    })[]
  ).map(({ notes, owner, ...row }) => ({
    ...row,
    summary: typeof notes?.summary === "string" ? notes.summary : null,
    owner: owner ? owner.display_name || owner.full_name : null,
  }));
  return {
    rows: rows.slice(0, REVIEWS_SHOWN),
    cut: rows.length > REVIEWS_SHOWN,
    calendar: rows.some((row) => row.meeting)
      ? await loadCalendarStatus()
      : null,
  };
}
