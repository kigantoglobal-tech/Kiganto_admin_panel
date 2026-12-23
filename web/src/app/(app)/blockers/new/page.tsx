import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { loadBlockableTasks } from "@/app/(app)/tasks/_components/BlockerData";
import { BlockerRaiseForm } from "@/app/(app)/tasks/_components/BlockerForms";
import { tasksAccess } from "@/app/(app)/tasks/_lib/access";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";

export const metadata: Metadata = { title: "Raise blocker · Kiganto OS" };

/** /blockers/new: raise a blocker on a task the person can see (?task=<id> preselects it). */
export default async function NewBlockerPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (tasksAccess(me.role) === "none") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Raise blocker</h1>
        <NoAccess />
      </div>
    );
  }
  const params = await searchParams;
  const task = one(params.task);
  const [tasks, options] = await Promise.all([
    loadBlockableTasks(),
    loadFormOptions(),
  ]);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/blockers"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to blockers
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Raise blocker</h1>
        <p className="text-muted-foreground text-sm">
          Say what the work is waiting for. The Team Lead names an owner, a next
          action and a review date.
        </p>
      </div>
      {tasks === null || options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : tasks.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          There are no open tasks you can see. A blocker is raised on a task.
        </p>
      ) : (
        <BlockerRaiseForm
          tasks={tasks}
          people={options.people}
          defaultTask={task && UUID.test(task) ? task : null}
        />
      )}
    </div>
  );
}
