import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import {
  ageText,
  istToday,
  loadRecordAlerts,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import {
  handoffLabel,
  handoffState,
  loadHandoff,
  loadHandoffTaskStart,
} from "@/app/(app)/tasks/_components/HandoffData";
import {
  HandoffMoveForm,
  HandoffTaskForm,
} from "@/app/(app)/tasks/_components/HandoffForms";
import {
  HandoffBadges,
  HandoffDue,
} from "@/app/(app)/tasks/_components/HandoffList";
import { brandText } from "@/app/(app)/tasks/_lib/access";

export const metadata: Metadata = { title: "Handoff · Kiganto OS" };

function NotFound() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Handoff</h1>
      <NoAccess
        title="This handoff is not available"
        actions={
          <Link
            href="/handoffs"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to handoffs
          </Link>
        }
      >
        It does not exist, or it is between departments that are not yours. Ask
        your team lead if you need it.
      </NoAccess>
    </div>
  );
}

/** One handoff: both departments, the agreed date, who acts next; accept, decline, done. */
export default async function HandoffPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireMe();
  const { id } = await params;
  if (!UUID.test(id)) return <NotFound />;
  const row = await loadHandoff(id);
  if (row === "error") {
    return (
      <ErrorState description="The handoff could not be loaded. Try again in a moment." />
    );
  }
  if (!row) return <NotFound />;
  const today = istToday();
  const state = handoffState(row, today);
  const open = row.status === "requested" || row.status === "accepted";
  const [alerts, start] = await Promise.all([
    loadRecordAlerts("handoff", [row.id]),
    open ? loadHandoffTaskStart(row) : null,
  ]);
  const facts: [string, React.ReactNode][] = [
    ["Asked by", row.requested_by?.name ?? "Someone"],
    [
      "Asked",
      `${formatDateTime(row.created_at)} (${ageText(row.created_at)} ago)`,
    ],
    ["Brand", brandText(row.brand_id, row.brand?.name ?? null)],
    ["Agreed date", <HandoffDue key="due" row={row} today={today} />],
    ["Next to act", state.nextOwner],
    [
      "Accepted",
      row.accepted_at
        ? `${formatDateTime(row.accepted_at)} by ${row.accepted_by?.name ?? "someone"}`
        : "Not yet",
    ],
    ["Notes handed over", row.notes_complete ? "Yes" : "Not confirmed"],
    ...(row.status === "declined"
      ? ([["Declined because", row.decline_reason ?? "Not given"]] as [
          string,
          React.ReactNode,
        ][])
      : []),
    [
      "Task",
      row.task ? (
        <Link
          key="t"
          href={`/tasks/${encodeURIComponent(row.task.key)}`}
          className="text-link underline-offset-4 hover:underline"
        >
          {row.task.key} · {row.task.title}
        </Link>
      ) : row.task_id ? (
        "Made, but not shared with you"
      ) : (
        "No task yet"
      ),
    ],
    ...(row.studio_item_id
      ? ([
          [
            "Studio item",
            row.studio_item ? (
              <span key="s">
                <Link
                  href={`/studio/${row.studio_item.id}`}
                  className="text-link underline-offset-4 hover:underline"
                >
                  {row.studio_item.title}
                </Link>
                {row.studio_item.stage !== "delivered"
                  ? " (opened again, so its files may change)"
                  : row.studio_item.handover_ok === true
                    ? null
                    : " (nobody has checked its files as they are now)"}
              </span>
            ) : (
              "Linked, but its brand is not shared with you"
            ),
          ],
        ] as [string, React.ReactNode][])
      : []),
  ];
  return (
    <div className="flex flex-col gap-5" data-handoff-id={row.id}>
      <div>
        <Link
          href="/handoffs"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to handoffs
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold">{handoffLabel(row)}</h1>
          <StatusChip enumName="handoff_status" value={row.status} />
          <HandoffBadges row={row} alerts={alerts} />
        </div>
      </div>
      <dl className="grid max-w-2xl grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section aria-labelledby="handoff-move" className="flex flex-col gap-3">
        <h2 id="handoff-move" className="text-lg font-semibold">
          Next step
        </h2>
        <HandoffMoveForm id={row.id} status={row.status} start={start} />
        {row.status === "accepted" && start ? (
          <HandoffTaskForm
            id={row.id}
            start={start}
            made={row.task_id !== null}
          />
        ) : null}
      </section>
    </div>
  );
}
