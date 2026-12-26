import { Repeat } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { loadTemplates, recurrenceText } from "../_lib/templates";

/**
 * /tasks?tab=templates (docs/02 F8, the Team Lead's Get started step): the
 * recurring work of the person's department, to read. The panel has no form
 * for it yet, and says so.
 */
export async function RecurringWork() {
  await requireMe();
  const templates = await loadTemplates();
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <Link
          href="/tasks"
          className="text-link w-fit text-sm underline-offset-4 hover:underline"
        >
          Back to tasks
        </Link>
        <h1 className="text-2xl font-semibold">Recurring work</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          These tasks are created by themselves, 7 days ahead, for the lead of
          the department. The panel has no form to add or change them yet.
        </p>
      </div>
      {templates === null ? (
        <ErrorState description="The recurring work could not be loaded. Try again in a moment." />
      ) : templates.length === 0 ? (
        <EmptyState title="No recurring work yet" icon={Repeat}>
          Work that comes back every week or month, such as a report, shows here
          once it is set up for your department.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Recurring work">
          {templates.map((template) => (
            <li
              key={template.id}
              data-template={template.id}
              className="bg-card flex flex-col gap-1 rounded-xl border p-4 text-sm"
            >
              <h2 className="font-medium">{template.name}</h2>
              <p className="text-muted-foreground">
                {template.active
                  ? recurrenceText(template.recurrence)
                  : "Switched off"}
                {" · "}
                {template.department ?? "The whole company"}
              </p>
              {template.tasks.length > 0 ? (
                <ol className="mt-1 list-decimal pl-5">
                  {template.tasks.map((title, i) => (
                    <li key={i}>{title}</li>
                  ))}
                </ol>
              ) : (
                <p>No tasks in it, so it creates nothing.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
