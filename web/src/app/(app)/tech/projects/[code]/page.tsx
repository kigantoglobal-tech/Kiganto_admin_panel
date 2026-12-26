import type { Metadata } from "next";
import Link from "next/link";
import { dayText, istToday } from "@/app/(app)/decisions/_lib/registers";
import { brandText, projectsAccess } from "@/app/(app)/tasks/_lib/access";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { ErrorState } from "@/components/data/ErrorState";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import {
  Fact,
  LINK,
  projectHref,
  RecordBadge,
  Section,
  TechNoAccess,
} from "../../_components/parts";
import {
  DefectTable,
  EvaluationTable,
  IncidentTable,
  ReleaseTable,
} from "../../_components/tables";
import { StepButtons, TechForm } from "../../_components/TechForm";
import {
  loadDefects,
  loadEvaluations,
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
  latestPerMetric,
  milestoneSteps,
  type ProjectStatus,
  projectSteps,
  type RecordKind,
  TAB_LABEL,
} from "../../_lib/model";
import {
  addMember,
  addMilestone,
  askApproval,
  confirmDocs,
  decideProposal,
  moveMilestone,
  moveProject,
  saveProject,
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
    title: `${decodeURIComponent(code).slice(0, 40)} · AI and Tech · Kiganto OS`,
  };
}

/** How many newest rows of each record the project page shows. */
const SHOWN = 10;

function stepLabel(from: ProjectStatus, to: ProjectStatus): string {
  if (to === "proposal_sent") return "Mark the proposal sent";
  if (to === "proposal_drafting" && from === "awaiting_approval")
    return "Take back to drafting";
  if (to === "cancelled") return "Cancel the project";
  return `Move to ${enumLabel("project_status", to).toLowerCase()}`;
}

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
  if (!projectsAccess(me.role)) return <TechNoAccess title="Project" />;
  const project = await loadTechProject(code);
  if (project === null)
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Project {code}</h1>
        <ErrorState description="This project could not be loaded. Try again in a moment." />
      </div>
    );
  if (project === "missing")
    return (
      <TechNoAccess title={`Project ${code}`} heading="Project not found">
        There is no AI and Tech project {code} that you can see. Ask its owner
        or your Team Lead.
      </TechNoAccess>
    );

  const filters = { ...NO_FILTERS, project: project.code };
  const [
    rights,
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
    loadDefects({ ...filters, state: "open" }, SHOWN),
    loadReleases(filters, SHOWN),
    loadIncidents(filters, SHOWN),
    loadEvaluations(filters),
    loadAlertBadges("project", [project.id]),
  ]);
  const people = rights.can_edit ? await loadPeople(project.id) : [];
  const approvers = people.filter((p) => p.can_approve);
  const steps = rights.can_edit
    ? projectSteps(project.status, project.approved_at !== null)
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
    count: number | null;
    table: React.ReactNode;
  }[] = [
    {
      kind: "defects",
      title: "Open defects",
      empty: "No open defects recorded.",
      count: defects?.length ?? null,
      table: <DefectTable rows={defects ?? []} today={today} scoped />,
    },
    {
      kind: "releases",
      title: "Releases",
      empty: "No releases recorded.",
      count: releases?.length ?? null,
      table: <ReleaseTable rows={releases ?? []} scoped />,
    },
    {
      kind: "incidents",
      title: "Incidents",
      empty: "No incidents recorded.",
      count: incidents?.length ?? null,
      table: <IncidentTable rows={incidents ?? []} scoped />,
    },
    {
      kind: "evaluations",
      title: "Latest evaluations",
      empty: "No evaluations recorded.",
      count: evaluations?.length ?? null,
      table: (
        <EvaluationTable
          rows={latestPerMetric(evaluations ?? []).slice(0, SHOWN)}
          label="Latest run of each metric"
          scoped
        />
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <Link href="/tech" className={`${LINK} text-sm`}>
          Back to AI and Tech
        </Link>
        <div className="group/badge flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold">
            <span className="tabular-nums">{project.code}</span> {project.name}
          </h1>
          <StatusChip enumName="project_status" value={project.status} />
          <ThreadBadge
            recordType="project"
            recordId={project.id}
            label={`${project.code} · ${project.name}`}
            startPageKey="tech"
            goTo={projectHref(project.code)}
          />
          <AlertBadge label={project.code} count={alerts.get(project.id)} />
        </div>
      </div>

      <section
        aria-labelledby="facts"
        className="bg-card flex flex-col gap-4 rounded-xl border p-4"
      >
        <h2 id="facts" className="text-base font-semibold">
          Details
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
              label: stepLabel(project.status, to),
            }))}
          />
        ) : null}
      </section>

      {asks || rights.can_decide ? (
        <Section id="approval" title="Internal approval of the proposal">
          <p className="text-muted-foreground max-w-xl text-sm">
            The proposal is sent only after it is approved. A change to its
            name, scope, brand or value afterwards needs a new approval.
          </p>
          {rights.can_decide ? (
            <TechForm
              action={decideProposal}
              label="Decide on the proposal"
              hidden={{ id: project.id }}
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
                  hint: "The Business Head, or a head or Team Lead who can open this project and does not own it. Someone who has not signed in yet is not listed.",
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

      <Section id="milestones" title="Milestones">
        {milestones === null ? (
          <ErrorState description="The milestones could not be loaded. Try again in a moment." />
        ) : milestones.length === 0 ? (
          <p className="text-muted-foreground text-sm">No milestones yet.</p>
        ) : (
          <ul
            className="flex flex-col gap-3"
            aria-label="Milestones, earliest first"
          >
            {milestones.map((m) => {
              const next = milestoneSteps(m.status, rights);
              return (
                <li
                  key={m.id}
                  data-milestone-id={m.id}
                  className="flex flex-col gap-2 rounded-xl border p-3 text-sm"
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
                        label: enumLabel("milestone_status", to),
                      }))}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {rights.can_edit ? (
          <details>
            <summary className="text-link cursor-pointer text-sm">
              Add a milestone
            </summary>
            <div className="mt-3">
              <TechForm
                action={addMilestone}
                label="Add a milestone"
                hidden={{ project_id: project.id }}
                submit="Add milestone"
                fields={[
                  { name: "name", label: "Milestone", required: true },
                  {
                    name: "due_on",
                    label: "Due",
                    type: "date",
                    required: true,
                  },
                  {
                    name: "acceptance_criteria",
                    label: "How it is accepted (optional)",
                    type: "textarea",
                  },
                ]}
              />
            </div>
          </details>
        ) : null}
      </Section>

      {lists.map(({ kind, title, empty, count, table }) => (
        <Section
          key={kind}
          id={kind}
          title={title}
          actions={
            <span className="flex flex-wrap items-center gap-3">
              <Link
                href={`/tech?tab=${kind}&project=${encodeURIComponent(project.code)}`}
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
            table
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
          <details>
            <summary className="text-link cursor-pointer text-sm">
              Add a member
            </summary>
            <div className="mt-3">
              <TechForm
                action={addMember}
                label="Add a member"
                hidden={{ project_id: project.id }}
                submit="Add member"
                fields={[
                  {
                    name: "person_id",
                    label: "Person",
                    type: "select",
                    empty: "Choose a person",
                    options: people.map((p) => ({ id: p.id, label: p.name })),
                    hint: "A member opens the project and works on its records. A member cannot be removed in the panel yet.",
                    required: true,
                  },
                  { name: "role", label: "What they do (optional)" },
                ]}
              />
            </div>
          </details>
        ) : null}
      </Section>

      {rights.can_edit ? (
        <Section id="edit" title="Change the details">
          <TechForm
            action={saveProject}
            label="Change the details"
            hidden={{ id: project.id }}
            submit="Save changes"
            fields={[
              {
                name: "name",
                label: "Project name",
                value: project.name,
                required: true,
              },
              {
                name: "owner_id",
                label: "Project owner",
                type: "select",
                value: project.owner_id,
                options: [
                  ...(people.some((p) => p.id === project.owner_id)
                    ? []
                    : [
                        {
                          id: project.owner_id,
                          label: project.owner?.name ?? "The current owner",
                        },
                      ]),
                  ...people.map((p) => ({ id: p.id, label: p.name })),
                ],
                required: true,
              },
              {
                name: "start_on",
                label: "Start (optional)",
                type: "date",
                value: project.start_on ?? "",
              },
              {
                name: "target_end_on",
                label: "Target end (optional)",
                type: "date",
                value: project.target_end_on ?? "",
              },
              {
                name: "health",
                label: "Health",
                type: "select",
                value: project.health ?? "",
                empty: project.health ? undefined : "Not reviewed",
                options: ENUM_VALUES.health.map((h) => ({
                  id: h,
                  label: enumLabel("health", h),
                })),
                required: true,
              },
              {
                name: "health_reason",
                label: "Why it is amber or red",
                type: "textarea",
                value: project.health_reason ?? "",
              },
              {
                name: "description",
                label: "Scope (optional)",
                type: "textarea",
                value: project.description ?? "",
                hint: "No passwords, keys or client logins.",
              },
            ]}
          />
        </Section>
      ) : null}
    </div>
  );
}
