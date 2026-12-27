import { Plus, Scale } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { DecisionTable } from "./_components/DecisionTable";
import {
  DECISION_LIMIT,
  type DecisionFilters,
  type DecisionStatusFilter,
  decisionsAccess,
  loadDecisionRemarkKeys,
  loadDecisions,
} from "./_lib/data";
import {
  istToday,
  loadRecordAlerts,
  one,
  type SearchParams,
} from "./_lib/registers";

export const metadata: Metadata = { title: "Decisions · Kiganto OS" };

const STATUSES: readonly { id: DecisionStatusFilter; label: string }[] = [
  { id: "open", label: "Waiting" },
  { id: "decided", label: "Decided" },
  { id: "deferred", label: "Deferred" },
  { id: "cancelled", label: "Cancelled" },
  { id: "all", label: "All" },
];
const WHO: readonly { id: DecisionFilters["who"]; label: string }[] = [
  { id: "all", label: "Everyone's" },
  { id: "decider", label: "Waiting on me" },
  { id: "owner", label: "Raised by me" },
];

function href(f: DecisionFilters) {
  const params = new URLSearchParams();
  if (f.status !== "open") params.set("status", f.status);
  if (f.who !== "all") params.set("who", f.who);
  const q = params.toString();
  return q ? `/decisions?${q}` : "/decisions";
}

/**
 * /decisions (docs/02 F22, docs/09 §4 "TL and above"): what is waiting for
 * the Founder or the Business Head, nearest needed-by date first. RLS decides
 * every row (the top reads all; a raiser reads their own).
 */
export default async function DecisionsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = decisionsAccess(me.role);
  if (access === "none") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Decisions</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          The decision register is for Team Leads and above. Ask your team lead
          to raise a decision, or start a decision remark on the record.
        </NoAccess>
      </div>
    );
  }
  const params = await searchParams;
  const filters: DecisionFilters = {
    status: STATUSES.find((s) => s.id === one(params.status))?.id ?? "open",
    who: WHO.find((s) => s.id === one(params.who))?.id ?? "all",
  };
  const today = istToday();
  const rows = await loadDecisions(filters);
  const [alerts, remarks] = rows
    ? await Promise.all([
        loadRecordAlerts(
          "decision",
          rows.map((r) => r.id),
        ),
        loadDecisionRemarkKeys(rows),
      ])
    : [new Map(), new Map()];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Decisions</h1>
        <Link href="/decisions/new" className={buttonVariants()}>
          <Plus aria-hidden="true" />
          Raise decision
        </Link>
      </div>
      <div className="flex flex-col gap-2">
        <nav aria-label="Decision status" className="flex flex-wrap gap-2">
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
        <nav aria-label="Whose decisions" className="flex flex-wrap gap-2">
          {WHO.map((s) => (
            <FilterLink
              key={s.id}
              href={href({ ...filters, who: s.id })}
              active={filters.who === s.id}
            >
              {s.label}
            </FilterLink>
          ))}
        </nav>
      </div>
      {rows === null ? (
        <ErrorState description="The decisions could not be loaded. Nothing that was saved is lost. Try again in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState
          title="No decisions here"
          icon={Scale}
          action={
            <Link
              href="/decisions/new"
              className={buttonVariants({ variant: "outline" })}
            >
              Raise decision
            </Link>
          }
        >
          {access === "decide"
            ? "Decisions raised for the Founder or the Business Head show here, nearest needed-by date first."
            : "Decisions you raise show here until the Founder or the Business Head decides them."}
        </EmptyState>
      ) : (
        <>
          {rows.length >= DECISION_LIMIT ? (
            <p className="text-muted-foreground text-sm" role="status">
              Showing the first {DECISION_LIMIT} decisions. Narrow the filters
              to see the rest.
            </p>
          ) : null}
          <DecisionTable
            rows={rows}
            remarks={remarks}
            alerts={alerts}
            today={today}
            caption="Decisions"
          />
        </>
      )}
    </div>
  );
}
