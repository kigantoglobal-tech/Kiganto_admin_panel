import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { enumLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { errorText } from "../../integrations/_lib/integrations";
import {
  durationText,
  operationsText,
  type Run,
  rowsText,
  shortError,
  targetsText,
} from "../_lib/runs";

/** Every error keeps its code: the words are for reading, the code for finding the cause. */
function RunError({ run }: { run: Run }) {
  if (run.error === null) return null;
  const words = errorText(run.error);
  return (
    <span className="block">
      {words.startsWith("Error ") ? null : `${words} `}
      <code className="text-muted-foreground text-xs break-all">
        {shortError(run.error)}
      </code>
    </span>
  );
}

const more = (run: Run) =>
  run.has_more && (run.status === "partial" || run.status === "failed")
    ? "Not everything was read: the next run goes on."
    : null;

/** The runs, newest first: a table on wide screens, cards on a phone. */
export function RunsTable({ runs, now }: { runs: readonly Run[]; now: Date }) {
  const head = "h-9 px-3 font-medium";
  return (
    <>
      <ScrollRegion
        label="Sync runs, newest first"
        className="hidden rounded-xl border md:block"
      >
        <table className="w-full text-[13px]">
          <caption className="sr-only">Sync runs, newest first</caption>
          <thead className="bg-surface-2 text-muted-foreground text-left">
            <tr>
              {[
                "Source",
                "Result",
                "Started",
                "Took",
                "Records",
                "Accounts",
                "Requests",
                "Problem",
              ].map((label) => (
                <th key={label} scope="col" className={head}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr
                key={run.id}
                className="border-t align-top"
                data-run-id={run.id}
              >
                <td className="px-3 py-2">
                  <span className="block font-medium">
                    {enumLabel("provider", run.provider)}
                  </span>
                  <span className="text-muted-foreground font-mono text-xs">
                    {run.job}
                  </span>
                </td>
                <td className="px-3 py-2">
                  <StatusChip enumName="run_status" value={run.status} />
                </td>
                <td className="px-3 py-2">
                  {formatDateTime(run.started_at, { now })}
                </td>
                <td className="px-3 py-2">{durationText(run)}</td>
                <td className="px-3 py-2 tabular-nums">{rowsText(run)}</td>
                <td className="px-3 py-2 tabular-nums">{targetsText(run)}</td>
                <td className="px-3 py-2 tabular-nums">
                  {operationsText(run)}
                </td>
                <td className="px-3 py-2">
                  <RunError run={run} />
                  {more(run)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      <ul
        className="flex flex-col gap-3 md:hidden"
        aria-label="Sync runs, newest first"
      >
        {runs.map((run) => (
          <li
            key={run.id}
            className="bg-card flex flex-col gap-2 rounded-xl border p-3 text-sm"
            data-run-id={run.id}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-medium">
                  {enumLabel("provider", run.provider)}
                </p>
                <p className="text-muted-foreground font-mono text-xs break-all">
                  {run.job}
                </p>
              </div>
              <StatusChip enumName="run_status" value={run.status} />
            </div>
            <p>
              {formatDateTime(run.started_at, { now })} · {durationText(run)}
            </p>
            <p className="tabular-nums">
              {rowsText(run)} · accounts: {targetsText(run)} · requests:{" "}
              {operationsText(run)}
            </p>
            <RunError run={run} />
            {more(run)}
          </li>
        ))}
      </ul>
    </>
  );
}
