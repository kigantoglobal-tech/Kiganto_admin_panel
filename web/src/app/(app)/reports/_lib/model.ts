import { monthText } from "@/app/(app)/billing/_lib/model";
import type { AppRole } from "@/lib/enums";
import { formatDate, istDateKey } from "@/lib/format";

/**
 * Client reports (P3-T09, docs/02 F15): the words of the pages and the shape
 * of what the client reads. No reads here, and no rules: the database decides
 * who sees, writes and sends a report (G-04).
 */

/** /reports is for these roles (docs/09 §4). Everyone else who can open a brand has its Reports tab. */
export function opensReports(role: AppRole): boolean {
  return [
    "founder",
    "business_head",
    "digital_marketing_head",
    "account_manager",
  ].includes(role);
}

export const STATUSES = [
  "waiting",
  "draft",
  "approved",
  "sending",
  "sent",
  "not_sent",
] as const;
export type ReportStatus = (typeof STATUSES)[number];
export type ReportKind = "daily" | "weekly" | "monthly" | "quarterly";

export interface ReportRef {
  id: string;
  kind: ReportKind;
  period_start: string;
  due_at: string;
  sent_at: string | null;
  status: ReportStatus;
  status_note: string | null;
  channel: string | null;
  revision: number;
}

/** client_reports.data, as private.daily_report and monthly_report write it. The email is made from the same. */
export interface ReportData {
  brand: string;
  period: string;
  sections: {
    key: string;
    title: string;
    note?: string;
    rows: { label: string; text: string; change?: string }[];
  }[];
  notes: string[];
  manager: { name: string; email: string } | null;
}

export function readData(value: unknown): ReportData | null {
  const data = value as Partial<ReportData> | null;
  return data &&
    typeof data === "object" &&
    typeof data.brand === "string" &&
    Array.isArray(data.sections)
    ? {
        brand: data.brand,
        period: String(data.period ?? ""),
        sections: data.sections,
        notes: Array.isArray(data.notes) ? data.notes : [],
        manager: data.manager ?? null,
      }
    : null;
}

const KINDS: Record<ReportKind, string> = {
  daily: "Daily report",
  weekly: "Weekly report",
  monthly: "Monthly report",
  quarterly: "Quarterly report",
};

/** "Monthly report, December 2026" or "Daily report, Thu 24 Dec". */
export function reportTitle(
  report: Pick<ReportRef, "kind" | "period_start">,
): string {
  const period =
    report.kind === "monthly"
      ? monthText(report.period_start)
      : formatDate(report.period_start);
  return `${KINDS[report.kind]}, ${period}`;
}

const REASONS: Record<string, string> = {
  meta_late: "the numbers from Meta are late",
  google_late: "the numbers from Google Ads are late",
  ads_late: "no ad account was read",
  meta_lost: "we lost access to an ad account on Meta",
  google_lost: "we lost access to an ad account on Google Ads",
  zone_unknown: "the time zone of an ad account is not known yet",
  no_answer: "it is not known whether it arrived",
  build_failed: "its numbers could not be put together",
  no_contact: "no contact can get it",
  sending_off: "sending is switched off",
  too_late: "its day is over",
  failed: "it could not be delivered",
};

export type Tone = "ok" | "attention" | "critical" | "info" | "neutral";

/** The one line that says where a report is. Late: due and not with the client. */
export function statusWords(
  report: Pick<ReportRef, "status" | "status_note" | "due_at" | "sent_at">,
  now: Date,
): { label: string; tone: Tone; reason: string | null; late: boolean } {
  const late =
    report.sent_at === null &&
    new Date(report.due_at).getTime() < now.getTime();
  const reason = REASONS[report.status_note ?? ""] ?? null;
  const [label, tone] = (
    {
      waiting: ["Waiting for numbers", "attention"],
      draft: [report.sent_at ? "Being corrected" : "Draft", "neutral"],
      approved: ["Approved, not sent", "info"],
      sending: ["On its way", "info"],
      sent: ["Sent", "ok"],
      not_sent: ["Not sent", "critical"],
    } as const
  )[report.status];
  return {
    label,
    tone: late && tone !== "ok" ? "critical" : tone,
    reason,
    late,
  };
}

const DETAILS: Record<string, string> = {
  no_answer: "No answer came, so it may or may not have arrived",
  no_longer_receives: "No longer gets this report",
  same_address: "This address has it already",
  not_live: "Sending is switched off, so nothing left the panel",
  too_late: "Its day was over",
  bounced: "The email came back: this address does not exist or refuses it",
  bad_address: "This is not a valid email address",
  blocked:
    "The email service does not send to this address any more, because an earlier email came back or was reported",
  not_taken: "The email service could not send it",
  daily_limit: "Waits: today's emails are used up. It goes out by itself",
  key_refused: "The email service refused our key. Tell the Portal Admin",
  ip_refused: "The email service refused our server. Tell the Portal Admin",
  sender_refused:
    "The email service refused our sender address. Tell the Portal Admin",
  account_refused:
    "The email service does not let our account send. Tell the Portal Admin",
  token_missing: "WhatsApp is not connected",
  "graph.190": "WhatsApp refused our sign-in",
  "graph.131026": "WhatsApp cannot reach this number",
};

/** Why a message did not go out; the codes themselves mean nothing to people. */
export function detailWords(detail: string | null): string | null {
  if (detail === null) return null;
  return DETAILS[detail] ?? "The service did not take it";
}

/**
 * When a contact that is ticked now gets the first daily report. The job opens
 * the day's reports for two hours after their time (private.client_reports_tick).
 */
export function firstDailyWords(time: string | null): string {
  const [hour, minute] = (time ?? "").split(":").map(Number);
  // Past midnight no report is opened any more.
  const until = !time
    ? "less than two hours after the daily reports go out"
    : hour < 22
      ? `before ${String(hour + 2).padStart(2, "0")}:${String(minute).padStart(2, "0")} India time`
      : "before midnight";
  return `A contact ticked ${until} can get a report the same day. Ticked later, the first one goes out the next day.`;
}

/** A daily report goes out on the day it is due only (India time); the database decides to the minute. */
export function sendsToday(
  report: Pick<ReportRef, "kind" | "due_at">,
  now: Date,
): boolean {
  return (
    report.kind !== "daily" || istDateKey(report.due_at) === istDateKey(now)
  );
}

export const KIND_FILTERS = [
  { value: "", label: "Daily and monthly" },
  { value: "monthly", label: "Monthly" },
  { value: "daily", label: "Daily" },
] as const;

/** The state filter: what a person looks for, not each step. */
export const STATE_FILTERS: readonly {
  value: string;
  label: string;
  statuses: readonly ReportStatus[];
}[] = [
  { value: "", label: "Any state", statuses: STATUSES },
  {
    value: "open",
    label: "To do or on its way",
    statuses: ["waiting", "draft", "approved", "sending"],
  },
  { value: "sent", label: "Sent", statuses: ["sent"] },
  { value: "not_sent", label: "Not sent", statuses: ["not_sent"] },
];

export const SUMMARY_MAX = 10_000;
