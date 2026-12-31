import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { isoToIstLocal } from "@/app/(app)/calendar/_lib/schema";
import { dayText, istToday } from "@/app/(app)/decisions/_lib/registers";
import { projectsAccess } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { BranchPage } from "@/components/layout/branch-page";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import {
  BackLink,
  Fact,
  LINK,
  projectHref,
  RecordBadge,
  TechNoAccess,
} from "../../_components/parts";
import {
  defectFields,
  evaluationFields,
  type FieldContext,
  incidentFields,
  releaseFields,
} from "../../_components/record-fields";
import { incidentName, releaseOutcome } from "../../_components/tables";
import {
  type FieldSpec,
  StepButtons,
  TechForm,
} from "../../_components/TechForm";
import {
  type Defect,
  type Evaluation,
  type Incident,
  loadFixHours,
  loadPeople,
  loadRecord,
  loadReleases,
  loadRights,
  NO_FILTERS,
  type ProjectRef,
  type Release,
} from "../../_lib/data";
import {
  DEFECT_LABEL,
  defectSteps,
  isOverdue,
  isRecordKind,
  KIND_ONE,
  NO_RIGHTS,
  type RecordKind,
  restoreText,
  rowVersion,
  TAB_LABEL,
  targetText,
  techPlace,
} from "../../_lib/model";
import {
  moveDefect,
  saveDefect,
  saveEvaluation,
  saveIncident,
  saveRelease,
} from "../../actions";

export const metadata: Metadata = { title: "AI and Tech · Kiganto OS" };

const SAVE = {
  defects: saveDefect,
  releases: saveRelease,
  incidents: saveIncident,
  evaluations: saveEvaluation,
};

interface View {
  name: string;
  project: ProjectRef;
  /** The row itself, for the version of its form. */
  row: object;
  facts: ReactNode;
  fields: (context: FieldContext) => FieldSpec[];
  /** Sent with the form whatever the person chose. */
  hidden?: (context: FieldContext) => Record<string, string>;
}

function defectView(row: Defect, today: string): View {
  return {
    name: row.title,
    project: row.project,
    row,
    fields: (c) => defectFields(c, row),
    facts: (
      <>
        <Fact label="Severity">
          <StatusChip enumName="severity" value={row.severity} />
        </Fact>
        <Fact label="Status">
          {DEFECT_LABEL[row.status]}
          {row.status === "closed" && !row.resolved_on ? " without a fix" : ""}
        </Fact>
        <Fact label="Fixer">{row.owner?.name ?? "Nobody yet"}</Fact>
        <Fact label="Reported">{dayText(row.reported_on)}</Fact>
        <Fact label="Fix by">
          {dayText(row.due_on)}
          {isOverdue(row, today) ? (
            <span className="text-status-critical font-medium"> Overdue</span>
          ) : null}
        </Fact>
        <Fact label="Fixed">
          {dayText(row.resolved_on, "Not yet")}
          {row.resolved_on && row.due_on
            ? row.resolved_on <= row.due_on
              ? ", in time"
              : ", late"
            : ""}
        </Fact>
      </>
    ),
  };
}

function releaseView(row: Release): View {
  return {
    name: `Release ${row.version}`,
    project: row.project,
    row,
    fields: (c) => releaseFields(c, row),
    hidden: (c): Record<string, string> => (c.lead ? { leads: "yes" } : {}),
    facts: (
      <>
        <Fact label="Released">{formatDateTime(row.released_at)}</Fact>
        <Fact label="Outcome">{releaseOutcome(row)}</Fact>
        <Fact label="What shipped">
          <span className="whitespace-pre-line">
            {row.notes ?? "Not recorded"}
          </span>
        </Fact>
      </>
    ),
  };
}

function incidentView(row: Incident): View {
  return {
    name: incidentName(row),
    project: row.project,
    row,
    fields: (c) => incidentFields(c, row),
    facts: (
      <>
        <Fact label="Severity">
          <StatusChip enumName="severity" value={row.severity} />
        </Fact>
        <Fact label="Started">{formatDateTime(row.started_at)}</Fact>
        <Fact label="Restored">
          {formatDateTime(row.restored_at, { missing: "Not restored yet" })}
        </Fact>
        <Fact label="Time to restore">
          {restoreText(row.started_at, row.restored_at)}
        </Fact>
        <Fact label="Release that caused it">
          {row.release ? (
            <Link href={`/tech/releases/${row.release.id}`} className={LINK}>
              {row.release.version}
            </Link>
          ) : (
            "None named"
          )}
        </Fact>
        <Fact label="Root cause">
          <span className="whitespace-pre-line">
            {row.cause ?? "Not recorded"}
          </span>
        </Fact>
      </>
    ),
  };
}

function evaluationView(row: Evaluation): View {
  return {
    name: `Evaluation of ${row.metric}`,
    project: row.project,
    row,
    fields: (c) => evaluationFields(c, row),
    facts: (
      <>
        <Fact label="Result">{row.value}</Fact>
        <Fact label="Target">{row.target ?? "Not set"}</Fact>
        <Fact label="Against the target">
          {targetText(row.value, row.target)}
        </Fact>
        <Fact label="Run">{formatDateTime(row.run_at)}</Fact>
        <Fact label="Release">
          {row.release ? (
            <Link href={`/tech/releases/${row.release.id}`} className={LINK}>
              {row.release.version}
            </Link>
          ) : (
            "None named"
          )}
        </Fact>
      </>
    ),
  };
}

async function loadView(
  kind: RecordKind,
  id: string,
  today: string,
): Promise<{ view: View; defect: Defect | null } | "missing" | null> {
  switch (kind) {
    case "defects": {
      const row = await loadRecord("defects", id);
      return row === null || row === "missing"
        ? row
        : { view: defectView(row, today), defect: row };
    }
    case "releases": {
      const row = await loadRecord("releases", id);
      return row === null || row === "missing"
        ? row
        : { view: releaseView(row), defect: null };
    }
    case "incidents": {
      const row = await loadRecord("incidents", id);
      return row === null || row === "missing"
        ? row
        : { view: incidentView(row), defect: null };
    }
    case "evaluations": {
      const row = await loadRecord("evaluations", id);
      return row === null || row === "missing"
        ? row
        : { view: evaluationView(row), defect: null };
    }
  }
}

/**
 * /tech/defects/[id], /tech/releases/[id], /tech/incidents/[id] and
 * /tech/evaluations/[id] (docs/02 F26): one record, its remarks, and the
 * changes this person may make. A record that does not exist and one they may
 * not see look the same.
 */
export default async function RecordPage({
  params,
}: {
  params: Promise<{ kind: string; id: string }>;
}) {
  const me = await requireMe();
  const { kind, id } = await params;
  if (!isRecordKind(kind)) notFound();
  const one = KIND_ONE[kind];
  const title = one.charAt(0).toUpperCase() + one.slice(1);
  const lede = `One ${one} of a Kiganto AI or Kiganto Tech project.`;
  if (!projectsAccess(me.role))
    return <TechNoAccess title={title} lede={lede} />;
  const today = istToday();
  const found = await loadView(kind, id, today);
  if (found === null)
    return (
      <Page>
        <PageHead title={title} lede={lede} />
        <ErrorState
          description={`This ${one} could not be loaded. Try again in a moment.`}
        />
      </Page>
    );
  if (found === "missing")
    return (
      <TechNoAccess title={title} lede={lede} heading={`${title} not found`}>
        There is no such {one} on a project you can see. Ask the project&apos;s
        Team Lead.
      </TechNoAccess>
    );
  const { view, defect } = found;
  const branch = techPlace(view.project.unit?.code);
  const mayDo = await loadRights(view.project.id);
  const rights = mayDo ?? NO_RIGHTS;
  const [people, releases, hours] = await Promise.all([
    kind === "defects" && rights.can_lead ? loadPeople(view.project.id) : [],
    (kind === "incidents" || kind === "evaluations") && rights.can_lead
      ? loadReleases({ ...NO_FILTERS, project: view.project.code })
      : [],
    kind === "defects" ? loadFixHours() : [],
  ]);
  const context: FieldContext = {
    lead: rights.can_lead,
    fixers: (people ?? [])
      .filter((p) => p.can_fix)
      .map((p) => ({ id: p.id, label: p.name })),
    releases: (releases ?? []).map((r) => ({ id: r.id, label: r.version })),
    hours,
    today,
    now: isoToIstLocal(new Date().toISOString()),
  };
  const fields = rights.can_work ? view.fields(context) : [];
  const steps = defect ? defectSteps(defect.status, rights) : [];

  return (
    <Page className="wrap-anywhere">
      <PageHead
        above={
          <>
            <BranchPage branch={branch.unit} />
            <BackLink href={`${branch.href}?tab=${kind}`}>
              Back to {TAB_LABEL[kind].toLowerCase()}
            </BackLink>
          </>
        }
        title={view.name}
        lede={
          <>
            {title} of{" "}
            <Link
              href={projectHref(view.project.code)}
              className="text-link underline underline-offset-4"
            >
              {view.project.code} {view.project.name}
            </Link>
          </>
        }
      >
        <div className="group/badge flex">
          <RecordBadge
            kind={kind}
            id={id}
            project={view.project}
            label={view.name}
          />
        </div>
        {mayDo === null || people === null || releases === null ? (
          <p role="alert" className="text-status-critical text-sm">
            {mayDo === null
              ? `What you may change on this ${one} could not be loaded, so no buttons show. Reload the page to try again.`
              : "Some of the choices below could not be loaded. Reload the page to try again."}
          </p>
        ) : null}
      </PageHead>
      <Section id="facts" title="Details">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {view.facts}
        </dl>
        {steps.length ? (
          <StepButtons
            action={moveDefect}
            label="Move the defect"
            id={id}
            steps={steps}
          />
        ) : null}
      </Section>
      {fields.length ? (
        <Section id="edit" title="Change the details">
          <TechForm
            action={SAVE[kind]}
            label="Change the details"
            hidden={{ id, ...view.hidden?.(context) }}
            submit="Save changes"
            version={rowVersion(kind, view.row)}
            fields={fields}
          />
        </Section>
      ) : rights.can_work ? (
        <p className="text-muted-foreground text-sm">
          The project&apos;s Team Lead corrects this record.
        </p>
      ) : null}
    </Page>
  );
}
