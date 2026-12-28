import { Plus } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  istToday,
  one,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { projectsAccess } from "@/app/(app)/tasks/_lib/access";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NAV_ICONS } from "@/components/layout/nav-icons";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, ENUM_VALUES, isEnumValue } from "@/lib/enums";
import { branchOf } from "@/lib/units";
import { Filter, FilterTick, TechNoAccess } from "./parts";
import {
  DefectTable,
  EvaluationTable,
  IncidentTable,
  ProjectTable,
  ReleaseTable,
} from "./tables";
import {
  LIST_LIMIT,
  loadDefects,
  loadEvaluations,
  loadIncidents,
  loadProjectOptions,
  loadReleases,
  loadTechProjects,
  type ProjectFilters,
  type RecordFilters,
} from "../_lib/data";
import {
  DEFECT_LABEL,
  DEFECT_STATUSES,
  isTab,
  KIND_ONE,
  offersNewProject,
  TAB_LABEL,
  type Tab,
  TABS,
  type TechBranch,
  techPlace,
} from "../_lib/model";

/** The choices of the "state" filter, by list. */
const STATES: Readonly<
  Partial<
    Record<
      Tab,
      { label: string; all: string; options: { id: string; label: string }[] }
    >
  >
> = {
  defects: {
    label: "Status",
    all: "Any status",
    options: DEFECT_STATUSES.map((id) => ({ id, label: DEFECT_LABEL[id] })),
  },
  releases: {
    label: "Outcome",
    all: "Any outcome",
    options: [
      { id: "rolled_back", label: "Rolled back" },
      { id: "incident", label: "Caused an incident" },
    ],
  },
  incidents: {
    label: "State",
    all: "Any state",
    options: [
      { id: "open", label: "Not restored yet" },
      { id: "restored", label: "Restored" },
    ],
  },
};

type Params = Record<string, string | string[] | undefined>;

function readProjectFilters(unit: TechBranch, params: Params): ProjectFilters {
  const status = one(params.status) ?? "";
  const health = one(params.health) ?? "";
  return {
    unit,
    status: isEnumValue("project_status", status) ? status : null,
    health: isEnumValue("health", health) ? health : null,
    docs: one(params.docs) === "1",
  };
}

function readRecordFilters(
  unit: TechBranch,
  tab: Tab,
  params: Params,
): RecordFilters {
  const severity = one(params.severity) ?? "";
  const state = one(params.state) ?? "";
  const project = (one(params.project) ?? "").trim().slice(0, 40);
  const metric = (one(params.metric) ?? "").trim().slice(0, 80);
  return {
    unit,
    project: project || null,
    severity: isEnumValue("severity", severity) ? severity : null,
    state: STATES[tab]?.options.some((o) => o.id === state) ? state : null,
    late: tab === "defects" && one(params.late) === "1",
    metric: tab === "evaluations" ? metric || null : null,
  };
}

const enumOptions = <N extends "project_status" | "health" | "severity">(
  name: N,
) =>
  ENUM_VALUES[name].map((value) => ({
    id: value as string,
    label: enumLabel(name, value),
  }));

/** The rows of the list, as a table; null when the database could not answer. */
async function loadList(
  tab: Tab,
  projects: ProjectFilters,
  records: RecordFilters,
): Promise<{ count: number; table: ReactNode } | null> {
  switch (tab) {
    case "projects": {
      const rows = await loadTechProjects(projects);
      if (!rows) return null;
      const alerts = await loadAlertBadges(
        "project",
        rows.map((row) => row.id),
      );
      return {
        count: rows.length,
        table: <ProjectTable rows={rows} alerts={alerts} />,
      };
    }
    case "defects": {
      const rows = await loadDefects(records);
      return (
        rows && {
          count: rows.length,
          table: <DefectTable rows={rows} today={istToday()} />,
        }
      );
    }
    case "releases": {
      const rows = await loadReleases(records);
      return (
        rows && { count: rows.length, table: <ReleaseTable rows={rows} /> }
      );
    }
    case "incidents": {
      const rows = await loadIncidents(records);
      return (
        rows && { count: rows.length, table: <IncidentTable rows={rows} /> }
      );
    }
    case "evaluations": {
      const rows = await loadEvaluations(records);
      return (
        rows && { count: rows.length, table: <EvaluationTable rows={rows} /> }
      );
    }
  }
}

/**
 * /ai and /tech (docs/02 F26, docs/09 §4): the projects, defects, releases,
 * incidents and evaluations of one of the two branches. The list and its
 * filters live in the URL, so a view can be shared. RLS decides every row.
 */
export async function BranchLists({
  unit,
  searchParams,
}: {
  unit: TechBranch;
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const place = techPlace(unit);
  if (!projectsAccess(me.role)) return <TechNoAccess title={place.name} />;
  const params = await searchParams;
  const wanted = one(params.tab);
  const tab: Tab = isTab(wanted) ? wanted : "projects";
  const projects = readProjectFilters(unit, params);
  const records = readRecordFilters(unit, tab, params);
  const active = tab === "projects" ? projects : records;
  const filtered = Object.entries(active).some(
    ([name, value]) => name !== "unit" && value,
  );
  const [list, options] = await Promise.all([
    loadList(tab, projects, records),
    tab === "projects" ? null : loadProjectOptions(unit),
  ]);
  const adds =
    tab === "projects"
      ? offersNewProject(me.role, me.department?.code ?? null)
      : true;
  const addHref =
    tab === "projects"
      ? `/tech/projects/new?branch=${place.key}`
      : `/tech/${tab}/new?${records.project ? `project=${encodeURIComponent(records.project)}` : `branch=${place.key}`}`;
  const state = STATES[tab];
  const noun = TAB_LABEL[tab].toLowerCase();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{place.name}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <PageRemarksBar pageKey={place.key} />
          {adds ? (
            <Link href={addHref} className={buttonVariants()}>
              <Plus aria-hidden="true" />
              New {tab === "projects" ? "project" : KIND_ONE[tab]}
            </Link>
          ) : null}
        </div>
      </div>

      <nav aria-label={`${place.name} lists`} className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <Link
            key={t}
            href={t === "projects" ? place.href : `${place.href}?tab=${t}`}
            aria-current={t === tab ? "page" : undefined}
            className={buttonVariants({
              variant: t === tab ? "secondary" : "ghost",
              size: "sm",
            })}
          >
            {TAB_LABEL[t]}
          </Link>
        ))}
      </nav>

      <form
        key={JSON.stringify([tab, active])}
        method="get"
        action={place.href}
        aria-label={`Filter ${noun}`}
        className="flex flex-wrap items-end gap-3"
      >
        <input type="hidden" name="tab" value={tab} />
        {tab === "projects" ? (
          <>
            <Filter
              name="status"
              label="Step"
              all="Any step"
              options={enumOptions("project_status")}
              value={projects.status}
            />
            <Filter
              name="health"
              label="Health"
              all="Any health"
              options={enumOptions("health")}
              value={projects.health}
            />
            <FilterTick
              name="docs"
              label="Documentation not confirmed"
              checked={projects.docs}
            />
          </>
        ) : (
          <>
            <Filter
              name="project"
              label="Project"
              all="All projects"
              options={options ?? []}
              value={records.project}
            />
            {tab === "defects" || tab === "incidents" ? (
              <Filter
                name="severity"
                label="Severity"
                all="Any severity"
                options={enumOptions("severity")}
                value={records.severity}
              />
            ) : null}
            {state ? (
              <Filter
                name="state"
                label={state.label}
                all={state.all}
                options={state.options}
                value={records.state}
              />
            ) : null}
            {tab === "defects" ? (
              <FilterTick
                name="late"
                label="Overdue only"
                checked={records.late}
              />
            ) : null}
            {tab === "evaluations" ? (
              <div className="flex flex-col gap-1">
                <label htmlFor="filter-metric" className="text-xs font-medium">
                  Metric
                </label>
                <input
                  id="filter-metric"
                  name="metric"
                  maxLength={80}
                  defaultValue={records.metric ?? ""}
                  className={`${INPUT} max-w-48`}
                />
              </div>
            ) : null}
          </>
        )}
        <Button type="submit" variant="outline">
          Apply filters
        </Button>
        {filtered ? (
          <Link
            href={tab === "projects" ? place.href : `${place.href}?tab=${tab}`}
            className="text-link text-sm leading-9 underline-offset-4 hover:underline"
          >
            Clear filters
          </Link>
        ) : null}
      </form>
      {tab !== "projects" && options === null ? (
        <p role="alert" className="text-muted-foreground text-sm">
          The project filter could not be loaded. Reload the page to try again.
        </p>
      ) : null}

      {list === null ? (
        <ErrorState
          description={`The ${noun} could not be loaded. Try again in a moment.`}
        />
      ) : list.count === 0 ? (
        <EmptyState
          title={filtered ? `No ${noun} match these filters` : `No ${noun} yet`}
          icon={NAV_ICONS[branchOf(unit).icon]}
        >
          {filtered
            ? "Clear a filter to see more."
            : `The ${noun} of the ${place.name} projects you can open show here.`}
        </EmptyState>
      ) : (
        <>
          {list.table}
          {list.count >= LIST_LIMIT ? (
            <p role="status" className="text-muted-foreground text-xs">
              Showing the first {LIST_LIMIT}. Use the filters to see the rest.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
