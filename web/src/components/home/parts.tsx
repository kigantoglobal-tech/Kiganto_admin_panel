import { CircleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { StatusChip } from "@/components/data/StatusChip";
import { AlertLink } from "@/components/alerts/AlertLink";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { HomeAlertRow, HomeTaskRow } from "./data";
import { alertHref, isFinishedTask } from "./model";

/**
 * The building blocks of the role homes (P1-T19): a section, a count tile,
 * and the record rows. Every record row carries its ThreadBadge (G-15), and
 * a count that could not be read says so instead of showing 0 (G-10).
 */

export function HomeSection({
  id,
  title,
  description,
  seeAll,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  seeAll?: { href: string; label: string };
  children: ReactNode;
  className?: string;
}) {
  const headingId = `home-${id}`;
  return (
    <section
      aria-labelledby={headingId}
      data-home-section={id}
      className={cn(
        "bg-card flex flex-col gap-3 rounded-xl border p-4",
        className,
      )}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={headingId} className="text-base font-semibold">
          {title}
        </h2>
        {seeAll ? (
          <Link
            href={seeAll.href}
            className="text-link text-sm underline-offset-4 hover:underline focus-visible:underline"
          >
            {seeAll.label}
          </Link>
        ) : null}
      </div>
      {description ? (
        <p className="text-muted-foreground -mt-1 text-sm">{description}</p>
      ) : null}
      {children}
    </section>
  );
}

/** Words for a section whose data could not be read: never a zero (G-10). */
export function NotLoaded({ what }: { what: string }) {
  return (
    <p
      className="text-muted-foreground flex items-center gap-2 text-sm"
      data-not-loaded=""
    >
      <CircleAlert aria-hidden="true" className="size-4 shrink-0" />
      {what} could not be loaded. Try again in a moment.
    </p>
  );
}

export type TileTone = "neutral" | "attention" | "critical";

/**
 * One number with its label, linking to the list it counts. The accessible
 * name is the visible text ("3 Overdue"). `value` null: not loaded, shown as
 * "Not loaded", never 0.
 */
export function CountTile({
  label,
  value,
  href,
  countKey,
  tone = "neutral",
  more = false,
}: {
  label: string;
  value: number | null;
  /** The list it counts; none when there is no page for it yet (a plain tile). */
  href?: string;
  /** data-count, for tests and the QA SQL check. */
  countKey: string;
  tone?: TileTone;
  /** The rows read hit their limit: the real number is at least this. */
  more?: boolean;
}) {
  const strong = value !== null && value > 0 && tone !== "neutral";
  const className = cn(
    "flex min-w-[7.5rem] flex-1 flex-col gap-0.5 rounded-lg border px-3 py-2",
    href &&
      "hover:bg-muted focus-visible:ring-ring/50 outline-none focus-visible:ring-3",
    strong && tone === "critical" && "border-status-critical/40",
    strong && tone === "attention" && "border-status-attention/40",
  );
  const body = (
    <>
      <span
        className={cn(
          "text-2xl font-semibold tabular-nums",
          value === null && "text-muted-foreground text-base font-medium",
          strong && tone === "critical" && "text-status-critical",
          strong && tone === "attention" && "text-status-attention",
        )}
      >
        {value === null ? "Not loaded" : `${value}${more ? "+" : ""}`}
      </span>{" "}
      <span className="text-muted-foreground text-sm">{label}</span>
    </>
  );
  const data = { "data-count": countKey, "data-value": value ?? "" };
  return href ? (
    <Link href={href} className={className} {...data}>
      {body}
    </Link>
  ) : (
    <div className={className} {...data}>
      {body}
    </div>
  );
}

export function TileRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {children}
    </div>
  );
}

/** A placeholder for a number that a later phase fills (P4 KPIs): said, never invented. */
export function NotAvailableTile({
  label,
  note,
}: {
  label: string;
  note: string;
}) {
  return (
    <div
      className="flex min-w-[7.5rem] flex-1 flex-col gap-0.5 rounded-lg border border-dashed px-3 py-2"
      data-placeholder={label}
    >
      <span className="text-muted-foreground text-base font-medium">
        Not available yet
      </span>
      <span className="text-sm">{label}</span>
      <span className="text-muted-foreground text-xs">{note}</span>
    </div>
  );
}

function RowList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="divide-y rounded-lg border">
      {children}
    </ul>
  );
}

export function taskLabel(row: Pick<HomeTaskRow, "key" | "title">): string {
  return `${row.key} · ${row.title}`;
}

export function TaskRows({
  rows,
  alerts,
  now,
  label,
  showAssignee = false,
}: {
  rows: HomeTaskRow[];
  alerts: Map<string, AlertBadgeCount>;
  now: Date;
  label: string;
  showAssignee?: boolean;
}) {
  return (
    <RowList label={label}>
      {rows.map((row) => {
        const overdue =
          !isFinishedTask(row.status) &&
          new Date(row.due_at).getTime() < now.getTime();
        return (
          <li
            key={row.id}
            data-task={row.key}
            className="group/badge flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
          >
            <Link
              href={`/tasks/${encodeURIComponent(row.key)}`}
              className="text-link min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline"
            >
              {taskLabel(row)}
            </Link>
            <StatusChip enumName="task_status" value={row.status} />
            <span
              className={cn(
                "text-muted-foreground text-xs",
                overdue && "text-status-critical font-medium",
              )}
            >
              {overdue ? "Overdue, was due " : "Due "}
              {formatDateTime(row.due_at, { now })}
            </span>
            {showAssignee ? (
              <span className="text-muted-foreground text-xs">
                {row.assignee ?? "No assignee you can see"}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <ThreadBadge
                recordType="task"
                recordId={row.id}
                label={taskLabel(row)}
                startPageKey="tasks"
                goTo={`/tasks/${encodeURIComponent(row.key)}`}
              />
              <AlertBadge label={row.key} count={alerts.get(row.id)} />
            </span>
          </li>
        );
      })}
    </RowList>
  );
}

export function AlertRows({
  rows,
  now,
  label,
}: {
  rows: HomeAlertRow[];
  now: Date;
  label: string;
}) {
  return (
    <RowList label={label}>
      {rows.map((row) => (
        <li
          key={row.id}
          data-alert={row.id}
          className="group/badge flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
        >
          <StatusChip enumName="severity" value={row.severity} />
          <AlertLink
            alertId={row.id}
            href={alertHref(row.link_path, row.link_query)}
            className="text-link min-w-0 flex-1 underline-offset-4 hover:underline"
          >
            <span className="font-medium">{row.title}</span>
            <span className="text-muted-foreground block text-xs">
              {row.detail}
            </span>
          </AlertLink>
          {row.state !== "open" ? (
            <StatusChip enumName="alert_state" value={row.state} />
          ) : null}
          <span className="text-muted-foreground text-xs">
            Raised {formatDateTime(row.first_seen_at, { now })}
          </span>
          <ThreadBadge
            recordType="alert"
            recordId={row.id}
            label={`Alert: ${row.title}`}
            startPageKey="home"
            goTo={alertHref(row.link_path, row.link_query)}
            place="Alerts"
          />
        </li>
      ))}
    </RowList>
  );
}

export { RowList };
