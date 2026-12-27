import { ChartColumn } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { requireMe } from "@/lib/auth/require-me";
import { FilterLink } from "../tasks/_components/BlockerHandoffNav";
import {
  loadChoices,
  loadScorecard,
  scopeOfOwner,
} from "./_components/scorecard-data";
import { ScorecardPicker } from "./_components/ScorecardPicker";
import { ScorecardTiles } from "./_components/ScorecardTiles";
import { TargetsTab } from "./_components/TargetsTab";
import {
  askedScope,
  one,
  type Query,
  type Scope,
  scorecardHref,
} from "./_lib/model";

export const metadata: Metadata = { title: "KPIs · Kiganto OS" };

/**
 * /kpis (docs/02 F19, docs/09 §4): one scorecard at a time, the viewer's own
 * without anything in the address; ?person=, ?department=, ?unit= or
 * ?company=1 for one they may see. ?period=finished shows the last period that
 * is over instead of the running one. ?tab=targets is where targets and
 * weights are set. ?view=unit and ?view=department (the get-started steps)
 * open the first unit or department of the viewer.
 */
export default async function KpisPage({
  searchParams,
}: {
  searchParams: Promise<Query>;
}) {
  const me = await requireMe();
  const params = await searchParams;
  const choices = await loadChoices();
  const canSet = choices?.some((c) => c.can_set) ?? false;
  const targets = one(params.tab) === "targets" && canSet;
  const finished = one(params.period) === "finished";

  const self: Scope = { type: "person", id: me.person.id };
  const asked = askedScope(params);
  const view = one(params.view);
  const viewed = choices?.find(
    (c) => (view === "unit" || view === "department") && c.scope_type === view,
  );
  let scope: Scope | null =
    asked === "own"
      ? viewed
        ? { type: viewed.scope_type, id: viewed.scope_id }
        : self
      : asked;
  // Go to from a remark on a department's or unit's scorecard says ?person=.
  if (!targets && scope?.type === "person" && scope.id && scope.id !== self.id)
    scope = await scopeOfOwner(scope.id);
  const scorecard =
    targets || !scope ? null : await loadScorecard(scope, { finished });

  const own = scope?.type === "person" && scope.id === self.id;
  const title = targets
    ? "Targets and weights"
    : own
      ? "Your scorecard"
      : scorecard && scorecard !== "error"
        ? `${scorecard.name}'s scorecard`
        : "Scorecard";
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <ChartColumn aria-hidden="true" className="size-6" />
          {title}
        </h1>
        <PageRemarksBar pageKey="performance" />
        {canSet ? (
          <nav aria-label="KPI pages" className="flex flex-wrap gap-2">
            <FilterLink href="/kpis" active={!targets}>
              Scorecards
            </FilterLink>
            <FilterLink href="/kpis?tab=targets" active={targets}>
              Targets and weights
            </FilterLink>
          </nav>
        ) : null}
      </div>
      {targets ? (
        <TargetsTab choices={choices ?? []} asked={one(params.for)} />
      ) : (
        <>
          {choices && choices.length > 1 ? (
            <ScorecardPicker
              choices={choices}
              current={scope}
              currentName={
                scorecard && scorecard !== "error" ? scorecard.name : null
              }
              finished={finished}
            />
          ) : null}
          {scorecard === "error" ? (
            <ErrorState description="This scorecard could not be loaded. Try again in a moment." />
          ) : !scope || !scorecard ? (
            <NoAccess
              title="You do not have access to this scorecard"
              actions={
                <Link
                  href="/kpis"
                  className="text-link text-sm font-medium underline underline-offset-4"
                >
                  Open your own scorecard
                </Link>
              }
            />
          ) : (
            <>
              {scorecard.tiles.length > 0 ? (
                <nav
                  aria-label="Which period"
                  className="flex flex-wrap items-center gap-2"
                >
                  <FilterLink href={scorecardHref(scope)} active={!finished}>
                    Latest period
                  </FilterLink>
                  <FilterLink
                    href={scorecardHref(scope, true)}
                    active={finished}
                  >
                    Last finished period
                  </FilterLink>
                </nav>
              ) : null}
              <ScorecardTiles scorecard={scorecard} pageKey="performance" />
              <p className="text-muted-foreground max-w-2xl text-sm">
                Numbers are calculated every night at 1:00 am from the records
                in the panel, up to the day before. A KPI that is tracking only
                is measured but does not count yet.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
