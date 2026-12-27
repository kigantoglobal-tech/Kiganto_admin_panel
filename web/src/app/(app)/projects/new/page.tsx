import type { Metadata } from "next";
import Link from "next/link";
import { NewProjectForm } from "@/app/(app)/tech/_components/ProjectForms";
import { loadNewProjectChoices } from "@/app/(app)/tech/_lib/data";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";

export const metadata: Metadata = {
  title: "New project · Projects · Kiganto OS",
};

/**
 * /projects/new (docs/02 F8): a project of any department that delivers work,
 * for whoever the database lets write one there (new_project_departments).
 */
export default async function NewProjectPage() {
  const me = await requireMe();
  const choices = await loadNewProjectChoices();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/projects"
          className="text-link w-fit text-sm underline-offset-4 hover:underline"
        >
          Back to projects
        </Link>
        <h1 className="text-2xl font-semibold">New project</h1>
      </div>
      {choices === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : choices.departments.length === 0 ? (
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Projects are added by the Team Lead of the department, the Digital
          Marketing Head, the Operations Head, the Business Head, the Founder,
          or the Account Manager of the brand.
        </NoAccess>
      ) : (
        <NewProjectForm
          choices={choices}
          page="projects"
          department={me.department?.code}
          startWithSteps
        />
      )}
    </div>
  );
}
