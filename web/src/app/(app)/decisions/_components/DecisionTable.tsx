import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { dayWords } from "@/app/(app)/tasks/_lib/list";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { cn } from "@/lib/utils";
import type { DecisionRow } from "../_lib/data";
import {
  type AlertBadgeCount,
  ageText,
  dayText,
  daysBetween,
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
    <span className={cn("group/badge", BEHIND_TEXT)}>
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
          follows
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

/** When it was raised: "Today", "3 days ago". */
function ageWords(createdAt: string): string {
  const age = ageText(createdAt);
  return age === "Today" ? age : `${age} ago`;
}

/** The context, and what a delay costs, on the line under the decision (P:1469). */
function Why({ row }: { row: DecisionRow }) {
  const context = row.context?.trim();
  const impact = row.impact_if_delayed?.trim();
  if (!context && !impact) return null;
  return (
    <span className="text-muted-foreground line-clamp-3 text-xs wrap-anywhere">
      {[context, impact ? `If delayed: ${impact}` : null]
        .filter(Boolean)
        .join(" ")}
    </span>
  );
}

/**
 * The register (P:1469): what is to be decided and why, who raised it, who
 * decides, by when. Who a waiting decision is asked of has Mark decided in the
 * row; it opens the short form under it (`decide`). Everything else is on the
 * decision's page.
 */
export function DecisionTable({
  rows,
  remarks,
  alerts,
  today,
  caption,
  meId,
  decideHref,
  decide,
}: {
  rows: DecisionRow[];
  remarks: Map<string, RemarkKey>;
  alerts: Map<string, AlertBadgeCount>;
  today: string;
  caption: string;
  meId: string;
  /** The address with this decision's form open; null: with none. Only for who decides. */
  decideHref?: (id: string | null) => string;
  /** The open form and the decision it is for. */
  decide?: { id: string; form: ReactNode } | null;
}) {
  return (
    <Table label={caption} stack>
      <thead>
        <tr>
          <Th>Decision</Th>
          <Th>Raised by</Th>
          <Th>Decider</Th>
          <Th>Needed by</Th>
          <Th>Status</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const waits = row.status === "open" || row.status === "deferred";
          const mine = waits && row.decider?.id === meId;
          const isOpen = decide?.id === row.id;
          const words = waits
            ? dayWords(daysBetween(today, row.required_by))
            : null;
          return (
            <Fragment key={row.id}>
              <tr data-decision-id={row.id}>
                <Td l="Decision">
                  <span className="group/badge block">
                    <Link
                      href={`/decisions/${row.id}`}
                      className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                    >
                      {row.title}
                    </Link>{" "}
                    <DecisionBadges
                      row={row}
                      remark={remarks.get(row.id)}
                      alerts={alerts}
                    />
                  </span>
                  {row.brand ? (
                    <span className="text-muted-foreground block text-xs">
                      {row.brand.name}
                    </span>
                  ) : null}
                  <Why row={row} />
                </Td>
                <Td l="Raised by" className="whitespace-nowrap">
                  {row.owner?.name ?? "Someone"}
                  <span className="text-muted-foreground block text-xs">
                    {ageWords(row.created_at)}
                  </span>
                </Td>
                <Td l="Decider" className="whitespace-nowrap">
                  {row.decider?.name ?? "Not named"}
                </Td>
                <Td l="Needed by" className="whitespace-nowrap">
                  {words ? (
                    <span
                      title={dayText(row.required_by)}
                      className={
                        decisionOverdue(row, today)
                          ? "text-status-critical font-medium"
                          : undefined
                      }
                    >
                      {words}
                      {decisionOverdue(row, today) ? (
                        <span className="sr-only"> · overdue</span>
                      ) : null}
                    </span>
                  ) : (
                    <DecisionNeededBy row={row} today={today} />
                  )}
                </Td>
                <Td l="Status">
                  <span className="flex flex-wrap items-center gap-2">
                    {mine && decideHref && row.status === "open" ? null : (
                      <StatusChip
                        enumName="decision_status"
                        value={row.status}
                      />
                    )}
                    {mine && decideHref ? (
                      <Link
                        href={decideHref(isOpen ? null : row.id)}
                        scroll={false}
                        aria-expanded={isOpen}
                        className={buttonVariants({ size: "sm" })}
                      >
                        Mark decided
                        <span className="sr-only">: {row.title}</span>
                      </Link>
                    ) : null}
                  </span>
                </Td>
              </tr>
              {isOpen ? (
                <tr>
                  <td colSpan={5}>
                    <div className="bg-surface-2 rounded-lg p-4">
                      {decide?.form}
                    </div>
                  </td>
                </tr>
              ) : null}
            </Fragment>
          );
        })}
      </tbody>
    </Table>
  );
}
