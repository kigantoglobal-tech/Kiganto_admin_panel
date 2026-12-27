import type { Metadata } from "next";
import Link from "next/link";
import { projectsAccess } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { LINK, TechNoAccess } from "../../_components/parts";
import { NewProjectForm } from "../../_components/ProjectForms";
import { loadNewProjectChoices } from "../../_lib/data";
import { offersNewProject } from "../../_lib/model";

export const metadata: Metadata = {
  title: "New project · AI and Tech · Kiganto OS",
};

/**
 * /tech/projects/new: a project of AI Studio or Tech (docs/02 F26). It starts
 * with a proposal, whose days are not known yet, so the five steps (Q-33) are
 * offered but not ticked; /projects/new has them ticked for every department.
 */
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
  const all = await loadNewProjectChoices();
  const choices = all && {
    ...all,
    departments: all.departments.filter((d) => d.tech),
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link href="/tech" className={`${LINK} text-sm`}>
          Back to AI and Tech
        </Link>
        <h1 className="text-2xl font-semibold">New project</h1>
      </div>
      {choices === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <NewProjectForm
          choices={choices}
          page="tech"
          department={me.department?.code}
          startWithSteps={false}
        />
      )}
    </div>
  );
}
