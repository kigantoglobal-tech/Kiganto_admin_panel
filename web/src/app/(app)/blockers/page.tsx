import { OctagonAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import {
  istToday,
  loadRecordAlerts,
  one,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import {
  BLOCKER_LIMIT,
  type BlockerFilters,
  type BlockerStateFilter,
  type BlockerStatusFilter,
  loadBlockers,
} from "@/app/(app)/tasks/_components/BlockerData";
import {
  FilterLink,
  WorkBar,
} from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { BlockerTable } from "@/app/(app)/tasks/_components/BlockerList";
import { handoffsAccess } from "@/app/(app)/tasks/_lib/access";

export const metadata: Metadata = { title: "Blockers · Kiganto OS" };

const STATUSES: readonly { id: BlockerStatusFilter; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "resolved", label: "Resolved" },
  { id: "cancelled", label: "Cancelled" },
  { id: "all", label: "All" },
];
const STATES: readonly { id: BlockerStateFilter; label: string }[] = [
  { id: "all", label: "Any state" },
  { id: "incomplete", label: "Missing owner or next step" },
  { id: "overdue", label: "Overdue" },
];

function href(f: BlockerFilters) {
  const params = new URLSearchParams();
  if (f.status !== "open") params.set("status", f.status);
  if (f.state !== "all") params.set("state", f.state);
  if (f.mine) params.set("mine", "1");
  const q = params.toString();
  return q ? `/blockers?${q}` : "/blockers";
}

const LEDE =
  "What stops work, oldest first: who owns it, what happens next and by when.";

/**
 * /blockers (docs/02 F8, spec blockers): the blocker register, oldest first,
 * with who owns each one, how long it has been open, and what P1-T13's
 * blocker rule looks for (owner, next action, review date). RLS decides every
 * row; the Portal Admin gets the no-access panel (docs/04 §3).
 */
export default async function BlockersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!handoffsAccess(me.role)) {
    return (
      <Page>
        <PageHead title="Blockers" lede={LEDE} />
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Blockers belong to the work in tasks and projects. The Portal Admin
          looks after integrations, imports and access instead.
        </NoAccess>
      </Page>
    );
  }
  const params = await searchParams;
  const filters: BlockerFilters = {
    status: STATUSES.find((s) => s.id === one(params.status))?.id ?? "open",
    state: STATES.find((s) => s.id === one(params.state))?.id ?? "all",
    mine: one(params.mine) === "1",
  };
  const today = istToday();
  const rows = await loadBlockers(filters, today);
  const alerts = rows
    ? await loadRecordAlerts(
        "blocker",
        rows.map((r) => r.id),
      )
    : new Map();

  return (
    <Page>
      <PageHead
        above={<WorkBar role={me.role} current="/blockers" />}
        title="Blockers"
        lede={LEDE}
        actions={
          <Link href="/blockers/new" className={buttonVariants()}>
            Raise blocker
          </Link>
        }
      />
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2">
          <nav aria-label="Blocker status" className="flex flex-wrap gap-1">
            {STATUSES.map((s) => (
              <FilterLink
                key={s.id}
                href={href({ ...filters, status: s.id })}
                active={filters.status === s.id}
              >
                {s.label}
              </FilterLink>
            ))}
          </nav>
          <nav aria-label="Blocker state" className="flex flex-wrap gap-1">
            {STATES.map((s) => (
              <FilterLink
                key={s.id}
                href={href({ ...filters, state: s.id })}
                active={filters.state === s.id}
              >
                {s.label}
              </FilterLink>
            ))}
            <FilterLink
              href={href({ ...filters, mine: !filters.mine })}
              active={filters.mine}
            >
              {filters.mine ? "Showing mine" : "Only mine"}
            </FilterLink>
          </nav>
        </div>
        {rows === null ? (
          <ErrorState description="The blockers could not be loaded. Nothing that was saved is lost. Try again in a moment." />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No blockers here"
            icon={OctagonAlert}
            action={
              <Link
                href="/blockers/new"
                className={buttonVariants({ variant: "outline" })}
              >
                Raise blocker
              </Link>
            }
          >
            Blockers on the tasks and projects you can see show here, oldest
            first, with their owner and next step.
          </EmptyState>
        ) : (
          <>
            {rows.length >= BLOCKER_LIMIT ? (
              <p className="text-muted-foreground text-sm" role="status">
                Showing the first {BLOCKER_LIMIT} blockers. Narrow the filters
                to see the rest.
              </p>
            ) : null}
            <BlockerTable
              rows={rows}
              alerts={alerts}
              today={today}
              caption="Blockers"
            />
          </>
        )}
      </div>
    </Page>
  );
}
