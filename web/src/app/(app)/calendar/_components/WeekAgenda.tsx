import { Chip } from "@/components/data/Chip";
import { CalendarOff, Video } from "lucide-react";
import Link from "next/link";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { addDays, dayRange } from "@/app/(app)/updates/_lib/dates";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate, formatDateTime, istDateKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  type Away,
  type CalendarStatus,
  meetNote,
  type MeetingRow,
} from "../_lib/data";
import { KIND_LABEL, timeRange } from "../_lib/schema";

/** Says plainly whether Google Calendar is connected (docs/02 F16; no pretending). */
export function GoogleNotice({ status }: { status: CalendarStatus | null }) {
  if (status?.connected) {
    return (
      <p className="text-muted-foreground text-sm">
        Google Calendar is connected. Last read{" "}
        {formatDateTime(status.lastOkAt, { missing: "not recorded" })}. Busy
        times are read for the next 14 days; a meeting further ahead is checked
        against meetings in the panel only.
      </p>
    );
  }
  return (
    <p
      role="status"
      className="bg-card flex items-start gap-2 rounded-lg border p-3 text-sm"
    >
      <CalendarOff aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      {status === null
        ? "Whether Google Calendar is connected could not be checked. Meetings still work."
        : "Google Calendar is not connected. Meetings are saved in the panel only: there is no Meet link, guests get no invitation, and conflicts are checked against meetings in the panel, not against anyone's Google Calendar."}
    </p>
  );
}

/** Google's link, or why there is none. Only an https Meet address is ever a link. */
export function MeetLink({
  meeting,
  status,
}: {
  meeting: Pick<
    MeetingRow,
    "title" | "status" | "meet_url" | "gcal_synced_at" | "gcal_error"
  >;
  status: CalendarStatus | null;
}) {
  const note = meetNote(meeting, status);
  const link =
    meeting.status !== "cancelled" &&
    meeting.meet_url?.startsWith("https://meet.google.com/")
      ? meeting.meet_url
      : null;
  return (
    <>
      {link ? (
        <a
          href={link}
          target="_blank"
          rel="noreferrer"
          className="text-link inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline"
          aria-label={`Join ${meeting.title} on Google Meet`}
        >
          <Video aria-hidden="true" className="size-4" />
          Join on Google Meet
        </a>
      ) : null}
      {note ? (
        <span className="text-muted-foreground text-sm">{note}</span>
      ) : null}
    </>
  );
}

export function StatusWord({ status }: { status: MeetingRow["status"] }) {
  if (status === "scheduled") return null;
  return (
    <Chip tone={status === "done" ? "ok" : "neutral"}>
      {status === "done" ? "Done" : "Cancelled"}
    </Chip>
  );
}

/** Seven days, each with its meetings in order. A meeting over midnight shows on each of its days. */
export function WeekAgenda({
  week,
  today,
  rows,
  alerts,
  status,
  away = [],
}: {
  week: string;
  today: string;
  rows: MeetingRow[];
  alerts: Map<string, AlertBadgeCount>;
  status: CalendarStatus | null;
  /** The team's approved leave: who, never why (P4-T06). */
  away?: Away[];
}) {
  return (
    <div className="flex flex-col gap-4">
      {dayRange(week, addDays(week, 6)).map((day) => {
        const from = Date.parse(`${day}T00:00:00+05:30`);
        const meetings = rows.filter(
          (m) =>
            Date.parse(m.starts_at) < from + 86_400_000 &&
            Date.parse(m.ends_at) > from,
        );
        const gone = away.filter((a) => a.from_date <= day && a.to_date >= day);
        return (
          <section key={day} aria-labelledby={`day-${day}`}>
            <h2
              id={`day-${day}`}
              className={cn(
                "border-b pb-1 text-sm font-semibold",
                day === today && "text-link",
              )}
            >
              {formatDate(`${day}T12:00:00+05:30`)}
              {day === today ? " (today)" : ""}
            </h2>
            {gone.length > 0 ? (
              <p data-away={day} className="py-2 text-sm">
                <span className="font-medium">Away:</span>{" "}
                {[...new Set(gone.map((a) => a.person_name))].join(", ")}
              </p>
            ) : null}
            {meetings.length === 0 ? (
              <p className="text-muted-foreground py-2 text-sm">No meetings</p>
            ) : (
              <ul className="divide-y">
                {meetings.map((m) => (
                  <li
                    key={m.id}
                    data-meeting-id={m.id}
                    className="group flex flex-wrap items-center gap-x-4 gap-y-1 py-2"
                  >
                    <span className="w-full shrink-0 text-sm tabular-nums sm:w-44">
                      {timeRange(m.starts_at, m.ends_at)}
                    </span>
                    <span className="min-w-48 flex-1 break-words">
                      <Link
                        href={`/calendar/${m.id}`}
                        className={cn(
                          "font-medium underline-offset-4 hover:underline",
                          m.status === "cancelled" && "line-through",
                        )}
                      >
                        {m.title}
                      </Link>
                      <span className="text-muted-foreground block text-sm">
                        {[
                          KIND_LABEL[m.kind],
                          m.brand?.name,
                          `Organiser: ${m.organizer?.name ?? "not set"}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                    <StatusWord status={m.status} />
                    {istDateKey(m.starts_at) === day ? (
                      <MeetLink meeting={m} status={status} />
                    ) : null}
                    <AlertBadge label={m.title} count={alerts.get(m.id)} />
                    <ThreadBadge
                      recordType="meeting"
                      recordId={m.id}
                      label={m.title}
                      startPageKey="calendar"
                      goTo={`/calendar/${m.id}`}
                    />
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
