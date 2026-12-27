import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import { ClientReport } from "../_components/ClientReport";
import { ReportAction } from "../_components/ReportActions";
import {
  channelWords,
  ReportBadges,
  ReportState,
} from "../_components/ReportTable";
import { SummaryEditor } from "../_components/SummaryEditor";
import {
  type Delivery,
  loadReport,
  type Recipient,
  type ReportDetail,
} from "../_lib/data";
import {
  detailWords,
  opensReports,
  reportTitle,
  sendsToday,
} from "../_lib/model";

export const metadata: Metadata = { title: "Client report · Kiganto OS" };

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="bg-card flex flex-col gap-3 rounded-xl border p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/**
 * One client report (docs/02 F15): as the client reads it, who gets it, and
 * what the person may do with it. Whoever can open the brand reads it; the
 * functions of the database decide who writes, approves and sends. A report
 * RLS does not return shows the same panel as one that does not exist.
 */
export default async function ReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  const report = UUID.test(id) ? await loadReport(id) : null;
  if (report === "error")
    return (
      <ErrorState description="The report could not be loaded. Try again in a moment." />
    );
  const list = opensReports(me.role)
    ? { href: "/reports", label: "Back to client reports" }
    : report
      ? {
          href: `/brands/${encodeURIComponent(report.brand.slug)}?tab=reports`,
          label: `Back to ${report.brand.name}`,
        }
      : { href: "/brands", label: "Back to brands" };
  if (report === null)
    return (
      <NoAccess
        actions={
          <Link
            href={list.href}
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            {list.label}
          </Link>
        }
      >
        This report does not exist, or it belongs to a brand you cannot open.
      </NoAccess>
    );
  const alerts = await loadAlertBadges("client_report", [report.id]);
  const draft = report.kind === "monthly" && report.status === "draft";
  const writing = draft && report.mayWrite;
  return (
    <div className="flex flex-col gap-5">
      <header
        className="bg-card flex flex-wrap items-center gap-3 rounded-xl border p-4"
        data-remark-anchor={keyId({
          recordType: "client_report",
          recordId: report.id,
          pageKey: null,
          anchor: null,
        })}
      >
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1">
          <Link
            href={list.href}
            className="text-link w-fit max-w-full text-sm break-words underline-offset-4 hover:underline"
          >
            {list.label}
          </Link>
          <h1 className="text-2xl font-semibold break-words">
            {reportTitle(report)}
          </h1>
          <p className="text-sm break-words">
            <Link
              href={`/brands/${encodeURIComponent(report.brand.slug)}?tab=reports`}
              className="underline underline-offset-4"
            >
              {report.brand.name}
            </Link>
          </p>
          <p className="text-muted-foreground text-sm">
            Due {formatDateTime(report.due_at)}
            {report.sent_at
              ? ` · Sent ${formatDateTime(report.sent_at)}${report.channel ? ` by ${channelWords(report.channel)}` : ""}`
              : ""}
            {report.approved_at
              ? ` · Approved ${formatDateTime(report.approved_at)}${report.approved_by ? ` by ${report.approved_by}` : ""}`
              : ""}
          </p>
        </div>
        <ReportState report={report} now={new Date()} />
        <ReportBadges report={report} alert={alerts.get(report.id)} />
      </header>
      {alerts.has(report.id) ? (
        <RecordAlerts
          recordType="client_report"
          recordId={report.id}
          what="report"
          path={`/reports/${report.id}`}
          pageKey="reports"
        />
      ) : null}

      {writing ? (
        <Card title="Your summary">
          {report.revision > 1 ? (
            <p className="text-sm">
              The client has an earlier report for this month. This one goes out
              as a corrected report.
            </p>
          ) : null}
          {/* A new draft of the report starts with a new box; a refresh of the page does not. */}
          <SummaryEditor
            key={`${report.id}-${report.revision}`}
            id={report.id}
            start={report.summary ?? ""}
            seen={report.data_at}
            mayApprove={report.maySend}
          />
        </Card>
      ) : null}

      <NextSteps report={report} />

      <Card title={writing ? "The numbers" : "As the client reads it"}>
        {report.data ? (
          <ClientReport
            data={report.data}
            summary={writing ? null : report.summary}
          />
        ) : (
          <p className="text-muted-foreground text-sm">
            {report.kind === "daily"
              ? "The numbers of this day are not complete yet, so there is nothing to show."
              : "The numbers are not there yet."}
          </p>
        )}
        {report.data_at ? (
          <p className="text-muted-foreground text-xs">
            Numbers from {formatDateTime(report.data_at)}
            {draft ? "" : ", fixed since"}
          </p>
        ) : null}
        {writing ? (
          <ReportAction id={report.id} kind="refresh">
            The numbers are read again every morning until the 10th.
          </ReportAction>
        ) : null}
      </Card>

      <Card title={report.deliveries.length > 0 ? "Who got it" : "Who gets it"}>
        {report.deliveries.length > 0 ? (
          <ul aria-label="Messages" className="flex flex-col divide-y text-sm">
            {report.deliveries.map((d) => (
              <DeliveryItem key={d.id} delivery={d} />
            ))}
          </ul>
        ) : (
          <Recipients
            recipients={report.recipients}
            slug={report.brand.slug}
            kind={report.kind}
          />
        )}
      </Card>
    </div>
  );
}

/** Sending and correcting, for who may. */
function NextSteps({ report }: { report: ReportDetail }) {
  if (!report.maySend) return null;
  const missing = report.deliveries.some(
    (d) => !["sent", "waiting", "sending"].includes(d.state),
  );
  const today = sendsToday(report, new Date());
  const steps: ReactNode[] = [];
  if (report.status === "approved")
    steps.push(
      <ReportAction key="send" id={report.id} kind="send">
        It goes out by email to the contacts listed below.
      </ReportAction>,
      <ReportAction key="reopen" id={report.id} kind="reopen">
        To change the text or the numbers first.
      </ReportAction>,
    );
  if (
    (report.status === "not_sent" || (report.status === "sent" && missing)) &&
    report.data !== null &&
    today
  )
    steps.push(
      <ReportAction key="again" id={report.id} kind="again">
        Contacts who have it do not get it twice. Where no answer came, a
        contact may have it already.
      </ReportAction>,
    );
  if (
    report.kind === "monthly" &&
    (report.status === "sent" || report.status === "not_sent")
  )
    steps.push(
      <ReportAction key="correct" id={report.id} kind="correct">
        {report.sent_at
          ? "It becomes a draft again. When you send it, the client gets it marked as corrected."
          : "It becomes a draft again."}
      </ReportAction>,
    );
  if (steps.length === 0) return null;
  return (
    <Card title="Next step">
      <div className="flex flex-col gap-5">{steps}</div>
    </Card>
  );
}

function DeliveryItem({ delivery }: { delivery: Delivery }) {
  const reason = detailWords(delivery.detail);
  return (
    <li
      data-delivery={delivery.state}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
    >
      <span className="min-w-0 font-medium break-words">
        {delivery.contact}
      </span>
      <span className="text-muted-foreground">
        {delivery.channel === "whatsapp" ? "WhatsApp" : "Email"}
      </span>
      <StatusChip enumName="delivery_state" value={delivery.state} />
      <span className="text-muted-foreground">
        {delivery.state === "sent"
          ? [
              formatDateTime(delivery.sent_at),
              delivery.read_at
                ? `read ${formatDateTime(delivery.read_at)}`
                : delivery.delivered_at
                  ? `arrived ${formatDateTime(delivery.delivered_at)}`
                  : null,
            ]
              .filter(Boolean)
              .join(" · ")
          : reason}
      </span>
    </li>
  );
}

function Recipients({
  recipients,
  slug,
  kind,
}: {
  recipients: Recipient[] | null;
  slug: string;
  kind: string;
}) {
  if (recipients === null)
    return (
      <p className="text-muted-foreground text-sm">
        The contacts could not be loaded.
      </p>
    );
  return (
    <>
      {recipients.length === 0 ? (
        <p className="text-sm">
          No contact can get this report yet. Contacts need an email address.
        </p>
      ) : (
        <ul aria-label="Contacts" className="flex flex-col gap-1 text-sm">
          {recipients.map((r) => (
            <li key={`${r.contact_id}-${r.channel}`} className="break-words">
              {r.name}{" "}
              <span className="text-muted-foreground">
                by {channelWords(r.channel)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground text-sm">
        {kind === "daily"
          ? "Contacts marked for the daily report. "
          : "The day-to-day contact, whoever signs off scope and spend, and the contacts of the daily report. "}
        <Link
          href={`/brands/${encodeURIComponent(slug)}?tab=overview`}
          className="text-link underline underline-offset-4"
        >
          Change the contacts on the brand page
        </Link>
      </p>
    </>
  );
}
