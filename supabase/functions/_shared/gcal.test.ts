// deno test (from supabase/functions/_shared). No network: Google is a fake fetch (G-12). The answers are
// written from the shapes in Google's Calendar API reference (there is no connected account to record from
// yet); every address is a .test one, and the signing key is made for each run and thrown away.
import { assert, assertEquals } from "@std/assert";
import { decode } from "./base64url.ts";
import {
  BUSY_FIELDS,
  calendarFromEnv,
  createCalendarClient,
  eventIdFor,
  type Attendee,
  type EventInput,
  mergeAnswer,
  GCAL_EVENTS_URL,
  GCAL_SCOPE,
  instant,
} from "./gcal.ts";
import { GOOGLE_TOKEN_URL } from "./gmail.ts";

const ASHA = "asha.test@kigantoglobal.test";
const ISHA = "isha.test@kigantoglobal.test";
const MEETING = "a0000000-0000-4000-8000-00000000000a";
const EVENT_ID = "a000000000004000800000000000000a";
const LINK = "https://meet.google.com/abc-defg-hij";

const EVENT: EventInput = {
  meeting_id: MEETING,
  event_id: null,
  title: "Demo Foods weekly review",
  location: null,
  agenda: "Numbers first",
  starts_at: "2027-01-04T05:30:00+00:00",
  ends_at: "2027-01-04T06:00:00+00:00",
  has_link: false,
  attendees: [
    { email: ASHA, required: true, guest: false, response: "accepted", known: null, answered_at: "2027-01-01T03:00:00Z" },
    { email: "guest@client.test", required: false, guest: true, response: "needs_action", known: null, answered_at: "2027-01-01T03:00:00Z" },
  ],
};
const MADE = {
  id: EVENT_ID,
  etag: '"e1"',
  summary: "Demo Foods weekly review",
  description: "Numbers first",
  visibility: "private",
  guestsCanInviteOthers: false,
  guestsCanSeeOtherGuests: false,
  status: "confirmed",
  updated: "2027-01-01T04:00:00.000Z",
  hangoutLink: LINK,
  start: { dateTime: "2027-01-04T11:00:00+05:30", timeZone: "Asia/Kolkata" },
  end: { dateTime: "2027-01-04T11:30:00+05:30", timeZone: "Asia/Kolkata" },
  attendees: [{ email: ASHA, responseStatus: "accepted" }, { email: "guest@client.test", optional: true, responseStatus: "needsAction" }],
};

const pair = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const der = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
const label = ["PRIVATE", "KEY"].join(" ");
const PEM = `-----BEGIN ${label}-----\\n${btoa(String.fromCharCode(...der))}\\n-----END ${label}-----\\n`;

type Answer = { status: number; body?: unknown } | "timeout";
type Call = { url: URL; method: string; init: RequestInit };

/** Answers token calls and event calls from two queues (the last answer repeats). */
function google(events: Answer[], tokens: Answer[] = [{ status: 200 }]) {
  const calls: Call[] = [];
  let t = 0;
  let e = 0;
  const fn = (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url: new URL(url), method: init.method ?? "GET", init });
    // Every call carries a secret or a token: a redirect would take it to another address (P5-T01 L-5).
    assertEquals(init.redirect, "error");
    const isToken = url === GOOGLE_TOKEN_URL;
    if (!isToken && !url.startsWith(GCAL_EVENTS_URL)) return Promise.reject(new Error("unexpected URL"));
    const a = isToken ? tokens[Math.min(t++, tokens.length - 1)] : events[Math.min(e++, events.length - 1)];
    if (a === "timeout") return Promise.reject(new DOMException("timed out", "TimeoutError"));
    const body = a.body ?? (isToken && a.status === 200 ? { access_token: `fixture-${t}`, expires_in: 3599 } : {});
    return Promise.resolve(new Response(JSON.stringify(body), { status: a.status }));
  };
  const clock = { t: 1_800_000_000_000 };
  const client = createCalendarClient({
    serviceAccountEmail: "panel@fixture.iam.gserviceaccount.test",
    privateKeyPem: PEM,
    fetch: fn,
    nowMs: () => clock.t,
  });
  return { client, clock, tokens: () => calls.filter((c) => c.url.href === GOOGLE_TOKEN_URL), events: () => calls.filter((c) => c.url.href !== GOOGLE_TOKEN_URL) };
}
const bodyOf = (c: Call) => JSON.parse(String(c.init.body));

Deno.test("no client without LIVE_CALLS=1 and both secrets", () => {
  const all: Record<string, string> = { LIVE_CALLS: "1", GOOGLE_CALENDAR_SA_EMAIL: "x@y.test", GOOGLE_CALENDAR_SA_KEY: PEM };
  const never = () => Promise.reject(new Error("no call"));
  assert(calendarFromEnv((n) => all[n], never) !== null);
  for (const missing of Object.keys(all)) {
    assertEquals(calendarFromEnv((n) => (n === missing ? undefined : all[n]), never), null);
  }
  assertEquals(calendarFromEnv((n) => (n === "LIVE_CALLS" ? "true" : all[n]), never), null);
});

Deno.test("token: a signed JWT as the organiser, one scope, kept until it expires, per person", async () => {
  const g = google([{ status: 200, body: MADE }]);
  await g.client.save(ASHA, EVENT);
  await g.client.read(ASHA, EVENT_ID);
  assertEquals(g.tokens().length, 1);
  const form = new URLSearchParams(String(g.tokens()[0].init.body));
  assertEquals(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const [head, claims, sig] = form.get("assertion")!.split(".");
  const read = (part: string) => JSON.parse(new TextDecoder().decode(decode(part)));
  assertEquals(read(head), { alg: "RS256", typ: "JWT" });
  assertEquals(read(claims), {
    iss: "panel@fixture.iam.gserviceaccount.test", sub: ASHA, scope: GCAL_SCOPE, aud: GOOGLE_TOKEN_URL,
    iat: 1_800_000_000, exp: 1_800_003_600,
  });
  assert(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, decode(sig) as Uint8Array<ArrayBuffer>, new TextEncoder().encode(`${head}.${claims}`)));
  await g.client.read(ISHA, EVENT_ID);
  assertEquals(g.tokens().length, 2);
  g.clock.t += 3600_000;
  await g.client.read(ASHA, EVENT_ID);
  assertEquals(g.tokens().length, 3);
});

Deno.test("a new meeting: inserted with a Meet request, and the link is Google's", async () => {
  const g = google([{ status: 200, body: MADE }]);
  const res = await g.client.save(ASHA, EVENT);
  const [call] = g.events();
  assertEquals([call.method, call.url.searchParams.get("conferenceDataVersion"), call.url.searchParams.get("sendUpdates")], ["POST", "1", "all"]);
  const body = bodyOf(call);
  assertEquals([body.id, body.conferenceData.createRequest.conferenceSolutionKey.type], [EVENT_ID, "hangoutsMeet"]);
  assertEquals([body.visibility, body.guestsCanInviteOthers, body.guestsCanSeeOtherGuests], ["private", false, false]);
  assertEquals(body.start, { dateTime: EVENT.starts_at, timeZone: "Asia/Kolkata" });
  assertEquals(body.attendees, [
    { email: ASHA, optional: false, responseStatus: "accepted" },
    { email: "guest@client.test", optional: true, responseStatus: "needsAction" },
  ]);
  assert(res.ok && res.meet_url === LINK && res.event_id === EVENT_ID);
  assertEquals(res.ok && res.starts_at, "2027-01-04T05:30:00.000Z");
});

Deno.test("no link in Google's answer: null, never one made here", async () => {
  const g = google([{ status: 200, body: { ...MADE, hangoutLink: undefined } }]);
  const res = await g.client.save(ASHA, EVENT);
  assertEquals(res.ok && res.meet_url, null);
});

Deno.test("sent twice: the second insert (409) finds the same event and emails nobody", async () => {
  const g = google([{ status: 409 }, { status: 200, body: MADE }]);
  const res = await g.client.save(ASHA, EVENT);
  assert(res.ok && res.meet_url === LINK);
  assertEquals(g.events().map((c) => c.method), ["POST", "GET"]);
  assert(g.events()[1].url.pathname.endsWith(`/${EVENT_ID}`));
});

Deno.test("a change is a patch of the event that was read, with no new Meet request once there is a link", async () => {
  const g = google([{ status: 200, body: MADE }]);
  await g.client.save(ASHA, { ...EVENT, event_id: "custom1", title: "Moved to the big room", has_link: true });
  const [read, patch] = g.events();
  assertEquals([read.method, patch.method, patch.url.searchParams.get("sendUpdates")], ["GET", "PATCH", "all"]);
  assertEquals((patch.init.headers as Record<string, string>)["If-Match"], '"e1"');
  assertEquals([bodyOf(patch).conferenceData, bodyOf(patch).id, bodyOf(patch).summary], [undefined, undefined, "Moved to the big room"]);
});

Deno.test("an answer given in Google since the last sync is sent back as it is, not overwritten", async () => {
  const declined = { ...MADE, attendees: [MADE.attendees[0], { ...MADE.attendees[1], responseStatus: "declined" }] };
  const g = google([{ status: 200, body: declined }]);
  await g.client.save(ASHA, { ...EVENT, event_id: EVENT_ID, agenda: "New agenda" });
  assertEquals(bodyOf(g.events()[1]).attendees[1], { email: "guest@client.test", optional: true, responseStatus: "declined" });
});

Deno.test("changed in Google between the read and the patch (412): read again, then patched", async () => {
  const g = google([{ status: 200, body: MADE }, { status: 412 }, { status: 200, body: { ...MADE, etag: '"e2"' } }, { status: 200, body: MADE }]);
  assert((await g.client.save(ASHA, { ...EVENT, event_id: EVENT_ID, title: "New" })).ok);
  assertEquals(g.events().map((c) => (c.init.headers as Record<string, string>)["If-Match"]), [undefined, '"e1"', undefined, '"e2"']);
  const h = google([{ status: 200, body: MADE }, { status: 412 }, { status: 200, body: MADE }, { status: 412 }]);
  assertEquals(await h.client.save(ASHA, { ...EVENT, event_id: EVENT_ID, title: "New" }), { ok: false, retry: true, detail: "http_412" });
});

Deno.test("only a panel answer or a missing link: patched without an email, and a new request id each time", async () => {
  const g = google([{ status: 200, body: { ...MADE, hangoutLink: undefined } }]);
  await g.client.save(ASHA, { ...EVENT, event_id: EVENT_ID });
  assertEquals(g.events()[1].url.searchParams.get("sendUpdates"), "none");
  const first = bodyOf(g.events()[1]).conferenceData.createRequest.requestId;
  g.clock.t += 1000;
  await g.client.askLink(ASHA, EVENT_ID);
  const ask = g.events()[2];
  assertEquals([ask.method, ask.url.searchParams.get("sendUpdates"), Object.keys(bodyOf(ask))], ["PATCH", "none", ["conferenceData"]]);
  assert(bodyOf(ask).conferenceData.createRequest.requestId !== first);
});

Deno.test("whose answer counts", () => {
  const a = (response: Attendee["response"], known: Attendee["known"]): Attendee => ({
    email: ASHA, required: true, guest: false, response, known, answered_at: "2027-01-01T10:00:00Z",
  });
  const later = "2027-01-01T11:00:00Z";
  const earlier = "2027-01-01T09:00:00Z";
  assertEquals(mergeAnswer(a("needs_action", null), "declined", earlier), "declined"); // only Google changed
  assertEquals(mergeAnswer(a("accepted", "accepted"), "declined", earlier), "declined");
  assertEquals(mergeAnswer(a("accepted", "declined"), "declined", later), "accepted"); // only the panel changed
  assertEquals(mergeAnswer(a("accepted", null), "declined", earlier), "accepted"); // both: the later one
  assertEquals(mergeAnswer(a("accepted", null), "declined", later), "declined");
  assertEquals(mergeAnswer(a("accepted", null), "needs_action", later), "accepted"); // never taken away
  assertEquals(mergeAnswer(a("accepted", null), undefined, later), "accepted");
});

Deno.test("cancel: status cancelled, never a DELETE; an event already gone or cancelled emails nobody", async () => {
  const g = google([{ status: 200, body: MADE }]);
  assertEquals(await g.client.cancel(ASHA, EVENT_ID), { ok: true });
  assertEquals([g.events()[1].method, bodyOf(g.events()[1])], ["PATCH", { status: "cancelled" }]);
  for (const answer of [{ status: 404 }, { status: 410 }, { status: 200, body: { ...MADE, status: "cancelled" } }]) {
    const h = google([answer]);
    assertEquals(await h.client.cancel(ASHA, EVENT_ID), { ok: true });
    assertEquals(h.events().map((c) => c.method), ["GET"]);
  }
});

Deno.test("busy: asks for no title or guest, and skips free, declined, cancelled and working-location events", async () => {
  const at = (h: number) => ({ start: { dateTime: `2027-01-04T${h}:00:00+05:30` }, end: { dateTime: `2027-01-04T${h}:30:00+05:30` } });
  const g = google([
    { status: 200, body: { nextPageToken: "p2", items: [
      { id: "busy", status: "confirmed", ...at(10) },
      { id: "free", transparency: "transparent", ...at(11) },
      { id: "declined", attendees: [{ self: true, responseStatus: "declined" }], ...at(12) },
      { id: "cancelled", status: "cancelled" },
      { id: "office", eventType: "workingLocation", ...at(13) },
    ] } },
    { status: 200, body: { items: [{ id: "leave", start: { date: "2027-01-05" }, end: { date: "2027-01-06" } }] } },
  ]);
  const res = await g.client.busy(ASHA, "2027-01-01T00:00:00Z", "2027-01-15T00:00:00Z");
  assertEquals(res, { ok: true, complete: true, blocks: [
    { event_id: "busy", starts_at: "2027-01-04T04:30:00.000Z", ends_at: "2027-01-04T05:00:00.000Z" },
    { event_id: "leave", starts_at: "2027-01-04T18:30:00.000Z", ends_at: "2027-01-05T18:30:00.000Z" },
  ] });
  assertEquals(g.events()[0].url.searchParams.get("fields"), BUSY_FIELDS);
  assertEquals(g.events()[1].url.searchParams.get("pageToken"), "p2");
  for (const word of ["summary", "description", "location,", "email", "organizer"]) assert(!BUSY_FIELDS.includes(word), word);
});

Deno.test("too many pages: not complete, so nothing is cleared", async () => {
  const g = google([{ status: 200, body: { nextPageToken: "again", items: [] } }]);
  assertEquals(await g.client.busy(ASHA, "a", "b"), { ok: true, complete: false, blocks: [] });
  assertEquals(g.events().length, 8);
});

Deno.test("failures are short codes; sign-in and permission faults are tried again, a refused event is not", async () => {
  const cases: [Answer[], Answer[], boolean, string][] = [
    [[{ status: 400 }], [{ status: 200 }], false, "http_400"],
    [[{ status: 403 }], [{ status: 200 }], true, "http_403"],
    [[{ status: 503 }], [{ status: 200 }], true, "http_503"],
    [["timeout"], [{ status: 200 }], true, "timeout"],
    [[], [{ status: 401, body: { error: "unauthorized_client", error_description: `no scope for ${ASHA}` } }], true, "token_unauthorized_client"],
  ];
  for (const [events, tokens, retry, detail] of cases) {
    assertEquals(await google(events, tokens).client.save(ASHA, EVENT), { ok: false, retry, detail });
  }
  const badKey = createCalendarClient({ serviceAccountEmail: "x@y.test", privateKeyPem: "not a key", fetch: () => Promise.reject(new Error("no call")) });
  assertEquals(await badKey.read(ASHA, EVENT_ID), { ok: false, retry: true, detail: "token_bad_key" });
});

Deno.test("a 401 on a call: one new token, one more try", async () => {
  const g = google([{ status: 401 }, { status: 200, body: MADE }]);
  assert((await g.client.read(ASHA, EVENT_ID)).ok);
  assertEquals(g.tokens().length, 2);
  const h = google([{ status: 401 }]);
  assertEquals(await h.client.read(ASHA, EVENT_ID), { ok: false, retry: true, detail: "http_401" });
  assertEquals(h.events().length, 2);
});

Deno.test("ids and times", () => {
  assertEquals(eventIdFor(MEETING), EVENT_ID);
  assertEquals(instant({ date: "2027-01-05" }), "2027-01-04T18:30:00.000Z");
  assertEquals([instant(undefined), instant({ dateTime: "soon" }), instant({ dateTime: "9999-12-31T23:59:59-05:00" })], [null, null, null]);
});
