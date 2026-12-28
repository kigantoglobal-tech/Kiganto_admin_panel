import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import {
  NewTemplateForm,
  TemplateForm,
  UseTemplateForm,
} from "../_components/forms";
import { ContentNav, ContentNoAccess } from "../_components/parts";
import { loadTemplates } from "../_lib/data";
import { checkPoints, contentAccess, isTeamLead } from "../_lib/model";
import { templateStart } from "../_lib/start";

export const metadata: Metadata = { title: "QC checklists · Kiganto OS" };

/**
 * The QC checklists for posts (docs/02 F11). One is in use; everyone reads it, Team Leads, the Business Head and the Founder write it (docs/04).
 * TODO(Q-21): the first one is a general list, until Kiganto's own checklist and editing SOP are shared.
 */
export default async function ChecklistsPage() {
  const me = await requireMe();
  if (!contentAccess(me.role)) return <ContentNoAccess />;
  const templates = await loadTemplates();
  const edits = isTeamLead(me.role);
  return (
    <Page>
      <PageHead
        title="QC checklists"
        lede={
          <>
            Nothing is scheduled or published before every point of the
            checklist in use is yes. A post that passed keeps the points it was
            checked with, also when the list changes later.
            {edits
              ? " The list you start with is a general one: put Kiganto's own points in its place."
              : " Team Leads change it."}
          </>
        }
      >
        <ContentNav current="checklists" />
      </PageHead>
      {templates === null ? (
        <ErrorState description="The checklists could not be loaded. Try again in a moment." />
      ) : templates.some((t) => t.active) ? null : (
        <p role="alert" className="text-sm">
          No checklist is in use, so no QC can pass.
          {edits ? " Choose one below." : " Ask a Team Lead to choose one."}
        </p>
      )}
      {templates?.map((template) => (
        <Section
          key={template.id}
          id={`t-${template.id}`}
          title={
            <>
              {template.name}
              <span className="text-muted-foreground text-sm font-normal">
                {template.active ? " · in use" : " · not in use"}
              </span>
            </>
          }
        >
          <ol className="list-decimal pl-5 text-sm">
            {checkPoints(template.items).map((point) => (
              <li key={point.code} className="wrap-anywhere">
                {point.question}
                {point.required ? "" : " (may not apply)"}
              </li>
            ))}
          </ol>
          {edits && !template.active ? (
            <UseTemplateForm id={template.id} name={template.name} />
          ) : null}
          {edits ? (
            <details>
              <summary
                aria-label={`Edit ${template.name}`}
                className="text-link cursor-pointer text-sm underline-offset-4 hover:underline"
              >
                Edit
              </summary>
              <div className="mt-3">
                <TemplateForm
                  id={template.id}
                  name={template.name}
                  start={templateStart(template)}
                />
              </div>
            </details>
          ) : null}
        </Section>
      ))}
      {edits && templates ? (
        <Section id="new-checklist" title="New checklist">
          <NewTemplateForm />
        </Section>
      ) : null}
    </Page>
  );
}
