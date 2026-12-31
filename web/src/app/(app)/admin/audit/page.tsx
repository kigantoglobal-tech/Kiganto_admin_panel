import { ChevronDown } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { Table, Th } from "@/components/data/Table";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  KIND_LABELS,
  type SearchKind,
} from "@/components/layout/search-results";
import { requireMe } from "@/lib/auth/require-me";
import { cn } from "@/lib/utils";
import { EntryItem } from "./_components/EntryItem";
import { auditReadersText, readsAudit } from "./_lib/access";
import {
  type Coverage,
  loadCoverage,
  loadEntries,
  loadKnown,
  loadPeople,
  PER_KIND,
  type PersonOption,
  type Resolved,
  resolveRecord,
} from "./_lib/load";
import {
  isSearching,
  NO_PERSON,
  PAGE_SIZE,
  readSearch,
  type Search,
  searchHref,
} from "./_lib/search";
import { ACTIONS, fieldLabel, tableLabel } from "./_lib/words";

export const metadata: Metadata = { title: "Audit log · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const link = "text-link underline underline-offset-4";

/**
 * /admin/audit (P4-T11, docs/04 §3): every change, newest first, read only.
 * The database pages it: a page starts after the last entry of the one before.
 */
export default async function AuditPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!readsAudit(me.role))
    return (
      <Page>
        <PageHead title="Audit log" lede="Who changed what, and when." />
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          The audit log is read by {auditReadersText()}.
        </NoAccess>
      </Page>
    );

  const search = readSearch(await searchParams);
  const [coverage, people, resolved] = await Promise.all([
    loadCoverage(),
    loadPeople(),
    resolveRecord(search),
  ]);
  const all = me.role !== "portal_admin";

  return (
    <Page>
      <PageHead
        title="Audit log"
        lede={
          <>
            Who changed what, and when. Nobody can change or delete an entry.
            {all
              ? ""
              : " You see the changes of the platform's own tables, such as settings, alert rules and imports."}{" "}
            Times are India time.
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <Filters search={search} coverage={coverage} people={people} />
        <Results search={search} coverage={coverage} resolved={resolved} />
      </div>
      {coverage ? <NotShown coverage={coverage} /> : null}
    </Page>
  );
}

// ------------------------------------------------------------------ search

function Filters({
  search,
  coverage,
  people,
}: {
  search: Search;
  coverage: Coverage | null;
  people: PersonOption[] | null;
}) {
  const field = cn(INPUT, "w-full min-w-0");
  const box = "flex min-w-0 flex-col gap-1";
  const tables = [...(coverage?.tables ?? [])];
  if (search.table && !tables.includes(search.table)) tables.push(search.table);
  tables.sort((a, b) => tableLabel(a).localeCompare(tableLabel(b), "en"));
  const set = [
    search.person,
    search.table,
    search.action,
    search.from,
    search.to,
  ].filter(Boolean).length;
  return (
    <form
      method="get"
      role="search"
      aria-label="Search the audit log"
      className="relative flex flex-wrap items-center gap-2.5 text-sm"
    >
      <label htmlFor="audit-record" className="sr-only">
        Record
      </label>
      <input
        id="audit-record"
        name="record"
        type="search"
        defaultValue={search.record ?? ""}
        maxLength={100}
        autoComplete="off"
        placeholder="KG-1091, a brand, a person"
        className={cn(INPUT, "w-full min-w-0 sm:w-75")}
      />
      <details>
        <summary
          className={cn(
            buttonVariants({ variant: "outline" }),
            "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
          )}
        >
          {set > 0 ? `Filters (${set})` : "Filters"}
          <ChevronDown aria-hidden="true" />
        </summary>
        <div className="bg-popover absolute top-full left-0 z-30 mt-2 grid w-full max-w-xl grid-cols-1 gap-3 rounded-xl border p-4 shadow-lg sm:grid-cols-2">
          <div className={box}>
            <label htmlFor="audit-person" className="font-medium">
              Changed by
            </label>
            <select
              id="audit-person"
              name="person"
              defaultValue={search.person ?? ""}
              className={field}
            >
              <option value="">Anyone</option>
              <option value={NO_PERSON}>
                Nobody: a system job or a release
              </option>
              {people?.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </div>
          <div className={box}>
            <label htmlFor="audit-table" className="font-medium">
              Table
            </label>
            <select
              id="audit-table"
              name="table"
              defaultValue={search.table ?? ""}
              className={field}
            >
              <option value="">All tables</option>
              {tables.map((table) => (
                <option key={table} value={table}>
                  {tableLabel(table)}
                </option>
              ))}
            </select>
          </div>
          <div className={box}>
            <label htmlFor="audit-action" className="font-medium">
              What happened
            </label>
            <select
              id="audit-action"
              name="action"
              defaultValue={search.action ?? ""}
              className={field}
            >
              <option value="">Anything</option>
              {Object.entries(ACTIONS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className={box}>
            <label htmlFor="audit-from" className="font-medium">
              From day
            </label>
            <input
              type="date"
              id="audit-from"
              name="from"
              defaultValue={search.from ?? ""}
              className={field}
            />
          </div>
          <div className={box}>
            <label htmlFor="audit-to" className="font-medium">
              To day
            </label>
            <input
              type="date"
              id="audit-to"
              name="to"
              defaultValue={search.to ?? ""}
              className={field}
            />
          </div>
        </div>
      </details>
      <Button type="submit">Search</Button>
      {isSearching(search) || search.before ? (
        <Link href="/admin/audit" className={link}>
          Clear the search
        </Link>
      ) : null}
    </form>
  );
}

// ----------------------------------------------------------------- results

async function Results({
  search,
  coverage,
  resolved,
}: {
  search: Search;
  coverage: Coverage | null;
  resolved: Resolved;
}) {
  if ("candidates" in resolved)
    return (
      <Section id="which-record" title="Which record do you mean?">
        <ul className="flex flex-col gap-1 text-sm">
          {resolved.candidates.map((candidate) => (
            <li key={candidate.id} className="break-words">
              <Link
                href={searchHref(search, {
                  record: candidate.id,
                  before: null,
                })}
                className={link}
              >
                {candidate.label}
              </Link>{" "}
              <span className="text-muted-foreground">
                {KIND_LABELS[candidate.kind as SearchKind]}
              </span>
            </li>
          ))}
        </ul>
        {resolved.more ? (
          <p className="text-muted-foreground text-sm">
            At most {PER_KIND} of each kind are shown, so there may be more. If
            yours is missing, type more of its name, or its number.
          </p>
        ) : null}
      </Section>
    );
  if ("nothing" in resolved)
    return (
      <EmptyState title="No such record">
        The search knows brands, tasks, people and leads by name or number, and
        settings and alert rules by key. For anything else, such as a project or
        an invoice, choose its table and the days.
      </EmptyState>
    );
  const page =
    "failed" in resolved
      ? null
      : await loadEntries(search, resolved.target, coverage?.tables ?? []);
  if (page === null)
    return (
      <ErrorState description="The audit log could not be read. Try again in a moment." />
    );
  const { entries, more } = page;
  if (entries.length === 0)
    return search.before ? (
      <EmptyState title="No older entries">
        <Link href={searchHref(search, { before: null })} className={link}>
          Back to the newest
        </Link>
      </EmptyState>
    ) : isSearching(search) ? (
      <EmptyState title="No entries match">
        Choose other days, another person or another table.
      </EmptyState>
    ) : (
      <EmptyState title="Nothing recorded yet">
        Every change shows here as soon as someone makes one.
      </EmptyState>
    );

  const known = await loadKnown(entries);
  const now = new Date();
  const last = entries[entries.length - 1];
  const ignored = (table: string | null) =>
    coverage?.ignored
      .filter((row) => row.table === table)
      .map((row) => row.column) ?? [];
  return (
    <section aria-label="Entries, newest first" className="flex flex-col gap-3">
      <Table label="Audit log entries" stack>
        <thead>
          <tr>
            <Th className="w-44">When</Th>
            <Th className="w-52">Who</Th>
            <Th>What</Th>
          </tr>
        </thead>
        <tbody>
          {entries.map((entry) => (
            <EntryItem
              key={entry.id}
              entry={entry}
              known={known}
              ignored={ignored(entry.table_name)}
              now={now}
            />
          ))}
        </tbody>
      </Table>
      <nav
        aria-label="Pages of the audit log"
        className="flex flex-wrap items-center gap-4 text-sm"
      >
        {search.before ? (
          <Link href={searchHref(search, { before: null })} className={link}>
            Back to the newest
          </Link>
        ) : null}
        {more ? (
          <Link
            href={searchHref(search, {
              before: { at: last.at, id: last.id },
            })}
            className={link}
          >
            Older entries
          </Link>
        ) : (
          <span className="text-muted-foreground">
            These are the oldest entries
            {isSearching(search) ? " of this search" : ""}.
          </span>
        )}
        <span className="text-muted-foreground">
          {PAGE_SIZE} entries on a page
        </span>
      </nav>
    </section>
  );
}

// ------------------------------------------------- what the log leaves out

function columnsText(rows: { table: string; column: string }[]): string[] {
  const byTable = new Map<string, string[]>();
  for (const { table, column } of rows)
    byTable.set(table, [...(byTable.get(table) ?? []), fieldLabel(column)]);
  return [...byTable].map(
    ([table, columns]) => `${tableLabel(table)}: ${columns.join(", ")}`,
  );
}

function NotShown({ coverage }: { coverage: Coverage }) {
  const { hidden, ignored, notLogged } = coverage;
  return (
    <details className="max-w-3xl text-sm">
      <summary className="cursor-pointer font-medium">
        What this log does not show
      </summary>
      <div className="mt-2 flex flex-col gap-3 break-words">
        {hidden.length > 0 ? (
          <div>
            <h2 className="font-medium">Hidden values</h2>
            <p>
              Personal details and secrets. The log says that they changed,
              never what they were.
            </p>
            <ul className="list-disc pl-5">
              {columnsText(hidden).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {ignored.length > 0 ? (
          <div>
            <h2 className="font-medium">Changes that are not recorded</h2>
            <p>Times the panel writes by itself, when nothing else changed.</p>
            <ul className="list-disc pl-5">
              {columnsText(ignored).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {notLogged.length > 0 ? (
          <div>
            <h2 className="font-medium">Tables that are not in the log</h2>
            <p>
              Numbers and lists that jobs write and can read again:{" "}
              {notLogged.map(tableLabel).join(", ")}.
            </p>
          </div>
        ) : null}
      </div>
    </details>
  );
}
