import Link from "next/link";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { DecisionRow } from "../_lib/data";
import {
  type AlertBadgeCount,
  ageText,
  dayText,
  type RemarkKey,
} from "../_lib/registers";

export function decisionOverdue(
  row: Pick<DecisionRow, "status" | "required_by">,
  today: string,
) {
  // A deferred one waits until its new day, as the alert decision_overdue does.
  return (
    (row.status === "open" || row.status === "deferred") &&
    row.required_by < today
  );
}

export function DecisionBadges({
  row,
  remark,
  alerts,
}: {
  row: DecisionRow;
  remark: RemarkKey | undefined;
  alerts: Map<string, AlertBadgeCount>;
}) {
  return (
    <span className="group/badge inline-flex items-center gap-1">
      {remark ? (
        <ThreadBadge
          recordType={remark.recordType}
          recordId={remark.recordId}
          pageKey={remark.pageKey}
          anchor={remark.anchor}
          label={`Decision: ${row.title}`}
          startPageKey={remark.startPageKey}
          goTo={`/decisions/${row.id}`}
          place="Decisions"
        />
      ) : null}
      <AlertBadge label={`Decision: ${row.title}`} count={alerts.get(row.id)} />
    </span>
  );
}

export function DecisionNeededBy({
  row,
  today,
}: {
  row: DecisionRow;
  today: string;
}) {
  const overdue = decisionOverdue(row, today);
  return (
    <span className={overdue ? "text-status-critical font-medium" : undefined}>
      {dayText(row.required_by)}
      {overdue ? " · overdue" : ""}
    </span>
  );
}

export function DecisionTable({
  rows,
  remarks,
  alerts,
  today,
  caption,
}: {
  rows: DecisionRow[];
  remarks: Map<string, RemarkKey>;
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
              Decision needed
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Status
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Decider
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Raised by
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Needed by
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Age
            </th>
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
            <tr
              key={row.id}
              data-decision-id={row.id}
              className="h-9 border-t align-top"
            >
              <td className="max-w-md px-3 py-1.5">
                <Link
                  href={`/decisions/${row.id}`}
                  className="text-link font-medium underline-offset-4 hover:underline"
                >
                  {row.title}
                </Link>
              </td>
              <td className="px-3 py-1.5">
                <StatusChip enumName="decision_status" value={row.status} />
              </td>
              <td className="px-3 py-1.5">
                {row.decider?.name ?? "Not named"}
              </td>
              <td className="px-3 py-1.5">{row.owner?.name ?? "Someone"}</td>
              <td className="px-3 py-1.5 whitespace-nowrap">
                <DecisionNeededBy row={row} today={today} />
              </td>
              <td className="px-3 py-1.5 whitespace-nowrap">
                {ageText(row.created_at)}
              </td>
              <td className="px-3 py-1.5">{row.brand?.name ?? "No brand"}</td>
              <td className="px-3 py-1.5">
                <DecisionBadges
                  row={row}
                  remark={remarks.get(row.id)}
                  alerts={alerts}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollRegion>
  );
}
