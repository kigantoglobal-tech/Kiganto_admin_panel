import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import Link from "next/link";
import { NewProjectForm } from "@/app/(app)/tech/_components/ProjectForms";
import { loadNewProjectChoices } from "@/app/(app)/tech/_lib/data";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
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
    <Page>
      <PageHead
        above={
          <CancelLink
            href="/projects"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Cancel
          </CancelLink>
        }
        title="New project"
        lede="Work with an owner, an end and milestones, for any department that delivers."
      />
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
        <Card>
          <NewProjectForm
            choices={choices}
            page="projects"
            department={me.department?.code}
            startWithSteps
          />
        </Card>
      )}
    </Page>
  );
}
