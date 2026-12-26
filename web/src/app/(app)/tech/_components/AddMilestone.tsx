import { addMilestone } from "../actions";
import { TechForm } from "./TechForm";

/**
 * Adds a milestone to any project (P4-T08's form and action; every project
 * follows the same milestone steps since P4-T01). Show it to whoever may
 * change the project (tech_project_rights.can_edit); the database asks again.
 */
export function AddMilestone({ projectId }: { projectId: string }) {
  return (
    <details>
      <summary className="text-link w-fit cursor-pointer text-sm">
        Add a milestone
      </summary>
      <div className="mt-3">
        <TechForm
          action={addMilestone}
          label="Add a milestone"
          hidden={{ project_id: projectId }}
          submit="Add milestone"
          fields={[
            { name: "name", label: "Milestone", required: true },
            { name: "due_on", label: "Due", type: "date", required: true },
            {
              name: "acceptance_criteria",
              label: "How it is accepted (optional)",
              type: "textarea",
            },
          ]}
        />
      </div>
    </details>
  );
}
