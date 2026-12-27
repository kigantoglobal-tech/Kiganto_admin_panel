import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import {
  dayText,
  istToday,
  loadRecordAlerts,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import {
  blockerState,
  loadBlocker,
} from "@/app/(app)/tasks/_components/BlockerData";
import { BlockerEditForm } from "@/app/(app)/tasks/_components/BlockerForms";
import {
  BlockerBadges,
  BlockerScope,
  BlockerStateText,
} from "@/app/(app)/tasks/_components/BlockerList";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";

export const metadata: Metadata = { title: "Blocker · Kiganto OS" };

function NotFound() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Blocker</h1>
      <NoAccess
        title="This blocker is not available"
        actions={
          <Link
            href="/blockers"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to blockers
          </Link>
        }
      >
        It does not exist, or it is on work that is not shared with you. Ask
        your team lead if you need it.
      </NoAccess>
    </div>
  );
}

/** One blocker: what it stops, who owns it, its state and remarks; the Team Lead's fields. */
export default async function BlockerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireMe();
  const { id } = await params;
  if (!UUID.test(id)) return <NotFound />;
  const row = await loadBlocker(id);
  if (row === "error") {
    return (
      <ErrorState description="The blocker could not be loaded. Try again in a moment." />
    );
  }
  if (!row) return <NotFound />;
  const today = istToday();
  const state = blockerState(row, today);
  const [alerts, options] = await Promise.all([
    loadRecordAlerts("blocker", [row.id]),
    loadFormOptions(),
  ]);
  const facts: [string, React.ReactNode][] = [
    ["On", <BlockerScope key="on" row={row} />],
    ["Raised by", row.raised_by?.name ?? "Someone"],
    ["Raised", formatDateTime(row.created_at)],
    [
      "Open for",
      state.ageDays === 0 ? "Less than a day" : `${state.ageDays} days`,
    ],
    [
      "Owner",
      row.owner?.name ?? (
        <span key="o" className="text-status-critical font-medium">
          No owner
        </span>
      ),
    ],
    ["Needed from", row.needed_from?.name ?? "Not named"],
    ["Needed by", dayText(row.required_by)],
    [
      "Next action",
      row.next_action?.trim() || (
        <span key="n" className="text-status-critical">
          Not written
        </span>
      ),
    ],
    ["Next review", dayText(row.review_on)],
    [
      "Resolved",
      row.resolved_at ? formatDateTime(row.resolved_at) : "Not resolved",
    ],
  ];
  return (
    <div className="flex flex-col gap-5" data-blocker-id={row.id}>
      <div>
        <Link
          href="/blockers"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to blockers
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold">
            {row.impact?.trim() || "Blocker"}
          </h1>
          <StatusChip enumName="blocker_status" value={row.status} />
          <StatusChip enumName="severity" value={row.severity} />
          <BlockerBadges row={row} alerts={alerts} />
        </div>
        <div className="mt-1 text-sm">
          <BlockerStateText row={row} today={today} />
        </div>
      </div>
      <dl className="grid max-w-2xl grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="blocker-manage" className="flex flex-col gap-3">
        <h2 id="blocker-manage" className="text-lg font-semibold">
          Owner and next step
        </h2>
        <p className="text-muted-foreground text-sm">
          Team Leads and the people over the work set these. If you cannot,
          saving says so.
        </p>
        {options === null ? (
          <ErrorState description="The people list could not be loaded. Try again in a moment." />
        ) : (
          <BlockerEditForm
            id={row.id}
            people={options.people}
            current={{
              owner_id: row.owner?.id ?? null,
              next_action: row.next_action,
              review_on: row.review_on,
              severity: row.severity,
              status: row.status,
              updated_at: row.updated_at,
            }}
          />
        )}
      </section>
    </div>
  );
}
