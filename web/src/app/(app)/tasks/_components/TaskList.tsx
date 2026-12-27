import Link from "next/link";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { SortHead } from "@/components/data/SortHead";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import type { EnumValue } from "@/lib/enums";
import { formatDateTime, MISSING } from "@/lib/format";
import type { Sort } from "@/lib/sort";
import { AlertBadge } from "../_shared/AlertBadge";
import type { AlertBadgeCount } from "../_shared/alert-badges";
import { brandText } from "../_lib/access";
import type { TaskListRow, TaskSort } from "../_lib/data";
import { isOpenStatus, type TaskStatus } from "../_lib/moves";

/** Effort as docs and the spec name it, with its KPI weight (spec enum effort: 1, 2, 3, 5, 8). */
export const EFFORT_LABEL: Readonly<Record<EnumValue<"effort">, string>> = {
  xs: "XS (1)",
  s: "S (2)",
  m: "M (3)",
  l: "L (5)",
  xl: "XL (8)",
};

export function taskLabel(row: Pick<TaskListRow, "key" | "title">): string {
  return `${row.key} · ${row.title}`;
}

function Due({ row, now }: { row: TaskListRow; now: Date }) {
  const overdue =
    isOpenStatus(row.status) && new Date(row.due_at).getTime() < now.getTime();
  return (
    <span className={overdue ? "text-status-critical font-medium" : undefined}>
      {formatDateTime(row.due_at, { now })}
      {overdue ? " · overdue" : ""}
    </span>
  );
}

function Badges({
  row,
  alerts,
}: {
  row: TaskListRow;
  alerts: Map<string, AlertBadgeCount>;
}) {
  return (
    <span className="group/badge inline-flex items-center gap-1">
      <ThreadBadge
        recordType="task"
        recordId={row.id}
        label={taskLabel(row)}
        startPageKey="tasks"
        goTo={`/tasks/${encodeURIComponent(row.key)}`}
      />
      <AlertBadge label={row.key} count={alerts.get(row.id)} />
    </span>
  );
}

export interface TaskListProps {
  rows: TaskListRow[];
  alerts: Map<string, AlertBadgeCount>;
  now: Date;
  caption: string;
}

/** The task table (docs/09 §5 DataTable layout: 36 px rows, a badge column). */
export function TaskTable({
  rows,
  alerts,
  now,
  caption,
  sort,
  sortHref,
}: TaskListProps & {
  sort: Sort<TaskSort> | null;
  sortHref: (sort: string) => string;
}) {
  const head = (label: string, column: TaskSort) => (
    <SortHead label={label} column={column} sort={sort} href={sortHref} />
  );
  return (
    <ScrollRegion label={caption} className="rounded-xl border">
      <table className="w-full text-[13px]" aria-label={caption}>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {head("Key", "key")}
            {head("Task", "title")}
            {head("Status", "status")}
            <th scope="col" className="px-3 py-2 font-medium">
              Assignee
            </th>
            {head("Due (IST)", "due")}
            {head("Priority", "priority")}
            <th scope="col" className="px-3 py-2 font-medium">
              Brand
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              <span className="sr-only">Remarks and alerts</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-task-key={row.key} className="h-9 border-t">
              <td className="px-3 py-1.5 font-medium whitespace-nowrap tabular-nums">
                <Link
                  href={`/tasks/${encodeURIComponent(row.key)}`}
                  className="text-link underline-offset-4 hover:underline"
                >
                  {row.key}
                </Link>
              </td>
              <td className="max-w-md px-3 py-1.5">{row.title}</td>
              <td className="px-3 py-1.5">
                <StatusChip enumName="task_status" value={row.status} />
              </td>
              <td className="px-3 py-1.5">{row.assignee?.name ?? MISSING}</td>
              <td className="px-3 py-1.5 whitespace-nowrap tabular-nums">
                <Due row={row} now={now} />
              </td>
              <td className="px-3 py-1.5">
                <StatusChip enumName="priority" value={row.priority} />
              </td>
              <td className="px-3 py-1.5">
                {brandText(row.brand_id, row.brand)}
              </td>
              <td className="px-3 py-1.5">
                <Badges row={row} alerts={alerts} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}

const BOARD_COLUMNS: readonly { label: string; statuses: TaskStatus[] }[] = [
  { label: "To start", statuses: ["draft", "assigned", "acknowledged"] },
  { label: "In progress", statuses: ["in_progress", "changes_requested"] },
  { label: "Blocked", statuses: ["blocked"] },
  { label: "In review", statuses: ["submitted", "under_review"] },
  { label: "Done", statuses: ["approved", "closed", "cancelled"] },
];

/** The board: one column per stage of docs/02 F8. Cards are links (keyboard reachable). */
export function TaskBoard({ rows, alerts, now, caption }: TaskListProps) {
  return (
    <div
      aria-label={caption}
      role="region"
      className="grid grid-cols-1 gap-3 md:grid-cols-5"
    >
      {BOARD_COLUMNS.map((column) => {
        const cards = rows.filter((row) =>
          column.statuses.includes(row.status),
        );
        return (
          <section
            key={column.label}
            aria-label={`${column.label}, ${cards.length}`}
            className="bg-muted/30 flex flex-col gap-2 rounded-xl p-2"
          >
            <h2 className="text-muted-foreground px-1 text-xs font-semibold">
              {column.label}{" "}
              <span className="tabular-nums">{cards.length}</span>
            </h2>
            {cards.length === 0 ? (
              <p className="text-muted-foreground px-1 text-xs">
                Nothing here.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cards.map((row) => (
                  <li
                    key={row.id}
                    data-task-key={row.key}
                    className="bg-card flex flex-col gap-1 rounded-lg border p-2 text-[13px]"
                  >
                    <Link
                      href={`/tasks/${encodeURIComponent(row.key)}`}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      <span className="tabular-nums">{row.key}</span>{" "}
                      {row.title}
                    </Link>
                    <span className="flex flex-wrap items-center gap-1">
                      <StatusChip enumName="task_status" value={row.status} />
                      <Badges row={row} alerts={alerts} />
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {row.assignee?.name ?? MISSING} ·{" "}
                      <Due row={row} now={now} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
