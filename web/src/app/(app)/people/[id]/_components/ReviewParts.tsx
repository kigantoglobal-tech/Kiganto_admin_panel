import Link from "next/link";
import { KpiChip } from "@/components/data/KpiTile";
import { formatDate } from "@/lib/format";
import {
  type CycleProgress,
  cycleText,
  type Goal,
  isReplaced,
  type ReviewRow,
  reviewState,
} from "../../_lib/reviews";

const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-2 align-top";

export const reviewHref = (row: Pick<ReviewRow, "id" | "person">) =>
  `/people/${row.person.id}?tab=reviews&review=${row.id}`;

/** Why a draft needs HR: its reviewer cannot finish it, or nobody could read it. */
export function draftProblem(row: ReviewRow): string | null {
  if (row.status !== "draft" || !row.facts) return null;
  if (row.facts.person_left) return "This person has left. HR can cancel it.";
  if (!row.facts.reviewer_ok)
    return `${row.reviewer.name} is not their manager any more. HR can name another reviewer.`;
  return null;
}

/** Reviews as a table; each row opens the review on the person's profile. */
export function ReviewTable({
  label,
  rows,
  all = rows,
  today,
  named,
  open = null,
  empty,
}: {
  label: string;
  rows: ReviewRow[];
  /** Every row that may replace one of these. */
  all?: ReviewRow[];
  today: string;
  /** False where the person is the heading. */
  named: boolean;
  /** The review that is open on this page. */
  open?: string | null;
  empty: string;
}) {
  if (rows.length === 0)
    return <p className="text-muted-foreground text-sm">{empty}</p>;
  return (
    // relative: the screen-reader text inside must not widen the page. A stop for the keyboard, which scrolls it.
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="focus-visible:ring-ring/50 relative overflow-x-auto rounded-xl border outline-none focus-visible:ring-3"
    >
      <table className="w-full text-[13px]" aria-label={label}>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {named ? (
              <th scope="col" className={TH}>
                Person
              </th>
            ) : null}
            <th scope="col" className={TH}>
              Period
            </th>
            <th scope="col" className={TH}>
              Reviewer
            </th>
            <th scope="col" className={TH}>
              To be shared by
            </th>
            <th scope="col" className={TH}>
              State
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const state = reviewState(row, today, isReplaced(row, all));
            const problem = draftProblem(row);
            const period = `${cycleText(row.cycle)}${row.version > 1 ? `, version ${row.version}` : ""}`;
            return (
              <tr
                key={row.id}
                data-review={row.id}
                data-status={row.status}
                aria-current={row.id === open ? "true" : undefined}
                className={
                  row.id === open ? "bg-selected border-t" : "border-t"
                }
              >
                {named ? <td className={TD}>{row.person.name}</td> : null}
                <td className={`${TD} min-w-44`}>
                  <Link
                    href={reviewHref(row)}
                    aria-label={`Review of ${row.person.name}, ${period}`}
                    className="text-link font-medium underline underline-offset-4"
                  >
                    {period}
                  </Link>
                </td>
                <td className={TD}>{row.reviewer.name}</td>
                <td className={TD}>
                  {row.version > 1
                    ? "Not set for a correction"
                    : formatDate(row.due_on)}
                </td>
                <td className={TD}>
                  <KpiChip {...state} />
                  {row.completed_at ? (
                    <span className="text-muted-foreground block text-xs">
                      shared {formatDate(row.completed_at)}
                    </span>
                  ) : null}
                  {row.acknowledged_at ? (
                    <span className="text-muted-foreground block text-xs">
                      acknowledged {formatDate(row.acknowledged_at)}
                    </span>
                  ) : null}
                  {problem ? (
                    <span className="block max-w-60 text-xs">{problem}</span>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CycleLines({ lines }: { lines: CycleProgress[] }) {
  if (lines.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 text-sm" aria-label="Progress by period">
      {lines.map((line) => (
        <li key={line.cycle} data-cycle={line.cycle}>
          <span className="font-medium">{cycleText(line.cycle)}</span>:{" "}
          {line.shared} of {line.total} shared, {line.acknowledged} acknowledged
          {line.overdue > 0 ? (
            <span className="text-status-critical font-medium">
              , {line.overdue} overdue
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function GoalList({ goals, empty }: { goals: Goal[]; empty: string }) {
  if (goals.length === 0)
    return <p className="text-muted-foreground text-sm">{empty}</p>;
  return (
    <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm">
      {goals.map((g, i) => (
        <li key={i} className="break-words">
          {g.goal || "No text yet"}
          <span className="text-muted-foreground">
            {" "}
            · by {formatDate(g.due_on, { missing: "a day not set" })}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Text as it was written, with its line breaks; missing is said (G-10). */
export function Written({
  title,
  text,
}: {
  title: string;
  text: string | null;
}) {
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      {text ? (
        <p className="max-w-prose text-sm break-words whitespace-pre-line">
          {text}
        </p>
      ) : (
        <p className="text-muted-foreground text-sm">Nothing was written.</p>
      )}
    </div>
  );
}
