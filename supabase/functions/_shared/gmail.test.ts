// deno test (from supabase/functions/_shared). No network: Google's token endpoint and the Gmail API are
// a fake fetch (G-12). Client id, secret, refresh and access tokens below are made-up strings.
import { assert, assertEquals } from "@std/assert";
import { channelsFromEnv } from "./config.ts";
import {
  buildRawMessage,
  createGmailProvider,
  encodeHeaderWords,
  GMAIL_SEND_URL,
  GOOGLE_TOKEN_URL,
  messageIdFor,
  notificationIdFromMessageId,
  parseMailbox,
  TOKEN_EXPIRY_MARGIN_S,
} from "./gmail.ts";

const FROM = "Kiganto OS <notifications@kigantoglobal.test>";
const ID = "a0000000-0000-4000-8000-000000000001";
const MESSAGE = {
  to: "asha.test@kigantoglobal.test",
  subject: "Isha T. assigned you an instruction · KG-1001",
  html: '<p>Hello Asha T.,</p><p><a href="https://os.kigantoglobal.test/tasks/KG-1001?thread=t1">Open in Kiganto OS</a></p>',
  text: "Hello Asha T.,\nOpen in Kiganto OS: https://os.kigantoglobal.test/tasks/KG-1001?thread=t1",
  idempotencyKey: `notification-${ID}-email`,
};

type Answer = { status: number; body?: unknown } | "timeout" | "network";
type Call = { url: string; init: RequestInit };

/** Answers token calls and send calls from two queues (the last answer repeats). */
function fakeGoogle(tokens: Answer[], sends: Answer[]) {
  const calls: Call[] = [];
  let t = 0;
  let s = 0;
  let issued = 0;
  const reply = (a: Answer, url: string): Promise<Response> => {
    if (a === "timeout") return Promise.reject(new DOMException("timed out", "TimeoutError"));
    if (a === "network") return Promise.reject(new TypeError("connection refused"));
    let body = a.body;
    if (url === GOOGLE_TOKEN_URL && a.status === 200 && body === undefined) {
      issued += 1;
      body = { access_token: `fixture-access-${issued}`, expires_in: 3599, scope: "https://www.googleapis.com/auth/gmail.send", token_type: "Bearer" };
    }
    return Promise.resolve(new Response(JSON.stringify(body ?? {}), { status: a.status }));
  };
  const fn = (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    if (url === GOOGLE_TOKEN_URL) return reply(tokens[Math.min(t++, tokens.length - 1)], url);
    if (url === GMAIL_SEND_URL) return reply(sends[Math.min(s++, sends.length - 1)], url);
    return Promise.reject(new Error(`unexpected URL ${url}`));
  };
  const tokenCalls = () => calls.filter((c) => c.url === GOOGLE_TOKEN_URL);
  const sendCalls = () => calls.filter((c) => c.url === GMAIL_SEND_URL);
  return { fn, calls, tokenCalls, sendCalls };
}

function provider(g: ReturnType<typeof fakeGoogle>, clock = { t: 1_800_000_000_000 }) {
  return createGmailProvider({
    clientId: "fixture-client-id.apps.googleusercontent.com",
    clientSecret: "fixture-client-secret",
    refreshToken: "fixture-refresh-token",
    from: FROM,
    fetch: g.fn,
    nowMs: () => clock.t,
  });
}

function decodeRaw(raw: string): string {
  const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
}

function decodePart(mime: string, type: string): string {
  const m = new RegExp(`Content-Type: ${type}; charset=UTF-8\\r\\nContent-Transfer-Encoding: base64\\r\\n\\r\\n([A-Za-z0-9+/=\\r\\n]+?)\\r\\n--`).exec(mime);
  assert(m, `a ${type} part`);
  return new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/\r\n/g, "")), (c) => c.charCodeAt(0)));
}

Deno.test("Gmail token refresh: one form POST with the refresh token, then the cached token until expiry", async () => {
  const clock = { t: 1_800_000_000_000 };
  const g = fakeGoogle([{ status: 200 }], [{ status: 200, body: { id: "fixture-id", threadId: "fixture-thread" } }]);
  const p = provider(g, clock);
  assertEquals(p.name, "gmail");
  assertEquals(await p.send(MESSAGE), { ok: true, retry: false, detail: null });
  assertEquals(await p.send(MESSAGE), { ok: true, retry: false, detail: null });
  assertEquals(g.tokenCalls().length, 1, "the second send reuses the access token");

  const tok = g.tokenCalls()[0].init;
  assertEquals(tok.method, "POST");
  assert(tok.signal instanceof AbortSignal, "the token call has a timeout");
  assertEquals(tok.redirect, "error"); // the secrets go to this address only (P5-T01 L-5)
  assertEquals(new Headers(tok.headers).get("content-type"), "application/x-www-form-urlencoded");
  assertEquals(Object.fromEntries(new URLSearchParams(tok.body as string)), {
    grant_type: "refresh_token",
    client_id: "fixture-client-id.apps.googleusercontent.com",
    client_secret: "fixture-client-secret",
    refresh_token: "fixture-refresh-token",
  });
  assertEquals(new Headers(g.sendCalls()[0].init.headers).get("authorization"), "Bearer fixture-access-1");

  clock.t += (3599 - TOKEN_EXPIRY_MARGIN_S) * 1000 - 1; // just before the margin: still cached
  await p.send(MESSAGE);
  assertEquals(g.tokenCalls().length, 1);
  clock.t += 2; // inside the margin: refreshed
  await p.send(MESSAGE);
  assertEquals(g.tokenCalls().length, 2);
  assertEquals(new Headers(g.sendCalls()[3].init.headers).get("authorization"), "Bearer fixture-access-2");
});

Deno.test("Gmail send body: {raw} is a base64url RFC 2822 message with From, To, Subject and both parts", async () => {
  const g = fakeGoogle([{ status: 200 }], [{ status: 200 }]);
  await provider(g).send(MESSAGE);
  const send = g.sendCalls()[0];
  assertEquals(send.init.method, "POST");
  assert(send.init.signal instanceof AbortSignal, "the send has a timeout");
  assertEquals(send.init.redirect, "error");
  assertEquals(new Headers(send.init.headers).get("content-type"), "application/json");
  const body = JSON.parse(send.init.body as string);
  assertEquals(Object.keys(body), ["raw"]);
  assert(/^[A-Za-z0-9_-]+=*$/.test(body.raw), "base64url alphabet");
  const mime = decodeRaw(body.raw);
  const head = mime.split("\r\n\r\n")[0];
  assert(head.includes("\r\nTo: asha.test@kigantoglobal.test\r\n"));
  assert(head.startsWith(`From: ${encodeHeaderWords("Kiganto OS")} <notifications@kigantoglobal.test>\r\n`));
  assert(head.includes(`\r\nSubject: ${encodeHeaderWords(MESSAGE.subject)}\r\n`), "subject as RFC 2047 words (UTF-8)");
  assert(head.includes(`\r\nMessage-ID: <notification-${ID}-email@kigantoglobal.test>\r\n`));
  assert(head.includes("\r\nDate: Fri, 15 Jan 2027 08:00:00 +0000\r\n"));
  assert(head.includes("\r\nMIME-Version: 1.0\r\nAuto-Submitted: auto-generated\r\n"));
  assert(head.includes('Content-Type: multipart/alternative; boundary="kiganto-notification'));
  assertEquals(decodePart(mime, "text/plain"), MESSAGE.text);
  assertEquals(decodePart(mime, "text/html"), MESSAGE.html);
  assert(decodePart(mime, "text/html").includes('href="https://os.kigantoglobal.test/tasks/KG-1001?thread=t1"'), "the deep link");
  assert(mime.endsWith("--\r\n"), "closing boundary");
});

Deno.test("Gmail 401 on send: the cached token is dropped and the send is tried once more with a fresh one", async () => {
  const g = fakeGoogle([{ status: 200 }], [{ status: 401 }, { status: 200 }]);
  const p = provider(g);
  assertEquals(await p.send(MESSAGE), { ok: true, retry: false, detail: null });
  assertEquals([g.tokenCalls().length, g.sendCalls().length], [2, 2]);
  assertEquals(g.sendCalls().map((c) => new Headers(c.init.headers).get("authorization")), [
    "Bearer fixture-access-1",
    "Bearer fixture-access-2",
  ]);

  const twice = fakeGoogle([{ status: 200 }], [{ status: 401 }]);
  assertEquals(await provider(twice).send(MESSAGE), { ok: false, retry: false, detail: "http_401" }, "a second 401 fails");
  assertEquals([twice.tokenCalls().length, twice.sendCalls().length], [2, 2], "only one extra try");
});

Deno.test("Gmail outcomes: 429, 5xx, rate-limit 403, timeouts and network retry; other 4xx fail", async () => {
  const send = async (a: Answer) => await provider(fakeGoogle([{ status: 200 }], [a])).send(MESSAGE);
  assertEquals(await send({ status: 429 }), { ok: false, retry: true, detail: "http_429" });
  assertEquals(await send({ status: 500 }), { ok: false, retry: true, detail: "http_500" });
  assertEquals(await send({ status: 503 }), { ok: false, retry: true, detail: "http_503" });
  assertEquals(
    await send({ status: 403, body: { error: { code: 403, errors: [{ reason: "userRateLimitExceeded" }] } } }),
    { ok: false, retry: true, detail: "http_403_rate" },
  );
  assertEquals(await send({ status: 403, body: { error: { code: 403, errors: [{ reason: "forbidden" }] } } }), {
    ok: false,
    retry: false,
    detail: "http_403",
  });
  assertEquals(await send({ status: 400 }), { ok: false, retry: false, detail: "http_400" });
  assertEquals(await send("timeout"), { ok: false, retry: true, detail: "timeout" });
  assertEquals(await send("network"), { ok: false, retry: true, detail: "network" });
});

Deno.test("Gmail token errors: a refused refresh token fails without a send; Google's 5xx and 429 retry", async () => {
  const refused = fakeGoogle([{ status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } }], []);
  assertEquals(await provider(refused).send(MESSAGE), { ok: false, retry: false, detail: "token_invalid_grant" });
  assertEquals(refused.sendCalls().length, 0);
  const down = fakeGoogle([{ status: 503 }, { status: 200 }], [{ status: 200 }]);
  const p = provider(down);
  assertEquals(await p.send(MESSAGE), { ok: false, retry: true, detail: "token_http_503" });
  assertEquals(await p.send(MESSAGE), { ok: true, retry: false, detail: null }, "the next try refreshes again");
  assertEquals(await provider(fakeGoogle([{ status: 429 }], [])).send(MESSAGE), { ok: false, retry: true, detail: "token_http_429" });
  assertEquals(await provider(fakeGoogle(["timeout"], [])).send(MESSAGE), { ok: false, retry: true, detail: "timeout" });
  const odd = fakeGoogle([{ status: 401, body: { error: "Bad <html>" } }], []);
  assertEquals(await provider(odd).send(MESSAGE), { ok: false, retry: false, detail: "token_http_401" }, "only safe codes are kept");
});

Deno.test("Gmail: parallel sends share one token refresh; a bad address is refused before any call", async () => {
  const g = fakeGoogle([{ status: 200 }], [{ status: 200 }]);
  const p = provider(g);
  const results = await Promise.all([1, 2, 3, 4].map(() => p.send(MESSAGE)));
  assertEquals(results.map((r) => r.ok), [true, true, true, true]);
  assertEquals([g.tokenCalls().length, g.sendCalls().length], [1, 4]);

  const none = fakeGoogle([{ status: 200 }], [{ status: 200 }]);
  const q = provider(none);
  for (const to of ["asha.test@kigantoglobal.test\r\nBcc: x@kigantoglobal.test", "Asha <asha.test@kigantoglobal.test>", "not-an-address", ""]) {
    assertEquals(await q.send({ ...MESSAGE, to }), { ok: false, retry: false, detail: "bad_address" });
  }
  assertEquals(none.calls.length, 0);
});

Deno.test("Gmail message helpers: header words, mailboxes, Message-ID round trip, no CR/LF in headers", () => {
  assertEquals(parseMailbox("Kiganto OS <notifications@kigantoglobal.test>"), { name: "Kiganto OS", address: "notifications@kigantoglobal.test" });
  assertEquals(parseMailbox("notifications@kigantoglobal.test"), { name: null, address: "notifications@kigantoglobal.test" });
  assertEquals(parseMailbox("a@kigantoglobal.test\nBcc: b@kigantoglobal.test"), null);
  const long = "₹ नमस्ते ".repeat(20);
  const words = encodeHeaderWords(long).split("\r\n ");
  assert(words.length > 1 && words.every((w) => w.length <= 75 && /^=\?UTF-8\?B\?[A-Za-z0-9+/=]*\?=$/.test(w)));
  const decoded = words.map((w) => new TextDecoder().decode(Uint8Array.from(atob(w.slice(10, -2)), (c) => c.charCodeAt(0)))).join("");
  assertEquals(decoded, long, "no multi-byte character is split across words");

  const mid = messageIdFor(`digest-${ID}-email`, "notifications@kigantoglobal.test");
  assertEquals(mid, `<digest-${ID}-email@kigantoglobal.test>`);
  assertEquals(notificationIdFromMessageId(mid), { kind: "digest", notificationId: ID });
  assertEquals(notificationIdFromMessageId(`<notification-${ID}-email@kigantoglobal.test>`), { kind: "notification", notificationId: ID });
  assertEquals(notificationIdFromMessageId("<CAF=abc@mail.gmail.com>"), null);

  const raw = buildRawMessage({ ...MESSAGE, subject: "Line one\r\nBcc: x@kigantoglobal.test" }, FROM, new Date(0));
  const head = decodeRaw(raw!).split("\r\n\r\n")[0];
  assert(!/\r\nBcc:/i.test(head), "a CR/LF in the subject cannot add a header");
});

const noFetch = () => Promise.reject(new Error("no network in tests"));
const GMAIL_ENV: Record<string, string> = {
  LIVE_CALLS: "1",
  APP_URL: "https://os.kigantoglobal.test",
  EMAIL_PROVIDER: "gmail",
  EMAIL_FROM: FROM,
  GMAIL_CLIENT_ID: "fixture-client-id",
  GMAIL_CLIENT_SECRET: "fixture-client-secret",
  GMAIL_REFRESH_TOKEN: "fixture-refresh-token",
  RESEND_API_KEY: "fixture-resend-key",
};

Deno.test("EMAIL_PROVIDER picks gmail or resend; email is off (null) unless live and every secret of it is set", () => {
  const pick = (env: Record<string, string>) => channelsFromEnv((k) => env[k], noFetch).email?.name ?? "off";
  assertEquals(pick(GMAIL_ENV), "gmail");
  assertEquals(pick({ ...GMAIL_ENV, EMAIL_PROVIDER: "resend" }), "resend");
  assertEquals(pick({ ...GMAIL_ENV, EMAIL_PROVIDER: "mock" }), "off", "the mock is never picked from the environment");
  assertEquals(pick({ ...GMAIL_ENV, EMAIL_PROVIDER: "" }), "off", "unset: off");
  assertEquals(pick({ ...GMAIL_ENV, EMAIL_PROVIDER: "GMAIL" }), "off", "unknown value: off");
  for (const missing of ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REFRESH_TOKEN", "EMAIL_FROM", "APP_URL"]) {
    assertEquals(pick({ ...GMAIL_ENV, [missing]: "" }), "off", `without ${missing}: off`);
  }
  assertEquals(pick({ ...GMAIL_ENV, LIVE_CALLS: "" }), "off", "never live without LIVE_CALLS=1");
  assertEquals(pick({ ...GMAIL_ENV, EMAIL_PROVIDER: "resend", RESEND_API_KEY: "" }), "off");
});
