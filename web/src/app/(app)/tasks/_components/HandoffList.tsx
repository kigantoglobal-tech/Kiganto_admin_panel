import Link from "next/link";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import {
  type AlertBadgeCount,
  ageText,
  dayText,
  remarkKey,
} from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "../_lib/access";
import { AlertBadge } from "../_shared/AlertBadge";
import { handoffLabel, type HandoffRow, handoffState } from "./HandoffData";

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
    <ScrollRegion label={caption} className="rounded-xl border">
      <table className="w-full text-[13px]" aria-label={caption}>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Handoff
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Brand
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Status
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              With
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Agreed date
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Age
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Task
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              <span className="sr-only">Remarks and alerts</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const state = handoffState(row, today);
            return (
              <tr
                key={row.id}
                data-handoff-id={row.id}
                className="h-9 border-t align-top"
              >
                <td className="px-3 py-1.5">
                  <Link
                    href={`/handoffs/${row.id}`}
                    className="text-link font-medium underline-offset-4 hover:underline"
                  >
                    {handoffLabel(row)}
                  </Link>
                  <span className="text-muted-foreground block text-xs">
                    Asked by {row.requested_by?.name ?? "someone"}
                  </span>
                </td>
                <td className="px-3 py-1.5">
                  {brandText(row.brand_id, row.brand?.name ?? null)}
                </td>
                <td className="px-3 py-1.5">
                  <StatusChip enumName="handoff_status" value={row.status} />
                </td>
                <td className="px-3 py-1.5">{state.nextOwner}</td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  <HandoffDue row={row} today={today} />
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">
                  {ageText(row.created_at)}
                </td>
                <td className="px-3 py-1.5 whitespace-nowrap">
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
                </td>
                <td className="px-3 py-1.5">
                  <HandoffBadges row={row} alerts={alerts} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
