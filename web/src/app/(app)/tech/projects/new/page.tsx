import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import { one, type SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { projectsAccess } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { BranchPage } from "@/components/layout/branch-page";
import { requireMe } from "@/lib/auth/require-me";
import { TechNoAccess } from "../../_components/parts";
import { NewProjectForm } from "../../_components/ProjectForms";
import { loadNewProjectChoices } from "../../_lib/data";
import { offersNewProject, placeAsked } from "../../_lib/model";

export const metadata: Metadata = {
  title: "New project · AI and Tech · Kiganto OS",
};

const LEDE =
  "It starts with a proposal, which is sent once it has its internal approval, or at planning when there is none to send.";

/**
 * /tech/projects/new: a project of Kiganto AI or Kiganto Tech (docs/02 F26);
 * `?branch=` is the one it was opened from. It starts
 * with a proposal, whose days are not known yet, so the five steps (Q-33) are
 * offered but not ticked; /projects/new has them ticked for every department.
 */
export default async function NewTechProjectPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (
    !projectsAccess(me.role) ||
    !offersNewProject(me.role, me.department?.code ?? null)
  )
    return (
      <TechNoAccess title="New project" lede={LEDE}>
        Projects are added by the Team Lead of AI or Tech, the Operations Head,
        the Business Head, or the Account Manager of the brand.
      </TechNoAccess>
    );
  const asked = one((await searchParams).branch);
  const branch = placeAsked(asked, me.department?.code);
  const all = await loadNewProjectChoices();
  const choices = all && {
    ...all,
    departments: all.departments.filter((d) => d.tech),
  };
  return (
    <Page>
      <PageHead
        above={
          <>
            <BranchPage branch={branch.unit} />
            <CancelLink
              href={branch.href}
              className="text-link w-fit text-sm underline-offset-4 hover:underline"
            >
              Cancel
            </CancelLink>
          </>
        }
        title="New project"
        lede={LEDE}
      />
      {choices === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <Card>
          <NewProjectForm
            choices={choices}
            page="tech"
            department={asked ? branch.key : me.department?.code}
            startWithSteps={false}
          />
        </Card>
      )}
    </Page>
  );
}
