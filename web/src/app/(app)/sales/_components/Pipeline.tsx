import Link from "next/link";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees, istDateKey, MISSING } from "@/lib/format";
import { AlertBadge } from "../../tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "../../tasks/_shared/alert-badges";
import type { Names, PipelineRow } from "../_lib/data";
import { daysInStage, daysText, type Show, type Stage } from "../_lib/stages";

export interface PipelineProps {
  rows: PipelineRow[];
  names: Names;
  alerts: Map<string, AlertBadgeCount>;
  now: Date;
  show: Show;
  caption: string;
}

export function dealHref(code: string): string {
  return `/sales/${encodeURIComponent(code)}`;
}

/** A person's name; nobody yet and "not visible to you" are told apart (G-10). */
export function personText(
  id: string | null,
  names: Names,
  nobody: string,
): string {
  if (id === null) return nobody;
  return names[id] ?? "Someone you cannot see";
}

function Badges({
  row,
  alerts,
}: {
  row: PipelineRow;
  alerts: Map<string, AlertBadgeCount>;
}) {
  return (
    <span className="group/badge inline-flex items-center gap-1">
      <ThreadBadge
        recordType="opportunity"
        recordId={row.id}
        label={row.company_name}
        startPageKey="sales"
        goTo={dealHref(row.code)}
      />
      <AlertBadge label={row.company_name} count={alerts.get(row.id)} />
    </span>
  );
}

function NextAction({ row, now }: { row: PipelineRow; now: Date }) {
  const late =
    row.next_action_due_on !== null && row.next_action_due_on < istDateKey(now);
  return (
    <>
      {row.next_action ?? "No next step yet"}
      {row.next_action_due_on ? (
        <span className={late ? "text-status-critical" : undefined}>
          {" "}
          · {late ? "was due" : "due"}{" "}
          {formatDate(row.next_action_due_on, { now })}
        </span>
      ) : null}
    </>
  );
}

/** Columns that only one view needs: why a deal was lost, or when to follow up. */
function exitColumns(show: Show): "lost" | "nurture" | null {
  return show === "lost" || show === "nurture" ? show : null;
}

export function PipelineTable({
  rows,
  names,
  alerts,
  now,
  show,
  caption,
}: PipelineProps) {
  const exit = exitColumns(show);
  const heads = [
    "Client",
    "Stage",
    ...(exit === "lost" ? ["Lost at", "Reason"] : []),
    ...(exit === "nurture" ? ["Follow up on"] : []),
    "Lead owner",
    "Account Manager",
    ...(exit === "lost" ? [] : ["Next step"]),
  ];
  return (
    <div className="relative overflow-x-auto rounded-xl border">
      <table className="w-full text-[13px]" aria-label={caption}>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {heads.map((head) => (
              <th key={head} scope="col" className="px-3 py-2 font-medium">
                {head}
              </th>
            ))}
            <th scope="col" className="px-3 py-2 text-right font-medium">
              Expected a month
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              <span className="sr-only">Remarks and alerts</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-deal={row.code} className="h-9 border-t">
              <td className="px-3 py-1.5">
                <Link
                  href={dealHref(row.code)}
                  className="text-link font-medium underline-offset-4 hover:underline"
                >
                  {row.company_name}
                </Link>{" "}
                <span className="text-muted-foreground tabular-nums">
                  {row.code}
                </span>
              </td>
              <td className="px-3 py-1.5 whitespace-nowrap">
                <StatusChip enumName="opp_stage" value={row.stage} />{" "}
                <span className="text-muted-foreground text-xs">
                  {daysText(daysInStage(row.stage_entered_at, now))}
                </span>
              </td>
              {exit === "lost" ? (
                <>
                  <td className="px-3 py-1.5">
                    {row.lost_at_stage
                      ? enumLabel("opp_stage", row.lost_at_stage)
                      : MISSING}
                  </td>
                  <td className="max-w-md px-3 py-1.5">
                    {row.lost_reason ?? "No reason recorded"}
                  </td>
                </>
              ) : null}
              {exit === "nurture" ? (
                <td className="px-3 py-1.5">
                  {formatDate(row.nurture_until, {
                    now,
                    missing: "No date yet",
                  })}
                </td>
              ) : null}
              <td className="px-3 py-1.5">
                {personText(row.owner_id, names, "No owner yet")}
              </td>
              <td className="px-3 py-1.5">
                {personText(row.account_manager_id, names, "Not named yet")}
              </td>
              {exit === "lost" ? null : (
                <td className="max-w-md px-3 py-1.5">
                  <NextAction row={row} now={now} />
                </td>
              )}
              <td className="px-3 py-1.5 text-right tabular-nums">
                {formatRupees(row.expected_monthly_value, {
                  missing: "Not known yet",
                })}
              </td>
              <td className="px-3 py-1.5">
                <Badges row={row} alerts={alerts} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One column per stage, longest in the stage first. */
export function PipelineBoard({
  rows,
  names,
  alerts,
  now,
  stages,
  caption,
}: Omit<PipelineProps, "show"> & { stages: readonly Stage[] }) {
  return (
    <div
      role="region"
      aria-label={caption}
      // Focusable, so the board scrolls sideways from the keyboard too.
      tabIndex={0}
      className="relative flex gap-3 overflow-x-auto pb-2"
    >
      {stages.map((stage) => {
        const cards = rows.filter((row) => row.stage === stage);
        const label = enumLabel("opp_stage", stage);
        return (
          <section
            key={stage}
            aria-label={`${label}, ${cards.length}`}
            data-stage={stage}
            className="bg-muted/30 flex w-60 shrink-0 flex-col gap-2 rounded-xl p-2"
          >
            <h2 className="text-muted-foreground px-1 text-xs font-semibold">
              {label} <span className="tabular-nums">{cards.length}</span>
            </h2>
            {cards.length === 0 ? (
              <p className="text-muted-foreground px-1 text-xs">
                No deals here.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {cards.map((row) => (
                  <li
                    key={row.id}
                    data-deal={row.code}
                    className="bg-card flex flex-col gap-1 rounded-lg border p-2 text-[13px]"
                  >
                    <Link
                      href={dealHref(row.code)}
                      className="font-medium wrap-anywhere underline-offset-4 hover:underline"
                    >
                      {row.company_name}
                    </Link>
                    <span className="flex flex-wrap items-center gap-1 text-xs">
                      {daysText(daysInStage(row.stage_entered_at, now))}
                      <Badges row={row} alerts={alerts} />
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {personText(
                        row.account_manager_id ?? row.owner_id,
                        names,
                        "No owner yet",
                      )}
                    </span>
                    <span className="text-muted-foreground text-xs">
                      <NextAction row={row} now={now} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
