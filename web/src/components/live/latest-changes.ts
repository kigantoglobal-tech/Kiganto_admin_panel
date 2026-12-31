import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { humanizeEnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";

/**
 * "Latest changes" (Q-49): the newest changes across the company, from the
 * audit log (public.latest_changes, migration 52_latest_changes). The database
 * answers the Founder and the Business Head only, and leaves out what is not
 * theirs to know.
 */
const changeSchema = z.object({
  id: z.number(),
  at: z.string(),
  /** Null: a job of the panel, with nobody signed in. */
  actor: z.string().nullable(),
  what: z.string(),
  how: z.enum(["added", "sent", "moved", "changed"]),
  now_is: z.string().nullable(),
  records: z.number(),
  label: z.string().nullable(),
  place: z.string().nullable(),
  path: z.string().nullable(),
});
export type Change = z.infer<typeof changeSchema>;

/** The newest changes. null: they could not be read. */
export async function loadLatestChanges(limit = 12): Promise<Change[] | null> {
  await requireMe();
  const supabase = await createClient();
  // The name comes into the generated types with the next run of `supabase gen types`.
  const { data, error } = await supabase.rpc(
    "latest_changes" as never,
    { p_limit: limit } as never,
  );
  const rows = z.array(changeSchema).safeParse(data);
  if (error || !rows.success) {
    console.warn(`[latest changes] ${error?.code || "shape"}`);
    return null;
  }
  return rows.data;
}

/** One and many of each kind of record (private.change_records). */
const RECORDS: Readonly<Record<string, readonly [string, string]>> = {
  client_issues: ["a client issue", "client issues"],
  tasks: ["a task", "tasks"],
  blockers: ["a blocker", "blockers"],
  handoffs: ["a handoff", "handoffs"],
  decisions: ["a decision", "decisions"],
  daily_updates: ["a daily update", "daily updates"],
  department_summaries: ["a weekly summary", "weekly summaries"],
  brands: ["a brand", "brands"],
  opportunities: ["a deal", "deals"],
  calls: ["a call", "calls"],
  proposals: ["a proposal", "proposals"],
  sows: ["a SOW", "SOWs"],
  contracts: ["a contract", "contracts"],
  invoices: ["an invoice", "invoices"],
  projects: ["a project", "projects"],
  milestones: ["a milestone", "milestones"],
  incidents: ["an incident", "incidents"],
  content_items: ["a post", "posts"],
  studio_items: ["a Studio item", "Studio items"],
  ad_accounts: ["an ad account", "ad accounts"],
  client_reports: ["a client report", "client reports"],
};

/** "added a client issue", "moved 3 tasks to In progress". */
export function changeText(change: Change): string {
  const [one, many] = RECORDS[change.what] ?? [
    `a record (${humanizeEnumValue(change.what)})`,
    `records (${humanizeEnumValue(change.what)})`,
  ];
  const what = change.records === 1 ? one : `${change.records} ${many}`;
  if (change.how === "moved" && change.now_is)
    return `moved ${what} to ${humanizeEnumValue(change.now_is)}`;
  return `${change.how === "moved" ? "changed" : change.how} ${what}`;
}
