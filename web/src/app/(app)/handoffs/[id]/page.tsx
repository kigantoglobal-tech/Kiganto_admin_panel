import { BackLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import Link from "next/link";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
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
  adAsked,
  handoffLabel,
  handoffState,
  loadHandoff,
  loadHandoffTaskStart,
  mayEndRequest,
} from "@/app/(app)/tasks/_components/HandoffData";
import {
  EndRequestForm,
  HandoffMoveForm,
  HandoffTaskForm,
} from "@/app/(app)/tasks/_components/HandoffForms";
import {
  HandoffBadges,
  HandoffDue,
} from "@/app/(app)/tasks/_components/HandoffList";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { isEnded } from "@/app/(app)/tasks/_lib/handoff";

export const metadata: Metadata = { title: "Handoff · Kiganto OS" };

function NotFound() {
  return (
    <Page>
      <PageHead title="Handoff" lede="Work one department asks of another." />
      <NoAccess
        title="This handoff is not available"
        actions={
          <BackLink
            href="/handoffs"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to handoffs
          </BackLink>
        }
      >
        It does not exist, or it is between departments that are not yours. Ask
        your team lead if you need it.
      </NoAccess>
    </Page>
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
  const [alerts, start, mayEnd] = await Promise.all([
    loadRecordAlerts("handoff", [row.id]),
    open ? loadHandoffTaskStart(row) : null,
    open && row.ad ? mayEndRequest(row.id) : false,
  ]);
  const facts: [string, React.ReactNode][] = [
    ["Asked by", row.requested_by?.name ?? "Someone"],
    [
      "Asked",
      `${formatDateTime(row.created_at)} (${ageText(row.created_at)} ago)`,
    ],
    ...(row.ad
      ? ([
          [
            "Ad to replace",
            row.ad.name ?? "Its name is not shared with you, or did not load",
          ],
        ] as [string, React.ReactNode][])
      : []),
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
      ? ([
          [
            isEnded(row) ? "Closed because" : "Declined because",
            row.decline_reason ?? "Not given",
          ],
        ] as [string, React.ReactNode][])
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
    <Page data-handoff-id={row.id}>
      <PageHead
        above={
          <BackLink
            href="/handoffs"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Back to handoffs
          </BackLink>
        }
        title={handoffLabel(row)}
        lede={`${row.ad ? `${adAsked(row.ad)}. ` : ""}Asked by ${row.requested_by?.name ?? "someone"}. Next to act: ${state.nextOwner}.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip enumName="handoff_status" value={row.status} />
          <HandoffBadges row={row} alerts={alerts} />
        </div>
      </PageHead>
      <Cols
        className="gap-9 lg:gap-x-5"
        main={
          <Section id="handoff-move" title="Next step">
            {row.ad && row.status === "accepted" ? (
              // Closed only together with the new ad (deliverReplacement).
              <p className="text-sm">
                It is done when the new ad is handed over:{" "}
                <Link
                  href="/studio#studio-replacements"
                  className="text-link underline underline-offset-4"
                >
                  open the replacement requests in Kiganto Studio
                </Link>{" "}
                and press Replacement delivered.
              </p>
            ) : (
              <HandoffMoveForm id={row.id} status={row.status} start={start} />
            )}
            {row.status === "accepted" && start ? (
              <HandoffTaskForm
                id={row.id}
                start={start}
                made={row.task_id !== null}
              />
            ) : null}
            {mayEnd ? (
              <EndRequestForm id={row.id} task={row.task_id !== null} />
            ) : null}
          </Section>
        }
        side={
          <Card>
            <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
              {facts.map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        }
      />
    </Page>
  );
}
