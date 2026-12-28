import Link from "next/link";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import {
  type AlertBadgeCount,
  dayText,
  remarkKey,
} from "@/app/(app)/decisions/_lib/registers";
import { AlertBadge } from "../_shared/AlertBadge";
import { blockerLabel, type BlockerRow, blockerState } from "./BlockerData";

/** Where the blocker belongs: task, else project, else brand. */
export function BlockerScope({ row }: { row: BlockerRow }) {
  if (row.task) {
    return (
      <Link
        href={`/tasks/${encodeURIComponent(row.task.key)}`}
        className="text-link underline-offset-4 hover:underline"
      >
        {row.task.key}
      </Link>
    );
  }
  if (row.project) {
    return (
      <Link
        href={`/projects/${encodeURIComponent(row.project.code)}`}
        className="text-link underline-offset-4 hover:underline"
      >
        {row.project.name}
      </Link>
    );
  }
  return <span>{row.brand?.name ?? "Internal"}</span>;
}

/** The remark badge of a blocker: on its task, project or brand, anchored to the blocker. */
export function BlockerBadges({
  row,
  alerts,
}: {
  row: BlockerRow;
  alerts: Map<string, AlertBadgeCount>;
}) {
  const key = remarkKey({
    anchorKind: "blocker",
    id: row.id,
    taskId: row.task?.id,
    projectId: row.project?.id,
    brand: row.brand,
    page: "tasks",
  });
  const label = blockerLabel(row);
  return (
    <span className="group/badge inline-flex items-center gap-1">
      <ThreadBadge
        recordType={key.recordType}
        recordId={key.recordId}
        pageKey={key.pageKey}
        anchor={key.anchor}
        label={label}
        startPageKey={key.startPageKey}
        goTo={`/blockers/${row.id}`}
        place="Blockers"
      />
      <AlertBadge label={label} count={alerts.get(row.id)} />
    </span>
  );
}

/**
 * The state words of an open blocker (P1-T13 blocker_unowned: owner, next
 * action and review date; overdue past its needed-by date). In words, never
 * colour alone.
 */
export function BlockerStateText({
  row,
  today,
}: {
  row: BlockerRow;
  today: string;
}) {
  const state = blockerState(row, today);
  const parts: { text: string; critical: boolean }[] = [];
  if (state.missing.length > 0) {
    parts.push({ text: `Missing ${state.missing.join(", ")}`, critical: true });
  }
  if (state.overdue) parts.push({ text: "Overdue", critical: true });
  if (state.reviewDue) parts.push({ text: "Review due", critical: false });
  if (parts.length === 0) {
    return <span className="text-muted-foreground">On track</span>;
  }
  return (
    <span className="flex flex-col gap-0.5">
      {parts.map((part) => (
        <span
          key={part.text}
          className={
            part.critical
              ? "text-status-critical font-medium"
              : "text-status-attention"
          }
        >
          {part.text}
        </span>
      ))}
    </span>
  );
}

export function BlockerTable({
  rows,
  alerts,
  today,
  caption,
}: {
  rows: BlockerRow[];
  alerts: Map<string, AlertBadgeCount>;
  today: string;
  caption: string;
}) {
  return (
    <Table label={caption} stack>
      <thead>
        <tr>
          <Th>What it stops</Th>
          <Th>On</Th>
          <Th>Status</Th>
          <Th>Severity</Th>
          <Th>Owner</Th>
          <Th>Age</Th>
          <Th>Needed by</Th>
          <Th>State</Th>
          <Th>
            <span className="sr-only">Remarks and alerts</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const state = blockerState(row, today);
          return (
            <tr key={row.id} data-blocker-id={row.id}>
              <Td l="What it stops">
                <Link
                  href={`/blockers/${row.id}`}
                  className="text-link font-medium underline-offset-4 hover:underline"
                >
                  {row.impact?.trim() || "Blocker with no impact written"}
                </Link>
                <span className="text-muted-foreground block text-xs">
                  Raised by {row.raised_by?.name ?? "someone"}
                </span>
              </Td>
              <Td l="On" className="whitespace-nowrap">
                <BlockerScope row={row} />
              </Td>
              <Td l="Status">
                <StatusChip enumName="blocker_status" value={row.status} />
              </Td>
              <Td l="Severity">
                <StatusChip enumName="severity" value={row.severity} />
              </Td>
              <Td l="Owner">
                {row.owner ? (
                  row.owner.name
                ) : (
                  <span className="text-status-critical font-medium">
                    No owner
                  </span>
                )}
              </Td>
              <Td l="Age" className="whitespace-nowrap tabular-nums">
                {state.ageDays === 0
                  ? "Today"
                  : state.ageDays === 1
                    ? "1 day"
                    : `${state.ageDays} days`}
              </Td>
              <Td l="Needed by" className="whitespace-nowrap">
                {dayText(row.required_by)}
              </Td>
              <Td l="State">
                <BlockerStateText row={row} today={today} />
              </Td>
              <Td>
                <BlockerBadges row={row} alerts={alerts} />
              </Td>
            </tr>
          );
        })}
      </tbody>
    </Table>
  );
}
