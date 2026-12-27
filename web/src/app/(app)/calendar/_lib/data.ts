import {
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
} from "@/app/(app)/decisions/_lib/registers";
import { addDays } from "@/app/(app)/updates/_lib/dates";
import type { Me } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import type { AppRole, EnumValue } from "@/lib/enums";
import { readAll } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";

/**
 * Calendar reads (docs/02 F16), as the signed-in person: RLS
 * (meetings_select, can_see_meeting_row) decides every row. A view only
 * narrows what the person may already see; it never widens it.
 */

export interface Participant {
  id: string;
  person: PersonRef | null;
  response: EnumValue<"rsvp">;
  required: boolean;
}

export interface MeetingRow {
  id: string;
  kind: EnumValue<"meeting_kind">;
  title: string;
  starts_at: string;
  ends_at: string;
  status: "scheduled" | "done" | "cancelled";
  location: string | null;
  meet_url: string | null;
  gcal_synced_at: string | null;
  gcal_error: string | null;
  organizer: PersonRef | null;
  brand: { id: string; slug: string; name: string } | null;
  participants: Participant[];
}

export interface MeetingDetail extends MeetingRow {
  agenda: string | null;
  outcome: string | null;
  conflict_reason: string | null;
  /** Set while `brand` is null: a brand the reader cannot see. */
  brand_id: string | null;
  opportunity_id: string | null;
  project_id: string | null;
  opportunity: { id: string; code: string; company_name: string } | null;
  /** The planned call this meeting belongs to, for those who may read it (docs/02 F16). */
  calls?: { id: string }[];
  /** Guests outside the company, for those who may read their email. */
  guests: { email: string; response: EnumValue<"rsvp"> }[];
}

export type CalendarView =
  "mine" | "team" | "clients" | "shoots" | "interviews";

export const VIEW_LABEL: Record<CalendarView, string> = {
  mine: "My meetings",
  team: "My team's",
  clients: "Client calls",
  shoots: "Shoots",
  interviews: "Interviews",
};
const VIEW_KIND: Partial<Record<CalendarView, EnumValue<"meeting_kind">>> = {
  clients: "client_call",
  shoots: "shoot",
  interviews: "interview",
};

const TOP: readonly AppRole[] = ["founder", "business_head"];
const VIEW_ROLES: Record<
  Exclude<CalendarView, "mine" | "shoots">,
  readonly AppRole[]
> = {
  team: [
    ...TOP,
    "digital_marketing_head",
    "operations_head",
    "sales_head",
    "team_lead",
    "hr",
  ],
  clients: [...TOP, "sales_head", "sales_exec", "sales_ops", "account_manager"],
  interviews: [...TOP, "hr", "talent"],
};

/** The views offered to a person (docs/02 F16). UI only: RLS decides the rows. */
export function viewsFor(me: Pick<Me, "role" | "unit">): CalendarView[] {
  const views: CalendarView[] = ["mine"];
  if (VIEW_ROLES.team.includes(me.role)) views.push("team");
  if (VIEW_ROLES.clients.includes(me.role)) views.push("clients");
  if (
    TOP.includes(me.role) ||
    me.role === "operations_head" ||
    me.unit.code === "studio"
  )
    views.push("shoots");
  if (VIEW_ROLES.interviews.includes(me.role)) views.push("interviews");
  return views;
}

const PARTICIPANTS = `participants:meeting_participants(id, response, required, removed_at, person:people!meeting_participants_person_id_fkey(${PERSON_EMBED}))`;
const COLUMNS =
  "id, kind, title, starts_at, ends_at, status, location, meet_url, gcal_synced_at, gcal_error, " +
  `organizer:people!meetings_organizer_id_fkey(${PERSON_EMBED}), brand:brands(id, slug, name), ${PARTICIPANTS}`;

interface Raw extends Omit<MeetingRow, "organizer" | "participants"> {
  organizer: PersonEmbed | null;
  participants: {
    id: string;
    response: EnumValue<"rsvp"> | null;
    required: boolean | null;
    removed_at: string | null;
    person: PersonEmbed | null;
  }[];
}

export function toRow<T extends Raw>(raw: T) {
  return {
    ...raw,
    organizer: person(raw.organizer),
    participants: raw.participants
      .filter((p) => p.removed_at === null)
      .map((p) => ({
        id: p.id,
        person: person(p.person),
        response: p.response ?? "needs_action",
        required: p.required ?? true,
      })),
  };
}

export const MEETING_LIMIT = 300;

/** Meetings that touch the 7 days from `week` (a Monday, IST), earliest first. */
export async function loadWeek(
  view: CalendarView,
  week: string,
): Promise<MeetingRow[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const from = `${week}T00:00:00+05:30`;
  const to = `${addDays(week, 7)}T00:00:00+05:30`;
  const base = (columns: string) =>
    supabase
      .from("meetings")
      .select(columns)
      .lt("starts_at", to)
      .gt("ends_at", from)
      .order("starts_at", { ascending: true })
      .limit(MEETING_LIMIT);
  const kind = VIEW_KIND[view];
  const answers =
    view === "mine"
      ? await Promise.all([
          base(COLUMNS).eq("organizer_id", me.person.id),
          base(`${COLUMNS}, mine:meeting_participants!inner(id)`)
            .eq("mine.person_id", me.person.id)
            .is("mine.removed_at", null),
        ])
      : [await (kind ? base(COLUMNS).eq("kind", kind) : base(COLUMNS))];
  const rows = new Map<string, MeetingRow>();
  for (const { data, error } of answers) {
    if (error || !data) return null;
    for (const raw of data as unknown as Raw[]) rows.set(raw.id, toRow(raw));
  }
  return [...rows.values()].sort(
    (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at),
  );
}

export interface Away {
  person_id: string;
  person_name: string;
  from_date: string;
  to_date: string;
}

/**
 * Who in the person's team is on approved leave this week (P4-T06, docs/02
 * F21): names and days only, never the kind or the reason. Null when it could
 * not be read.
 */
export async function loadTeamAway(week: string): Promise<Away[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("team_away", {
    p_from: week,
    p_to: addDays(week, 6),
  });
  return error || !Array.isArray(data) ? null : (data as Away[]);
}

export async function loadMeeting(
  id: string,
): Promise<MeetingDetail | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const [meeting, guests] = await Promise.all([
    supabase
      .from("meetings")
      .select(
        `${COLUMNS}, agenda, outcome, conflict_reason, brand_id, opportunity_id, project_id, opportunity:opportunities(id, code, company_name), calls!calls_meeting_id_fkey(id)`,
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("meeting_participants_public")
      .select("external_email, response")
      .eq("meeting_id", id)
      .is("removed_at", null)
      .not("external_email", "is", null),
  ]);
  if (meeting.error || guests.error) return "error";
  if (!meeting.data) return null;
  const raw = meeting.data as unknown as Raw &
    Omit<MeetingDetail, keyof MeetingRow | "guests">;
  return {
    ...toRow(raw),
    guests: (guests.data ?? []).map((g) => ({
      email: String(g.external_email),
      response: g.response ?? "needs_action",
    })),
  };
}

export interface CalendarStatus {
  connected: boolean;
  lastOkAt: string | null;
}

/** Is Google Calendar connected? Null when it could not be asked (never guessed). */
export async function loadCalendarStatus(): Promise<CalendarStatus | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("calendar_status");
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row) return null;
  return { connected: row.connected === true, lastOkAt: row.last_ok_at };
}

/** Open opportunities the person can read, to link a client call. */
export async function loadOpportunityOptions(): Promise<
  { id: string; label: string }[]
> {
  await requireMe();
  const supabase = await createClient();
  const found = await readAll((from, to) =>
    supabase
      .from("opportunities")
      .select("id, code, company_name")
      .order("company_name")
      .order("id")
      .range(from, to),
  );
  return (found?.rows ?? []).map((o) => ({
    id: o.id,
    label: `${o.company_name} (${o.code})`,
  }));
}

/** meetings.gcal_error when the organiser can no longer sign in (public.calendar_work). */
export const ORGANISER_LEFT = "organiser_left";

/** What to say about a meeting's Meet link. Never suggests a link that Google has not given. */
export function meetNote(
  m: Pick<MeetingRow, "status" | "meet_url" | "gcal_synced_at" | "gcal_error">,
  status: CalendarStatus | null,
): string | null {
  // The event stands in the calendar of somebody who left: nobody can change it from here.
  if (m.gcal_error === ORGANISER_LEFT)
    return m.status === "cancelled"
      ? "Still in Google Calendar: the organiser has left, so everyone on it deletes it there"
      : "Google Calendar was not changed: the organiser has left. Book a new meeting and delete the old one there";
  if (m.status !== "scheduled" || m.meet_url) return null;
  if (m.gcal_error === "http_404" || m.gcal_error === "http_410")
    return "No Meet link: the event is no longer in Google Calendar";
  if (m.gcal_error)
    return "No Meet link: Google Calendar did not accept this meeting";
  if (status === null) return "No Meet link";
  if (!status.connected)
    return "No Meet link: Google Calendar is not connected";
  return m.gcal_synced_at
    ? "Google Calendar has not made a Meet link yet"
    : "Waiting for Google Calendar to make the Meet link";
}
