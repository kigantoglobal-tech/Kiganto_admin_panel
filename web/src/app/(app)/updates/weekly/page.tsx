import {
  CircleAlert,
  CircleCheck,
  Clock,
  Hourglass,
  Minus,
  type LucideIcon,
  NotebookText,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { WeeklySummaryForm } from "../_components/WeeklySummaryForm";
import { weeklyAccess } from "../_lib/access";
import {
  loadSummary,
  loadSummaryFor,
  loadWeeklyBoard,
  type Summary,
  type WeeklyRow,
} from "../_lib/data";
import { isIsoDay } from "../_lib/dates";
import { dueRule, dueText, summaryLabel, weekText } from "../_lib/weeks";

export const metadata: Metadata = { title: "Weekly summaries · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

type WeekStatus = "submitted" | "late" | "missing" | "due" | "not_due";

const STATUS: Readonly<
  Record<WeekStatus, { words: string; icon: LucideIcon; tone: string }>
> = {
  submitted: { words: "Submitted", icon: CircleCheck, tone: "text-status-ok" },
  late: { words: "Submitted late", icon: Clock, tone: "text-status-attention" },
  missing: {
    words: "Summary not submitted",
    icon: CircleAlert,
    tone: "text-status-critical",
  },
  due: { words: "Not due yet", icon: Hourglass, tone: "text-status-info" },
  // Not a full week yet since the panel was opened or the Team Lead was added (work.in_panel_on).
  not_due: { words: "Not due", icon: Minus, tone: "text-muted-foreground" },
};

function statusOf(row: WeeklyRow): WeekStatus {
  return row.status === "submitted" ||
    row.status === "late" ||
    row.status === "due" ||
    row.status === "not_due"
    ? row.status
    : "missing";
}

/**
 * /updates/weekly (docs/09 §4, docs/02 F10): each Team Lead's weekly
 * department summary, due at settings.weekly_summary_due (read through the
 * board's due_at, never a copy here), and who submitted, late or not.
 * Team Lead and above (docs/04 §3); RLS and weekly_summary_board decide the
 * departments. Each summary has its own remark (G-15).
 */
export default async function WeeklyPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!weeklyAccess(me.role)) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Weekly summaries</h1>
        <NoAccess
          actions={
            <Link
              href="/updates"
              className={buttonVariants({ variant: "outline" })}
            >
              Go to daily updates
            </Link>
          }
        >
          Weekly summaries are written by Team Leads and read by their managers,
          the Founder and the Business Head.
        </NoAccess>
      </div>
    );
  }
  const params = await searchParams;
  const rows = await loadWeeklyBoard(6);
  const summaryParam = one(params.summary);
  const summaryId = isUuid(summaryParam) ? summaryParam : null;

  const writable = (rows ?? []).filter((r) => r.can_write);
  const myDepartments = [
    ...new Map(writable.map((r) => [r.department_id, r.department_name])),
  ];
  const askedDept = one(params.dept);
  const dept =
    myDepartments.find(([id]) => id === askedDept)?.[0] ??
    myDepartments[0]?.[0] ??
    null;
  const weeks = writable.filter((r) => r.department_id === dept);
  const askedWeek = one(params.week);
  const week =
    (isIsoDay(askedWeek) && weeks.find((r) => r.week_start === askedWeek)
      ? askedWeek
      : weeks[0]?.week_start) ?? null;
  const target = weeks.find((r) => r.week_start === week) ?? null;
  const latestDue = rows?.[0]?.due_at ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Weekly summaries</h1>
        <p className="text-muted-foreground max-w-2xl text-sm">
          Each Team Lead sends one summary per department for the week before,
          {latestDue ? ` by ${dueRule(latestDue)}` : " by its due time"}:
          milestones, deliverables, client issues, blockers, next priorities and
          decisions needed. A missing summary shows as missing.
        </p>
      </div>

      {summaryId ? <SummaryPanel id={summaryId} rows={rows ?? []} /> : null}

      {dept && week && target ? (
        <WriteSection
          departments={myDepartments}
          dept={dept}
          week={week}
          weeks={weeks}
          target={target}
        />
      ) : null}

      <section aria-labelledby="weekly-board" className="flex flex-col gap-3">
        <h2 id="weekly-board" className="text-lg font-semibold">
          Last 6 weeks
        </h2>
        {rows === null ? (
          <ErrorState description="The weekly summaries could not be loaded. Try again in a moment." />
        ) : rows.length === 0 ? (
          <EmptyState title="No departments to show" icon={NotebookText}>
            Departments led by a Team Lead that you oversee show here.
          </EmptyState>
        ) : (
          <WeeklyBoard rows={rows} />
        )}
      </section>
    </div>
  );
}

async function WriteSection({
  departments,
  dept,
  week,
  weeks,
  target,
}: {
  departments: [string, string][];
  dept: string;
  week: string;
  weeks: WeeklyRow[];
  target: WeeklyRow;
}) {
  await requireMe();
  const loaded = await loadSummaryFor(dept, week);
  if (!loaded.ok) {
    return (
      <ErrorState description="Your summary could not be loaded. Try again in a moment." />
    );
  }
  const summary = loaded.value;
  const name = departments.find(([id]) => id === dept)?.[1] ?? "Department";
  return (
    <section aria-labelledby="write-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="write-heading" className="text-lg font-semibold">
            {name}: {weekText(week)}
          </h2>
          <p
            className="text-muted-foreground text-sm"
            data-my-summary={statusOf(target)}
          >
            {dueText(target.due_at)}.{" "}
            {summary?.submitted_at
              ? `${summary.is_late ? "Submitted late" : "Submitted"} ${formatDateTime(summary.submitted_at)}.`
              : STATUS[statusOf(target)].words + "."}
          </p>
        </div>
        <form
          method="get"
          action="/updates/weekly"
          className="flex max-w-full min-w-0 flex-wrap items-end gap-2"
        >
          {departments.length > 1 ? (
            <label className="flex max-w-full min-w-0 flex-col gap-1 text-sm font-medium">
              Department
              <select
                name="dept"
                defaultValue={dept}
                className="bg-background h-8 max-w-full rounded-lg border px-2 text-sm"
              >
                {departments.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <input type="hidden" name="dept" value={dept} />
          )}
          <label className="flex max-w-full min-w-0 flex-col gap-1 text-sm font-medium">
            Week
            <select
              name="week"
              defaultValue={week}
              className="bg-background h-8 max-w-full rounded-lg border px-2 text-sm"
            >
              {weeks.map((w) => (
                <option key={w.week_start} value={w.week_start}>
                  {weekText(w.week_start)}, {dueText(w.due_at, true)} (
                  {STATUS[statusOf(w)].words.toLowerCase()})
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className={buttonVariants({ variant: "outline" })}
          >
            Open week
          </button>
        </form>
      </div>
      {summary ? (
        <div
          className="group/badge flex items-center gap-2"
          data-remark-anchor={keyId({
            recordType: "department_summary",
            recordId: summary.id,
            pageKey: null,
            anchor: null,
          })}
        >
          <span className="text-muted-foreground text-sm">
            Remarks on this summary
          </span>
          <ThreadBadge
            recordType="department_summary"
            recordId={summary.id}
            label={summaryLabel(name, week)}
            startPageKey="updates"
            goTo={`/updates/weekly?summary=${summary.id}`}
            place="Weekly summary · Updates"
            className="opacity-100"
          />
        </div>
      ) : null}
      <WeeklySummaryForm
        key={`${dept}:${week}`}
        departmentId={dept}
        weekStart={week}
        submitted={Boolean(summary?.submitted_at)}
        initial={{
          version: summary?.updated_at ?? null,
          milestones: summary?.milestones ?? "",
          deliverables: summary?.deliverables ?? "",
          client_issues: summary?.client_issues ?? "",
          blockers: summary?.blockers ?? "",
          next_priorities: summary?.next_priorities ?? "",
          decisions_needed: summary?.decisions_needed ?? "",
        }}
      />
    </section>
  );
}

async function SummaryPanel({ id, rows }: { id: string; rows: WeeklyRow[] }) {
  await requireMe();
  const loaded = await loadSummary(id);
  if (!loaded.ok) {
    return (
      <ErrorState description="This summary could not be loaded. Try again in a moment." />
    );
  }
  const summary: Summary | null = loaded.value;
  if (!summary) {
    return (
      <NoAccess title="This summary is not available">
        It does not exist, or it belongs to a department you do not oversee.
      </NoAccess>
    );
  }
  const name =
    rows.find((r) => r.department_id === summary.department_id)
      ?.department_name ?? "Department";
  const due =
    rows.find(
      (r) =>
        r.department_id === summary.department_id &&
        r.week_start === summary.week_start,
    )?.due_at ?? null;
  const items: [string, string | null][] = [
    ["Milestones", summary.milestones],
    ["Deliverables", summary.deliverables],
    ["Client issues", summary.client_issues],
    ["Blockers", summary.blockers],
    ["Next priorities", summary.next_priorities],
    ["Decisions needed", summary.decisions_needed],
  ];
  return (
    <section
      aria-labelledby={`summary-${summary.id}`}
      className="group/badge bg-card flex flex-col gap-4 rounded-xl border p-4"
      data-remark-anchor={keyId({
        recordType: "department_summary",
        recordId: summary.id,
        pageKey: null,
        anchor: null,
      })}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id={`summary-${summary.id}`} className="text-base font-semibold">
            {name}: {weekText(summary.week_start)}
          </h2>
          <p className="text-muted-foreground text-sm">
            {due ? `${dueText(due)}. ` : ""}
            {summary.submitted_at
              ? `${summary.is_late ? "Submitted late" : "Submitted"} ${formatDateTime(summary.submitted_at)}${summary.submitter ? ` by ${summary.submitter}` : ""}.`
              : "Draft. Summary not submitted."}
          </p>
        </div>
        <ThreadBadge
          recordType="department_summary"
          recordId={summary.id}
          label={summaryLabel(name, summary.week_start)}
          startPageKey="updates"
          goTo={`/updates/weekly?summary=${summary.id}`}
          place="Weekly summary · Updates"
          className="opacity-100"
        />
      </div>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {items.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-0.5">
            <dt className="text-muted-foreground text-xs font-medium">
              {label}
            </dt>
            <dd className="text-sm whitespace-pre-wrap">
              {value ?? (
                <span className="text-muted-foreground">Not filled in</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function WeeklyBoard({ rows }: { rows: WeeklyRow[] }) {
  const weeks = [...new Set(rows.map((r) => r.week_start))].sort().reverse();
  const dueOf = new Map(rows.map((r) => [r.week_start, r.due_at]));
  const departments = [
    ...new Map(
      rows.map((r) => [
        r.department_id,
        { name: r.department_name, lead: r.lead_name },
      ]),
    ),
  ];
  return (
    <ScrollRegion
      label="Weekly summaries per department, last 6 weeks"
      className="bg-card rounded-xl border"
    >
      <table className="w-full min-w-[640px] border-collapse text-left text-sm">
        <caption className="sr-only">
          Weekly summaries per department, last 6 weeks
        </caption>
        <thead>
          <tr>
            <th scope="col" className="px-3 py-2 text-xs font-medium">
              Department
            </th>
            {weeks.map((w) => (
              <th
                key={w}
                scope="col"
                className="px-2 py-2 text-xs font-medium whitespace-nowrap"
              >
                <span className="block">{weekText(w)}</span>
                {dueOf.get(w) ? (
                  <span className="text-muted-foreground block font-normal">
                    {dueText(dueOf.get(w) ?? "")}
                  </span>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {departments.map(([id, info]) => (
            <tr key={id} data-department={id}>
              <th
                scope="row"
                className="border-t px-3 py-2 align-top font-medium"
              >
                <span className="block">{info.name}</span>
                <span className="text-muted-foreground block text-xs font-normal">
                  {info.lead}
                </span>
              </th>
              {weeks.map((w) => {
                const row = rows.find(
                  (r) => r.department_id === id && r.week_start === w,
                );
                if (!row) return <td key={w} className="border-t" />;
                const status = statusOf(row);
                const { words, icon: Icon, tone } = STATUS[status];
                const body = (
                  <span className="flex items-start gap-1.5">
                    <Icon
                      aria-hidden="true"
                      className={cn("mt-0.5 size-3.5 shrink-0", tone)}
                    />
                    <span className={cn("text-xs font-medium", tone)}>
                      {words}
                    </span>
                  </span>
                );
                return (
                  <td
                    key={w}
                    className="group/badge border-t px-2 py-2 align-top"
                    data-status={status}
                    data-week={w}
                    data-remark-anchor={
                      row.summary_id
                        ? keyId({
                            recordType: "department_summary",
                            recordId: row.summary_id,
                            pageKey: null,
                            anchor: null,
                          })
                        : undefined
                    }
                  >
                    <div className="flex items-start justify-between gap-1">
                      {row.summary_id && row.submitted_at ? (
                        <Link
                          href={`/updates/weekly?summary=${row.summary_id}`}
                          className="rounded hover:underline"
                        >
                          <span className="sr-only">
                            Open the summary: {info.name}, {weekText(w)}:{" "}
                          </span>
                          {body}
                        </Link>
                      ) : (
                        <span>
                          <span className="sr-only">
                            {info.name}, {weekText(w)}:{" "}
                          </span>
                          {body}
                        </span>
                      )}
                      {row.summary_id ? (
                        <ThreadBadge
                          recordType="department_summary"
                          recordId={row.summary_id}
                          label={summaryLabel(info.name, w)}
                          startPageKey="updates"
                          goTo={`/updates/weekly?summary=${row.summary_id}`}
                          place="Weekly summary · Updates"
                        />
                      ) : null}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
