import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import { integrationsAccess } from "../integrations/_lib/integrations";
import { RunsTable } from "./_components/RunsTable";
import {
  pick,
  readsSyncRuns,
  RUN_COLUMNS,
  RUNS_LIMIT,
  runSchema,
} from "./_lib/runs";

export const metadata: Metadata = { title: "Sync runs · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * /admin/sync-runs (P3-T01): every run of every sync job, newest first, and
 * the sends that failed (docs/03 §6). Read as the person: the sync_runs
 * policy lets the Founder, the Business Head and the Portal Admin in.
 */
export default async function SyncRunsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!readsSyncRuns(me.role)) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Sync runs</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Sync runs are for the Portal Admin, the Founder and the Business Head.
        </NoAccess>
      </div>
    );
  }

  const params = await searchParams;
  const provider = pick(params.provider, ENUM_VALUES.provider);
  const status = pick(params.status, ENUM_VALUES.run_status);
  const supabase = await createClient();
  let query = supabase
    .from("sync_runs")
    .select(RUN_COLUMNS)
    .order("started_at", { ascending: false })
    .limit(RUNS_LIMIT);
  if (provider) query = query.eq("provider", provider);
  if (status) query = query.eq("status", status);
  const { data, error } = await query;
  if (error) console.warn(`[sync-runs] read: ${error.code || "no code"}`);
  const runs = z.array(runSchema).safeParse(data);
  const select = "bg-background h-9 rounded-lg border px-2";

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Sync runs</h1>
        <p className="text-muted-foreground max-w-3xl text-sm">
          What each sync read and wrote, and what went wrong. Emails and pushes
          that could not be sent are listed too.
          {integrationsAccess(me.role) === "none" ? null : (
            <>
              {" "}
              <Link
                href="/admin/integrations"
                className="text-link underline-offset-4 hover:underline"
              >
                Open integrations
              </Link>
            </>
          )}
        </p>
      </div>
      <form
        method="get"
        aria-label="Filter sync runs"
        className="flex flex-wrap items-end gap-3 text-sm"
      >
        <label className="flex flex-col gap-1">
          <span className="font-medium">Source</span>
          <select
            name="provider"
            defaultValue={provider ?? ""}
            className={select}
          >
            <option value="">All sources</option>
            {ENUM_VALUES.provider.map((value) => (
              <option key={value} value={value}>
                {enumLabel("provider", value)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium">Result</span>
          <select name="status" defaultValue={status ?? ""} className={select}>
            <option value="">All results</option>
            {ENUM_VALUES.run_status.map((value) => (
              <option key={value} value={value}>
                {enumLabel("run_status", value)}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="outline" size="lg">
          Show
        </Button>
      </form>
      {error || !runs.success ? (
        <ErrorState description="The sync runs could not be loaded. Try again in a moment." />
      ) : runs.data.length === 0 ? (
        provider || status ? (
          <EmptyState title="No runs match">
            Choose another source or result.
          </EmptyState>
        ) : (
          <EmptyState title="No sync has run yet">
            Not connected. Runs show here once the Portal Admin connects a
            source and its first sync starts.
          </EmptyState>
        )
      ) : (
        <>
          <RunsTable runs={runs.data} now={new Date()} />
          {runs.data.length === RUNS_LIMIT ? (
            <p className="text-muted-foreground text-sm">
              The newest {RUNS_LIMIT} runs are shown. Filter to see others.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
