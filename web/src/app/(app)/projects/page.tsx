import { FolderKanban, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterSelect } from "@/components/data/FilterSelect";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { SortHead } from "@/components/data/SortHead";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import { formatDate, formatRupees, MISSING } from "@/lib/format";
import { sortOf, sortRows, sortText } from "@/lib/sort";
import {
  brandText,
  projectsAccess,
  projectValueColumn,
} from "../tasks/_lib/access";
import { AlertBadge } from "../tasks/_shared/AlertBadge";
import { loadAlertBadges } from "../tasks/_shared/alert-badges";
import { loadNewProjectDepartments } from "../tech/_lib/data";
import { loadProjects, type ProjectRow } from "./_lib/data";

export const metadata: Metadata = { title: "Projects · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type ProjectSort = "code" | "name" | "status" | "health" | "end";
type Option = { id: string; label: string };

const SORTS: readonly ProjectSort[] = [
  "code",
  "name",
  "status",
  "health",
  "end",
];

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** The brands or owners of the projects in the list, by name. */
function choices(
  rows: readonly ProjectRow[] | null,
  of: (row: ProjectRow) => [string | null, string | null],
): Option[] {
  const found = new Map<string, string>();
  for (const row of rows ?? []) {
    const [id, label] = of(row);
    if (id && label) found.set(id, label);
  }
  return [...found]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "en-IN"));
}

function sortValue(row: ProjectRow, key: ProjectSort): string | number | null {
  switch (key) {
    case "status":
      return ENUM_VALUES.project_status.indexOf(row.status);
    case "health":
      return row.health && ENUM_VALUES.health.indexOf(row.health);
    case "end":
      return row.target_end_on;
    default:
      return row[key];
  }
}

/**
 * /projects (docs/09 §4): projects the person can see (RLS: brand
 * visibility, project members, internal projects by unit and department).
 * Values are paise shown as rupees with Indian grouping (G-08), to the
 * Founder, Business Head, Finance and Head of Sales, and to the Account
 * Manager on the brands they manage (docs/04 §6; the database returns them to
 * no one else); another brand's value is "Not shown", and a missing value or
 * date is shown as missing (G-10).
 */
export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!projectsAccess(me.role)) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Projects</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Projects are for the delivery, sales and account teams (docs/04). Ask
          your manager if you need to see one.
        </NoAccess>
      </div>
    );
  }
  const showValue = projectValueColumn(me.role);
  const [params, all, departments] = await Promise.all([
    searchParams,
    loadProjects(),
    loadNewProjectDepartments(),
  ]);
  // The whole list is read, so its filters and its order need no other read.
  const brands = choices(all, (row) => [row.brand_id, row.brand]);
  const people = choices(all, (row) => [row.owner_id, row.owner]);
  const pick = (name: string, options: Option[]) =>
    options.find((option) => option.id === one(params[name]))?.id ?? null;
  const brand = pick("brand", brands);
  const person = pick("person", people);
  const sort = sortOf(one(params.sort), SORTS);
  const href = (change: Record<string, string | null>) => {
    const query = new URLSearchParams();
    const now = { brand, person, sort: sortText(sort), ...change };
    for (const [name, value] of Object.entries(now))
      if (value) query.set(name, value);
    return `/projects${query.size > 0 ? `?${query}` : ""}`;
  };
  const wanted =
    all?.filter(
      (row) =>
        (!brand || row.brand_id === brand) &&
        (!person || row.owner_id === person),
    ) ?? null;
  const rows = wanted && sort ? sortRows(wanted, sort, sortValue) : wanted;
  const head = (label: string, column: ProjectSort) => (
    <SortHead
      label={label}
      column={column}
      sort={sort}
      href={(to) => href({ sort: to })}
    />
  );
  const alerts = rows
    ? await loadAlertBadges(
        "project",
        rows.map((row) => row.id),
      )
    : new Map();
  const now = new Date();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Projects</h1>
        {departments?.length ? (
          <Link href="/projects/new" className={buttonVariants()}>
            <Plus aria-hidden="true" />
            New project
          </Link>
        ) : null}
      </div>
      {all && all.length > 0 ? (
        <form
          key={href({})}
          method="get"
          action="/projects"
          aria-label="Filter the projects"
          className="flex flex-wrap items-end gap-3"
        >
          {sort ? (
            <input type="hidden" name="sort" value={sortText(sort)} />
          ) : null}
          <FilterSelect
            name="brand"
            label="Brand"
            all="All brands"
            options={brands}
            value={brand}
          />
          <FilterSelect
            name="person"
            label="Owner"
            all="Everyone"
            options={people}
            value={person}
          />
          <Button type="submit" variant="outline">
            Apply filters
          </Button>
          {brand || person ? (
            <Link
              href={href({ brand: null, person: null })}
              className="text-link text-sm leading-9 underline-offset-4 hover:underline"
            >
              Clear filters
            </Link>
          ) : null}
        </form>
      ) : null}
      {rows === null ? (
        <ErrorState description="The projects could not be loaded. Try again in a moment." />
      ) : rows.length === 0 && (brand || person) ? (
        <EmptyState title="No projects match these filters" icon={FolderKanban}>
          Clear a filter to see more.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState title="No projects you can see yet" icon={FolderKanban}>
          Projects of your brands, your department and the projects you are a
          member of show here once they are planned.
        </EmptyState>
      ) : (
        <ScrollRegion label="Projects" className="rounded-xl border">
          <table className="w-full text-[13px]" aria-label="Projects">
            <thead className="bg-muted/40 text-muted-foreground text-left">
              <tr>
                {head("Code", "code")}
                {head("Project", "name")}
                <th scope="col" className="px-3 py-2 font-medium">
                  Kind
                </th>
                {head("Status", "status")}
                {head("Health", "health")}
                <th scope="col" className="px-3 py-2 font-medium">
                  Brand
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Owner
                </th>
                {head("Target end", "end")}
                {showValue ? (
                  <th scope="col" className="px-3 py-2 text-right font-medium">
                    Value
                  </th>
                ) : null}
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">Remarks and alerts</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  data-project-code={row.code}
                  className="h-9 border-t"
                >
                  <td className="px-3 py-1.5 font-medium whitespace-nowrap tabular-nums">
                    <Link
                      href={`/projects/${encodeURIComponent(row.code)}`}
                      className="text-link underline-offset-4 hover:underline"
                    >
                      {row.code}
                    </Link>
                  </td>
                  <td className="px-3 py-1.5">{row.name}</td>
                  <td className="px-3 py-1.5">
                    {enumLabel("project_kind", row.kind)}
                  </td>
                  <td className="px-3 py-1.5">
                    <StatusChip enumName="project_status" value={row.status} />
                  </td>
                  <td className="px-3 py-1.5">
                    {row.health ? (
                      <StatusChip enumName="health" value={row.health} />
                    ) : (
                      "not reviewed"
                    )}
                  </td>
                  <td className="px-3 py-1.5">
                    {brandText(row.brand_id, row.brand)}
                  </td>
                  <td className="px-3 py-1.5">{row.owner ?? MISSING}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap">
                    {formatDate(row.target_end_on, { now })}
                  </td>
                  {showValue ? (
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {row.valueVisible
                        ? formatRupees(row.value, { paise: "never" })
                        : "Not shown"}
                    </td>
                  ) : null}
                  <td className="px-3 py-1.5">
                    <span className="group/badge inline-flex items-center gap-1">
                      <ThreadBadge
                        recordType="project"
                        recordId={row.id}
                        label={`${row.code} · ${row.name}`}
                        startPageKey="projects"
                        goTo={`/projects/${encodeURIComponent(row.code)}`}
                      />
                      <AlertBadge label={row.code} count={alerts.get(row.id)} />
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </div>
  );
}
