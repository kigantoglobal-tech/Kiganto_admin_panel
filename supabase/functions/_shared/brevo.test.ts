// deno test (from supabase/functions/_shared). No network: Brevo is a fake fetch that gives the answers of its
// documentation (fixtures/brevo.ts, G-12).
import { assert, assertEquals, assertMatch, assertNotEquals } from "@std/assert";
import { BREVO_URL, brevoKey, createBrevoProvider } from "./brevo.ts";
import { channelsFromEnv, liveChannels } from "./config.ts";
import * as brevo from "./fixtures/brevo.ts";

const KEY = "fixture-brevo-key"; // made up, not a credential
const FROM = "Kiganto OS <os@kigantoglobal.test>";
const ID = "a0000000-0000-4000-8000-000000000001";
const MESSAGE = {
  to: "asha.test@kigantoglobal.test",
  subject: "Isha T. assigned you an instruction",
  html: '<p><a href="https://os.kigantoglobal.test/tasks/KG-1001?thread=t1">Open in Kiganto OS</a></p>',
  text: "Open in Kiganto OS: https://os.kigantoglobal.test/tasks/KG-1001?thread=t1",
  idempotencyKey: `notification-${ID}-email`,
};

type Answer = { status: number; body?: unknown } | "timeout" | "network";
/** Gives the answers in order; the last one repeats. */
function fakeBrevo(...answers: Answer[]) {
  const calls: { url: string; init: RequestInit; body: Record<string, unknown> }[] = [];
  const fetch = (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init, body: JSON.parse(init.body as string) });
    const a = answers[Math.min(calls.length, answers.length) - 1];
    if (a === "timeout") return Promise.reject(new DOMException("timed out", "TimeoutError"));
    if (a === "network") return Promise.reject(new TypeError("connection reset"));
    return Promise.resolve(a.body === undefined ? new Response("<html>gateway</html>", { status: a.status }) : Response.json(a.body, { status: a.status }));
  };
  return { fetch, calls };
}
const send = async (...answers: Answer[]) => {
  const f = fakeBrevo(...answers);
  const result = await createBrevoProvider({ apiKey: KEY, from: FROM, fetch: f.fetch }).send(MESSAGE);
  return { result, calls: f.calls };
};
const SENT = { ok: true, retry: false, detail: null };

Deno.test("one POST with the key, the sender, the message, a UUID against repeats and our own reference", async () => {
  const { result, calls } = await send(brevo.ACCEPTED);
  assertEquals(result, SENT);
  assertEquals(calls.length, 1);
  const { url, init, body } = calls[0];
  assertEquals([url, init.method, init.redirect], [BREVO_URL, "POST", "error"]);
  assert(init.signal instanceof AbortSignal, "the call has a timeout");
  const h = new Headers(init.headers);
  assertEquals([h.get("api-key"), h.get("content-type"), h.get("authorization")], [KEY, "application/json", null]);
  assertEquals(body, {
    sender: { email: "os@kigantoglobal.test", name: "Kiganto OS" },
    to: [{ email: MESSAGE.to, contactPixelTrackingConsent: false, removeTrackingPixel: true }],
    subject: MESSAGE.subject,
    htmlContent: MESSAGE.html,
    textContent: MESSAGE.text,
    headers: { idempotencyKey: await brevoKey(MESSAGE), "X-Mailin-custom": MESSAGE.idempotencyKey },
  });
});

Deno.test("the key: a UUID, the same for a repeat, another for another message or a corrected address", async () => {
  const key = await brevoKey(MESSAGE);
  assertMatch(key, /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assertEquals(await brevoKey({ ...MESSAGE }), key);
  assertNotEquals(await brevoKey({ ...MESSAGE, to: "other.test@kigantoglobal.test" }), key);
  assertNotEquals(await brevoKey({ ...MESSAGE, idempotencyKey: "digest-x-email" }), key);
});

Deno.test("a lost answer: asked once more with the same body, and never sent twice", async () => {
  // It had arrived: Brevo says that it knows this key.
  for (const lost of ["timeout", "network", { status: 502 }, { status: 504 }] as Answer[]) {
    const had = await send(lost, brevo.DUPLICATE);
    assertEquals(had.result, SENT);
    assertEquals(had.calls.length, 2);
    assertEquals(had.calls[0].body, had.calls[1].body);
  }
  // It had not: now it does.
  assertEquals((await send("timeout", brevo.ACCEPTED)).result, SENT);
  // Brevo is still busy with the first one.
  assertEquals((await send("timeout", { status: 400, body: { code: "duplicate_request", message: "x" } })).result, SENT);
  // No answer twice: nobody knows, and two calls are the most.
  const never = await send("timeout");
  assertEquals([never.result, never.calls.length], [{ ok: false, retry: true, detail: "timeout" }, 2]);
  // The second answer counts like any other.
  assertEquals((await send("network", brevo.WRONG_KEY)).result.detail, "key_refused");
});

Deno.test("a run that died after sending: the next one is told so, and it counts as sent", async () => {
  const { result, calls } = await send(brevo.DUPLICATE);
  assertEquals([result, calls.length], [SENT, 1]);
});

Deno.test("what passes and what is final: codes only, never Brevo's text", async () => {
  const cases: [Answer, boolean, string][] = [
    [brevo.TOO_MANY, true, "http_429"],
    [{ status: 500 }, true, "http_500"],
    [{ status: 503 }, true, "http_503"],
    [brevo.NO_CREDITS, true, "daily_limit"],
    [{ status: 400, body: { code: "duplicate_request", message: "x" } }, true, "duplicate_request"],
    [brevo.WRONG_KEY, false, "key_refused"],
    [brevo.UNKNOWN_IP, false, "ip_refused"],
    [brevo.BAD_SENDER, false, "sender_refused"],
    [brevo.DOMAIN_NOT_READY, false, "sender_refused"],
    [brevo.NOT_ACTIVATED, false, "account_refused"],
    [{ status: 400, body: { code: "invalid_parameter", message: "email is not valid in to" } }, false, "http_400"],
  ];
  for (const [answer, retry, detail] of cases) {
    const { result, calls } = await send(answer);
    assertEquals([result, calls.length], [{ ok: false, retry, detail }, 1], detail);
  }
});

Deno.test("what a person typed is not read as a Brevo template, and no address with more in it is used", async () => {
  const f = fakeBrevo(brevo.ACCEPTED);
  const provider = createBrevoProvider({ apiKey: KEY, from: FROM, fetch: f.fetch });
  await provider.send({ ...MESSAGE, subject: "Fix {{ contact.EMAIL }}\r\nBcc: x", html: "<b>{% if x %}{{params.a}}</b> {ok}", text: "{{{x}}} {ok}" });
  const { subject, htmlContent, textContent } = f.calls[0].body as Record<string, string>;
  assertEquals(subject, "Fix { { contact.EMAIL }} Bcc: x");
  assertEquals(htmlContent, "<b>&#123;% if x %}&#123;{params.a}}</b> {ok}");
  assertEquals(textContent, "{ { {x}}} {ok}");
  for (const to of ["a@x.test, b@x.test", "Name <a@x.test>", "", "a@x.test\r\nBcc: b@x.test"]) {
    assertEquals(await provider.send({ ...MESSAGE, to }), { ok: false, retry: false, detail: "bad_address" });
  }
  assertEquals((await createBrevoProvider({ apiKey: KEY, from: "nobody", fetch: f.fetch }).send(MESSAGE)).detail, "sender_refused");
  assertEquals(f.calls.length, 1);
});

Deno.test("EMAIL_PROVIDER=brevo: on with LIVE_CALLS, its key and a sender; the daily limit is that of the free plan until said", () => {
  const env: Record<string, string> = {
    LIVE_CALLS: "1",
    APP_URL: "https://os.kigantoglobal.test",
    EMAIL_PROVIDER: "brevo",
    BREVO_API_KEY: KEY,
    EMAIL_FROM: FROM,
  };
  const pick = (over: Record<string, string> = {}) => {
    const all = { ...env, ...over };
    const c = channelsFromEnv((k) => all[k as keyof typeof all], () => Promise.reject(new Error("no network in tests")));
    return [c.email?.name ?? "off", c.emailDailyLimit, liveChannels(c).join()];
  };
  assertEquals(pick(), ["brevo", 300, "email"]);
  assertEquals(pick({ EMAIL_DAILY_LIMIT: " 5000 " }), ["brevo", 5000, "email"]);
  assertEquals(pick({ EMAIL_DAILY_LIMIT: "none" }), ["brevo", null, "email"]);
  for (const unreadable of ["0", "-1", "5,000", "many"]) assertEquals(pick({ EMAIL_DAILY_LIMIT: unreadable })[1], 300, unreadable);
  assertEquals(pick({ LIVE_CALLS: "" }), ["off", null, ""]);
  assertEquals(pick({ BREVO_API_KEY: "" }), ["off", null, ""]);
  assertEquals(pick({ EMAIL_FROM: "" }), ["off", null, ""]);
  // The others have no limit we know of, but a number that is set counts.
  assertEquals(pick({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "fixture" }), ["resend", null, "email"]);
  assertEquals(pick({ EMAIL_PROVIDER: "resend", RESEND_API_KEY: "fixture", EMAIL_DAILY_LIMIT: "100" })[1], 100);
});
