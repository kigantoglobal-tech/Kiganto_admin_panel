import { formatDate } from "@/lib/format";
import { CALLERS, peopleOptions, words } from "../../_components/fields";
import { personText } from "../../_components/Pipeline";
import { type FieldSpec, RecordForm } from "../../_components/RecordForm";
import type { DealPage, GrowthPlan as Plan } from "../../_lib/data";
import type { Values } from "../../_lib/errors";
import { PLAN_STATUS } from "../../_lib/schema";
import { type DealRef, saveGrowthPlan } from "../../actions";
import { Fact, Facts, FileLink, Muted, Section } from "./parts";

const sentence = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);

function values(plan: Plan): Values {
  return {
    status: plan.status ?? "draft",
    prepared_by: words(plan.prepared_by),
    presented_by: words(plan.presented_by),
    presented_on: words(plan.presented_on),
    summary: words(plan.summary),
    proposed_actions: words(plan.proposed_actions),
    file_url: words(plan.file_url),
  };
}

export function GrowthPlan({
  page,
  dealRef,
  canEdit,
  now,
}: {
  page: DealPage;
  dealRef: DealRef;
  canEdit: boolean;
  now: Date;
}) {
  const { plans, people, names } = page;
  const latest = plans[0];
  const fields = (plan?: Plan): FieldSpec[] => [
    {
      name: "status",
      label: "Status",
      type: "select",
      options: PLAN_STATUS.map((value) => ({ value, label: sentence(value) })),
    },
    { name: "presented_on", label: "Presented on", type: "date" },
    {
      name: "prepared_by",
      label: "Prepared by",
      type: "select",
      options: peopleOptions(
        people,
        ["account_manager", "team_lead"],
        "Nobody yet",
        { id: plan?.prepared_by ?? null, names },
      ),
    },
    {
      name: "presented_by",
      label: "Presented by",
      type: "select",
      options: peopleOptions(people, CALLERS, "Nobody yet", {
        id: plan?.presented_by ?? null,
        names,
      }),
    },
    {
      name: "proposed_actions",
      label: "Proposed actions",
      type: "textarea",
      required: true,
      hint: "Channels, content, budget split, timeline, targets.",
    },
    { name: "summary", label: "What was discussed", type: "textarea" },
    { name: "file_url", label: "Plan file (Drive)", type: "url", wide: true },
  ];
  return (
    <Section id="growth-plan" title="Growth plan">
      {plans.length === 0 ? (
        <Muted>
          Not recorded yet. It comes after the C2 call and before the proposal.
        </Muted>
      ) : (
        <ul className="flex flex-col gap-3">
          {plans.map((plan) => (
            <li key={plan.id} className="rounded-lg border p-3">
              <h3 className="mb-2 text-sm font-semibold">
                Version {plan.version ?? "not known"} ·{" "}
                {sentence(plan.status ?? "draft")}
              </h3>
              <Facts>
                <Fact label="Presented on">
                  {formatDate(plan.presented_on, {
                    now,
                    missing: "Not presented yet",
                  })}
                </Fact>
                <Fact label="Presented by">
                  {personText(plan.presented_by, names, "Nobody yet")}
                </Fact>
                <Fact label="Prepared by">
                  {personText(plan.prepared_by, names, "Nobody yet")}
                </Fact>
                <Fact label="Plan file">
                  <FileLink
                    url={plan.file_url}
                    missing="No file yet"
                    label="Open plan file"
                  />
                </Fact>
              </Facts>
              <p className="mt-2 text-sm whitespace-pre-line">
                {plan.proposed_actions ?? "No proposed actions yet"}
              </p>
              {plan.summary ? (
                <p className="text-muted-foreground mt-1 text-sm whitespace-pre-line">
                  {plan.summary}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {canEdit && latest ? (
        <RecordForm
          title="Edit the growth plan"
          openLabel="Edit the growth plan"
          fields={fields(latest)}
          initial={values(latest)}
          base={latest.updated_at}
          action={saveGrowthPlan.bind(null, dealRef, latest.id)}
          submitLabel="Save growth plan"
        />
      ) : null}
      {canEdit ? (
        <RecordForm
          title="New growth plan"
          openLabel={
            latest ? "Add a new growth plan version" : "Record growth plan"
          }
          fields={fields()}
          initial={{ status: "draft" }}
          adds
          action={saveGrowthPlan.bind(null, dealRef, null)}
          submitLabel="Add growth plan"
        />
      ) : null}
    </Section>
  );
}
