import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type DepartmentRow, loadDepartments, type UpdateState } from "./data";
import { type HomeContext, updateWords } from "./model";
import { HomeSection, NotLoaded } from "./parts";

const SMALL = "text-muted-foreground text-[13px]";

/** How today's daily update of somebody stands, and the day of their last one (P:1296). */
export function LastUpdate({
  state,
  last,
  now,
}: {
  state: UpdateState | null;
  last: string | null;
  now: Date;
}) {
  const { text, late } = updateWords(state);
  // Nothing to say of a day for whoever writes none, or whose updates are not shown here.
  const day =
    last !== null
      ? `Last ${formatDate(last, { now })}`
      : state === "missing" || state === "due"
        ? "None so far"
        : null;
  return (
    <>
      <span className={cn(late && "text-status-critical")}>{text}</span>
      {day && state !== "submitted" && state !== "late" ? (
        <span className={cn(SMALL, "block")}>{day}</span>
      ) : null}
    </>
  );
}

/** A count that is red once there is one. */
export const Late = ({ n }: { n: number }) => (
  <span className={cn(n > 0 && "text-status-critical")}>{n}</span>
);

/** Each department with its lead and its work (P:1293), on the home and on /departments. */
export function DepartmentTable({
  rows,
  now,
}: {
  rows: readonly DepartmentRow[];
  now: Date;
}) {
  return (
    <>
      <Table label="Departments and their work" stack>
        <thead>
          <tr>
            <Th>Department</Th>
            <Th>Lead</Th>
            <Th num>Open</Th>
            <Th num>Overdue</Th>
            <Th num>Blocked</Th>
            <Th>Last update</Th>
            <Th>Health</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-department={row.code}>
              <Td l="Department">
                <span className="font-medium">{row.name}</span>
                <span className={cn(SMALL, "block")}>{row.unit_name}</span>
              </Td>
              <Td l="Lead">
                {row.lead_id ? (
                  (row.lead_name ?? "Not shown to you")
                ) : (
                  <span className={SMALL}>To confirm</span>
                )}
              </Td>
              <Td l="Open" num>
                {row.open}
              </Td>
              <Td l="Overdue" num>
                <Late n={row.overdue} />
              </Td>
              <Td l="Blocked" num>
                {row.blocked}
              </Td>
              <Td l="Last update">
                <LastUpdate
                  state={row.update_state}
                  last={row.last_update}
                  now={now}
                />
              </Td>
              <Td l="Health">
                <StatusChip enumName="health" value={row.health} />
              </Td>
            </tr>
          ))}
        </tbody>
      </Table>
      <p className={SMALL}>
        Last update is the lead&apos;s. Health counts overdue and blocked tasks
        together: 3 or more is red, 1 or 2 amber, none green.
      </p>
    </>
  );
}

/** "Department gaps" on the homes of those who oversee several (P:1274). */
export async function DepartmentGaps({ ctx }: { ctx: HomeContext }) {
  const me = await requireMe();
  // A Team Lead has one; its numbers are the strip at the top.
  if (me.role === "team_lead") return null;
  const rows = await loadDepartments();
  if (rows?.length === 0) return null;
  return (
    <HomeSection
      id="departments"
      title="Department gaps"
      card={!rows}
      seeAll={{ href: "/departments", label: "Departments" }}
    >
      {rows ? (
        <DepartmentTable rows={rows} now={ctx.now} />
      ) : (
        <NotLoaded what="The departments" />
      )}
    </HomeSection>
  );
}
