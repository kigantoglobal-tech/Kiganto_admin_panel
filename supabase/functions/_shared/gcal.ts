// Google Calendar client for sync-calendar (P2-T08, docs/08 "Google Calendar and Meet").
//
// TODO(Q-20): default A, domain-wide delegation. One service account signs a short JWT "as" a person
// (sub = their Workspace address) and Google answers with an access token for that person's calendar.
// Under option B (each person connects their own calendar) only accessToken() below changes.
//
//   token   POST https://oauth2.googleapis.com/token (jwt-bearer grant), kept in memory per person.
//   scope   https://www.googleapis.com/auth/calendar.events only.
//   events  on the person's primary calendar. An event's id is the meeting's id without hyphens, so
//           sending a meeting twice can never make two events: the second insert answers 409 and becomes
//           a patch. Cancel is a patch to status "cancelled", never a delete (G-02).
//   patch   the event is read first. Answers given in Google since the last sync are kept, and an event
//           that already matches is left alone, so a repeated run emails nobody. The patch carries the
//           event's etag: if somebody changed it in between, Google refuses (412) and it is read again.
//   private every event is sent as private: a meeting in the panel is never open to the whole company, and
//           a calendar shared inside the company would otherwise show its title (security L-3).
//   busy    events.list with a `fields` mask: ids, times, free/busy and the person's own answer. Titles,
//           descriptions and guests are never asked for, so they never reach the panel.
//
// Tokens, keys, titles, addresses and response bodies are never logged or returned: failures are short
// codes only. Pure module: no Deno globals, the fetch is passed in.

import { decode, encode } from "./base64url.ts";
import { GOOGLE_TOKEN_URL, TOKEN_EXPIRY_MARGIN_S } from "./gmail.ts";
import { type FetchLike, fromStatus, SEND_TIMEOUT_MS } from "./http.ts";

export const GCAL_EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
export const GCAL_SCOPE = "https://www.googleapis.com/auth/calendar.events";
/** What a busy read asks for. No summary, description, location or guest address. */
export const BUSY_FIELDS = "nextPageToken,items(id,status,transparency,eventType,start,end,attendees(self,responseStatus))";
export const EVENT_FIELDS = "id,etag,status,updated,hangoutLink,start,end,summary,location,description,visibility," +
  "guestsCanInviteOthers,guestsCanSeeOtherGuests,attendees(email,optional,responseStatus)";
const MAX_PAGES = 8;

export type Rsvp = "needs_action" | "accepted" | "declined" | "tentative";

export interface Failure {
  ok: false;
  /** Worth another try on the next run. Sign-in and permission failures are: they are the connection's
   * fault, not the meeting's. */
  retry: boolean;
  detail: string;
}

export interface Attendee {
  email: string;
  required: boolean;
  /** A colleague or an outside guest. */
  guest: boolean;
  response: Rsvp | null;
  /** The answer last seen in Google, and when the panel's row last changed. */
  known: Rsvp | null;
  answered_at: string | null;
}

export interface EventInput {
  meeting_id: string;
  event_id: string | null;
  title: string;
  location: string | null;
  agenda: string | null;
  starts_at: string;
  ends_at: string;
  has_link: boolean;
  attendees: Attendee[];
}

export interface EventState {
  ok: true;
  event_id: string;
  cancelled: boolean;
  updated: string | null;
  starts_at: string | null;
  ends_at: string | null;
  /** Google's own link, or null while it has not made one. Never built here. */
  meet_url: string | null;
  responses: { email: string; response: Rsvp }[];
}

export interface BusyRead {
  ok: true;
  /** False when there were more pages than we read: then nothing may be cleared. */
  complete: boolean;
  blocks: { event_id: string; starts_at: string; ends_at: string }[];
}

export interface CalendarClient {
  save(as: string, event: EventInput): Promise<EventState | Failure>;
  cancel(as: string, eventId: string): Promise<{ ok: true } | Failure>;
  read(as: string, eventId: string): Promise<EventState | Failure>;
  /** Asks again for a Meet link on an event that has none. Nobody is emailed. */
  askLink(as: string, eventId: string): Promise<EventState | Failure>;
  busy(as: string, from: string, to: string): Promise<BusyRead | Failure>;
}

export interface CalendarConfig {
  serviceAccountEmail: string;
  /** PKCS #8 PEM, the "private_key" of the service account's key file. */
  privateKeyPem: string;
  fetch: FetchLike;
  nowMs?: () => number;
}

/**
 * The client when this run may really call Google, else null (Google Calendar is not connected):
 * LIVE_CALLS=1 (never in tests or CI) and both secrets, by name (G-06):
 *   GOOGLE_CALENDAR_SA_EMAIL  the service account's address
 *   GOOGLE_CALENDAR_SA_KEY    its private key, PEM ("\n" escapes accepted)
 */
export function calendarFromEnv(env: (name: string) => string | undefined, fetchFn: FetchLike): CalendarClient | null {
  const serviceAccountEmail = env("GOOGLE_CALENDAR_SA_EMAIL");
  const privateKeyPem = env("GOOGLE_CALENDAR_SA_KEY");
  if (env("LIVE_CALLS") !== "1" || !serviceAccountEmail || !privateKeyPem) return null;
  return createCalendarClient({ serviceAccountEmail, privateKeyPem, fetch: fetchFn });
}

const RESPONSES: Record<string, Rsvp> = {
  needsAction: "needs_action",
  accepted: "accepted",
  declined: "declined",
  tentative: "tentative",
};
const RESPONSE_TO_GOOGLE: Record<Rsvp, string> = {
  needs_action: "needsAction",
  accepted: "accepted",
  declined: "declined",
  tentative: "tentative",
};

/** The event id for a meeting: 32 characters of Google's allowed set (0-9, a-v). */
export function eventIdFor(meetingId: string): string {
  return meetingId.replace(/-/g, "").toLowerCase();
}

type GTime = { dateTime?: unknown; date?: unknown } | undefined;

/** An instant as ISO UTC. An all-day date runs from midnight to midnight in Asia/Kolkata (G-09). */
export function instant(time: GTime): string | null {
  const text = typeof time?.dateTime === "string"
    ? time.dateTime
    : typeof time?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(time.date)
    ? `${time.date}T00:00:00+05:30`
    : null;
  if (text === null) return null;
  const ms = Date.parse(text);
  const iso = Number.isNaN(ms) ? null : new Date(ms).toISOString();
  // A year above 9999 is written "+010000-...", which Postgres cannot read.
  return iso !== null && /^\d{4}-/.test(iso) ? iso : null;
}

// deno-lint-ignore no-explicit-any
type Json = any;

/**
 * Whose answer counts, the same rule as private.calendar_answers in the database: the side that changed
 * since the last sync; if both did, the later one. "Needs action" in Google never takes an answer away.
 */
export function mergeAnswer(a: Attendee, inGoogle: Rsvp | undefined, updated: string | null): Rsvp {
  const here = a.response ?? "needs_action";
  if (inGoogle === undefined || inGoogle === "needs_action" || inGoogle === a.known) return here;
  if (here === (a.known ?? "needs_action")) return inGoogle;
  return Date.parse(updated ?? "") > Date.parse(a.answered_at ?? "") ? inGoogle : here;
}

function attendeesOf(body: Json): Json[] {
  return (Array.isArray(body?.attendees) ? body.attendees : []).filter((a: Json) => typeof a?.email === "string");
}

/** The event as the panel wants it. `current`: the event in Google now, whose newer answers are kept. */
export function eventBody(event: EventInput, current: Json = null): Record<string, unknown> {
  const inGoogle = new Map(attendeesOf(current).map((a) => [a.email.toLowerCase(), RESPONSES[a.responseStatus]]));
  const updated = typeof current?.updated === "string" ? current.updated : null;
  return {
    status: "confirmed",
    summary: event.title,
    location: event.location ?? "",
    description: event.agenda ?? "",
    start: { dateTime: event.starts_at, timeZone: "Asia/Kolkata" },
    end: { dateTime: event.ends_at, timeZone: "Asia/Kolkata" },
    visibility: "private",
    guestsCanInviteOthers: false,
    // An outside guest is not shown who else is invited.
    guestsCanSeeOtherGuests: !event.attendees.some((a) => a.guest),
    attendees: event.attendees.map((a) => ({
      email: a.email,
      optional: !a.required,
      responseStatus: RESPONSE_TO_GOOGLE[mergeAnswer(a, inGoogle.get(a.email.toLowerCase()), updated)],
    })),
  };
}

/** What a guest would notice, in a form that can be compared. */
function details(body: Json): string {
  return JSON.stringify([
    body?.status,
    body?.summary ?? "",
    body?.location ?? "",
    (body?.description ?? "").trim(),
    instant(body?.start),
    instant(body?.end),
    body?.visibility,
    body?.guestsCanInviteOthers ?? true,
    body?.guestsCanSeeOtherGuests ?? true,
    attendeesOf(body).map((a) => `${a.email.toLowerCase()} ${a.optional === true}`).sort(),
  ]);
}
const answers = (body: Json): string =>
  JSON.stringify(attendeesOf(body).map((a) => `${a.email.toLowerCase()} ${a.responseStatus}`).sort());

function stateOf(body: Json, fallbackId: string): EventState {
  return {
    ok: true,
    event_id: typeof body?.id === "string" ? body.id : fallbackId,
    cancelled: body?.status === "cancelled",
    updated: typeof body?.updated === "string" ? body.updated : null,
    starts_at: instant(body?.start),
    ends_at: instant(body?.end),
    meet_url: typeof body?.hangoutLink === "string" ? body.hangoutLink : null,
    responses: attendeesOf(body).flatMap((a) =>
      RESPONSES[a.responseStatus]
        ? [{ email: a.email, response: RESPONSES[a.responseStatus] }]
        : []
    ),
  };
}

export function createCalendarClient(config: CalendarConfig): CalendarClient {
  const now = config.nowMs ?? (() => Date.now());
  const tokens = new Map<string, { token: string; expiresAtMs: number }>();
  let key: Promise<CryptoKey> | null = null;

  function signingKey(): Promise<CryptoKey> {
    const base64 = config.privateKeyPem.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    key ??= (async () =>
      await crypto.subtle.importKey(
        "pkcs8",
        decode(base64) as Uint8Array<ArrayBuffer>,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["sign"],
      ))();
    return key;
  }

  async function assertion(as: string): Promise<string> {
    const text = new TextEncoder();
    const iat = Math.floor(now() / 1000);
    const part = (value: unknown) => encode(text.encode(JSON.stringify(value)));
    const unsigned = `${part({ alg: "RS256", typ: "JWT" })}.${
      part({ iss: config.serviceAccountEmail, sub: as, scope: GCAL_SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 })
    }`;
    const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", await signingKey(), text.encode(unsigned));
    return `${unsigned}.${encode(new Uint8Array(signature))}`;
  }

  async function http(url: string, init: RequestInit): Promise<{ status: number; body: Json } | Failure> {
    try {
      const res = await config.fetch(url, { ...init, signal: AbortSignal.timeout(SEND_TIMEOUT_MS) });
      let body: Json = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      return { status: res.status, body };
    } catch (error) {
      const name = error instanceof Error ? error.name : "";
      return { ok: false, retry: true, detail: name === "TimeoutError" || name === "AbortError" ? "timeout" : "network" };
    }
  }

  async function accessToken(as: string): Promise<{ token: string } | Failure> {
    const cached = tokens.get(as);
    if (cached && now() < cached.expiresAtMs) return { token: cached.token };
    let jwt: string;
    try {
      jwt = await assertion(as);
    } catch {
      return { ok: false, retry: true, detail: "token_bad_key" };
    }
    const res = await http(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }).toString(),
    });
    if (!("status" in res)) return res;
    if (res.status === 200 && typeof res.body?.access_token === "string" && res.body.access_token) {
      const lifetime = typeof res.body.expires_in === "number" && res.body.expires_in > 0 ? res.body.expires_in : 3600;
      tokens.set(as, {
        token: res.body.access_token,
        expiresAtMs: now() + Math.max(0, lifetime - TOKEN_EXPIRY_MARGIN_S) * 1000,
      });
      return { token: res.body.access_token };
    }
    // unauthorized_client: the Workspace admin has not approved the scope; invalid_grant: no such person.
    const code = res.body?.error;
    return {
      ok: false,
      retry: true,
      detail: `token_${typeof code === "string" && /^[a-z_]{1,40}$/.test(code) ? code : `http_${res.status}`}`,
    };
  }

  /** One signed call. A 401 drops the token and tries once more with a new one. */
  async function call(as: string, method: string, url: string, body?: unknown, etag?: string): Promise<{ status: number; body: Json } | Failure> {
    for (let round = 0;; round += 1) {
      const t = await accessToken(as);
      if (!("token" in t)) return t;
      const res = await http(url, {
        method,
        headers: {
          Authorization: `Bearer ${t.token}`,
          "Content-Type": "application/json",
          ...(etag ? { "If-Match": etag } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if ("status" in res && res.status === 401 && round === 0) {
        tokens.delete(as);
        continue;
      }
      return res;
    }
  }

  function failure(status: number): Failure {
    const outcome = fromStatus(status);
    return { ok: false, retry: outcome.retry || status === 401 || status === 403, detail: `http_${status}` };
  }

  const eventUrl = (id: string, query: string) => `${GCAL_EVENTS_URL}/${encodeURIComponent(id)}?${query}`;
  const get = (as: string, id: string) => call(as, "GET", eventUrl(id, `fields=${encodeURIComponent(EVENT_FIELDS)}`));
  // Google ignores a request id it has seen, also one whose link was never made: a new one each time.
  const conference = (id: string) => ({
    createRequest: { requestId: `${id}-${now()}`, conferenceSolutionKey: { type: "hangoutsMeet" } },
  });

  /** Brings an event up to date. Guests are emailed only when something they would notice changes. */
  async function update(as: string, id: string, event: EventInput): Promise<EventState | Failure> {
    for (let round = 0; round < 2; round += 1) {
      const current = await get(as, id);
      if (!("status" in current)) return current;
      if (current.status !== 200) return failure(current.status);
      const wanted = eventBody(event, current.body);
      const askLink = !event.has_link && typeof current.body?.hangoutLink !== "string";
      const notice = details(current.body) !== details(wanted);
      if (!notice && !askLink && answers(current.body) === answers(wanted)) return stateOf(current.body, id);
      const res = await call(
        as,
        "PATCH",
        eventUrl(id, `conferenceDataVersion=1&sendUpdates=${notice ? "all" : "none"}`),
        askLink ? { ...wanted, conferenceData: conference(id) } : wanted,
        typeof current.body?.etag === "string" ? current.body.etag : undefined,
      );
      if (!("status" in res)) return res;
      if (res.status === 200) return stateOf(res.body, id);
      if (res.status !== 412) return failure(res.status);
    }
    return { ok: false, retry: true, detail: "http_412" };
  }

  return {
    async save(as, event) {
      if (event.event_id !== null) return await update(as, event.event_id, event);
      const id = eventIdFor(event.meeting_id);
      const body = { ...eventBody(event), id, conferenceData: conference(id) };
      const res = await call(as, "POST", `${GCAL_EVENTS_URL}?conferenceDataVersion=1&sendUpdates=all`, body);
      if (!("status" in res)) return res;
      // Already made by a run whose report was lost: bring it up to date instead of making another.
      if (res.status === 409) return await update(as, id, event);
      return res.status === 200 ? stateOf(res.body, id) : failure(res.status);
    },

    async cancel(as, eventId) {
      const gone = (status: number) => status === 404 || status === 410;
      const current = await get(as, eventId);
      if (!("status" in current)) return current;
      // Gone, or cancelled by an earlier run: nobody is emailed a second time.
      if (gone(current.status) || current.body?.status === "cancelled") return { ok: true };
      if (current.status !== 200) return failure(current.status);
      const res = await call(as, "PATCH", eventUrl(eventId, "sendUpdates=all"), { status: "cancelled" });
      if (!("status" in res)) return res;
      return res.status === 200 || gone(res.status) ? { ok: true } : failure(res.status);
    },

    async askLink(as, eventId) {
      const res = await call(as, "PATCH", eventUrl(eventId, "conferenceDataVersion=1&sendUpdates=none"), {
        conferenceData: conference(eventId),
      });
      if (!("status" in res)) return res;
      return res.status === 200 ? stateOf(res.body, eventId) : failure(res.status);
    },

    async read(as, eventId) {
      const res = await get(as, eventId);
      if (!("status" in res)) return res;
      if (res.status === 410) return { ...stateOf(null, eventId), cancelled: true };
      return res.status === 200 ? stateOf(res.body, eventId) : failure(res.status);
    },

    async busy(as, from, to) {
      const blocks: BusyRead["blocks"] = [];
      let pageToken: string | null = null;
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const query: URLSearchParams = new URLSearchParams({
          timeMin: from,
          timeMax: to,
          singleEvents: "true",
          maxResults: "250",
          fields: BUSY_FIELDS,
        });
        if (pageToken) query.set("pageToken", pageToken);
        const res: { status: number; body: Json } | Failure = await call(as, "GET", `${GCAL_EVENTS_URL}?${query}`);
        if (!("status" in res)) return res;
        if (res.status !== 200) return failure(res.status);
        for (const e of Array.isArray(res.body?.items) ? res.body.items : []) {
          if (e?.status === "cancelled" || e?.transparency === "transparent") continue;
          if (e?.eventType === "workingLocation" || e?.eventType === "birthday") continue;
          if (Array.isArray(e?.attendees) && e.attendees.some((a: Json) => a?.self && a.responseStatus === "declined")) continue;
          const starts_at = instant(e?.start);
          const ends_at = instant(e?.end);
          if (typeof e?.id === "string" && starts_at && ends_at && ends_at > starts_at) {
            blocks.push({ event_id: e.id, starts_at, ends_at });
          }
        }
        pageToken = typeof res.body?.nextPageToken === "string" ? res.body.nextPageToken : null;
        if (pageToken === null) return { ok: true, complete: true, blocks };
      }
      return { ok: true, complete: false, blocks };
    },
  };
}
