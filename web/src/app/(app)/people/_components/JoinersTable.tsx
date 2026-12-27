import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  FINISHED_DAYS,
  type JoinerRow,
  type JoinerStatus,
} from "./JoinersTable.data";

const STATUS_TEXT: Readonly<Record<JoinerStatus, string>> = {
  draft: "Draft",
  submitted: "Waiting for approval",
  created: "Created",
  signed_in: "Signed in",
  set_up: "Set up",
};

/** Days from today to the joining date (calendar days, IST dates). */
export function daysUntil(day: string | null, today: string): number | null {
  if (!day) return null;
  const a = Date.parse(`${today}T00:00:00Z`);
  const b = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

/** Red when it joins within 2 days and is still a draft or waiting for approval (docs/09 §8; the alert itself is joiner_setup_stale). */
export function joiningSoon(
  row: Pick<JoinerRow, "status" | "joiningOn">,
  today: string,
) {
  const d = daysUntil(row.joiningOn, today);
  return (
    (row.status === "draft" || row.status === "submitted") &&
    d !== null &&
    d <= 2
  );
}

/**
 * The Joiners tab (docs/09 §8): status, checklist, get-started and approval
 * progress per joiner. A row opens the side panel (the form for a draft, the
 * progress view after Create).
 */
export function JoinersTable({
  rows,
  finished = 0,
  departments,
  today,
  selectedId,
}: {
  rows: JoinerRow[];
  /** Joiners who are done and left out. */
  finished?: number;
  departments: { id: string; name: string }[];
  today: string;
  selectedId: string | null;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState title={finished > 0 ? "No open joiners" : "No joiners yet"}>
        New joiners appear here as soon as HR starts a joiner sheet.{" "}
        <FinishedNote count={finished} />
      </EmptyState>
    );
  }
  const dept = (id: string | null) =>
    departments.find((d) => d.id === id)?.name ?? null;
  return (
    <>
      <ScrollRegion label="Joiners" className="rounded-xl border">
        <table className="w-full text-[13px]" aria-label="Joiners">
          <thead className="bg-muted/40 text-muted-foreground text-left">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Name
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Joining
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Status
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Checklist
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Get started
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Approvals
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">Remarks</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const soon = joiningSoon(row, today);
              return (
                <tr
                  key={row.id}
                  data-joiner-row={row.id}
                  aria-current={row.id === selectedId ? "true" : undefined}
                  className={cn(
                    "group/badge h-9 border-t",
                    row.id === selectedId && "bg-selected",
                  )}
                >
                  <td className="px-3 py-1.5">
                    <Link
                      href={`/people?joiner=${row.id}`}
                      scroll={false}
                      className="font-medium underline-offset-4 hover:underline"
                    >
                      {row.name || "Unnamed joiner"}
                    </Link>
                    <span className="text-muted-foreground block text-xs">
                      {[
                        row.role ? roleLabel(row.role) : null,
                        dept(row.departmentId),
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Role not set"}
                    </span>
                  </td>
                  <td
                    className={cn(
                      "px-3 py-1.5",
                      soon && "text-status-critical font-medium",
                    )}
                  >
                    {formatDate(row.joiningOn, { missing: "Not set" })}
                    {soon ? (
                      <span className="block text-xs">Still a draft</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-1.5" data-status={row.status}>
                    {STATUS_TEXT[row.status]}
                  </td>
                  <td className="px-3 py-1.5">
                    {row.checklist ? (
                      <>
                        {row.checklist.done}/{row.checklist.total}
                        {row.checklist.next ? (
                          <span className="text-muted-foreground block text-xs">
                            Next: {row.checklist.next}
                            {row.checklist.nextOwner
                              ? ` (${row.checklist.nextOwner})`
                              : ""}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        After Create
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {row.steps ? (
                      `${row.steps.done}/${row.steps.total}`
                    ) : (
                      <span className="text-muted-foreground">
                        After Create
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {row.approvals ? (
                      row.approvals.pending > 0 ? (
                        `${row.approvals.pending} waiting${row.approvals.approver ? ` on ${row.approvals.approver}` : ""}`
                      ) : (
                        "None waiting"
                      )
                    ) : (
                      <span className="text-muted-foreground">
                        After Create
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {row.personId ? (
                      <ThreadBadge
                        recordType="person"
                        recordId={row.personId}
                        label={row.name}
                        startPageKey="people"
                        goTo={`/people?joiner=${row.id}`}
                        place="People · Joiners"
                      />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>
      {finished > 0 ? (
        <p className="text-muted-foreground mt-2 text-xs">
          <FinishedNote count={finished} />
        </p>
      ) : null}
    </>
  );
}

/** Nobody is left out without a word (G-10). */
function FinishedNote({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <>
      {count === 1 ? "1 joiner has" : `${count} joiners have`} finished
      everything and started over {FINISHED_DAYS} days ago: they are in the
      Directory.
    </>
  );
}
