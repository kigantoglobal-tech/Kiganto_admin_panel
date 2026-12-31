import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { requireMe } from "@/lib/auth/require-me";
import { sortOf } from "@/lib/sort";
import { FilterLink } from "../tasks/_components/BlockerHandoffNav";
import { Performance, type PerformanceView } from "./_components/Performance";
import { loadPerformance } from "./_components/performance-data";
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
  UUID,
} from "./_lib/model";
import { columnsOf } from "./_lib/performance";

export const metadata: Metadata = { title: "Performance · Kiganto OS" };

/**
 * /kpis (docs/02 F19, docs/09 §4). Whoever has people in their scope gets the
 * table of everybody first; ?open=<id> unfolds one person's scorecard under
 * the row, ?department_of= and ?sort= filter and order it. A scorecard is
 * asked for with ?person=, ?department=, ?unit= or ?company=1 (?view=unit and
 * ?view=department, from the get-started steps, open the viewer's first one);
 * ?period=finished shows its last period that is over. ?tab=targets is where
 * targets and weights are set. Whoever has nobody in their scope gets their
 * own scorecard.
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
  const asked = askedScope(params);
  const view = one(params.view);
  const card =
    asked !== "own" ||
    view === "unit" ||
    view === "department" ||
    one(params.period) !== null;
  // Whose scorecards the viewer may open beside their own: the people of the table.
  const hasTeam =
    choices?.some(
      (c) => c.scope_type === "person" && c.scope_id !== me.person.id,
    ) ?? false;
  const hasUnits = choices?.some((c) => c.scope_type !== "person") ?? false;
  const table = hasTeam && !targets && !card;
  const tabs =
    hasTeam || canSet ? (
      <nav aria-label="Performance pages" className="flex flex-wrap gap-2 pt-1">
        {hasTeam ? (
          <FilterLink href="/kpis" active={table}>
            People
          </FilterLink>
        ) : null}
        {hasUnits ? (
          <FilterLink
            href={
              choices?.some((c) => c.scope_type === "department")
                ? "/kpis?view=department"
                : "/kpis?view=unit"
            }
            active={
              !targets &&
              card &&
              (view !== null ||
                (typeof asked === "object" &&
                  asked !== null &&
                  asked.type !== "person"))
            }
          >
            Departments and units
          </FilterLink>
        ) : null}
        <FilterLink
          href={`/kpis?person=${me.person.id}`}
          active={
            !targets &&
            !table &&
            view === null &&
            (asked === "own" ||
              (asked?.type === "person" && asked.id === me.person.id))
          }
        >
          Your scorecard
        </FilterLink>
        {canSet ? (
          <FilterLink href="/kpis?tab=targets" active={targets}>
            Targets and weights
          </FilterLink>
        ) : null}
      </nav>
    ) : null;
  // Without the choices the tabs and the table are missing, also for who has a team.
  const above = (
    <>
      <PageRemarksBar pageKey="performance" />
      {choices === null ? (
        <p role="alert" className="text-[13px]">
          The other scorecards could not be loaded. Try again in a moment.
        </p>
      ) : null}
    </>
  );

  if (targets)
    return (
      <Page>
        <PageHead
          above={above}
          title="Targets and weights"
          lede="What each KPI should reach, and how much it weighs on its scorecard."
        >
          {tabs}
        </PageHead>
        <TargetsTab choices={choices ?? []} asked={one(params.for)} />
      </Page>
    );
  if (table)
    return (
      <Page>
        <PageHead
          above={above}
          title="Performance"
          lede={
            me.role === "hr"
              ? "Every employee's performance, read straight from task records, daily updates and reviews. HR uses it for review cycles."
              : "Performance of the people in your scope, from task records, daily updates and reviews."
          }
        >
          {tabs}
        </PageHead>
        {await peopleTable(params)}
      </Page>
    );

  const finished = one(params.period) === "finished";
  const self: Scope = { type: "person", id: me.person.id };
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
  if (scope?.type === "person" && scope.id && scope.id !== self.id)
    scope = await scopeOfOwner(scope.id);
  const scorecard = scope ? await loadScorecard(scope, { finished }) : null;
  const own = scope?.type === "person" && scope.id === self.id;
  return (
    <Page>
      <PageHead
        above={above}
        title={
          own
            ? "Your scorecard"
            : scorecard && scorecard !== "error"
              ? `${scorecard.name}'s scorecard`
              : "Scorecard"
        }
        lede={
          own
            ? "Your own KPIs, from your tasks, updates and records. Click one to see how it is measured."
            : "KPIs from the records in the panel. Click one to see how it is measured."
        }
      >
        {tabs}
      </PageHead>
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
              href={`/kpis?person=${me.person.id}`}
              className="text-link text-sm font-medium underline underline-offset-4"
            >
              Open your own scorecard
            </Link>
          }
        />
      ) : (
        <div className="flex min-w-0 flex-col gap-4">
          {scorecard.tiles.length > 0 ? (
            <nav
              aria-label="Which period"
              className="flex flex-wrap items-center gap-2"
            >
              <FilterLink href={scorecardHref(scope)} active={!finished}>
                Latest period
              </FilterLink>
              <FilterLink href={scorecardHref(scope, true)} active={finished}>
                Last finished period
              </FilterLink>
            </nav>
          ) : null}
          <ScorecardTiles
            scorecard={scorecard}
            pageKey="performance"
            groups={scope.type === "person"}
          />
          <p className="text-muted-foreground max-w-2xl text-sm">
            Numbers are calculated every night at 1:00 am from the records in
            the panel, up to the day before. A KPI that is tracking only is
            measured but does not count yet.
          </p>
        </div>
      )}
    </Page>
  );
}

async function peopleTable(params: Query) {
  const loaded = await loadPerformance();
  if (!loaded)
    return (
      <ErrorState description="The people could not be loaded. Try again in a moment." />
    );
  const { people, scores, failed } = loaded;
  const department = one(params.department_of);
  const asked = one(params.open);
  const open = people.find((p) => p.person_id === asked)?.person_id ?? null;
  const view: PerformanceView = {
    department: department && UUID.test(department) ? department : null,
    // As in the design the best score is first; without scores the order is by name.
    sort:
      sortOf(one(params.sort) ?? undefined, columnsOf(scores)) ??
      (scores ? { key: "score", down: true } : { key: "name", down: false }),
    open,
  };
  const scorecard = open
    ? await loadScorecard({ type: "person", id: open })
    : null;
  return (
    <>
      {failed ? (
        <ErrorState
          title="The scores could not be loaded"
          description="The rates below are right. Try again in a moment."
        />
      ) : null}
      <Performance
        people={people}
        scores={scores}
        view={view}
        detail={
          open === null ? null : !scorecard || scorecard === "error" ? (
            <p className="text-sm">
              This scorecard could not be loaded. Try again in a moment.
            </p>
          ) : (
            <>
              <ScorecardTiles
                scorecard={scorecard}
                pageKey="performance"
                headingLevel={3}
                groups
              />
              <p className="text-sm">
                <Link
                  href={scorecardHref(scorecard.scope)}
                  className="text-link font-medium underline underline-offset-4"
                >
                  Open {scorecard.name}&apos;s scorecard as a page
                </Link>
              </p>
            </>
          )
        }
      />
    </>
  );
}
