import { ErrorState } from "@/components/data/ErrorState";
import { alertHref } from "@/components/home/model";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { AlertStrip, type StripAlert } from "./AlertStrip";

/**
 * The alert strip of one record, read as the signed-in person (RLS decides
 * which alerts exist for them). A page asks for it only when its alert badge
 * counted something, so a record without alerts costs no read. Server only:
 * not in this folder's index.
 */
export async function RecordAlerts({
  recordType,
  recordId,
  what,
  path,
  pageKey,
}: {
  recordType: string;
  recordId: string;
  /** "task", "project": the strip is named "Alerts on this task". */
  what: string;
  path: string;
  pageKey: string;
}) {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("alerts")
    .select("id, title, detail, severity, state, first_seen_at")
    .eq("record_type", recordType)
    .eq("record_id", recordId)
    .in("state", ["open", "acknowledged", "snoozed"])
    .order("severity", { ascending: true })
    .order("first_seen_at", { ascending: true })
    .limit(20);
  if (error || !data)
    return (
      <ErrorState
        description={`The alerts on this ${what} could not be loaded. Try again in a moment.`}
      />
    );
  return (
    <AlertStrip
      label={`Alerts on this ${what}`}
      alerts={data as StripAlert[]}
      hrefOf={(id) => alertHref(path, `alert=${id}`)}
      pageKey={pageKey}
    />
  );
}
