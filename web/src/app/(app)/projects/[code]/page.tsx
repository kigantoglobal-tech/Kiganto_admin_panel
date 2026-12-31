import type { Metadata } from "next";
import Link from "next/link";
import { RequestAccessPanel } from "@/components/access/RequestAccessPanel";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { buttonVariants } from "@/components/ui/button";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import { isTop } from "@/lib/top";
import { enumLabel } from "@/lib/enums";
import {
  formatDate,
  formatDateTime,
  formatRupees,
  MISSING,
} from "@/lib/format";
import { brandText, projectsAccess } from "../../tasks/_lib/access";
import { AlertBadge } from "../../tasks/_shared/AlertBadge";
import { loadAlertBadges } from "../../tasks/_shared/alert-badges";
import { BackLink, Fact } from "../../tech/_components/parts";
import { StepButtons } from "../../tech/_components/TechForm";
import { AddMilestone } from "../../tech/_components/AddMilestone";
import {
  AddMember,
  EditMilestone,
  ProjectDetailsForm,
} from "../../tech/_components/ProjectForms";
import { loadPeople } from "../../tech/_lib/data";
import {
  MILESTONE_STEP_LABEL,
  milestoneSteps,
  NO_RIGHTS,
  otherProjectSteps,
  projectStepLabel,
} from "../../tech/_lib/model";
import { moveMilestone, moveProject } from "../../tech/actions";
import { loadProject } from "../_lib/data";

type Params = Promise<{ code: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  await requireMe();
  const { code } = await params;
  return {
    title: `${decodeURIComponent(code).slice(0, 40)} · Projects · Kiganto OS`,
  };
}

const LEDE = "A project's step and dates, its milestones, tasks and members.";

/**
 * /projects/[code] (docs/09 §4): the project, its milestones, its members
 * and its tasks (each with its thread badge). Whoever may change it gets the
 * forms of the AI and Tech pages here, for the other departments. A project
 * that does not exist and one the person may not see look the same: the panel
 * with "Request access" (docs/02 F17).
 */
export default async function ProjectPage({ params }: { params: Params }) {
  const me = await requireMe();
  const { code: rawCode } = await params;
  const code = decodeURIComponent(rawCode);
  const back = (
    <Link href="/projects" className={buttonVariants({ variant: "outline" })}>
      Go to projects
    </Link>
  );
  if (!projectsAccess(me.role)) {
    return (
      <Page>
        <PageHead title="Project" lede={LEDE} />
        <NoAccess actions={back} />
      </Page>
    );
  }
  const load = await loadProject(code);
  if (load.state === "error") {
    return (
      <Page>
        <PageHead title={`Project ${code}`} lede={LEDE} />
        <ErrorState description="This project could not be loaded. Try again in a moment." />
      </Page>
    );
  }
  if (load.state === "missing") {
    return (
      <Page>
        <PageHead title={`Project ${code}`} lede={LEDE} />
        <RequestAccessPanel
          scopeType="project"
          reference={code}
          canRequest={me.role !== "portal_admin"}
          actions={back}
        />
      </Page>
    );
  }
  const { project, milestones, members, tasks, rights } = load;
  const milestoneRows = milestones.map((row) => ({
    ...row,
    // The database decides again (20261226091000).
    steps: milestoneSteps(
      row.status,
      rights ?? NO_RIGHTS,
      !isTop(me.role) && (row.accept_barred_ids ?? []).includes(me.person.id),
    ),
  }));
  const anySteps = milestoneRows.some((row) => row.steps.length > 0);
  const now = new Date();
  // An AI or Tech project is changed on its page under /tech, where its approval is.
  const edits = !project.tech && rights?.can_edit === true;
  const [alerts, people] = await Promise.all([
    loadAlertBadges("project", [project.id]),
    edits ? loadPeople(project.id) : [],
  ]);

  return (
    <Page>
      <PageHead
        above={<BackLink href="/projects">Back to projects</BackLink>}
        title={
          <>
            <span className="tabular-nums">{project.code}</span> {project.name}
          </>
        }
        lede={`${enumLabel("project_kind", project.kind)}, ${brandText(project.brand_id, project.brand)}. ${project.owner ? `Owned by ${project.owner}` : "No owner set"}, ${project.target_end_on ? `to end ${formatDate(project.target_end_on, { now })}` : "no target end set"}.`}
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
            startPageKey={`project:${project.code}`}
            goTo={`/projects/${encodeURIComponent(project.code)}`}
          />
          <AlertBadge label={project.code} count={alerts.get(project.id)} />
        </div>
      </PageHead>

      {alerts.has(project.id) ? (
        <RecordAlerts
          recordType="project"
          recordId={project.id}
          what="project"
          path={`/projects/${encodeURIComponent(project.code)}`}
          pageKey="projects"
        />
      ) : null}
      <Section id="project-facts" title="Details">
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Kind">{enumLabel("project_kind", project.kind)}</Fact>
          <Fact label="Health">
            {project.health ? (
              <StatusChip enumName="health" value={project.health} />
            ) : (
              "Not reviewed"
            )}
            {project.health_reason ? (
              <span className="text-muted-foreground">
                {" "}
                · {project.health_reason}
              </span>
            ) : null}
          </Fact>
          <Fact label="Owner">{project.owner ?? MISSING}</Fact>
          <Fact label="Brand">
            {brandText(project.brand_id, project.brand)}
          </Fact>
          <Fact label="Unit">{project.unit ?? MISSING}</Fact>
          <Fact label="Department">{project.department ?? MISSING}</Fact>
          <Fact label="Start">{formatDate(project.start_on, { now })}</Fact>
          <Fact label="Target end">
            {formatDate(project.target_end_on, { now })}
          </Fact>
          {project.valueVisible ? (
            <Fact label="Value">
              {formatRupees(project.value, {
                paise: "never",
                missing: "No value recorded",
              })}
            </Fact>
          ) : null}
          <Fact label="Internal approver">{project.approver ?? MISSING}</Fact>
          <Fact label="Waiting for approval since">
            {formatDateTime(project.waiting_since, { now })}
          </Fact>
          <Fact label="Docs complete">
            {project.docs_complete === null
              ? MISSING
              : project.docs_complete
                ? "Yes"
                : "Not yet"}
          </Fact>
        </dl>
        {project.tech ? (
          <p className="text-sm">
            <Link
              href={`/tech/projects/${encodeURIComponent(project.code)}`}
              className="text-link underline-offset-4 hover:underline"
            >
              Approval, milestones, defects and releases in {project.unit}
            </Link>
          </p>
        ) : null}
        {project.description ? (
          <p className="text-sm whitespace-pre-line">{project.description}</p>
        ) : null}
        {edits ? (
          <StepButtons
            action={moveProject}
            label="Move the project"
            id={project.id}
            from={project.status}
            steps={otherProjectSteps(project.status).map((to) => ({
              to,
              label: projectStepLabel(project.status, to),
            }))}
          />
        ) : null}
      </Section>

      <Section
        id="project-milestones"
        title="Milestones"
        card={milestones.length === 0}
      >
        {rights === null && milestones.length > 0 ? (
          <p className="text-muted-foreground text-sm">
            What you may do with these milestones could not be checked. Reload
            the page to try again.
          </p>
        ) : null}
        {milestones.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No milestones yet. The Team Lead or the Account Manager adds them at
            planning.
          </p>
        ) : (
          <Table label="Milestones, earliest first" stack>
            <thead>
              <tr>
                <Th>Milestone</Th>
                <Th>Due</Th>
                <Th>Status</Th>
                <Th>Accepted</Th>
                {anySteps ? <Th>Next step</Th> : null}
              </tr>
            </thead>
            <tbody>
              {milestoneRows.map((row) => (
                <tr key={row.id}>
                  <Td l="Milestone">
                    {row.name}
                    {rights?.can_edit ? (
                      <EditMilestone milestone={row} />
                    ) : null}
                  </Td>
                  <Td l="Due" className="whitespace-nowrap">
                    {formatDate(row.due_on, { now })}
                  </Td>
                  <Td l="Status">
                    <StatusChip
                      enumName="milestone_status"
                      value={row.status}
                    />
                  </Td>
                  <Td l="Accepted">
                    {formatDateTime(row.accepted_at, {
                      now,
                      missing:
                        row.status === "accepted"
                          ? "Time not recorded"
                          : "Not yet",
                    })}
                  </Td>
                  {anySteps ? (
                    <Td l="Next step">
                      {row.steps.length > 0 ? (
                        <StepButtons
                          action={moveMilestone}
                          label={`Move the milestone ${row.name}`}
                          id={row.id}
                          steps={row.steps.map((to) => ({
                            to,
                            label: MILESTONE_STEP_LABEL[to],
                          }))}
                        />
                      ) : null}
                    </Td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {rights?.can_edit ? <AddMilestone projectId={project.id} /> : null}
      </Section>

      <Section id="project-tasks" title="Tasks">
        {tasks.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No tasks you can see on this project yet.
          </p>
        ) : (
          <ul
            className="flex flex-col gap-1"
            aria-label="Project tasks, nearest due first"
          >
            {tasks.map((task) => (
              <li
                key={task.id}
                className="group/badge flex flex-wrap items-center gap-2 text-sm"
              >
                <Link
                  href={`/tasks/${encodeURIComponent(task.key)}`}
                  className="text-link font-medium tabular-nums underline-offset-4 hover:underline"
                >
                  {task.key}
                </Link>
                <span>{task.title}</span>
                <StatusChip enumName="task_status" value={task.status} />
                <span className="text-muted-foreground">
                  {task.assignee ?? MISSING} · due{" "}
                  {formatDateTime(task.due_at, { now })}
                </span>
                <ThreadBadge
                  recordType="task"
                  recordId={task.id}
                  label={`${task.key} · ${task.title}`}
                  startPageKey={`project:${project.code}`}
                  goTo={`/tasks/${encodeURIComponent(task.key)}`}
                />
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section id="project-members" title="Members">
        {members.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No members listed. Brand and department access still applies.
          </p>
        ) : (
          <ul className="flex flex-col gap-1 text-sm">
            {members.map((member) => (
              <li key={member.id}>
                {member.name}
                {member.role ? (
                  <span className="text-muted-foreground">
                    {" "}
                    · {member.role}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {edits && people ? (
          <AddMember projectId={project.id} people={people} />
        ) : null}
      </Section>

      {edits ? (
        <Section id="project-edit" title="Change the details">
          {people ? (
            <ProjectDetailsForm
              project={{
                ...project,
                owner: project.owner ? { name: project.owner } : null,
              }}
              people={people}
            />
          ) : (
            <p role="alert" className="text-status-critical text-sm">
              The people to choose from could not be loaded. Reload the page to
              try again.
            </p>
          )}
        </Section>
      ) : null}
    </Page>
  );
}
