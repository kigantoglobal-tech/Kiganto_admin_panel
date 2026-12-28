import { enumLabel, isEnumValue } from "@/lib/enums";
import { formatDateTime, MISSING } from "@/lib/format";
import type { TaskDetail, TaskEventRow } from "../_lib/data";

const KIND_LABEL: Record<string, string> = {
  status: "Status",
  assignee: "Assignee",
  reviewer: "Reviewer",
  due_at: "Due date",
  priority: "Priority",
  comment_link: "Note",
  note: "Note",
};

function eventValue(
  kind: string,
  value: string | null,
  names: ReadonlyMap<string, string>,
): string {
  if (value === null || value === "") return MISSING;
  if (kind === "status" && isEnumValue("task_status", value))
    return enumLabel("task_status", value);
  if (kind === "priority" && isEnumValue("priority", value))
    return enumLabel("priority", value);
  if (kind === "assignee" || kind === "reviewer")
    return names.get(value) ?? "Someone you cannot see";
  if (kind === "due_at") {
    try {
      return formatDateTime(value);
    } catch {
      return value;
    }
  }
  return value;
}

/**
 * The history of a task (task_events), the newest first (P:1240): when and by
 * whom, then what. It ends with who filed it, unless older events are left out.
 */
export function TaskHistory({
  task,
  events,
  names,
  now,
  older = 0,
}: {
  task: Pick<TaskDetail, "created_at" | "assigner">;
  /** The newest first. */
  events: readonly TaskEventRow[];
  names: ReadonlyMap<string, string>;
  now: Date;
  /** How many older ones are not shown. */
  older?: number;
}) {
  return (
    <ol
      className="flex flex-col divide-y text-sm"
      aria-label="Task history, newest first"
    >
      {events.map((event) => (
        <li key={event.id} data-event-kind={event.kind} className="py-2">
          <p className="text-muted-foreground text-xs">
            {formatDateTime(event.at, { now })} ·{" "}
            {event.actor?.name ?? "The system"}
          </p>
          <p className="wrap-anywhere">
            {KIND_LABEL[event.kind] ?? event.kind}
            {event.kind === "comment_link" || event.kind === "note"
              ? null
              : `: ${eventValue(event.kind, event.from_value, names)} to ${eventValue(event.kind, event.to_value, names)}`}
            {event.note ? (
              <span className="text-muted-foreground"> · {event.note}</span>
            ) : null}
          </p>
        </li>
      ))}
      {older > 0 ? (
        <li className="text-muted-foreground py-2 text-xs">
          {older} older {older === 1 ? "change is" : "changes are"} on the
          task&apos;s page.
        </li>
      ) : (
        <li className="py-2">
          <p className="text-muted-foreground text-xs">
            {formatDateTime(task.created_at, { now })} ·{" "}
            {task.assigner?.name ?? MISSING}
          </p>
          <p>Filed and assigned</p>
        </li>
      )}
    </ol>
  );
}
