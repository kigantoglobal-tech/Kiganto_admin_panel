import type { Metadata } from "next";
import Link from "next/link";
import { dayText, istToday } from "@/app/(app)/decisions/_lib/registers";
import {
  brandText,
  projectsAccess,
  projectValueColumn,
} from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { BranchPage } from "@/components/layout/branch-page";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { isTop } from "@/lib/top";
import { enumLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import {
  BackLink,
  Fact,
  HiddenValue,
  LINK,
  projectHref,
  RecordBadge,
  TechNoAccess,
} from "../../_components/parts";
import {
  DefectTable,
  EvaluationTable,
  IncidentTable,
  ReleaseTable,
} from "../../_components/tables";
import { AddMilestone } from "../../_components/AddMilestone";
import {
  AddMember,
  EditMilestone,
  ProjectDetailsForm,
} from "../../_components/ProjectForms";
import { StepButtons, TechForm } from "../../_components/TechForm";
import {
  loadDefects,
  loadLatestEvaluations,
  loadIncidents,
  loadMembers,
  loadMilestones,
  loadPeople,
  loadReleases,
  loadRights,
  loadTechProject,
  NO_FILTERS,
  type TechProjectDetail,
} from "../../_lib/data";
import {
  KIND_ONE,
  MILESTONE_STEP_LABEL,
  milestoneSteps,
  NO_RIGHTS,
  projectStepLabel,
  projectSteps,
  type RecordKind,
  TAB_LABEL,
  techPlace,
} from "../../_lib/model";
import { shownProposal } from "../../_lib/overview";
import {
  askApproval,
  confirmDocs,
  decideProposal,
  moveMilestone,
  moveProject,
} from "../../actions";

type Params = Promise<{ code: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  await requireMe();
  const { code } = await params;
  return {
    title: `${decodeURIComponent(code).slice(0, 40)} · Kiganto OS`,
  };
}

const LEDE =
  "The project's step and approval, its milestones, and its defects, releases, incidents and evaluations.";

/** How many rows of each record the project page shows; it says so when there are more. */
const SHOWN = 10;

function approvalText(project: TechProjectDetail): string {
  if (project.approved_at)
    return `Approved by ${project.approved_by?.name ?? "someone you cannot see"}, ${formatDateTime(project.approved_at)}`;
  if (project.status === "awaiting_approval")
    return `Waiting for ${project.approver?.name ?? "an approver"} since ${formatDateTime(project.waiting_since)}`;
  return project.status === "proposal_drafting"
    ? "Not asked for yet"
    : "No approval recorded";
}

/**
 * /tech/projects/[code] (docs/02 F26): the project's step, its internal
 * approval, documentation, milestones, and its defects, releases, incidents
 * and evaluations. A project that does not exist and one the person may not
 * see look the same.
 */
export default async function TechProjectPage({ params }: { params: Params }) {
  const me = await requireMe();
  const code = decodeURIComponent((await params).code);
  if (!projectsAccess(me.role))
    return <TechNoAccess title="Project" lede={LEDE} />;
  const project = await loadTechProject(code);
  if (project === null)
    return (
      <Page>
        <PageHead title={`Project ${code}`} lede={LEDE} />
        <ErrorState description="This project could not be loaded. Try again in a moment." />
      </Page>
    );
  if (project === "missing")
    return (
      <TechNoAccess
        title={`Project ${code}`}
        lede={LEDE}
        heading="Project not found"
      >
        There is no Kiganto AI or Kiganto Tech project {code} that you can see.{" "}
        <Link
          href={`/projects/${encodeURIComponent(code)}`}
          className="text-link underline underline-offset-4"
        >
          Look for it under Projects
        </Link>
        : there you can ask for access.
      </TechNoAccess>
    );

  const branch = techPlace(project.unit?.code);
  const filters = { ...NO_FILTERS, project: project.code };
  const [
    mayDo,
    milestones,
    members,
    defects,
    releases,
    incidents,
    evaluations,
    alerts,
  ] = await Promise.all([
    loadRights(project.id),
    loadMilestones(project.id),
    loadMembers(project.id),
    loadDefects({ ...filters, state: "open" }, SHOWN + 1),
    loadReleases(filters, SHOWN + 1),
    loadIncidents(filters, SHOWN + 1),
    loadLatestEvaluations(project.id),
    loadAlertBadges("project", [project.id]),
  ]);
  const rights = mayDo ?? NO_RIGHTS;
  const named = rights.can_edit ? await loadPeople(project.id) : [];
  const people = named ?? [];
  const approvers = people.filter((p) => p.can_approve);
  const steps = rights.can_edit
    ? projectSteps(
        project.status,
        project.approved_at !== null,
        project.needs_approval === true,
      )
    : [];
  const today = istToday();
  const asks =
    rights.can_edit &&
    !project.approved_at &&
    (project.status === "proposal_drafting" ||
      project.status === "awaiting_approval");

  const lists: {
    kind: RecordKind;
    title: string;
    empty: string;
    /** What the first ten are, when there are more. */
    first: string;
    count: number | null;
    table: React.ReactNode;
  }[] = [
    {
      kind: "defects",
      title: "Open defects",
      empty: "No open defects recorded.",
      first: "the first to be fixed",
      count: defects?.length ?? null,
      table: (
        <DefectTable
          rows={(defects ?? []).slice(0, SHOWN)}
          today={today}
          scoped
        />
      ),
    },
    {
      kind: "releases",
      title: "Releases",
      empty: "No releases recorded.",
      first: "the newest",
      count: releases?.length ?? null,
      table: <ReleaseTable rows={(releases ?? []).slice(0, SHOWN)} scoped />,
    },
    {
      kind: "incidents",
      title: "Incidents",
      empty: "No incidents recorded.",
      first: "the newest",
      count: incidents?.length ?? null,
      table: <IncidentTable rows={(incidents ?? []).slice(0, SHOWN)} scoped />,
    },
    {
      kind: "evaluations",
      title: "Latest evaluations",
      empty: "No evaluations recorded.",
      first: "in order of metric name",
      count: evaluations?.length ?? null,
      table: (
        <EvaluationTable
          rows={(evaluations ?? []).slice(0, SHOWN)}
          label="Latest run of each metric"
          scoped
        />
      ),
    },
  ];

  return (
    <Page className="wrap-anywhere">
      <PageHead
        above={
          <>
            <BranchPage branch={branch.unit} />
            <BackLink href={branch.href}>Back to {branch.name}</BackLink>
          </>
        }
        title={
          <>
            <span className="tabular-nums">{project.code}</span> {project.name}
          </>
        }
        lede={`${enumLabel("project_kind", project.kind)}, ${brandText(project.brand_id, project.brand?.name ?? null)}. ${project.owner ? `Owned by ${project.owner.name}` : "No owner set"}, ${project.target_end_on ? `to end ${dayText(project.target_end_on)}` : "no target end set"}.`}
      >
        <div className="group/badge flex flex-wrap items-center gap-2">
          <StatusChip enumName="project_status" value={project.status} />
          {project.health ? (
            <StatusChip enumName="health" value={project.health} />
          ) : null}
          <ThreadBadge
            recordType="project"
            recordId={project.id}
            label={`${project.code} · ${project.name}`}
            startPageKey={branch.key}
            goTo={projectHref(project.code)}
          />
          <AlertBadge label={project.code} count={alerts.get(project.id)} />
        </div>
        {mayDo === null || named === null ? (
          <p role="alert" className="text-status-critical text-sm">
            {mayDo === null
              ? "What you may change on this project could not be loaded, so no buttons show. Reload the page to try again."
              : "The people to choose from could not be loaded. Reload the page to try again."}
          </p>
        ) : null}
      </PageHead>

      {alerts.has(project.id) ? (
        <RecordAlerts
          recordType="project"
          recordId={project.id}
          what="project"
          path={projectHref(project.code)}
          pageKey={branch.key}
        />
      ) : null}

      <Section id="facts" title="Details">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Kind">{enumLabel("project_kind", project.kind)}</Fact>
          <Fact label="Team">
            {project.department?.name ?? project.unit?.name ?? "Not set"}
          </Fact>
          <Fact label="Brand">
            {brandText(project.brand_id, project.brand?.name ?? null)}
          </Fact>
          <Fact label="Owner">{project.owner?.name ?? "Not set"}</Fact>
          <Fact label="Health">
            {project.health ? (
              <StatusChip enumName="health" value={project.health} />
            ) : (
              "not reviewed"
            )}
            {project.health_reason ? ` ${project.health_reason}` : null}
          </Fact>
          <Fact label="Start">{dayText(project.start_on)}</Fact>
          <Fact label="Target end">{dayText(project.target_end_on)}</Fact>
          <Fact label="Documentation">
            {project.docs_complete ? "Complete" : "Not confirmed"}
          </Fact>
          <Fact label="Internal approval">{approvalText(project)}</Fact>
        </dl>
        {project.description ? (
          <p className="text-sm whitespace-pre-line">{project.description}</p>
        ) : null}
        <p className="text-sm">
          <Link
            href={`/projects/${encodeURIComponent(project.code)}`}
            className={LINK}
          >
            Tasks and value of this project
          </Link>
        </p>
        {steps.length ? (
          <StepButtons
            action={moveProject}
            label="Move the project"
            id={project.id}
            steps={steps.map((to) => ({
              to,
              label: projectStepLabel(project.status, to),
            }))}
          />
        ) : null}
      </Section>

      {asks || rights.can_decide ? (
        <Section id="approval" title="Internal approval of the proposal">
          <p className="text-muted-foreground max-w-xl text-sm">
            The proposal is sent only after it is approved. A change to its
            name, scope, brand or value afterwards needs a new approval.
          </p>
          {rights.can_decide && !projectValueColumn(me.role) ? (
            <HiddenValue />
          ) : null}
          {rights.can_decide ? (
            <TechForm
              action={decideProposal}
              label="Decide on the proposal"
              hidden={{ id: project.id }}
              version={shownProposal(project)}
              changedText="The proposal changed after you opened this page. Read the details above again before you decide."
              loadLabel="I have read them"
              submit="Save decision"
              fields={[
                {
                  name: "decision",
                  label: "Decision",
                  type: "select",
                  empty: "Choose",
                  options: [
                    { id: "approve", label: "Approve: it can be sent" },
                    { id: "return", label: "Return to drafting" },
                  ],
                  required: true,
                },
                {
                  name: "note",
                  label: "What to change (when you return it)",
                  type: "textarea",
                  hint: "Goes to the project's owner as a remark on the project.",
                },
              ]}
            />
          ) : null}
          {asks ? (
            <TechForm
              action={askApproval}
              label="Ask for the approval"
              hidden={{ id: project.id }}
              submit={
                project.status === "awaiting_approval"
                  ? "Change the approver"
                  : "Send for approval"
              }
              fields={[
                {
                  name: "approver_id",
                  label: "Approver",
                  type: "select",
                  value: approvers.some((p) => p.id === project.approver_id)
                    ? (project.approver_id ?? "")
                    : "",
                  empty: "Choose an approver",
                  options: approvers.map((p) => ({ id: p.id, label: p.name })),
                  hint: "The Business Head, or a head or Team Lead who can open this project. Not listed: you, anyone who has owned it since the approval was asked for, and people who have not signed in yet.",
                  required: true,
                },
              ]}
            />
          ) : null}
        </Section>
      ) : null}

      {rights.can_lead ? (
        <Section id="docs" title="Documentation">
          <TechForm
            action={confirmDocs}
            label="Documentation"
            hidden={{ id: project.id }}
            submit="Save documentation"
            fields={[
              {
                name: "docs_complete",
                label:
                  "Architecture, runbook, configuration and handover notes are done",
                type: "checkbox",
                value: project.docs_complete ? "on" : "",
                hint: "Check it again at each milestone. It stays as you leave it.",
              },
            ]}
          />
        </Section>
      ) : null}

      <Section id="milestones" title="Milestones" card={milestones !== null}>
        {milestones === null ? (
          <ErrorState description="The milestones could not be loaded. Try again in a moment." />
        ) : milestones.length === 0 ? (
          <p className="text-muted-foreground text-sm">No milestones yet.</p>
        ) : (
          <ul className="flex flex-col" aria-label="Milestones, earliest first">
            {milestones.map((m) => {
              const next = milestoneSteps(
                m.status,
                rights,
                !isTop(me.role) &&
                  (m.accept_barred_ids ?? []).includes(me.person.id),
              );
              return (
                <li
                  key={m.id}
                  data-milestone-id={m.id}
                  className="flex flex-col gap-2 border-b py-3 text-sm first:pt-0 last:border-b-0 last:pb-0"
                >
                  <div className="group/badge flex flex-wrap items-center gap-2">
                    <span className="font-medium">{m.name}</span>
                    <StatusChip enumName="milestone_status" value={m.status} />
                    <span className="text-muted-foreground">
                      due {dayText(m.due_on)}
                    </span>
                    <RecordBadge
                      kind="milestones"
                      id={m.id}
                      project={project}
                      label={`Milestone ${m.name}`}
                    />
                  </div>
                  <p className="text-muted-foreground">
                    {m.status === "accepted"
                      ? `Accepted by ${m.accepted_by?.name ?? "someone you cannot see"}, ${formatDateTime(m.accepted_at)}`
                      : (m.acceptance_criteria ??
                        "How it is accepted is not written down.")}
                  </p>
                  {next.length ? (
                    <StepButtons
                      action={moveMilestone}
                      label={`Move the milestone ${m.name}`}
                      id={m.id}
                      steps={next.map((to) => ({
                        to,
                        label: MILESTONE_STEP_LABEL[to],
                      }))}
                    />
                  ) : null}
                  {rights.can_edit ? <EditMilestone milestone={m} /> : null}
                </li>
              );
            })}
          </ul>
        )}
        {rights.can_edit ? <AddMilestone projectId={project.id} /> : null}
      </Section>

      {lists.map(({ kind, title, empty, first, count, table }) => (
        <Section
          key={kind}
          id={kind}
          title={title}
          card={count === 0}
          action={
            <span className="flex flex-wrap items-center gap-3">
              <Link
                href={`${branch.href}?tab=${kind}&project=${encodeURIComponent(project.code)}`}
                className={`${LINK} text-sm`}
              >
                All {TAB_LABEL[kind].toLowerCase()} of this project
              </Link>
              {rights.can_work ? (
                <Link
                  href={`/tech/${kind}/new?project=${encodeURIComponent(project.code)}`}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                >
                  New {KIND_ONE[kind]}
                </Link>
              ) : null}
            </span>
          }
        >
          {count === null ? (
            <ErrorState
              description={`The ${TAB_LABEL[kind].toLowerCase()} could not be loaded. Try again in a moment.`}
            />
          ) : count === 0 ? (
            <p className="text-muted-foreground text-sm">{empty}</p>
          ) : (
            <>
              {table}
              {count > SHOWN ? (
                <p className="text-muted-foreground text-xs">
                  Showing {SHOWN}
                  {kind === "evaluations" ? ` of ${count}` : ""}, {first}. The
                  link above shows the rest.
                </p>
              ) : null}
            </>
          )}
        </Section>
      ))}

      <Section id="members" title="Members">
        {members === null ? (
          <ErrorState description="The members could not be loaded. Try again in a moment." />
        ) : members.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No members listed. The owner, the Team Lead and the heads still see
            the project.
          </p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {members.map((m) => (
              <li key={m.id}>
                {m.person?.name ?? "Someone you cannot see"}
                {m.role ? (
                  <span className="text-muted-foreground"> · {m.role}</span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {rights.can_edit ? (
          <AddMember projectId={project.id} people={people} />
        ) : null}
      </Section>

      {rights.can_edit ? (
        <Section id="edit" title="Change the details">
          <ProjectDetailsForm project={project} people={people} />
        </Section>
      ) : null}
    </Page>
  );
}
