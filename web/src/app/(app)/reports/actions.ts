"use server";

import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import { SUMMARY_MAX } from "./_lib/model";

/**
 * Writes of the client reports (P3-T09, docs/02 F15), as the signed-in person.
 * Each is one function of 20261226201000, which checks the person, the state
 * of the report and what they were shown (G-04). Nothing is sent from here:
 * sending puts the messages in line, and the job of the database sends them.
 */

/** The database's own fixed messages, and what the page says instead (G-06). */
const WORDS: readonly [RegExp, string][] = [
  [
    /changed after this page was opened/,
    "Nothing was approved. The numbers or the text changed after this page was opened. Read the report again, then approve it.",
  ],
  [/Write the summary first/, "Write the summary first."],
  [/numbers are not there yet/, "The numbers are not there yet."],
  [
    /not a draft any more/,
    "This report is not a draft any more. Reload the page.",
  ],
  [/draft already/, "This report is a draft already. Reload the page."],
  [/on its way/, "This report is on its way. Wait until it was sent."],
  [/Approve the report first/, "Approve the report first."],
  [
    /sent only on its own day/,
    "A daily report is sent only on its own day. The next one follows tomorrow.",
  ],
  [/Everyone who gets this report/, "Everyone who gets this report has it."],
  [
    /nobody to send this to/,
    "Nobody can get this report. Add an email address to a contact on the brand page.",
  ],
  [/Keep the summary to/, "Keep the summary to 10,000 characters."],
];

function words(
  error: { code?: string | null; message?: string | null } | null,
): string {
  const text = error?.message ?? "";
  for (const [pattern, said] of WORDS) if (pattern.test(text)) return said;
  if (error?.code === "42501") return "You cannot change this report.";
  return "This could not be saved. Try again in a moment.";
}

export type SummarySave =
  | { saved: true }
  /** Someone else changed the text since `was`: nothing was saved, and this is what is there now. */
  | { saved: false; newer: string }
  /** `final`: trying again will not help. */
  | { saved: false; error: string; final: boolean };

/** Saves the summary of a draft over the text the page last had (`was`). */
export async function saveSummary(input: {
  id: string;
  summary: string;
  was: string;
}): Promise<SummarySave> {
  await requireMe();
  const { id, summary, was } = input;
  if (!isUuid(id) || typeof summary !== "string" || typeof was !== "string")
    return { saved: false, error: words({ code: "42501" }), final: true };
  if (summary.length > SUMMARY_MAX)
    return {
      saved: false,
      error: "Keep the summary to 10,000 characters.",
      final: false,
    };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_client_report_summary", {
    p_report_id: id,
    p_summary: summary,
    p_was: was,
  });
  if (error)
    return {
      saved: false,
      error: words(error),
      final: ["42501", "22023"].includes(error.code ?? ""),
    };
  const answer = data as { saved?: boolean; summary?: string } | null;
  return answer?.saved
    ? { saved: true }
    : { saved: false, newer: answer?.summary ?? "" };
}

export interface ReportState {
  done?: string;
  error?: string;
}

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  // A text field that is sent with a form comes with \r\n; the stored text has \n.
  return typeof value === "string" ? value.replace(/\r\n/g, "\n") : "";
};

async function call(
  id: string,
  name: string,
  args: Record<string, unknown>,
  done: string,
): Promise<ReportState> {
  if (!isUuid(id)) return { error: words({ code: "42501" }) };
  const supabase = await createClient();
  const { error } = await supabase.rpc(name, { p_report_id: id, ...args });
  // Also after a refusal: the page then shows what the report is now.
  revalidatePath("/reports", "layout");
  revalidatePath("/brands", "layout");
  return error ? { error: words(error) } : { done };
}

export async function refreshReport(
  _previous: ReportState,
  data: FormData,
): Promise<ReportState> {
  await requireMe();
  return call(
    text(data, "id"),
    "refresh_client_report",
    {},
    "The numbers are up to date.",
  );
}

/** Approves the numbers and the text the person was shown. */
export async function approveReport(
  _previous: ReportState,
  data: FormData,
): Promise<ReportState> {
  await requireMe();
  return call(
    text(data, "id"),
    "approve_client_report",
    { p_seen: text(data, "seen") || null, p_summary: text(data, "summary") },
    "Approved. The numbers and the text are fixed now.",
  );
}

export async function sendReport(
  _previous: ReportState,
  data: FormData,
): Promise<ReportState> {
  await requireMe();
  return call(
    text(data, "id"),
    "send_client_report",
    {},
    "In line. It goes out within a few minutes, or at 8:00 am if it is late in the evening or at night.",
  );
}

export async function reopenReport(
  _previous: ReportState,
  data: FormData,
): Promise<ReportState> {
  await requireMe();
  return call(
    text(data, "id"),
    "reopen_client_report",
    {},
    "The report is a draft again.",
  );
}
