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
export const EVENT_FIELDS = "id,status,updated,hangoutLink,start,end,attendees(email,responseStatus)";
const MAX_PAGES = 8;

export type Rsvp = "needs_action" | "accepted" | "declined" | "tentative";

export interface Failure {
  ok: false;
  /** Worth another try on the next run. Sign-in and permission failures are: they are the connection's
   * fault, not the meeting's. */
  retry: boolean;
  detail: string;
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
  attendees: { email: string; required: boolean; response: Rsvp | null }[];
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
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function eventBody(event: EventInput, withId: boolean): Record<string, unknown> {
  const body: Record<string, unknown> = {
    status: "confirmed",
    summary: event.title,
    location: event.location ?? "",
    description: event.agenda ?? "",
    start: { dateTime: event.starts_at, timeZone: "Asia/Kolkata" },
    end: { dateTime: event.ends_at, timeZone: "Asia/Kolkata" },
    attendees: event.attendees.map((a) => ({
      email: a.email,
      optional: !a.required,
      responseStatus: RESPONSE_TO_GOOGLE[a.response ?? "needs_action"],
    })),
  };
  if (withId) body.id = eventIdFor(event.meeting_id);
  if (!event.has_link) {
    body.conferenceData = {
      createRequest: { requestId: eventIdFor(event.meeting_id), conferenceSolutionKey: { type: "hangoutsMeet" } },
    };
  }
  return body;
}

// deno-lint-ignore no-explicit-any
type Json = any;

function stateOf(body: Json, fallbackId: string): EventState {
  const attendees: Json[] = Array.isArray(body?.attendees) ? body.attendees : [];
  return {
    ok: true,
    event_id: typeof body?.id === "string" ? body.id : fallbackId,
    cancelled: body?.status === "cancelled",
    updated: typeof body?.updated === "string" ? body.updated : null,
    starts_at: instant(body?.start),
    ends_at: instant(body?.end),
    meet_url: typeof body?.hangoutLink === "string" ? body.hangoutLink : null,
    responses: attendees.flatMap((a) =>
      typeof a?.email === "string" && RESPONSES[a.responseStatus]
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
  async function call(as: string, method: string, url: string, body?: unknown): Promise<{ status: number; body: Json } | Failure> {
    for (let round = 0;; round += 1) {
      const t = await accessToken(as);
      if (!("token" in t)) return t;
      const res = await http(url, {
        method,
        headers: { Authorization: `Bearer ${t.token}`, "Content-Type": "application/json" },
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

  const writeQuery = "conferenceDataVersion=1&sendUpdates=all";
  const eventUrl = (id: string, query: string) => `${GCAL_EVENTS_URL}/${encodeURIComponent(id)}?${query}`;

  async function patch(as: string, id: string, event: EventInput): Promise<EventState | Failure> {
    const res = await call(as, "PATCH", eventUrl(id, writeQuery), eventBody(event, false));
    if (!("status" in res)) return res;
    return res.status === 200 ? stateOf(res.body, id) : failure(res.status);
  }

  return {
    async save(as, event) {
      if (event.event_id !== null) return await patch(as, event.event_id, event);
      const res = await call(as, "POST", `${GCAL_EVENTS_URL}?${writeQuery}`, eventBody(event, true));
      if (!("status" in res)) return res;
      // Already made by a run whose report was lost: bring it up to date instead of making another.
      if (res.status === 409) return await patch(as, eventIdFor(event.meeting_id), event);
      return res.status === 200 ? stateOf(res.body, eventIdFor(event.meeting_id)) : failure(res.status);
    },

    async cancel(as, eventId) {
      const res = await call(as, "PATCH", eventUrl(eventId, "sendUpdates=all"), { status: "cancelled" });
      if (!("status" in res)) return res;
      return res.status === 200 || res.status === 404 || res.status === 410 ? { ok: true } : failure(res.status);
    },

    async read(as, eventId) {
      const res = await call(as, "GET", eventUrl(eventId, `fields=${encodeURIComponent(EVENT_FIELDS)}`));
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
