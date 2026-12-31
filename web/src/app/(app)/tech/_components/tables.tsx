import Link from "next/link";
import { dayText } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { OpenRow } from "@/components/data/OpenRow";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import { formatDateTime, formatRupees } from "@/lib/format";
import type {
  Defect,
  Evaluation,
  Incident,
  Release,
  RowRights,
  TechProjectRow,
} from "../_lib/data";
import {
  DEFECT_LABEL,
  isOverdue,
  projectStepLabel,
  restoreText,
  targetText,
  techPlace,
} from "../_lib/model";
import {
  daysWaited,
  LATE_AFTER_DAYS,
  nextProjectStep,
  sameProposal,
  type Proposal,
  type Values,
  waitsForApproval,
} from "../_lib/overview";
import { moveProject } from "../actions";
import { ApproveProposal } from "./ApproveProposal";
import {
  Head,
  LINK,
  projectHref,
  ProjectLink,
  RecordBadge,
  ROW_ACTIONS,
} from "./parts";
import { StepButtons } from "./TechForm";

/**
 * The five lists of /ai and /tech; on a phone every row is a block. `scoped`
 * leaves the project out: the page is about one.
 */

const MUTED = "text-muted-foreground block text-xs";

/** What a project's row knows besides the project. */
export interface ProjectRows {
  rows: readonly TechProjectRow[];
  alerts: ReadonlyMap<string, AlertBadgeCount>;
  /** Null: could not be asked, so no buttons show. */
  rights: ReadonlyMap<string, RowRights> | null;
  proposals: ReadonlyMap<string, Proposal>;
  /** Undefined: the person reads no values, so there is no column. Null: not loaded. */
  values: Values | null | undefined;
  today: string;
}

/** The value in words; one that is missing, hidden or not loaded says which (G-10). */
function valueText(id: string, values: Values | null): string {
  if (values === null) return "Not loaded";
  if (!values.has(id)) return "Not shown";
  return formatRupees(values.get(id), {
    paise: "never",
    missing: "No value recorded",
  });
}

function approverText(row: TechProjectRow): string {
  return (
    row.approver?.name ??
    (row.approver_id ? "someone you cannot see" : "no approver named")
  );
}

/** "6 days · Arjun K.", red from the fifth day (P:1402). */
function Waiting({ row, today }: { row: TechProjectRow; today: string }) {
  if (!waitsForApproval(row))
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="sr-only">Not waiting</span>
      </>
    );
  const days = daysWaited(row.waiting_since, today);
  const words =
    days === null
      ? "Since when is not recorded"
      : days === 0
        ? "Since today"
        : `${days} ${days === 1 ? "day" : "days"}`;
  return (
    <span
      data-waiting-days={days ?? ""}
      className={
        days !== null && days >= LATE_AFTER_DAYS
          ? "text-status-critical font-medium"
          : undefined
      }
    >
      {words} · {approverText(row)}
    </span>
  );
}

/** The projects (P:1402): what waits for approval on top, and the next step in the row. */
export function ProjectTable({
  rows,
  alerts,
  rights,
  proposals,
  values,
  today,
}: ProjectRows) {
  return (
    <Table label="Projects" stack>
      <thead>
        <tr>
          <Th>ID</Th>
          <Th>Brand</Th>
          <Th>Project</Th>
          <Th>Step</Th>
          <Th>Waiting</Th>
          <Th>Health</Th>
          <Th>Target end</Th>
          {values === undefined ? null : <Th num>Value</Th>}
          <Th>
            <span className="sr-only">Next step and remarks</span>
          </Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const href = projectHref(row.code);
          const may = rights?.get(row.id);
          const next = may?.edit ? nextProjectStep(row) : null;
          const read = proposals.get(row.id);
          const proposal = may?.decide && sameProposal(row, read) ? read : null;
          const kind = enumLabel("project_kind", row.kind);
          const brand = brandText(row.brand_id, row.brand?.name ?? null);
          const owner = row.owner?.name ?? "Not set";
          return (
            <OpenRow key={row.id} data-project-code={row.code}>
              <Td l="ID" className="whitespace-nowrap">
                <Link
                  href={href}
                  data-open-row=""
                  className={`font-medium tabular-nums ${LINK}`}
                >
                  {row.code}
                </Link>
              </Td>
              <Td l="Brand">{brand}</Td>
              <Td l="Project" className="sm:min-w-44">
                {row.name}
                <span className={MUTED}>
                  {[
                    kind,
                    // The page is the branch: its one department has no need to be named again.
                    row.department || row.unit ? null : "No team set",
                    row.owner?.name ?? "No owner set",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className={MUTED}>
                  Documentation{" "}
                  {row.docs_complete ? "complete" : "not confirmed"}
                </span>
              </Td>
              <Td l="Step">
                <StatusChip enumName="project_status" value={row.status} />
                {row.status === "awaiting_approval" && row.approved_at ? (
                  <span className={MUTED}>approved, not sent</span>
                ) : null}
              </Td>
              <Td l="Waiting">
                <Waiting row={row} today={today} />
              </Td>
              <Td l="Health">
                {row.health ? (
                  <StatusChip enumName="health" value={row.health} />
                ) : (
                  "Not reviewed"
                )}
              </Td>
              <Td l="Target end" className="whitespace-nowrap">
                {dayText(row.target_end_on)}
              </Td>
              {values === undefined ? null : (
                <Td l="Value" num>
                  {valueText(row.id, values)}
                </Td>
              )}
              <Td>
                <div className={ROW_ACTIONS}>
                  {row.status === "awaiting_approval" ? (
                    <ApproveProposal
                      id={row.id}
                      code={row.code}
                      href={`${href}#approval`}
                      proposal={proposal}
                      facts={[
                        ["Kind", kind],
                        ["Brand", brand],
                        ["Owner", owner],
                        ...(values === null
                          ? [["Value", "Not loaded"] as const]
                          : values?.has(row.id)
                            ? [["Value", valueText(row.id, values)] as const]
                            : []),
                      ]}
                      value={
                        values === null
                          ? "not_loaded"
                          : values?.has(row.id)
                            ? "shown"
                            : "hidden"
                      }
                    />
                  ) : null}
                  {may?.decide && !proposal ? (
                    <Link href={`${href}#approval`} className={LINK}>
                      Decide on the proposal
                    </Link>
                  ) : null}
                  {next ? (
                    <StepButtons
                      action={moveProject}
                      label={`Move ${row.code}`}
                      id={row.id}
                      from={row.status}
                      steps={[
                        {
                          to: next,
                          label: projectStepLabel(row.status, next),
                        },
                      ]}
                    />
                  ) : null}
                  <ThreadBadge
                    recordType="project"
                    recordId={row.id}
                    label={`${row.code} · ${row.name}`}
                    startPageKey={techPlace(row.unit?.code).key}
                    goTo={href}
                  />
                  <AlertBadge label={row.code} count={alerts.get(row.id)} />
                </div>
              </Td>
            </OpenRow>
          );
        })}
      </tbody>
    </Table>
  );
}

/** A table is named apart from the section it stands in. */
const listName = (name: string, scoped: boolean) =>
  scoped ? `${name} of this project` : name;

const projectHead = (scoped: boolean) => (scoped ? [] : ["Project"]);

export function DefectTable({
  rows,
  today,
  scoped = false,
}: {
  rows: readonly Defect[];
  today: string;
  scoped?: boolean;
}) {
  return (
    <Table label={listName("Defects", scoped)} stack>
      <Head
        names={[
          "Defect",
          ...projectHead(scoped),
          "Severity",
          "Status",
          "Fixer",
          "Reported",
          "Fix by",
          "Remarks",
        ]}
      />
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} data-defect-id={row.id}>
            <Td l="Defect">
              <Link href={`/tech/defects/${row.id}`} className={LINK}>
                {row.title}
              </Link>
            </Td>
            {scoped ? null : (
              <Td l="Project">
                <ProjectLink project={row.project} />
              </Td>
            )}
            <Td l="Severity">
              <StatusChip enumName="severity" value={row.severity} />
            </Td>
            <Td l="Status">{DEFECT_LABEL[row.status]}</Td>
            <Td l="Fixer">{row.owner?.name ?? "Nobody yet"}</Td>
            <Td l="Reported" className="whitespace-nowrap">
              {dayText(row.reported_on)}
            </Td>
            <Td l="Fix by" className="whitespace-nowrap">
              {dayText(row.due_on)}
              {isOverdue(row, today) ? (
                <span className="text-status-critical font-medium">
                  {" "}
                  Overdue
                </span>
              ) : null}
            </Td>
            <Td className="group/badge">
              <RecordBadge
                kind="defects"
                id={row.id}
                project={row.project}
                label={row.title}
              />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function releaseOutcome(row: Release): string {
  const parts = [
    row.rolled_back ? "Rolled back" : "",
    row.caused_incident ? "Caused an incident" : "",
  ].filter(Boolean);
  return parts.length ? parts.join(", ") : "No problem recorded";
}

export function ReleaseTable({
  rows,
  scoped = false,
}: {
  rows: readonly Release[];
  scoped?: boolean;
}) {
  return (
    <Table label={listName("Releases", scoped)} stack>
      <Head
        names={[
          "Version",
          ...projectHead(scoped),
          "Released",
          "Outcome",
          "Remarks",
        ]}
      />
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} data-release-id={row.id}>
            <Td l="Version">
              <Link href={`/tech/releases/${row.id}`} className={LINK}>
                {row.version}
              </Link>
            </Td>
            {scoped ? null : (
              <Td l="Project">
                <ProjectLink project={row.project} />
              </Td>
            )}
            <Td l="Released" className="whitespace-nowrap">
              {formatDateTime(row.released_at)}
            </Td>
            <Td l="Outcome">{releaseOutcome(row)}</Td>
            <Td className="group/badge">
              <RecordBadge
                kind="releases"
                id={row.id}
                project={row.project}
                label={`Release ${row.version}`}
              />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function incidentName(row: Pick<Incident, "severity" | "started_at">) {
  return `${enumLabel("severity", row.severity)} incident, ${formatDateTime(row.started_at)}`;
}

export function IncidentTable({
  rows,
  scoped = false,
}: {
  rows: readonly Incident[];
  scoped?: boolean;
}) {
  return (
    <Table label={listName("Incidents", scoped)} stack>
      <Head
        names={[
          "Started",
          ...projectHead(scoped),
          "Severity",
          "Time to restore",
          "Release",
          "Cause",
          "Remarks",
        ]}
      />
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} data-incident-id={row.id}>
            <Td l="Started" className="whitespace-nowrap">
              <Link href={`/tech/incidents/${row.id}`} className={LINK}>
                {formatDateTime(row.started_at)}
              </Link>
            </Td>
            {scoped ? null : (
              <Td l="Project">
                <ProjectLink project={row.project} />
              </Td>
            )}
            <Td l="Severity">
              <StatusChip enumName="severity" value={row.severity} />
            </Td>
            <Td l="Time to restore">
              {restoreText(row.started_at, row.restored_at)}
            </Td>
            <Td l="Release">{row.release?.version ?? "None named"}</Td>
            <Td l="Cause">{row.cause ?? "Not recorded"}</Td>
            <Td className="group/badge">
              <RecordBadge
                kind="incidents"
                id={row.id}
                project={row.project}
                label={incidentName(row)}
              />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

export function EvaluationTable({
  rows,
  scoped = false,
  label = "Evaluations",
}: {
  rows: readonly Evaluation[];
  scoped?: boolean;
  label?: string;
}) {
  return (
    <Table label={label} stack>
      <Head
        names={[
          "Metric",
          ...projectHead(scoped),
          "Result",
          "Target",
          "Against the target",
          "Release",
          "Run",
          "Remarks",
        ]}
      />
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} data-evaluation-id={row.id}>
            <Td l="Metric">
              <Link href={`/tech/evaluations/${row.id}`} className={LINK}>
                {row.metric}
              </Link>
            </Td>
            {scoped ? null : (
              <Td l="Project">
                <ProjectLink project={row.project} />
              </Td>
            )}
            <Td l="Result" className="tabular-nums">
              {row.value}
            </Td>
            <Td l="Target" className="tabular-nums">
              {row.target ?? "Not set"}
            </Td>
            <Td l="Against the target">{targetText(row.value, row.target)}</Td>
            <Td l="Release">{row.release?.version ?? "None named"}</Td>
            <Td l="Run" className="whitespace-nowrap">
              {formatDateTime(row.run_at)}
            </Td>
            <Td className="group/badge">
              <RecordBadge
                kind="evaluations"
                id={row.id}
                project={row.project}
                label={`Evaluation of ${row.metric}`}
              />
            </Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
