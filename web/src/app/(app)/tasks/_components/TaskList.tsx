import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { SortHead } from "@/components/data/SortHead";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel, type EnumValue } from "@/lib/enums";
import { formatDateTime, MISSING } from "@/lib/format";
import type { Sort } from "@/lib/sort";
import { AlertBadge } from "../_shared/AlertBadge";
import type { AlertBadgeCount } from "../_shared/alert-badges";
import { brandText } from "../_lib/access";
import type { TaskListRow } from "../_lib/data";
import { checkWords, dueWords, type TaskSort } from "../_lib/list";
import { isOpenStatus, type TaskStatus } from "../_lib/moves";
import { OpenRow } from "@/components/data/OpenRow";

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

/** Due in words. The word "overdue" is read out, and written where the day alone does not say it. */
export function Due({
  row,
  now,
}: {
  row: Pick<TaskListRow, "status" | "due_at">;
  now: Date;
}) {
  const overdue =
    isOpenStatus(row.status) && new Date(row.due_at).getTime() < now.getTime();
  const words = dueWords(row.due_at, now);
  return (
    <time
      dateTime={row.due_at}
      title={`${formatDateTime(row.due_at, { now })} IST`}
      className={overdue ? "text-status-critical font-medium" : undefined}
    >
      {words}
      {overdue ? (
        <span className={words.startsWith("Today") ? undefined : "sr-only"}>
          {" "}
          · overdue
        </span>
      ) : null}
    </time>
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
    <span className={BEHIND_TEXT}>
      <ThreadBadge
        recordType="task"
        recordId={row.id}
        label={taskLabel(row)}
        startPageKey="tasks"
        goTo={`/tasks/${encodeURIComponent(row.key)}`}
        follows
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

/**
 * The task table (P:1231): ID, task with department, brand and priority under
 * it, owner, due and status. On a phone every row is a block. A click opens
 * the row in its place (`openHref`), the ID leads to the task's page.
 */
export function TaskTable({
  rows,
  alerts,
  now,
  caption,
  sort = null,
  sortHref,
  openHref,
  openKey = null,
  opened,
  checking = false,
}: TaskListProps & {
  /** Other people's work: say by when it has to be checked. */
  checking?: boolean;
  sort?: Sort<TaskSort> | null;
  /** Without it the heads do not sort. */
  sortHref?: (sort: string) => string;
  /** The address with this row open; null: with none. Without it the title leads to the task's page. */
  openHref?: (key: string | null) => string;
  openKey?: string | null;
  /** What stands under the open row (TaskOpened). */
  opened?: ReactNode;
}) {
  const head = (label: string, column: TaskSort) =>
    sortHref ? (
      <SortHead label={label} column={column} sort={sort} href={sortHref} />
    ) : (
      <Th>{label}</Th>
    );
  return (
    <Table label={caption} stack>
      <thead>
        <tr>
          {head("ID", "key")}
          {head("Task", "title")}
          <Th>Owner</Th>
          {head("Due", "due")}
          {head("Status", "status")}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const page = `/tasks/${encodeURIComponent(row.key)}`;
          const isOpen = openKey === row.key && Boolean(opened);
          const cells = (
            <>
              <Td l="ID" className="whitespace-nowrap">
                <Link
                  href={page}
                  className="text-muted-foreground font-mono text-[12.5px] underline-offset-4 hover:underline"
                >
                  {row.key}
                </Link>
              </Td>
              <Td l="Task">
                <span className="group/badge block">
                  <Link
                    href={openHref ? openHref(isOpen ? null : row.key) : page}
                    scroll={!openHref}
                    data-open-row={openHref ? "" : undefined}
                    aria-expanded={openHref ? isOpen : undefined}
                    className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                  >
                    {row.title}
                  </Link>{" "}
                  <Badges row={row} alerts={alerts} />
                </span>
                <span className="text-muted-foreground block text-xs">
                  {[
                    row.department,
                    brandText(row.brand_id, row.brand),
                    `${enumLabel("priority", row.priority)} priority`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                {checking && checkWords(row, now) ? (
                  <span className="text-muted-foreground block text-xs">
                    {checkWords(row, now)}
                  </span>
                ) : null}
              </Td>
              <Td l="Owner" className="whitespace-nowrap">
                {row.assignee?.name ?? MISSING}
              </Td>
              <Td l="Due" className="whitespace-nowrap">
                <Due row={row} now={now} />
              </Td>
              <Td l="Status">
                <StatusChip enumName="task_status" value={row.status} />
              </Td>
            </>
          );
          return (
            <Fragment key={row.id}>
              {openHref ? (
                <OpenRow data-task-key={row.key}>{cells}</OpenRow>
              ) : (
                <tr data-task-key={row.key}>{cells}</tr>
              )}
              {isOpen ? (
                <tr>
                  <td colSpan={5}>{opened}</td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </Table>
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
                    className="group/badge bg-card flex flex-col gap-1 rounded-lg border p-2 text-[13px]"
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
