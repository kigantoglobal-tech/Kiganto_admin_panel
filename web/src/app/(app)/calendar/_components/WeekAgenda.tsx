import { CalendarDays, CalendarOff, Video } from "lucide-react";
import Link from "next/link";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import { addDays, dayRange } from "@/app/(app)/updates/_lib/dates";
import { Chip } from "@/components/data/Chip";
import { CardGrid } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { Card } from "@/components/data/Section";
import { RemarkButton } from "@/components/home/RemarkButton";
import { buttonVariants } from "@/components/ui/button";
import {
  formatDate,
  formatDateTime,
  formatTime,
  istDateKey,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  type Away,
  type CalendarStatus,
  meetNote,
  type MeetingRow,
} from "../_lib/data";
import { clashesOf } from "../_lib/clashes";
import { type Conflict, KIND_LABEL } from "../_lib/schema";

/** Says plainly whether Google Calendar is connected (docs/02 F16; no pretending). `line`: in one line, over a list. */
export function GoogleNotice({
  status,
  line = false,
}: {
  status: CalendarStatus | null;
  line?: boolean;
}) {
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
  if (line)
    return (
      <p role="status" className="text-muted-foreground text-[13px]">
        {status === null
          ? "Whether Google Calendar is connected could not be checked. Meetings still work."
          : "Google Calendar is not connected. Meetings are saved in the panel only: no Meet link, no invitation to guests, and clashes are checked against meetings in the panel."}
      </p>
    );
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
  card = false,
}: {
  meeting: Pick<
    MeetingRow,
    "title" | "status" | "meet_url" | "gcal_synced_at" | "gcal_error"
  >;
  status: CalendarStatus | null;
  /** In a card of the week: a button, and no word on Google when the page has said it is not connected. */
  card?: boolean;
}) {
  const note =
    card && !status?.connected && !meeting.gcal_error
      ? null
      : meetNote(meeting, status);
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
          className={
            card
              ? buttonVariants({ variant: "outline", size: "sm" })
              : "text-link inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline"
          }
          aria-label={`Join ${meeting.title} on Google Meet`}
        >
          <Video aria-hidden="true" className="size-4" />
          {card ? "Google Meet" : "Join on Google Meet"}
        </a>
      ) : null}
      {note ? (
        <span className="text-muted-foreground text-[13px]">{note}</span>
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

/** Which names of a meeting stand in its card. */
const NAMES = 4;

/** The people of a meeting, the organiser first: four names, then how many more there are. */
function peopleLine(m: MeetingRow): string {
  const names = m.organizer ? [`${m.organizer.name} (organiser)`] : [];
  for (const { person } of m.participants)
    if (person && person.id !== m.organizer?.id) names.push(person.name);
  const guests = m.participants.filter((p) => !p.person).length;
  const more = Math.max(names.length - NAMES, 0) + guests;
  return [
    ...names.slice(0, NAMES),
    ...(more > 0 ? [`+${more} more`] : []),
  ].join(", ");
}

/** One meeting in the card of a day (P:801): time and title, what it is and who comes, clashes, buttons. */
function Meeting({
  m,
  day,
  alert,
  status,
  busy,
}: {
  m: MeetingRow;
  day: string;
  alert: AlertBadgeCount | undefined;
  status: CalendarStatus | null;
  busy: readonly Conflict[];
}) {
  const starts = istDateKey(m.starts_at) === day;
  const ends = istDateKey(m.ends_at) === day;
  const clashes = clashesOf(m, busy);
  return (
    <li
      data-meeting-id={m.id}
      className="group flex flex-col gap-1.5 border-t py-3 first:border-t-0 first:pt-0 last:pb-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
        <p className="max-w-full min-w-0 text-[15px] wrap-anywhere">
          <span className="tabular-nums">
            {starts ? formatTime(m.starts_at) : "Goes on"}
          </span>{" "}
          ·{" "}
          <Link
            href={`/calendar/${m.id}`}
            className={cn(
              "font-medium underline-offset-4 hover:underline",
              m.status === "cancelled" && "line-through",
            )}
          >
            {m.title}
          </Link>
        </p>
        {clashes.length > 0 ? <Chip tone="critical">Clash</Chip> : null}
        <StatusWord status={m.status} />
      </div>
      <p className="text-muted-foreground text-[13px] wrap-anywhere">
        {[
          `Until ${ends ? formatTime(m.ends_at) : formatDateTime(m.ends_at)}`,
          KIND_LABEL[m.kind],
          m.brand?.name,
          peopleLine(m) || "Nobody on it yet",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {clashes.map((words) => (
        <p
          key={words}
          data-clash=""
          className="text-status-critical text-[13px] wrap-anywhere"
        >
          {words}
        </p>
      ))}
      <div className="mt-0.5 flex flex-wrap items-center gap-2">
        {starts ? <MeetLink meeting={m} status={status} card /> : null}
        <RemarkButton
          conversation={{
            recordType: "meeting",
            recordId: m.id,
            pageKey: null,
            anchor: null,
          }}
          label={m.title}
          startPageKey="calendar"
          goTo={`/calendar/${m.id}`}
          place="Meeting · Calendar"
        />
        <AlertBadge label={m.title} count={alert} />
      </div>
    </li>
  );
}

/**
 * A card for each day on which something happens (P:1485), the days without
 * anything in one line below. A meeting over midnight stands on each of its
 * days.
 */
export function WeekAgenda({
  week,
  today,
  rows,
  alerts,
  status,
  away = [],
  busy = [],
}: {
  week: string;
  today: string;
  rows: MeetingRow[];
  alerts: Map<string, AlertBadgeCount>;
  status: CalendarStatus | null;
  /** The team's approved leave: who, never why (P4-T06). */
  away?: Away[];
  /** From loadBusy. */
  busy?: readonly Conflict[];
}) {
  const days = dayRange(week, addDays(week, 6)).map((day) => {
    const from = Date.parse(`${day}T00:00:00+05:30`);
    return {
      day,
      meetings: rows.filter(
        (m) =>
          Date.parse(m.starts_at) < from + 86_400_000 &&
          Date.parse(m.ends_at) > from,
      ),
      gone: [
        ...new Set(
          away
            .filter((a) => a.from_date <= day && a.to_date >= day)
            .map((a) => a.person_name),
        ),
      ],
    };
  });
  const full = days.filter((d) => d.meetings.length + d.gone.length > 0);
  const empty = days.filter((d) => !full.includes(d));
  if (full.length === 0)
    return (
      <EmptyState title="No meetings this week" icon={CalendarDays}>
        Meetings you may see show here on their day.
      </EmptyState>
    );
  return (
    <div className="flex flex-col gap-4">
      <CardGrid
        label="Days of the week"
        className="grid-cols-[repeat(auto-fill,minmax(min(100%,340px),1fr))]"
      >
        {full.map(({ day, meetings, gone }) => (
          <section key={day} aria-labelledby={`day-${day}`} data-day={day}>
            <Card className="h-full">
              <h2 id={`day-${day}`} className="text-base font-semibold">
                {formatDate(`${day}T12:00:00+05:30`)}
                {day === today ? " · Today" : ""}
              </h2>
              {gone.length > 0 ? (
                <p data-away={day} className="text-sm wrap-anywhere">
                  <span className="font-medium">Away:</span> {gone.join(", ")}
                </p>
              ) : null}
              {meetings.length === 0 ? (
                <p className="text-muted-foreground text-sm">No meetings</p>
              ) : (
                <ul>
                  {meetings.map((m) => (
                    <Meeting
                      key={m.id}
                      m={m}
                      day={day}
                      alert={alerts.get(m.id)}
                      status={status}
                      busy={busy}
                    />
                  ))}
                </ul>
              )}
            </Card>
          </section>
        ))}
      </CardGrid>
      {empty.length > 0 ? (
        <p data-empty-days="" className="text-muted-foreground text-sm">
          Nothing on{" "}
          {empty
            .map(({ day }) => formatDate(day, { year: "never" }))
            .join(", ")}
          .
        </p>
      ) : null}
    </div>
  );
}
