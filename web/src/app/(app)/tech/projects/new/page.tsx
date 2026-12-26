import type { Metadata } from "next";
import Link from "next/link";
import { projectsAccess } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import { LINK, TechNoAccess } from "../../_components/parts";
import { TechForm } from "../../_components/TechForm";
import { loadNewProjectOptions } from "../../_lib/data";
import { offersNewProject, TEAMS } from "../../_lib/model";
import { createProject } from "../../actions";

export const metadata: Metadata = {
  title: "New project · AI and Tech · Kiganto OS",
};

/** /tech/projects/new: a project of AI Studio or Tech (docs/02 F26). */
export default async function NewTechProjectPage() {
  const me = await requireMe();
  if (
    !projectsAccess(me.role) ||
    !offersNewProject(me.role, me.department?.code ?? null)
  )
    return (
      <TechNoAccess title="New project">
        Projects are added by the Team Lead of AI or Tech, the Operations Head,
        the Business Head, or the Account Manager of the brand.
      </TechNoAccess>
    );
  const options = await loadNewProjectOptions();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/tech" className={`${LINK} text-sm`}>
          Back to AI and Tech
        </Link>
        <h1 className="text-2xl font-semibold">New project</h1>
      </div>
      {options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <TechForm
          action={createProject}
          label="New project"
          submit="Add project"
          fields={[
            {
              name: "team",
              label: "Team",
              type: "select",
              value: TEAMS.find((t) => t.department === me.department?.code)
                ?.department,
              empty: "Choose a team",
              options: TEAMS.map((t) => ({ id: t.department, label: t.label })),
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
              empty: "Internal, no brand",
              options: options.brands,
            },
            {
              name: "owner_id",
              label: "Project owner",
              type: "select",
              empty: "Choose an owner",
              options: options.owners,
              hint: "The owner does not approve its proposal or accept its milestones.",
              required: true,
            },
            {
              name: "status",
              label: "Starts at",
              type: "select",
              value: "proposal_drafting",
              options: [
                {
                  id: "proposal_drafting",
                  label: "Proposal drafting: it needs an internal approval",
                },
                { id: "planning", label: "Planning: no proposal to send" },
              ],
              required: true,
            },
            { name: "start_on", label: "Start (optional)", type: "date" },
            {
              name: "target_end_on",
              label: "Target end (optional)",
              type: "date",
            },
            {
              name: "description",
              label: "Scope (optional)",
              type: "textarea",
              hint: "No passwords, keys or client logins.",
            },
          ]}
        />
      )}
    </div>
  );
}
