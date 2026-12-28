import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { Chip } from "@/components/data/Chip";
import { Table, Td, Th } from "@/components/data/Table";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { roleLabel, type Tone } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  FINISHED_DAYS,
  type JoinerRow,
  type JoinerStatus,
} from "./JoinersTable.data";
import { JOINER_STEPS } from "./JoinerSetupPanel.schema";

const STATUS: Readonly<Record<JoinerStatus, { text: string; tone: Tone }>> = {
  draft: { text: "Draft", tone: "attention" },
  submitted: { text: "Waiting for approval", tone: "attention" },
  created: { text: "Created", tone: "info" },
  signed_in: { text: "Signed in", tone: "info" },
  set_up: { text: "Set up", tone: "ok" },
};

/** While the side panel is open the list keeps its first three columns (P:291). */
const ASIDE = "group-has-[[data-joiner-panel]]/people:hidden";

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
      <Table label="Joiners" stack>
        <thead>
          <tr>
            <Th>Joiner</Th>
            <Th>Joining</Th>
            <Th>Status</Th>
            <Th className={ASIDE}>Checklist</Th>
            <Th className={ASIDE}>Get started</Th>
            <Th className={ASIDE}>Approvals</Th>
            <Th className={ASIDE}>
              <span className="sr-only">Remarks</span>
            </Th>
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
                  "group/badge",
                  row.id === selectedId && "bg-selected",
                )}
              >
                <Td>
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
                </Td>
                <Td
                  l="Joining"
                  className={cn(soon && "text-status-critical font-medium")}
                >
                  {formatDate(row.joiningOn, { missing: "Not set" })}
                  {soon ? (
                    <span className="block text-xs">
                      {row.status === "draft"
                        ? "Still a draft"
                        : "Not approved yet"}
                    </span>
                  ) : null}
                </Td>
                <Td l="Status" data-status={row.status}>
                  <Chip tone={STATUS[row.status].tone}>
                    {STATUS[row.status].text}
                  </Chip>
                </Td>
                <Td l="Checklist" className={ASIDE}>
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
                  ) : row.status === "draft" && row.step !== null ? (
                    <span className="text-muted-foreground">
                      Step {row.step} of {JOINER_STEPS.length}
                    </span>
                  ) : (
                    <AfterCreate />
                  )}
                </Td>
                <Td l="Get started" className={ASIDE}>
                  {row.steps ? (
                    `${row.steps.done}/${row.steps.total}`
                  ) : (
                    <AfterCreate />
                  )}
                </Td>
                <Td l="Approvals" className={ASIDE}>
                  {row.approvals ? (
                    row.approvals.pending > 0 ? (
                      `${row.approvals.pending} waiting${row.approvals.approver ? ` on ${row.approvals.approver}` : ""}`
                    ) : (
                      "None waiting"
                    )
                  ) : (
                    <AfterCreate />
                  )}
                </Td>
                <Td className={ASIDE}>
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
                </Td>
              </tr>
            );
          })}
        </tbody>
      </Table>
      <p className="text-muted-foreground -mt-6 text-[13px]">
        A joiner sheet stays a draft until Create. Create adds the person, their
        checklist, get-started steps and approvals in one go.{" "}
        <span>
          <FinishedNote count={finished} />
        </span>
      </p>
    </>
  );
}

function AfterCreate() {
  return <span className="text-muted-foreground">After Create</span>;
}

/** Nobody is left out without a word (G-10). */
function FinishedNote({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <>
      {count === 1 ? "1 joiner has" : `${count} joiners have`} finished
      everything and started over {FINISHED_DAYS} days ago: they are in the
      Employee master.
    </>
  );
}
