import { ArrowLeftRight } from "lucide-react";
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
  FilterLink,
  WorkBar,
} from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import {
  HANDOFF_LIMIT,
  type HandoffFilters,
  type HandoffSide,
  type HandoffStatusFilter,
  loadHandoffs,
} from "@/app/(app)/tasks/_components/HandoffData";
import { HandoffTable } from "@/app/(app)/tasks/_components/HandoffList";
import { handoffsAccess } from "@/app/(app)/tasks/_lib/access";

export const metadata: Metadata = { title: "Handoffs · Kiganto OS" };

const STATUSES: readonly { id: HandoffStatusFilter; label: string }[] = [
  { id: "waiting", label: "Waiting" },
  { id: "requested", label: "Not accepted" },
  { id: "accepted", label: "Accepted" },
  { id: "declined", label: "Declined" },
  { id: "done", label: "Done" },
  { id: "all", label: "All" },
];
const SIDES: readonly { id: HandoffSide; label: string }[] = [
  { id: "all", label: "Every department" },
  { id: "incoming", label: "Coming to my department" },
  { id: "outgoing", label: "Asked by my department or me" },
];

function href(f: HandoffFilters) {
  const params = new URLSearchParams();
  if (f.status !== "waiting") params.set("status", f.status);
  if (f.side !== "all") params.set("side", f.side);
  const q = params.toString();
  return q ? `/handoffs?${q}` : "/handoffs";
}

const LEDE =
  "Work one department asks of another, nearest agreed date first, with who acts next.";

/**
 * /handoffs (docs/02 F9): cross-department handoffs, nearest agreed date
 * first, with who acts next. RLS decides every row; the Portal Admin gets
 * the no-access panel (docs/04 §3).
 */
export default async function HandoffsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!handoffsAccess(me.role)) {
    return (
      <Page>
        <PageHead title="Handoffs" lede={LEDE} />
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Handoffs are work passed between departments. The Portal Admin looks
          after integrations, imports and access instead.
        </NoAccess>
      </Page>
    );
  }
  const params = await searchParams;
  const filters: HandoffFilters = {
    status: STATUSES.find((s) => s.id === one(params.status))?.id ?? "waiting",
    side: SIDES.find((s) => s.id === one(params.side))?.id ?? "all",
  };
  const today = istToday();
  const rows = await loadHandoffs(filters);
  const alerts = rows
    ? await loadRecordAlerts(
        "handoff",
        rows.map((r) => r.id),
      )
    : new Map();

  return (
    <Page>
      <PageHead
        above={<WorkBar role={me.role} current="/handoffs" />}
        title="Handoffs"
        lede={LEDE}
        actions={
          <Link href="/handoffs/new" className={buttonVariants()}>
            Request handoff
          </Link>
        }
      />
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2">
          <nav aria-label="Handoff status" className="flex flex-wrap gap-1">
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
          <nav aria-label="Handoff direction" className="flex flex-wrap gap-1">
            {SIDES.map((s) => (
              <FilterLink
                key={s.id}
                href={href({ ...filters, side: s.id })}
                active={filters.side === s.id}
              >
                {s.label}
              </FilterLink>
            ))}
          </nav>
        </div>
        {rows === null ? (
          <ErrorState description="The handoffs could not be loaded. Nothing that was saved is lost. Try again in a moment." />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No handoffs here"
            icon={ArrowLeftRight}
            action={
              <Link
                href="/handoffs/new"
                className={buttonVariants({ variant: "outline" })}
              >
                Request handoff
              </Link>
            }
          >
            When one department asks another for work, for example Ads asking
            Studio for creatives, the request shows here until it is done.
          </EmptyState>
        ) : (
          <>
            {rows.length >= HANDOFF_LIMIT ? (
              <p className="text-muted-foreground text-sm" role="status">
                Showing the first {HANDOFF_LIMIT} handoffs. Narrow the filters
                to see the rest.
              </p>
            ) : null}
            <HandoffTable
              rows={rows}
              alerts={alerts}
              today={today}
              caption="Handoffs"
            />
          </>
        )}
      </div>
    </Page>
  );
}
