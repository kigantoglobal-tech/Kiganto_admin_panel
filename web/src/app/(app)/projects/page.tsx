import { FolderKanban, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { NoAccess } from "@/components/data/NoAccess";
import { OpenRow } from "@/components/data/OpenRow";
import { Page, PageHead } from "@/components/data/Page";
import { SortHead } from "@/components/data/SortHead";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { PageBar } from "@/components/layout/PageBar";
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

const LEDE =
  "Work of every department that has an owner, an end and milestones. Projects of Kiganto AI and Kiganto Tech stand here too.";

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
      <Page>
        <PageHead title="Projects" lede={LEDE} />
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
      </Page>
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
  const q = (one(params.q) ?? "").trim().slice(0, 80);
  const sort = sortOf(one(params.sort), SORTS);
  const href = (change: Record<string, string | null>) => {
    const query = new URLSearchParams();
    const now = { q, brand, person, sort: sortText(sort), ...change };
    for (const [name, value] of Object.entries(now))
      if (value) query.set(name, value);
    return `/projects${query.size > 0 ? `?${query}` : ""}`;
  };
  const wanted =
    all?.filter(
      (row) =>
        (!brand || row.brand_id === brand) &&
        (!person || row.owner_id === person) &&
        `${row.code} ${row.name} ${row.brand ?? ""}`
          .toLowerCase()
          .includes(q.toLowerCase()),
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
    <Page>
      <PageHead
        above={<PageBar pageKey="projects" />}
        title="Projects"
        lede={LEDE}
        actions={
          departments?.length ? (
            <Link href="/projects/new" className={buttonVariants()}>
              <Plus aria-hidden="true" />
              New project
            </Link>
          ) : null
        }
      />
      <div className="flex min-w-0 flex-col gap-4">
        {all && all.length > 0 ? (
          <FilterBar
            action="/projects"
            label="Filter the projects"
            keep={{ sort: sortText(sort) }}
            search={{ label: "Search project or brand", value: q }}
            filters={[
              {
                name: "brand",
                label: "Brand",
                all: "All brands",
                options: brands,
                value: brand,
              },
              {
                name: "person",
                label: "Owner",
                all: "Everyone",
                options: people,
                value: person,
              },
            ]}
            found={
              rows
                ? `${rows.length} ${rows.length === 1 ? "project" : "projects"}`
                : undefined
            }
          />
        ) : null}
        {rows === null ? (
          <ErrorState description="The projects could not be loaded. Try again in a moment." />
        ) : rows.length === 0 && (q || brand || person) ? (
          <EmptyState
            title="No projects match these filters"
            icon={FolderKanban}
          >
            Clear a filter to see more.
          </EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState title="No projects you can see yet" icon={FolderKanban}>
            Projects of your brands, your department and the projects you are a
            member of show here once they are planned.
          </EmptyState>
        ) : (
          <Table label="Projects" stack>
            <thead>
              <tr>
                {head("Code", "code")}
                {head("Project", "name")}
                <Th>Kind</Th>
                {head("Status", "status")}
                {head("Health", "health")}
                <Th>Brand</Th>
                <Th>Owner</Th>
                {head("Target end", "end")}
                {showValue ? <Th num>Value</Th> : null}
                <Th>
                  <span className="sr-only">Remarks and alerts</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <OpenRow key={row.id} data-project-code={row.code}>
                  <Td
                    l="Code"
                    className="font-medium whitespace-nowrap tabular-nums"
                  >
                    <Link
                      href={`/projects/${encodeURIComponent(row.code)}`}
                      data-open-row=""
                      className="text-link underline-offset-4 hover:underline"
                    >
                      {row.code}
                    </Link>
                  </Td>
                  <Td l="Project">{row.name}</Td>
                  <Td l="Kind">{enumLabel("project_kind", row.kind)}</Td>
                  <Td l="Status">
                    <StatusChip enumName="project_status" value={row.status} />
                  </Td>
                  <Td l="Health">
                    {row.health ? (
                      <StatusChip enumName="health" value={row.health} />
                    ) : (
                      "Not reviewed"
                    )}
                  </Td>
                  <Td l="Brand">{brandText(row.brand_id, row.brand)}</Td>
                  <Td l="Owner">{row.owner ?? MISSING}</Td>
                  <Td l="Target end" className="whitespace-nowrap">
                    {formatDate(row.target_end_on, { now })}
                  </Td>
                  {showValue ? (
                    <Td l="Value" num>
                      {row.valueVisible
                        ? formatRupees(row.value, { paise: "never" })
                        : "Not shown"}
                    </Td>
                  ) : null}
                  <Td>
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
                  </Td>
                </OpenRow>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </Page>
  );
}
