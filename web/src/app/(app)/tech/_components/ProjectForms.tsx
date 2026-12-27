import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import type { PersonRef } from "@/app/(app)/decisions/_lib/registers";
import type {
  Milestone,
  NewProjectChoices,
  ProjectPerson,
  TechProjectDetail,
} from "../_lib/data";
import { rowVersion } from "../_lib/model";
import {
  addMember,
  createProject,
  saveMilestone,
  saveProject,
} from "../actions";
import { TechForm } from "./TechForm";

/**
 * The forms of a project, for every department: /projects and /tech show the
 * same ones. Show all but the first to whoever may change the project
 * (tech_project_rights.can_edit); the database asks again.
 */

/** Adds a project. Which departments, brands and steps it offers is the page's. */
export function NewProjectForm({
  choices: { departments, brands, owners, steps },
  page,
  department,
  startWithSteps,
}: {
  choices: NewProjectChoices;
  /** Where the new project opens. */
  page: "projects" | "tech";
  /** The department it starts with, if it is one of those offered. */
  department?: string;
  startWithSteps: boolean;
}) {
  const tech = departments.some((d) => d.tech);
  const other = departments.some((d) => !d.tech);
  const only = departments.length === 1 ? departments[0].code : undefined;
  const needsBrand = departments.every((d) => d.needsBrand);
  const starts = [
    ...(tech
      ? [
          {
            id: "proposal_drafting",
            label: other
              ? "Proposal drafting: AI and Tech only, it needs an internal approval"
              : "Proposal drafting: it needs an internal approval",
          },
        ]
      : []),
    {
      id: "planning",
      label: tech && !other ? "Planning: no proposal to send" : "Planning",
    },
    ...(other
      ? [
          {
            id: "active",
            label: tech
              ? "Active: the work has begun, not for AI and Tech"
              : "Active: the work has begun",
          },
        ]
      : []),
  ];
  return (
    <TechForm
      action={createProject}
      label="New project"
      hidden={{ page }}
      submit="Add project"
      fields={[
        {
          name: "team",
          label: page === "tech" ? "Team" : "Department",
          type: "select",
          value:
            only ?? departments.find((d) => d.code === department)?.code ?? "",
          empty: page === "tech" ? "Choose a team" : "Choose a department",
          options: departments.map((d) => ({ id: d.code, label: d.name })),
          required: true,
        },
        { name: "name", label: "Project name", required: true },
        {
          name: "kind",
          label: "What it is",
          type: "select",
          empty: "Choose what it is",
          options: ENUM_VALUES.project_kind.map((kind) => ({
            id: kind,
            label: enumLabel("project_kind", kind),
          })),
          required: true,
        },
        {
          name: "brand_id",
          label: "Brand",
          type: "select",
          empty: needsBrand ? "Choose a brand" : "Internal, no brand",
          options: brands,
          required: needsBrand,
        },
        {
          name: "owner_id",
          label: "Project owner",
          type: "select",
          empty: "Choose an owner",
          options: owners,
          hint: tech
            ? "The owner does not approve its proposal or accept its milestones."
            : "The owner does not accept its milestones.",
          required: true,
        },
        {
          name: "status",
          label: "Starts at",
          type: "select",
          value: other ? "planning" : "proposal_drafting",
          options: starts,
          required: true,
        },
        { name: "start_on", label: "Start (optional)", type: "date" },
        {
          name: "target_end_on",
          label: "Target end (optional)",
          type: "date",
        },
        ...(steps.length
          ? [
              {
                name: "steps",
                label: "Start with the steps",
                type: "steps" as const,
                value: startWithSteps ? "on" : "",
                options: steps.map((name) => ({ id: name, label: name })),
              },
            ]
          : []),
        {
          name: "description",
          label: "Scope (optional)",
          type: "textarea",
          hint: "No passwords, keys or client logins.",
        },
      ]}
    />
  );
}

export function AddMember({
  projectId,
  people,
}: {
  projectId: string;
  people: readonly ProjectPerson[];
}) {
  return (
    <details>
      <summary className="text-link w-fit cursor-pointer text-sm">
        Add a member
      </summary>
      <div className="mt-3">
        <TechForm
          action={addMember}
          label="Add a member"
          hidden={{ project_id: projectId }}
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
  );
}

/** The name and the due day of a milestone that is there already. */
export function EditMilestone({
  milestone,
}: {
  milestone: Pick<Milestone, "id" | "name" | "due_on" | "status">;
}) {
  const accepted = milestone.status === "accepted";
  return (
    <details>
      <summary className="text-link w-fit cursor-pointer text-sm">
        Change<span className="sr-only"> the milestone {milestone.name}</span>
      </summary>
      <div className="mt-3">
        <TechForm
          action={saveMilestone}
          label={`Change the milestone ${milestone.name}`}
          hidden={{ id: milestone.id }}
          version={rowVersion("milestones", milestone)}
          submit="Save milestone"
          fields={[
            {
              name: "name",
              label: "Milestone",
              value: milestone.name,
              hint: accepted
                ? "The due day of an accepted milestone does not change."
                : undefined,
              required: true,
            },
            ...(accepted
              ? []
              : [
                  {
                    name: "due_on",
                    label: "Due",
                    type: "date" as const,
                    value: milestone.due_on,
                    hint: "Once the due day has passed, moving it does not undo that the milestone was late.",
                    required: true,
                  },
                ]),
          ]}
        />
      </div>
    </details>
  );
}

export function ProjectDetailsForm({
  project,
  people,
}: {
  project: Pick<
    TechProjectDetail,
    | "id"
    | "name"
    | "owner_id"
    | "start_on"
    | "target_end_on"
    | "health"
    | "health_reason"
    | "description"
  > & { owner: Pick<PersonRef, "name"> | null };
  people: readonly ProjectPerson[];
}) {
  return (
    <TechForm
      action={saveProject}
      label="Change the details"
      hidden={{ id: project.id }}
      version={rowVersion("projects", project)}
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
  );
}
