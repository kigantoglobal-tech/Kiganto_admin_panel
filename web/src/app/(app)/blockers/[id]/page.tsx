import { BackLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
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
    <Page>
      <PageHead title="Blocker" lede="What stops a piece of work." />
      <NoAccess
        title="This blocker is not available"
        actions={
          <BackLink
            href="/blockers"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to blockers
          </BackLink>
        }
      >
        It does not exist, or it is on work that is not shared with you. Ask
        your team lead if you need it.
      </NoAccess>
    </Page>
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
    <Page data-blocker-id={row.id}>
      <PageHead
        above={
          <BackLink
            href="/blockers"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Back to blockers
          </BackLink>
        }
        title={row.impact?.trim() || "Blocker"}
        lede={`Raised by ${row.raised_by?.name ?? "someone"}. Owner: ${row.owner?.name ?? "nobody yet"}.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip enumName="blocker_status" value={row.status} />
          <StatusChip enumName="severity" value={row.severity} />
          <BlockerBadges row={row} alerts={alerts} />
        </div>
        <div className="text-sm">
          <BlockerStateText row={row} today={today} />
        </div>
      </PageHead>
      <Cols
        className="gap-9 lg:gap-x-5"
        main={
          <Section
            id="blocker-manage"
            title="Owner and next step"
            lede="Team Leads and the people over the work set these. If you cannot, saving says so."
          >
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
          </Section>
        }
        side={
          <Card>
            <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        }
      />
    </Page>
  );
}
