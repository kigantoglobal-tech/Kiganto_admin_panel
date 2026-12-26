import Link from "next/link";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ReportRow } from "../_lib/data";
import {
  type ReportRef,
  reportTitle,
  statusWords,
  type Tone,
} from "../_lib/model";

const TONES: Record<Tone, string> = {
  ok: "text-status-ok border-status-ok/40",
  attention: "text-status-attention border-status-attention/40",
  critical: "text-status-critical border-status-critical/40",
  info: "text-status-info border-status-info/40",
  neutral: "text-muted-foreground border-border",
};

/** Where the report is, and why when something holds it up. */
export function ReportState({
  report,
  now,
}: {
  report: Pick<ReportRef, "status" | "status_note" | "due_at" | "sent_at">;
  now: Date;
}) {
  const { label, tone, reason, late } = statusWords(report, now);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <span
        data-report-status={report.status}
        className={cn(
          "bg-card inline-flex h-5 shrink-0 items-center gap-1.5 rounded-full border px-2 text-xs leading-none font-medium whitespace-nowrap",
          TONES[tone],
        )}
      >
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
        {label}
      </span>
      {reason || late ? (
        <span className="text-muted-foreground text-xs">
          {[late ? "late" : null, reason].filter(Boolean).join(", ")}
        </span>
      ) : null}
    </span>
  );
}

export function ReportBadges({
  report,
  alert,
}: {
  report: ReportRow;
  alert?: AlertBadgeCount;
}) {
  const label = `${reportTitle(report)}, ${report.brand.name}`;
  return (
    <span className="group/badge inline-flex items-center gap-1">
      <ThreadBadge
        recordType="client_report"
        recordId={report.id}
        label={label}
        startPageKey={`brand:${report.brand.slug}`}
        goTo={`/reports/${report.id}`}
        place="Client report"
      />
      <AlertBadge label={label} count={alert} />
    </span>
  );
}

const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-1.5";

export function ReportTable({
  rows,
  alerts,
  now,
  caption,
  showBrand = true,
}: {
  rows: ReportRow[];
  alerts: Map<string, AlertBadgeCount>;
  now: Date;
  caption: string;
  showBrand?: boolean;
}) {
  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className="focus-visible:ring-ring/50 relative overflow-x-auto rounded-xl border outline-none focus-visible:ring-3"
    >
      <table className="w-full text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            <th scope="col" className={TH}>
              Report
            </th>
            {showBrand ? (
              <th scope="col" className={TH}>
                Brand
              </th>
            ) : null}
            <th scope="col" className={TH}>
              State
            </th>
            <th scope="col" className={TH}>
              Due
            </th>
            <th scope="col" className={TH}>
              Sent
            </th>
            <th scope="col" className={TH}>
              <span className="sr-only">Remarks and alerts</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              data-report-id={row.id}
              data-remark-anchor={keyId({
                recordType: "client_report",
                recordId: row.id,
                pageKey: null,
                anchor: null,
              })}
              className="h-9 border-t align-top"
            >
              <td className={`${TD} whitespace-nowrap`}>
                <Link
                  href={`/reports/${row.id}`}
                  className="text-link font-medium underline-offset-4 hover:underline"
                >
                  {reportTitle(row)}
                </Link>
              </td>
              {showBrand ? (
                <td className={`${TD} max-w-56 break-words`}>
                  <Link
                    href={`/brands/${encodeURIComponent(row.brand.slug)}?tab=reports`}
                    className="underline-offset-4 hover:underline"
                  >
                    {row.brand.name}
                  </Link>
                </td>
              ) : null}
              <td className={TD}>
                <ReportState report={row} now={now} />
              </td>
              <td className={`${TD} whitespace-nowrap`}>
                {formatDateTime(row.due_at)}
              </td>
              <td className={`${TD} whitespace-nowrap`}>
                {row.sent_at ? (
                  <>
                    {formatDateTime(row.sent_at)}
                    {row.channel ? (
                      <span className="text-muted-foreground">
                        {" "}
                        by {channelWords(row.channel)}
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span className="text-muted-foreground">Not sent</span>
                )}
              </td>
              <td className={TD}>
                <ReportBadges report={row} alert={alerts.get(row.id)} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** "email, whatsapp" for people. */
export function channelWords(channel: string): string {
  return channel
    .split(", ")
    .map((c) => (c === "whatsapp" ? "WhatsApp" : c))
    .join(" and ");
}
