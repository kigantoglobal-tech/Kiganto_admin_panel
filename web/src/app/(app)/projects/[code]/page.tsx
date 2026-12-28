import type { Metadata } from "next";
import Link from "next/link";
import { RequestAccessPanel } from "@/components/access/RequestAccessPanel";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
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

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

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
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Project</h1>
        <NoAccess actions={back} />
      </div>
    );
  }
  const load = await loadProject(code);
  if (load.state === "error") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Project {code}</h1>
        <ErrorState description="This project could not be loaded. Try again in a moment." />
      </div>
    );
  }
  if (load.state === "missing") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Project {code}</h1>
        <RequestAccessPanel
          scopeType="project"
          reference={code}
          canRequest={me.role !== "portal_admin"}
          actions={back}
        />
      </div>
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
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/projects"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to projects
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
            startPageKey={`project:${project.code}`}
            goTo={`/projects/${encodeURIComponent(project.code)}`}
          />
          <AlertBadge label={project.code} count={alerts.get(project.id)} />
        </div>
      </div>

      {alerts.has(project.id) ? (
        <RecordAlerts
          recordType="project"
          recordId={project.id}
          what="project"
          path={`/projects/${encodeURIComponent(project.code)}`}
          pageKey="projects"
        />
      ) : null}
      <section
        aria-labelledby="project-facts"
        className="bg-card rounded-xl border p-4"
      >
        <h2 id="project-facts" className="mb-3 text-base font-semibold">
          Details
        </h2>
        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Kind">{enumLabel("project_kind", project.kind)}</Fact>
          <Fact label="Health">
            {project.health ? (
              <StatusChip enumName="health" value={project.health} />
            ) : (
              "not reviewed"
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
          <p className="mt-4 text-sm">
            <Link
              href={`/tech/projects/${encodeURIComponent(project.code)}`}
              className="text-link underline-offset-4 hover:underline"
            >
              Approval, milestones, defects and releases in {project.unit}
            </Link>
          </p>
        ) : null}
        {project.description ? (
          <p className="mt-4 text-sm whitespace-pre-line">
            {project.description}
          </p>
        ) : null}
        {edits ? (
          <div className="mt-4">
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
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="project-milestones"
        className="flex flex-col gap-2"
      >
        <h2 id="project-milestones" className="text-base font-semibold">
          Milestones
        </h2>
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
          <ScrollRegion
            label="Milestones, earliest first"
            className="rounded-xl border"
          >
            <table
              className="w-full text-[13px]"
              aria-label="Milestones, earliest first"
            >
              <thead className="bg-muted/40 text-muted-foreground text-left">
                <tr>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Milestone
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Due
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-3 py-2 font-medium">
                    Accepted
                  </th>
                  {anySteps ? (
                    <th scope="col" className="px-3 py-2 font-medium">
                      Next step
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {milestoneRows.map((row) => (
                  <tr key={row.id} className="h-9 border-t">
                    <td className="px-3 py-1.5">
                      {row.name}
                      {rights?.can_edit ? (
                        <EditMilestone milestone={row} />
                      ) : null}
                    </td>
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {formatDate(row.due_on, { now })}
                    </td>
                    <td className="px-3 py-1.5">
                      <StatusChip
                        enumName="milestone_status"
                        value={row.status}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      {formatDateTime(row.accepted_at, {
                        now,
                        missing:
                          row.status === "accepted"
                            ? "Time not recorded"
                            : "Not yet",
                      })}
                    </td>
                    {anySteps ? (
                      <td className="px-3 py-1.5">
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
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        )}
        {rights?.can_edit ? <AddMilestone projectId={project.id} /> : null}
      </section>

      <section aria-labelledby="project-tasks" className="flex flex-col gap-2">
        <h2 id="project-tasks" className="text-base font-semibold">
          Tasks
        </h2>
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
      </section>

      <section
        aria-labelledby="project-members"
        className="flex flex-col gap-2"
      >
        <h2 id="project-members" className="text-base font-semibold">
          Members
        </h2>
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
      </section>

      {edits ? (
        <section aria-labelledby="project-edit" className="flex flex-col gap-3">
          <h2 id="project-edit" className="text-base font-semibold">
            Change the details
          </h2>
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
        </section>
      ) : null}
    </div>
  );
}
