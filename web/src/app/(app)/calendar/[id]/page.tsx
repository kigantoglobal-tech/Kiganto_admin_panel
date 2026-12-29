import { BackLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import Link from "next/link";
import { loadInterviewCandidate } from "@/app/(app)/hiring/_lib/data";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate } from "@/lib/format";
import { CloseForms, RespondForm } from "../_components/MeetingActions";
import { MeetingForm } from "../_components/MeetingForm";
import { GoogleNotice, MeetLink, StatusWord } from "../_components/WeekAgenda";
import {
  loadCalendarStatus,
  loadMeeting,
  loadOpportunityOptions,
  type MeetingDetail,
} from "../_lib/data";
import {
  hasStarted,
  isoToIstLocal,
  KIND_LABEL,
  timeRange,
  UUID,
} from "../_lib/schema";

export const metadata: Metadata = { title: "Meeting · Kiganto OS" };

const LEDE =
  "When it is, who comes and what it is about. Its organiser changes it here.";

function NotFound() {
  return (
    <Page>
      <PageHead title="Meeting" lede={LEDE} />
      <NoAccess
        title="This meeting is not available"
        actions={
          <BackLink
            href="/calendar"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to calendar
          </BackLink>
        }
      >
        It does not exist, or you are not on it. A meeting is seen by its
        organiser, the people on it and their managers.
      </NoAccess>
    </Page>
  );
}

function initialValues(m: MeetingDetail): Record<string, string> {
  return {
    id: m.id,
    kind: m.kind,
    title: m.title,
    starts: isoToIstLocal(m.starts_at),
    ends: isoToIstLocal(m.ends_at),
    brand_id: m.brand?.id ?? "",
    opportunity_id: m.opportunity_id ?? "",
    project_id: m.project_id ?? "",
    location: m.location ?? "",
    agenda: m.agenda ?? "",
    guests: m.guests.map((g) => g.email).join("\n"),
    people: JSON.stringify(
      m.participants.flatMap((p) =>
        p.person ? [{ id: p.person.id, required: p.required }] : [],
      ),
    ),
  };
}

/** One meeting: when, who, the Meet link or why there is none; the organiser changes it here. */
export default async function MeetingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!UUID.test(id)) return <NotFound />;
  const [meeting, status] = await Promise.all([
    loadMeeting(id),
    loadCalendarStatus(),
  ]);
  if (meeting === "error")
    return (
      <Page>
        <PageHead title="Meeting" lede={LEDE} />
        <ErrorState description="The meeting could not be loaded. Try again in a moment." />
      </Page>
    );
  if (!meeting) return <NotFound />;
  const open = meeting.status === "scheduled";
  const mine = open && meeting.organizer?.id === me.person.id;
  const [alerts, options, opportunities, candidate] = await Promise.all([
    loadAlertBadges("meeting", [meeting.id]),
    mine ? loadFormOptions() : null,
    mine ? loadOpportunityOptions() : [],
    meeting.kind === "interview" ? loadInterviewCandidate(meeting.id) : null,
  ]);
  const own = meeting.participants.find((p) => p.person?.id === me.person.id);
  const hiddenGuests =
    meeting.participants.filter((p) => !p.person).length -
    meeting.guests.length;

  return (
    <Page data-meeting-id={meeting.id}>
      <PageHead
        above={
          <BackLink
            href="/calendar"
            className="text-link self-start text-sm underline-offset-4 hover:underline"
          >
            Back to calendar
          </BackLink>
        }
        title={meeting.title}
        lede={
          <>
            {KIND_LABEL[meeting.kind]}, {formatDate(meeting.starts_at)}
          </>
        }
      >
        <div className="group/badge flex flex-wrap items-center gap-2">
          <StatusWord status={meeting.status} />
          <AlertBadge label={meeting.title} count={alerts.get(meeting.id)} />
          <ThreadBadge
            recordType="meeting"
            recordId={meeting.id}
            label={meeting.title}
            startPageKey="calendar"
            goTo={`/calendar/${meeting.id}`}
            className="opacity-100"
          />
        </div>
        <GoogleNotice status={status} />
      </PageHead>
      {alerts.has(meeting.id) ? (
        <RecordAlerts
          recordType="meeting"
          recordId={meeting.id}
          what="meeting"
          path={`/calendar/${meeting.id}`}
          pageKey="calendar"
        />
      ) : null}
      <Cols
        className="gap-9 lg:gap-x-5"
        main={
          <>
            <Section id="meeting-facts" title="Details">
              <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_1fr] sm:gap-y-2">
                <dt className="text-muted-foreground">When</dt>
                <dd>
                  {formatDate(meeting.starts_at)},{" "}
                  {timeRange(meeting.starts_at, meeting.ends_at)} (India time)
                </dd>
                <dt className="text-muted-foreground">Kind</dt>
                <dd>
                  {KIND_LABEL[meeting.kind]}
                  {candidate ? (
                    <>
                      {" · "}
                      <Link
                        href={`/hiring/candidates/${candidate}`}
                        className="text-link underline underline-offset-4"
                      >
                        Open the candidate and feedback
                      </Link>
                    </>
                  ) : null}
                </dd>
                <dt className="text-muted-foreground">Organiser</dt>
                <dd>{meeting.organizer?.name ?? "Not set"}</dd>
                <dt className="text-muted-foreground">Google Meet</dt>
                <dd>
                  <MeetLink meeting={meeting} status={status} />
                  {!open && !meeting.meet_url ? "No link" : null}
                </dd>
                <dt className="text-muted-foreground">Brand</dt>
                <dd>
                  {meeting.brand ? (
                    <Link
                      href={`/brands/${meeting.brand.slug}`}
                      className="text-link underline-offset-4 hover:underline"
                    >
                      {meeting.brand.name}
                    </Link>
                  ) : meeting.brand_id ? (
                    "A brand you cannot see"
                  ) : (
                    "No brand"
                  )}
                </dd>
                {meeting.opportunity ? (
                  <>
                    <dt className="text-muted-foreground">Opportunity</dt>
                    <dd>
                      {meeting.opportunity.company_name} (
                      {meeting.opportunity.code})
                    </dd>
                  </>
                ) : null}
                <dt className="text-muted-foreground">Location</dt>
                <dd>{meeting.location ?? "Not set"}</dd>
                {meeting.conflict_reason ? (
                  <>
                    <dt className="text-muted-foreground">
                      Booked over a conflict
                    </dt>
                    <dd>{meeting.conflict_reason}</dd>
                  </>
                ) : null}
              </dl>
            </Section>
            <Section id="agenda" title="Agenda">
              <p className="text-sm whitespace-pre-wrap">
                {meeting.agenda ?? "Not written"}
              </p>
            </Section>
            {meeting.status === "done" ? (
              <Section id="outcome" title="Outcome">
                <p className="text-sm whitespace-pre-wrap">
                  {meeting.outcome ?? "Not written"}
                </p>
              </Section>
            ) : null}
            {mine ? (
              <Section id="change" title="Change this meeting">
                {candidate ? (
                  <p className="max-w-2xl text-sm">
                    This is an interview. The managers of everyone on it read
                    the place: do not name the candidate there. The title,
                    agenda and guests stay as they are.
                  </p>
                ) : null}
                {meeting.calls?.length ? (
                  <p className="max-w-2xl text-sm">
                    This is the meeting of a planned call. If you move or cancel
                    it, the call moves or is cancelled too. If you may not
                    change the call any more, it stays planned and whoever has
                    it is told.
                  </p>
                ) : null}
                {options ? (
                  <MeetingForm
                    // Made anew once something is saved, so an old clash does not stay on the page.
                    key={JSON.stringify([
                      initialValues(meeting),
                      meeting.conflict_reason,
                    ])}
                    me={{
                      id: me.person.id,
                      label: me.person.display_name || me.person.full_name,
                    }}
                    people={options.people}
                    brands={options.brands}
                    opportunities={opportunities}
                    initial={initialValues(meeting)}
                    googleConnected={status?.connected === true}
                  />
                ) : (
                  <ErrorState description="The form could not be loaded. Try again in a moment." />
                )}
                {meeting.brand_id && !meeting.brand ? (
                  <p className="text-muted-foreground max-w-2xl text-sm">
                    You can no longer see this meeting&apos;s brand. You can
                    still cancel the meeting; saving changes takes the brand off
                    it.
                  </p>
                ) : null}
                <CloseForms
                  id={meeting.id}
                  started={hasStarted(meeting.starts_at)}
                />
              </Section>
            ) : null}
          </>
        }
        side={
          <Section id="people" title="People">
            <ul className="divide-y text-sm">
              {meeting.participants
                .filter((p) => p.person)
                .map((p) => (
                  <li key={p.id} className="flex items-center gap-3 py-2">
                    <span className="flex-1">
                      {p.person?.name}
                      {p.required ? "" : " (optional)"}
                    </span>
                    <StatusChip enumName="rsvp" value={p.response} />
                  </li>
                ))}
              {meeting.guests.map((g) => (
                <li key={g.email} className="flex items-center gap-3 py-2">
                  <span className="flex-1">{g.email} (guest)</span>
                  <StatusChip enumName="rsvp" value={g.response} />
                </li>
              ))}
            </ul>
            {hiddenGuests > 0 ? (
              <p className="text-muted-foreground py-2 text-sm">
                And {hiddenGuests} outside{" "}
                {hiddenGuests === 1 ? "person" : "people"}: names are shown to
                the people on the meeting.
              </p>
            ) : null}
            {open && own ? (
              <div className="mt-2">
                <RespondForm id={meeting.id} response={own.response} />
              </div>
            ) : null}
          </Section>
        }
      />
    </Page>
  );
}
