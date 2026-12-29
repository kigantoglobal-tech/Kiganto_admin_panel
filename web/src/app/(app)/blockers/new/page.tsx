import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { loadBlockableTasks } from "@/app/(app)/tasks/_components/BlockerData";
import { BlockerRaiseForm } from "@/app/(app)/tasks/_components/BlockerForms";
import { handoffsAccess } from "@/app/(app)/tasks/_lib/access";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";

export const metadata: Metadata = { title: "Raise blocker · Kiganto OS" };

const LEDE =
  "Say what the work is waiting for. The Team Lead names an owner, a next action and a review date.";

/** /blockers/new: raise a blocker on a task the person can see (?task=<id> preselects it). */
export default async function NewBlockerPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!handoffsAccess(me.role)) {
    return (
      <Page>
        <PageHead title="Raise blocker" lede={LEDE} />
        <NoAccess />
      </Page>
    );
  }
  const params = await searchParams;
  const task = one(params.task);
  const [tasks, options] = await Promise.all([
    loadBlockableTasks(),
    loadFormOptions(),
  ]);
  return (
    <Page>
      <PageHead
        above={
          <CancelLink
            href="/blockers"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Cancel
          </CancelLink>
        }
        title="Raise blocker"
        lede={LEDE}
      />
      {tasks === null || options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : tasks.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          There are no open tasks you can see. A blocker is raised on a task.
        </p>
      ) : (
        <Card>
          <BlockerRaiseForm
            tasks={tasks}
            people={options.people}
            defaultTask={task && UUID.test(task) ? task : null}
          />
        </Card>
      )}
    </Page>
  );
}
