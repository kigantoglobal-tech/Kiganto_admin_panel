import { Plus, Target } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { cn } from "@/lib/utils";
import { loadAlertBadges } from "../tasks/_shared/alert-badges";
import { CallsBoard } from "./_components/CallsBoard";
import { PipelineBoard, PipelineTable } from "./_components/Pipeline";
import { RoutingQueue } from "./_components/Routing";
import { salesAccess } from "./_lib/access";
import {
  type CallWindow,
  loadPipeline,
  loadPlannedCalls,
  PIPELINE_LIMIT,
} from "./_lib/data";
import { loadRouting } from "./_lib/leads";
import { SHOWS, type Show } from "./_lib/stages";

export const metadata: Metadata = { title: "Sales · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * /sales (docs/09 §4): planned calls with claiming, and the pipeline as a
 * board or a table with the days in stage; lost deals with their reasons.
 * Every filter is in the URL. RLS decides the rows (G-04).
 */
export default async function SalesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = salesAccess(me.role);
  if (!access.see) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Sales pipeline</h1>
        <NoAccess />
      </div>
    );
  }
  const params = await searchParams;
  const current =
    SHOWS.find((item) => item.id === one(params.show)) ?? SHOWS[0];
  const table = one(params.layout) === "table";
  const calls: CallWindow =
    one(params.calls) === "today" || one(params.calls) === "tomorrow"
      ? (one(params.calls) as CallWindow)
      : "week";
  // Get started "Open your lead queue" (spec ROLE_STEPS). ?view=routing needs
  // nothing: the routing queue is the first thing on the page of Sales Ops.
  const mine = one(params.view) === "mine";
  const href = (change: {
    show?: Show;
    table?: boolean;
    calls?: CallWindow;
    mine?: boolean;
  }) => {
    const next = new URLSearchParams({
      show: change.show ?? current.id,
      calls: change.calls ?? calls,
    });
    if (change.table ?? table) next.set("layout", "table");
    if (change.mine ?? mine) next.set("view", "mine");
    return `/sales?${next.toString()}`;
  };

  const now = new Date();
  const [pipeline, planned, routing] = await Promise.all([
    loadPipeline(current.id, mine),
    loadPlannedCalls(calls, now),
    access.seesRouting ? loadRouting() : null,
  ]);
  // P2-T09. First on the page for Sales Ops, whose work it is.
  const queue = access.seesRouting ? (
    <RoutingQueue routing={routing} canRoute={access.assignOwner} now={now} />
  ) : null;
  const alerts = pipeline
    ? await loadAlertBadges(
        "opportunity",
        pipeline.rows.map((row) => row.id),
      )
    : new Map();
  // A list of lost deals is read by its reasons, so it is always a table.
  const asTable = table || current.id === "lost" || current.id === "nurture";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Sales pipeline</h1>
        <div className="flex flex-wrap items-center gap-2">
          <SavedViews page="sales" />
          {access.edit ? (
            <Link href="/sales/new" className={buttonVariants()}>
              <Plus aria-hidden="true" />
              New lead
            </Link>
          ) : null}
        </div>
      </div>
      <PageRemarksBar pageKey="sales" />

      {me.role === "sales_ops" ? queue : null}
      <CallsBoard
        load={planned}
        which={calls}
        hrefFor={(which) => href({ calls: which })}
        canClaim={access.edit}
        now={now}
      />

      {me.role === "sales_ops" ? null : queue}

      <section aria-labelledby="deals" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="deals" className="text-base font-semibold">
            Deals
          </h2>
          <nav
            aria-label="Deal views"
            className="flex flex-wrap items-center gap-2"
          >
            {SHOWS.map((item) => (
              <Link
                key={item.id}
                href={href({ show: item.id })}
                aria-current={item.id === current.id ? "page" : undefined}
                className={cn(
                  "h-8 rounded-full border px-3 text-sm leading-8",
                  item.id === current.id
                    ? "bg-selected text-link border-transparent font-medium"
                    : "hover:bg-muted",
                )}
              >
                {item.label}
              </Link>
            ))}
            <Link
              href={href({ mine: !mine })}
              className="hover:bg-muted h-8 rounded-full border px-3 text-sm leading-8"
            >
              {mine ? "Show everyone's deals" : "Show only my deals"}
            </Link>
            {current.id === "lost" || current.id === "nurture" ? null : (
              <Link
                href={href({ table: !table })}
                className="hover:bg-muted h-8 rounded-full border px-3 text-sm leading-8"
              >
                {table ? "Show as board" : "Show as table"}
              </Link>
            )}
          </nav>
        </div>
        {pipeline === null ? (
          <ErrorState description="The deals could not be loaded. Nothing that was saved is lost. Try again in a moment." />
        ) : pipeline.rows.length === 0 ? (
          <EmptyState
            title={mine ? "No deals of yours here" : current.empty}
            icon={Target}
          >
            {mine
              ? "Deals show here when you own them or are their Account Manager."
              : current.hint}
          </EmptyState>
        ) : (
          <>
            {pipeline.cut ? (
              <p role="status" className="text-status-attention text-sm">
                Showing the {PIPELINE_LIMIT} deals that have been in their stage
                the longest. There are more.
              </p>
            ) : null}
            {asTable ? (
              <PipelineTable
                rows={pipeline.rows}
                names={pipeline.names}
                alerts={alerts}
                now={now}
                show={current.id}
                caption={current.label}
              />
            ) : (
              <PipelineBoard
                rows={pipeline.rows}
                names={pipeline.names}
                alerts={alerts}
                now={now}
                stages={current.stages}
                caption={current.label}
              />
            )}
          </>
        )}
      </section>
    </div>
  );
}
