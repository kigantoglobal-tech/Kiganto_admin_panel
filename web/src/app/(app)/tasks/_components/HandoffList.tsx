import Link from "next/link";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import {
  type AlertBadgeCount,
  ageText,
  dayText,
  remarkKey,
} from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "../_lib/access";
import { AlertBadge } from "../_shared/AlertBadge";
import {
  adAsked,
  handoffLabel,
  type HandoffRow,
  handoffState,
} from "./HandoffData";

/**
 * The remark badge of a handoff: on its brand, else the Tasks page; anchored to
 * the handoff. Not on its task: the brief is written before there is one, and
 * would be lost from here when the task is made.
 */
export function HandoffBadges({
  row,
  alerts,
}: {
  row: HandoffRow;
  alerts: Map<string, AlertBadgeCount>;
}) {
  const key = remarkKey({
    anchorKind: "handoff",
    id: row.id,
    brand: row.brand,
    page: "tasks",
  });
  const label = `Handoff ${handoffLabel(row)}`;
  return (
    <span className="group/badge inline-flex items-center gap-1">
      <ThreadBadge
        recordType={key.recordType}
        recordId={key.recordId}
        pageKey={key.pageKey}
        anchor={key.anchor}
        label={label}
        startPageKey={key.startPageKey}
        goTo={`/handoffs/${row.id}`}
        place="Handoffs"
      />
      <AlertBadge label={label} count={alerts.get(row.id)} />
    </span>
  );
}

export function HandoffDue({ row, today }: { row: HandoffRow; today: string }) {
  const state = handoffState(row, today);
  return (
    <span
      className={state.overdue ? "text-status-critical font-medium" : undefined}
    >
      {dayText(row.due_on)}
      {state.overdue ? " · overdue" : ""}
    </span>
  );
}

export function HandoffTable({
  rows,
  alerts,
  today,
  caption,
}: {
  rows: HandoffRow[];
  alerts: Map<string, AlertBadgeCount>;
  today: string;
  caption: string;
}) {
  return (
    <Table label={caption} stack>
      <thead>
        <tr>
          <Th>Handoff</Th>
          <Th>Brand</Th>
          <Th>Status</Th>
          <Th>With</Th>
          <Th>Agreed date</Th>
          <Th>Age</Th>
          <Th>Task</Th>
          <Th>
            <span className="sr-only">Remarks and alerts</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const state = handoffState(row, today);
          return (
            <tr key={row.id} data-handoff-id={row.id}>
              <Td l="Handoff">
                <Link
                  href={`/handoffs/${row.id}`}
                  className="text-link font-medium underline-offset-4 hover:underline"
                >
                  {handoffLabel(row)}
                </Link>
                {row.ad ? (
                  <span className="block text-xs wrap-anywhere">
                    {adAsked(row.ad)}
                  </span>
                ) : null}
                <span className="text-muted-foreground block text-xs">
                  Asked by {row.requested_by?.name ?? "someone"}
                </span>
              </Td>
              <Td l="Brand">
                {brandText(row.brand_id, row.brand?.name ?? null)}
              </Td>
              <Td l="Status">
                <StatusChip enumName="handoff_status" value={row.status} />
              </Td>
              <Td l="With">{state.nextOwner}</Td>
              <Td l="Agreed date" className="whitespace-nowrap">
                <HandoffDue row={row} today={today} />
              </Td>
              <Td l="Age" className="whitespace-nowrap">
                {ageText(row.created_at)}
              </Td>
              <Td l="Task" className="whitespace-nowrap">
                {row.task ? (
                  <Link
                    href={`/tasks/${encodeURIComponent(row.task.key)}`}
                    className="text-link underline-offset-4 hover:underline"
                  >
                    {row.task.key}
                  </Link>
                ) : (
                  <span className="text-muted-foreground">
                    {row.task_id ? "Hidden from you" : "No task yet"}
                  </span>
                )}
              </Td>
              <Td>
                <HandoffBadges row={row} alerts={alerts} />
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
