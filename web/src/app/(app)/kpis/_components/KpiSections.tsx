import Link from "next/link";
import { humanizeEnumValue } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import {
  breakdownGroups,
  formatKpiValue,
  type KpiRow,
  kpiHref,
  type Scope,
} from "../_lib/model";
import { inputsOf } from "../_lib/inputs";
import {
  type KpiChange,
  type RecordPage,
  RECORDS_PER_PAGE,
} from "./scorecard-data";

/** The parts of /kpis/<code>: what it reads, how the number splits, what was counted, who set what. */

/** Every entry the KPI reads, what it means and who fills it (from the spec, docs/06). */
export function KpiInputs({ code, name }: { code: string; name: string }) {
  const inputs = inputsOf(code);
  if (inputs.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">What it reads, and who fills it</h3>
      <div
        role="region"
        aria-label={`Entries ${name} reads`}
        tabIndex={0}
        className="focus-visible:ring-ring/50 relative overflow-x-auto rounded-xl border outline-none focus-visible:ring-3"
      >
        <table
          className="w-full text-[13px]"
          aria-label={`What ${name} reads, and who fills it`}
        >
          <thead className="bg-muted/40 text-muted-foreground text-left">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Entry
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                What it means
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Who fills it
              </th>
            </tr>
          </thead>
          <tbody>
            {inputs.map((input) => (
              <tr key={`${input.table}.${input.column}`} className="border-t">
                <td className="px-3 py-1.5">
                  {humanizeEnumValue(input.table)}:{" "}
                  {humanizeEnumValue(input.column).toLowerCase()}
                </td>
                <td className="min-w-44 px-3 py-1.5">
                  {/* The spec names how money is stored; people type and read rupees. */}
                  {input.meaning.replace(/ \(paise\)/, "")}
                </td>
                <td className="min-w-36 px-3 py-1.5">
                  {input.filledBy.join(", ")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function KpiBreakdown({ row }: { row: KpiRow }) {
  const groups = breakdownGroups(row.breakdown);
  if (groups.length === 0) return null;
  return (
    <section aria-labelledby="kpi-split" className="flex flex-col gap-3">
      <h2 id="kpi-split" className="text-lg font-semibold">
        How the number splits
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((group) => (
          <div key={group.by} className="bg-card rounded-xl border p-4 text-sm">
            <h3 className="font-semibold">{group.label}</h3>
            <dl className="mt-2 flex flex-col gap-1">
              {group.rows.map((part) => (
                <div key={part.key} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{part.label}</dt>
                  <dd className="tabular-nums">
                    {part.value}
                    {part.share ? ` ${part.share}` : ""}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}

/** A page of the records: links for those the viewer may open, a count for the others. */
export function KpiRecords({
  page,
  row,
  scope,
  finished,
}: {
  page: RecordPage | null;
  row: KpiRow;
  scope: Scope;
  finished: boolean;
}) {
  if (!page)
    return (
      <p className="text-sm">
        The records could not be loaded. Reload the page to try again.
      </p>
    );
  if (page.total === 0)
    return (
      <p className="text-muted-foreground text-sm">
        No record was counted in this period.
      </p>
    );
  const shown = page.records.length + page.closed;
  const at = (records: number) =>
    `${kpiHref(row.code, scope, { finished, records })}#kpi-records`;
  const older = page.from + RECORDS_PER_PAGE;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p>
        {shown === 0
          ? `There are ${page.total} records, and none here.`
          : `${page.from + 1} to ${page.from + shown} of ${page.total} ${page.total === 1 ? "record" : "records"}.`}
        {page.closed > 0
          ? ` ${page.closed} of these you may not open, so they are only counted.`
          : ""}
      </p>
      {page.records.length > 0 ? (
        <ul className="flex flex-col gap-1" aria-label="Records counted">
          {page.records.map((record, i) => {
            const name = record.label ?? `${humanizeEnumValue(record.type)}`;
            return (
              <li key={`${page.from}-${i}`} className="break-words">
                {record.path ? (
                  <Link
                    href={record.path}
                    className="text-link underline underline-offset-4"
                  >
                    {name}
                  </Link>
                ) : (
                  name
                )}
                {record.label ? (
                  <span className="text-muted-foreground">
                    {" "}
                    · {humanizeEnumValue(record.type).toLowerCase()}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {page.from > 0 || older < page.total ? (
        <nav aria-label="More records" className="flex gap-4">
          {page.from > 0 ? (
            <Link
              href={at(Math.max(0, page.from - RECORDS_PER_PAGE))}
              className="text-link underline underline-offset-4"
            >
              Earlier records
            </Link>
          ) : null}
          {older < page.total ? (
            <Link
              href={at(older)}
              className="text-link underline underline-offset-4"
            >
              More records
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}

const TARGET_OF: Readonly<Record<string, string>> = {
  role: " for the role",
};

export function KpiChanges({
  changes,
  unit,
}: {
  changes: readonly KpiChange[] | null;
  unit: string;
}) {
  if (!changes)
    return (
      <p className="text-sm">
        The history could not be loaded. Reload the page to try again.
      </p>
    );
  if (changes.length === 0)
    return (
      <p className="text-muted-foreground text-sm">
        Nobody has set a weight or a target yet.
      </p>
    );
  return (
    <ul
      className="flex flex-col gap-1 text-sm"
      aria-label="Changes, newest first"
    >
      {changes.map((c, i) => (
        <li key={`${c.at}-${i}`}>
          {changeText(c, unit)}
          <span className="text-muted-foreground">
            {" "}
            · {c.who ?? "Kiganto OS"}, {formatDateTime(c.at)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function changeText(c: KpiChange, unit: string): string {
  switch (c.what) {
    case "counts":
      return "It counts from now on";
    case "tracking_only":
      return "Tracking only again";
    case "weight":
      return c.became === null
        ? "Weight taken off"
        : `Weight ${c.became}${c.was === null ? "" : `, before ${c.was}`}`;
    default: {
      const value = (n: number | null) =>
        n === null ? "none" : formatKpiValue(n, unit);
      const who = TARGET_OF[c.target_scope ?? ""] ?? "";
      const before =
        c.was !== null && c.was !== c.became ? `, before ${value(c.was)}` : "";
      return `Target${who} ${value(c.became)}${before}, baseline ${value(c.baseline)}, from ${formatDate(c.valid_from)}`;
    }
  }
}
