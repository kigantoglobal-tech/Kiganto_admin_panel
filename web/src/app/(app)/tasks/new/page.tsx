import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { loadDecision } from "@/app/(app)/decisions/_lib/data";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { NewTaskForm } from "../_components/NewTaskForm";
import { tasksAccess } from "../_lib/access";
import {
  loadFormOptions,
  loadProjectOptions,
  loadSowLines,
} from "../_lib/data";
import { isoToIstLocal } from "../_lib/schema";

export const metadata: Metadata = { title: "New task · Kiganto OS" };

/** The next day at 7:30 pm IST, when the office closes (settings.working_hours, Q-12). */
function defaultDue(now: Date): string {
  const tomorrow = isoToIstLocal(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  return `${tomorrow.slice(0, 10)}T19:30`;
}

/**
 * /tasks/new (docs/02 F8 "assign"; docs/09 §3 "N" new task). Who may assign
 * whom is the database's rule (can_write_task: Team Leads, the AM on their
 * brands, the Business Head, DMH and OH in scope; everyone else for
 * themselves); the roles without W in docs/04 §3 (the Founder, Head of
 * Sales, Sales executive, Sales Ops, HR, Talent, Finance, the Portal Admin)
 * file no task and get the no-access panel; they work on the tasks assigned
 * to them from My tasks. A refused task is reported in plain words.
 * ?decision=<id> files a follow-up task of a decision that was made (F22).
 */
export default async function NewTaskPage({
  searchParams,
}: {
  searchParams?: SearchParams;
}) {
  const me = await requireMe();
  if (tasksAccess(me.role) !== "work") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">New task</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Your role does not file tasks. Your own tasks are in My tasks; ask
          your lead to add one for you.
        </NoAccess>
      </div>
    );
  }
  const asked = one((await searchParams)?.decision);
  const [options, sowLines, projects, decision] = await Promise.all([
    loadFormOptions(),
    loadSowLines(),
    loadProjectOptions(),
    asked && UUID.test(asked) ? loadDecision(asked) : null,
  ]);
  const decided =
    decision && decision !== "error" && decision.status === "decided"
      ? decision
      : null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link
          href="/tasks"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to tasks
        </Link>
        <h1 className="text-2xl font-semibold">New task</h1>
        <p className="text-muted-foreground text-sm">
          Say the action to take and when it is due. The task gets its key when
          it is saved.
        </p>
      </div>
      {asked && !decided ? (
        <p role="status" className="rounded-lg border px-3 py-2 text-sm">
          That decision is not made yet, or you cannot open it. What you add
          here is a task of its own.
        </p>
      ) : null}
      {options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <NewTaskForm
          options={options}
          sowLines={sowLines}
          projects={projects}
          decision={
            decided
              ? {
                  id: decided.id,
                  title: decided.title,
                  text: (decided.decision ?? "").slice(0, 2000),
                  brandId: decided.brand?.id ?? null,
                }
              : null
          }
          meId={me.person.id}
          defaultDue={defaultDue(new Date())}
          defaultDepartment={me.department?.id ?? null}
        />
      )}
    </div>
  );
}
