import Link from "next/link";
import { dayText } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import type {
  Defect,
  Evaluation,
  Incident,
  Release,
  TechProject,
} from "../_lib/data";
import {
  DEFECT_LABEL,
  isOverdue,
  restoreText,
  targetText,
  techPlace,
} from "../_lib/model";
import {
  CELL,
  LINK,
  projectHref,
  ProjectLink,
  RecordBadge,
  Table,
} from "./parts";

/** The five lists of /ai and /tech. `scoped` leaves the project out: the page is about one. */

export function ProjectTable({
  rows,
  alerts,
}: {
  rows: readonly TechProject[];
  alerts: ReadonlyMap<string, AlertBadgeCount>;
}) {
  return (
    <Table
      label="Projects"
      head={[
        "Project",
        "Step",
        "Health",
        "Team",
        "Brand",
        "Owner",
        "Target end",
        "Documentation",
        "Remarks",
      ]}
    >
      {rows.map((row) => (
        <tr key={row.id} data-project-code={row.code} className="border-t">
          <td className={CELL}>
            <ProjectLink project={row} />
          </td>
          <td className={CELL}>
            <StatusChip enumName="project_status" value={row.status} />
            {row.status === "awaiting_approval" && row.approved_at ? (
              <span className="text-muted-foreground"> approved, not sent</span>
            ) : null}
          </td>
          <td className={CELL}>
            {row.health ? (
              <StatusChip enumName="health" value={row.health} />
            ) : (
              "not reviewed"
            )}
          </td>
          <td className={CELL}>
            {row.department?.name ?? row.unit?.name ?? "Not set"}
          </td>
          <td className={CELL}>
            {brandText(row.brand_id, row.brand?.name ?? null)}
          </td>
          <td className={CELL}>{row.owner?.name ?? "Not set"}</td>
          <td className={`${CELL} whitespace-nowrap`}>
            {dayText(row.target_end_on)}
          </td>
          <td className={CELL}>
            {row.docs_complete ? "Complete" : "Not confirmed"}
          </td>
          <td className={CELL}>
            <span className="group/badge inline-flex items-center gap-1">
              <ThreadBadge
                recordType="project"
                recordId={row.id}
                label={`${row.code} · ${row.name}`}
                startPageKey={techPlace(row.unit?.code).key}
                goTo={projectHref(row.code)}
              />
              <AlertBadge label={row.code} count={alerts.get(row.id)} />
            </span>
          </td>
        </tr>
      ))}
    </Table>
  );
}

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
    <Table
      label="Defects"
      head={[
        "Defect",
        ...projectHead(scoped),
        "Severity",
        "Status",
        "Fixer",
        "Reported",
        "Fix by",
        "Remarks",
      ]}
    >
      {rows.map((row) => (
        <tr key={row.id} data-defect-id={row.id} className="border-t">
          <td className={CELL}>
            <Link href={`/tech/defects/${row.id}`} className={LINK}>
              {row.title}
            </Link>
          </td>
          {scoped ? null : (
            <td className={CELL}>
              <ProjectLink project={row.project} />
            </td>
          )}
          <td className={CELL}>
            <StatusChip enumName="severity" value={row.severity} />
          </td>
          <td className={CELL}>{DEFECT_LABEL[row.status]}</td>
          <td className={CELL}>{row.owner?.name ?? "Nobody yet"}</td>
          <td className={`${CELL} whitespace-nowrap`}>
            {dayText(row.reported_on)}
          </td>
          <td className={`${CELL} whitespace-nowrap`}>
            {dayText(row.due_on)}
            {isOverdue(row, today) ? (
              <span className="text-status-critical font-medium"> Overdue</span>
            ) : null}
          </td>
          <td className={`${CELL} group/badge`}>
            <RecordBadge
              kind="defects"
              id={row.id}
              project={row.project}
              label={row.title}
            />
          </td>
        </tr>
      ))}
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
    <Table
      label="Releases"
      head={[
        "Version",
        ...projectHead(scoped),
        "Released",
        "Outcome",
        "Remarks",
      ]}
    >
      {rows.map((row) => (
        <tr key={row.id} data-release-id={row.id} className="border-t">
          <td className={CELL}>
            <Link href={`/tech/releases/${row.id}`} className={LINK}>
              {row.version}
            </Link>
          </td>
          {scoped ? null : (
            <td className={CELL}>
              <ProjectLink project={row.project} />
            </td>
          )}
          <td className={`${CELL} whitespace-nowrap`}>
            {formatDateTime(row.released_at)}
          </td>
          <td className={CELL}>{releaseOutcome(row)}</td>
          <td className={`${CELL} group/badge`}>
            <RecordBadge
              kind="releases"
              id={row.id}
              project={row.project}
              label={`Release ${row.version}`}
            />
          </td>
        </tr>
      ))}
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
    <Table
      label="Incidents"
      head={[
        "Started",
        ...projectHead(scoped),
        "Severity",
        "Time to restore",
        "Release",
        "Cause",
        "Remarks",
      ]}
    >
      {rows.map((row) => (
        <tr key={row.id} data-incident-id={row.id} className="border-t">
          <td className={`${CELL} whitespace-nowrap`}>
            <Link href={`/tech/incidents/${row.id}`} className={LINK}>
              {formatDateTime(row.started_at)}
            </Link>
          </td>
          {scoped ? null : (
            <td className={CELL}>
              <ProjectLink project={row.project} />
            </td>
          )}
          <td className={CELL}>
            <StatusChip enumName="severity" value={row.severity} />
          </td>
          <td className={CELL}>
            {restoreText(row.started_at, row.restored_at)}
          </td>
          <td className={CELL}>{row.release?.version ?? "None named"}</td>
          <td className={CELL}>{row.cause ?? "Not recorded"}</td>
          <td className={`${CELL} group/badge`}>
            <RecordBadge
              kind="incidents"
              id={row.id}
              project={row.project}
              label={incidentName(row)}
            />
          </td>
        </tr>
      ))}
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
    <Table
      label={label}
      head={[
        "Metric",
        ...projectHead(scoped),
        "Result",
        "Target",
        "Against the target",
        "Release",
        "Run",
        "Remarks",
      ]}
    >
      {rows.map((row) => (
        <tr key={row.id} data-evaluation-id={row.id} className="border-t">
          <td className={CELL}>
            <Link href={`/tech/evaluations/${row.id}`} className={LINK}>
              {row.metric}
            </Link>
          </td>
          {scoped ? null : (
            <td className={CELL}>
              <ProjectLink project={row.project} />
            </td>
          )}
          <td className={`${CELL} tabular-nums`}>{row.value}</td>
          <td className={`${CELL} tabular-nums`}>{row.target ?? "Not set"}</td>
          <td className={CELL}>{targetText(row.value, row.target)}</td>
          <td className={CELL}>{row.release?.version ?? "None named"}</td>
          <td className={`${CELL} whitespace-nowrap`}>
            {formatDateTime(row.run_at)}
          </td>
          <td className={`${CELL} group/badge`}>
            <RecordBadge
              kind="evaluations"
              id={row.id}
              project={row.project}
              label={`Evaluation of ${row.metric}`}
            />
          </td>
        </tr>
      ))}
    </Table>
  );
}
