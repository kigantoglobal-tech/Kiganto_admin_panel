import { History } from "lucide-react";
import Link from "next/link";
import { ReportState } from "@/app/(app)/reports/_components/ReportTable";
import { loadReports } from "@/app/(app)/reports/_lib/data";
import { reportTitle } from "@/app/(app)/reports/_lib/model";
import { Cols } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import type { Me } from "@/lib/auth/me";
import { formatDate, formatDateTime } from "@/lib/format";
import { isInternal } from "../_lib/brand";
import {
  type BrandHistory as Loaded,
  HISTORY_LIMIT,
  loadHistory,
} from "../_lib/brand-data";
import { BringBackForm } from "./BrandEditForms";
import { HISTORY_LABEL, type HistoryRows } from "../_lib/history";
import { Panel } from "./BrandParts";

const SOURCE: Readonly<Record<keyof HistoryRows, string>> = {
  threads: "remarks",
  decisions: "decisions",
  stages: "stage changes",
  sows: "SOW versions",
  members: "member changes",
  alerts: "alerts",
  changes: "health, status, Account Manager, contact and link changes",
};

/** The handover record (docs/02 F7): everything on the brand this person can open, newest first. */
export async function BrandHistory({
  me,
  brand,
  mayEdit,
}: {
  me: Me;
  brand: { id: string; slug: string; name: string; kind: string };
  mayEdit: boolean;
}) {
  const internal = isInternal(brand.kind);
  const [history, reports] = await Promise.all([
    loadHistory(me, brand),
    internal
      ? null
      : loadReports({ brandId: brand.id, kind: "monthly", limit: LAST }),
  ]);
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <p className="text-muted-foreground max-w-[72ch] text-sm">
        Everything that has happened on {brand.name}, so that anyone new on the
        brand can read the background before they start.
      </p>
      <Cols
        split="1:1"
        main={
          <>
            {internal ? null : (
              <MonthlyReports slug={brand.slug} load={reports} />
            )}
            <RecentRemarks history={history} />
          </>
        }
        side={<HistoryList history={history} mayEdit={mayEdit} />}
      />
    </div>
  );
}

const LAST = 6;

/** The newest monthly reports; the Reports part has every kind and the daily report. */
function MonthlyReports({
  slug,
  load,
}: {
  slug: string;
  load: Awaited<ReturnType<typeof loadReports>>;
}) {
  const now = new Date();
  return (
    <Panel
      id="brand-monthly-reports"
      title="Monthly reports"
      card={load !== null}
      action={
        <Link
          href={`/brands/${encodeURIComponent(slug)}?tab=reports`}
          className="text-link text-sm underline underline-offset-4"
        >
          All reports
        </Link>
      }
    >
      {load === null ? (
        <ErrorState description="The reports could not be loaded. Try again in a moment." />
      ) : load.rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No monthly report yet. A draft opens on the 1st, for the month before.
        </p>
      ) : (
        <ul className="divide-y text-sm" aria-label="Monthly reports">
          {load.rows.map((report) => (
            <li
              key={report.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
            >
              <Link
                href={`/reports/${report.id}`}
                className="text-link font-medium underline underline-offset-4"
              >
                {reportTitle(report)}
              </Link>
              <ReportState report={report} now={now} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const REMARKS = 8;

/** The newest remarks of the history, together. */
export function RecentRemarks({ history }: { history: Loaded }) {
  const all = history.events.filter((event) => event.kind === "remark");
  const rows = all.slice(0, REMARKS);
  return (
    <Panel id="brand-remarks" title="Remarks on this brand" card>
      {history.failed.includes("threads") ? (
        <p role="alert" className="text-status-critical text-sm">
          The remarks could not be loaded. Try again in a moment.
        </p>
      ) : rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No remarks that you can open yet.
        </p>
      ) : (
        <ul className="divide-y text-sm" aria-label="Remarks on this brand">
          {rows.map((event) => (
            <li key={event.id} className="flex flex-col gap-0.5 py-2">
              <span className="text-muted-foreground text-xs">
                {formatDateTime(event.at)}
                {event.who ? ` · ${event.who}` : ""}
              </span>
              {event.href ? (
                <Link
                  href={event.href}
                  className="w-fit font-medium wrap-anywhere underline-offset-4 hover:underline"
                >
                  {event.text}
                </Link>
              ) : (
                <span className="font-medium wrap-anywhere">{event.text}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {all.length > rows.length ? (
        <p className="text-muted-foreground text-[13px]">
          The older ones are in the timeline.
        </p>
      ) : null}
    </Panel>
  );
}

export function HistoryList({
  history,
  mayEdit = false,
}: {
  history: Loaded;
  /** Whether to offer to bring an archived contact or link back. */
  mayEdit?: boolean;
}) {
  const { events, failed, cut } = history;
  return (
    <Panel id="brand-history" title="Timeline" announces>
      <p className="text-muted-foreground text-sm">
        Remarks, decisions, stage changes, SOW versions, alerts, and changes of
        health, status, Account Manager, members, contacts and links, newest
        first. You see the ones you can open.
      </p>
      {failed.length > 0 ? (
        <p role="alert" className="text-status-critical text-sm">
          Data incomplete: {failed.map((k) => SOURCE[k]).join(", ")} could not
          be loaded. Try again in a moment.
        </p>
      ) : null}
      {events.length === 0 ? (
        failed.length === 0 ? (
          <EmptyState title="No history yet" headingLevel={3} icon={History}>
            The first remark, decision or change on this brand shows here.
          </EmptyState>
        ) : null
      ) : (
        <ol
          className="bg-card divide-y rounded-xl border"
          aria-label="History, newest first"
        >
          {events.map((event) => (
            <li
              key={event.id}
              data-history={event.kind}
              className="flex flex-col gap-0.5 px-4 py-2 text-sm"
            >
              <p className="text-muted-foreground text-xs">
                {HISTORY_LABEL[event.kind]} ·{" "}
                {event.at.length === 10
                  ? formatDate(event.at)
                  : formatDateTime(event.at)}
                {event.who ? ` · ${event.who}` : ""}
              </p>
              {event.href ? (
                <Link
                  href={event.href}
                  className="w-fit font-medium underline-offset-4 hover:underline"
                >
                  {event.text}
                </Link>
              ) : (
                <p className="font-medium wrap-anywhere">{event.text}</p>
              )}
              {event.detail ? (
                // A link's address is one long word.
                <p className="text-muted-foreground wrap-anywhere whitespace-pre-wrap">
                  {event.detail}
                </p>
              ) : null}
              {mayEdit && event.archived ? (
                <BringBackForm {...event.archived} />
              ) : null}
            </li>
          ))}
        </ol>
      )}
      {cut ? (
        <p className="text-muted-foreground text-sm">
          Only the latest {HISTORY_LIMIT} records of each kind are read, so
          older ones may be missing here.
        </p>
      ) : null}
    </Panel>
  );
}
