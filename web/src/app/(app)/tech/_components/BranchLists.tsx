import { Plus } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import {
  istToday,
  one,
  type SearchParams,
} from "@/app/(app)/decisions/_lib/registers";
import { loadProjectValues } from "@/app/(app)/projects/_lib/data";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import {
  projectsAccess,
  projectValueColumn,
} from "@/app/(app)/tasks/_lib/access";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { Figure, Figures } from "@/components/data/Figures";
import { FilterBar, type FilterChoice } from "@/components/data/FilterBar";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { NAV_ICONS } from "@/components/layout/nav-icons";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import {
  type AppRole,
  enumLabel,
  ENUM_VALUES,
  type EnumValue,
  isEnumValue,
} from "@/lib/enums";
import { branchOf } from "@/lib/units";
import {
  LIST_LIMIT,
  loadDefects,
  loadEvaluations,
  loadIncidents,
  loadProjectOptions,
  loadProposals,
  loadReleases,
  loadRowRights,
  loadTechProjects,
  otherBranch,
  type RecordFilters,
  type TechProjectRow,
} from "../_lib/data";
import {
  DEFECT_LABEL,
  DEFECT_STATUSES,
  isTab,
  KIND_ONE,
  offersNewProject,
  type ProjectStatus,
  type RecordKind,
  TAB_LABEL,
  type Tab,
  TABS,
  type TechBranch,
  type TechPlace,
  techPlace,
} from "../_lib/model";
import {
  isMaking,
  liveValue,
  MAKING,
  waitingFirst,
  waitsForApproval,
} from "../_lib/overview";
import { TechNoAccess } from "./parts";
import {
  DefectTable,
  EvaluationTable,
  IncidentTable,
  ProjectTable,
  ReleaseTable,
} from "./tables";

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

const enumOptions = <N extends "project_status" | "health" | "severity">(
  name: N,
) =>
  ENUM_VALUES[name].map((value) => ({
    id: value as string,
    label: enumLabel(name, value),
  }));

/** The figure "In build or UAT" is a filter too, beside the steps themselves. */
const STEPS = [
  { id: MAKING, label: "Build or UAT" },
  ...enumOptions("project_status"),
];

interface ProjectFilters {
  q: string;
  status: ProjectStatus | typeof MAKING | null;
  health: EnumValue<"health"> | null;
  /** Only projects whose documentation is not confirmed. */
  docs: boolean;
}

function readProjectFilters(params: Params): ProjectFilters {
  const status = one(params.status) ?? "";
  const health = one(params.health) ?? "";
  return {
    q: (one(params.q) ?? "").trim().slice(0, 80),
    status:
      status === MAKING || isEnumValue("project_status", status)
        ? status
        : null,
    health: isEnumValue("health", health) ? health : null,
    docs: one(params.docs) === "1",
  };
}

function matches(row: TechProjectRow, f: ProjectFilters): boolean {
  const text = [row.code, row.name, row.brand?.name ?? ""]
    .join(" ")
    .toLowerCase();
  return (
    text.includes(f.q.toLowerCase()) &&
    (f.status === null ||
      (f.status === MAKING ? isMaking(row.status) : row.status === f.status)) &&
    (f.health === null || row.health === f.health) &&
    (!f.docs || row.docs_complete !== true)
  );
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

const LEDE: Readonly<Record<TechBranch, string>> = {
  ai_studio:
    "Chatbots, landing pages, agents and AI support. Proposals that wait for their internal approval come first, because a slow approval can cost a client.",
  tech: "Kiganto CRM and custom builds. Proposals that wait for their internal approval come first, because a slow approval can cost a client.",
};

interface List {
  count: number;
  table: ReactNode;
  /** The numbers above the list: of all projects, whatever is filtered. */
  figures?: ReactNode;
  /** The buttons of the rows could not be asked for. */
  noButtons?: boolean;
}

/** The projects of the branch: its numbers, and the list with what each row offers. */
async function loadProjectList(
  place: TechPlace,
  role: AppRole,
  filters: ProjectFilters,
): Promise<List | null> {
  const all = await loadTechProjects(place.unit);
  if (!all) return null;
  const found = waitingFirst(all.filter((row) => matches(row, filters)));
  const rows = found.slice(0, LIST_LIMIT);
  const waiting = all.filter(waitsForApproval);
  const [rights, proposals, alerts] = await Promise.all([
    loadRowRights(rows),
    loadProposals(rows.filter(waitsForApproval).map((row) => row.id)),
    loadAlertBadges(
      "project",
      rows.map((row) => row.id),
    ),
  ]);
  // After the proposals: a value that changes in between makes their version
  // an old one, and the approval is refused instead of given unseen.
  const values = projectValueColumn(role)
    ? await loadProjectValues(all)
    : undefined;
  const approved = all.filter(
    (row) => row.status === "awaiting_approval" && !waitsForApproval(row),
  ).length;
  const live = all.filter((row) => row.status === "live").length;
  return {
    count: found.length,
    noButtons: rights === null,
    figures:
      all.length === 0 ? null : (
        <Figures label={`${place.name} in numbers`}>
          <Figure
            value={waiting.length}
            label="Waiting for approval"
            href={`${place.href}?status=awaiting_approval`}
            tone="critical"
            note={approved ? `${approved} approved, not sent` : null}
          />
          <Figure
            value={all.filter((row) => isMaking(row.status)).length}
            label="In build or UAT"
            href={`${place.href}?status=${MAKING}`}
          />
          <Figure
            value={live}
            label="Live"
            href={`${place.href}?status=live`}
            tone="ok"
          />
          {values === undefined ? null : (
            <Figure
              {...(values === null ? { value: null } : liveValue(all, values))}
              label="Value of live projects"
            />
          )}
        </Figures>
      ),
    table: (
      <ProjectTable
        rows={rows}
        alerts={alerts}
        rights={rights}
        proposals={proposals}
        values={values}
        today={istToday()}
      />
    ),
  };
}

/** The rows of a list of records, as a table; null when the database could not answer. */
async function loadRecordList(
  tab: RecordKind,
  records: RecordFilters,
): Promise<List | null> {
  switch (tab) {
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

/** What each list can be filtered by, behind "Filters". */
function filterChoices(
  tab: Tab,
  projects: ProjectFilters,
  records: RecordFilters,
  options: readonly Option[] | null,
): FilterChoice[] {
  if (tab === "projects")
    return [
      {
        name: "status",
        label: "Step",
        all: "Any step",
        options: STEPS,
        value: projects.status,
      },
      {
        name: "health",
        label: "Health",
        all: "Any health",
        options: enumOptions("health"),
        value: projects.health,
      },
      {
        name: "docs",
        label: "Documentation",
        all: "Confirmed or not",
        options: [{ id: "1", label: "Not confirmed" }],
        value: projects.docs ? "1" : null,
      },
    ];
  const state = STATES[tab];
  return [
    ...(options
      ? [
          {
            name: "project",
            label: "Project",
            all: "All projects",
            options,
            value: records.project,
          },
        ]
      : []),
    ...(tab === "defects" || tab === "incidents"
      ? [
          {
            name: "severity",
            label: "Severity",
            all: "Any severity",
            options: enumOptions("severity"),
            value: records.severity,
          },
        ]
      : []),
    ...(state ? [{ name: "state", ...state, value: records.state }] : []),
    ...(tab === "defects"
      ? [
          {
            name: "late",
            label: "Fix by",
            all: "Any day",
            options: [{ id: "1", label: "Overdue only" }],
            value: records.late ? "1" : null,
          },
        ]
      : []),
  ];
}

/**
 * /ai and /tech (docs/02 F26, P:1399-1402): the projects, defects, releases,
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
  if (!projectsAccess(me.role))
    return <TechNoAccess title={place.name} lede={LEDE[unit]} />;
  const params = await searchParams;
  const thread = one(params.thread);
  const other = await otherBranch(unit, {
    project: one(params.project) ?? null,
    thread: thread && isUuid(thread) ? thread : null,
  });
  if (other) {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(params))
      for (const part of [value ?? []].flat()) query.append(name, part);
    redirect(`${techPlace(other).href}?${query}`);
  }
  const wanted = one(params.tab);
  const tab: Tab = isTab(wanted) ? wanted : "projects";
  const projects = readProjectFilters(params);
  const records = readRecordFilters(unit, tab, params);
  const active = tab === "projects" ? projects : records;
  const filtered = Object.entries(active).some(
    ([name, value]) => name !== "unit" && value,
  );
  const [list, options] = await Promise.all([
    tab === "projects"
      ? loadProjectList(place, me.role, projects)
      : loadRecordList(tab, records),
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
  const noun = TAB_LABEL[tab].toLowerCase();

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey={place.key} />}
        title={place.name}
        lede={LEDE[unit]}
        actions={
          adds ? (
            <Link href={addHref} className={buttonVariants()}>
              <Plus aria-hidden="true" />
              New {tab === "projects" ? "project" : KIND_ONE[tab]}
            </Link>
          ) : null
        }
      >
        <nav
          aria-label={`${place.name} lists`}
          className="flex flex-wrap gap-1"
        >
          {TABS.map((t) => (
            <Link
              key={t}
              href={t === "projects" ? place.href : `${place.href}?tab=${t}`}
              aria-current={t === tab ? "page" : undefined}
              className={pillClass(t === tab)}
            >
              {TAB_LABEL[t]}
            </Link>
          ))}
        </nav>
      </PageHead>

      {list?.figures}

      <div className="flex min-w-0 flex-col gap-4">
        <FilterBar
          action={place.href}
          label={`Filter ${noun}`}
          keep={{
            tab: tab === "projects" ? null : tab,
            // Without its list there is no field for it.
            ...(options ? {} : { project: records.project }),
          }}
          search={
            tab === "projects"
              ? { label: "Search project or brand", value: projects.q }
              : tab === "evaluations"
                ? {
                    label: "Search metric",
                    name: "metric",
                    value: records.metric,
                  }
                : undefined
          }
          filters={filterChoices(tab, projects, records, options)}
          found={
            list
              ? `${list.count}${tab !== "projects" && list.count >= LIST_LIMIT ? "+" : ""} ${list.count === 1 ? noun.slice(0, -1) : noun}`
              : undefined
          }
        />
        {tab !== "projects" && options === null ? (
          <p role="alert" className="text-muted-foreground text-sm">
            The project filter could not be loaded. Reload the page to try
            again.
          </p>
        ) : null}
        {list?.noButtons ? (
          <p role="alert" className="text-muted-foreground text-sm">
            What you may change on these projects could not be loaded, so no
            buttons show in the list. Reload the page to try again.
          </p>
        ) : null}

        {list === null ? (
          <ErrorState
            description={`The ${noun} could not be loaded. Try again in a moment.`}
          />
        ) : list.count === 0 ? (
          <EmptyState
            title={
              filtered ? `No ${noun} match these filters` : `No ${noun} yet`
            }
            icon={NAV_ICONS[branchOf(unit).icon]}
          >
            {filtered
              ? "Clear a filter to see more."
              : `The ${noun} of the ${place.name} projects you can open show here.`}
          </EmptyState>
        ) : (
          <>
            {list.table}
            {list.count > LIST_LIMIT ||
            (tab !== "projects" && list.count >= LIST_LIMIT) ? (
              <p role="status" className="text-muted-foreground text-xs">
                Showing the first {LIST_LIMIT}. Use the filters to see the rest.
              </p>
            ) : null}
          </>
        )}
      </div>
    </Page>
  );
}
