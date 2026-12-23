// deno test (from supabase/functions/_shared). No network: Resend is called through a fake fetch (G-12).
import { assert, assertEquals } from "@std/assert";
import { channelsFromEnv, liveChannels } from "./config.ts";
import { createMockEmailProvider, createResendProvider, RESEND_URL } from "./email.ts";

const KEY = "fixture-resend-key"; // made-up value, not a credential
const MESSAGE = {
  to: "asha.test@kigantoglobal.test",
  subject: "Isha T. assigned you an instruction",
  html: "<p>x</p>",
  text: "x",
  idempotencyKey: "notification-a0000000-0000-4000-8000-000000000001-email",
};

function fakeFetch(outcome: number | "timeout" | "network") {
  const calls: { url: string; init: RequestInit }[] = [];
  const fn = (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, init });
    if (outcome === "timeout") return Promise.reject(new DOMException("timed out", "TimeoutError"));
    if (outcome === "network") return Promise.reject(new TypeError("connection refused"));
    return Promise.resolve(new Response(JSON.stringify({ id: "fixture" }), { status: outcome }));
  };
  return { fn, calls };
}

Deno.test("Resend: one POST with the key, the idempotency key, the sender and the message", async () => {
  const f = fakeFetch(200);
  const provider = createResendProvider({ apiKey: KEY, from: "Kiganto OS <notifications@kigantoglobal.test>", fetch: f.fn });
  assertEquals(provider.name, "resend");
  assertEquals(await provider.send(MESSAGE), { ok: true, retry: false, detail: null });
  assertEquals(f.calls.length, 1);
  const { url, init } = f.calls[0];
  assertEquals(url, RESEND_URL);
  assertEquals(init.method, "POST");
  assert(init.signal instanceof AbortSignal, "the call has a timeout");
  const h = new Headers(init.headers);
  assertEquals(h.get("authorization"), `Bearer ${KEY}`);
  assertEquals(h.get("idempotency-key"), MESSAGE.idempotencyKey);
  assertEquals(JSON.parse(init.body as string), {
    from: "Kiganto OS <notifications@kigantoglobal.test>",
    to: [MESSAGE.to],
    subject: MESSAGE.subject,
    html: MESSAGE.html,
    text: MESSAGE.text,
  });
});

Deno.test("Resend outcomes: 429, 5xx, 409, timeouts and network errors retry; 4xx fails", async () => {
  const send = async (o: number | "timeout" | "network") =>
    await createResendProvider({ apiKey: KEY, from: "x@kigantoglobal.test", fetch: fakeFetch(o).fn }).send(MESSAGE);
  assertEquals(await send(429), { ok: false, retry: true, detail: "http_429" });
  assertEquals(await send(500), { ok: false, retry: true, detail: "http_500" });
  assertEquals(await send(409), { ok: false, retry: true, detail: "http_409" });
  assertEquals(await send("timeout"), { ok: false, retry: true, detail: "timeout" });
  assertEquals(await send("network"), { ok: false, retry: true, detail: "network" });
  assertEquals(await send(422), { ok: false, retry: false, detail: "http_422" });
  assertEquals(await send(403), { ok: false, retry: false, detail: "http_403" });
});

Deno.test("the mock provider records the message and sends nothing", async () => {
  const mock = createMockEmailProvider();
  assertEquals(await mock.send(MESSAGE), { ok: true, retry: false, detail: "mock" });
  assertEquals(mock.sent, [MESSAGE]);
});

const LIVE_ENV: Record<string, string> = {
  LIVE_CALLS: "1",
  APP_URL: "https://os.kigantoglobal.test/some/path",
  EMAIL_PROVIDER: "resend",
  RESEND_API_KEY: KEY,
  EMAIL_FROM: "Kiganto OS <notifications@kigantoglobal.test>",
  VAPID_PUBLIC_KEY: "fixture-public",
  VAPID_PRIVATE_KEY: "fixture-private",
  VAPID_SUBJECT: "mailto:it@kigantoglobal.test",
};
const noFetch = () => Promise.reject(new Error("no network in tests"));

Deno.test("adapters: none (provider off) unless LIVE_CALLS=1, an https APP_URL and every secret of the channel; never a mock", () => {
  const pick = (env: Record<string, string>) => {
    const c = channelsFromEnv((k) => env[k], noFetch);
    return [c.push?.name ?? "off", c.email?.name ?? "off", c.whatsapp?.name ?? "off", c.appUrl];
  };
  const app = "https://os.kigantoglobal.test";
  assertEquals(pick({}), ["off", "off", "off", null]);
  assertEquals(pick({ ...LIVE_ENV, LIVE_CALLS: "" }), ["off", "off", "off", app]);
  assertEquals(pick({ ...LIVE_ENV, LIVE_CALLS: "true" }), ["off", "off", "off", app]);
  assertEquals(pick(LIVE_ENV), ["web_push", "resend", "off", app]);
  assertEquals(pick({ ...LIVE_ENV, RESEND_API_KEY: "" }), ["web_push", "off", "off", app]);
  assertEquals(pick({ ...LIVE_ENV, EMAIL_FROM: "" }), ["web_push", "off", "off", app]);
  assertEquals(pick({ ...LIVE_ENV, EMAIL_PROVIDER: "mock" }), ["web_push", "off", "off", app]);
  assertEquals(pick({ ...LIVE_ENV, APP_URL: "" }), ["off", "off", "off", null]);
  assertEquals(pick({ ...LIVE_ENV, APP_URL: "http://os.kigantoglobal.test" }), ["off", "off", "off", null], "https only");
  assertEquals(pick({ ...LIVE_ENV, APP_URL: "javascript:alert(1)" }), ["off", "off", "off", null]);
  assertEquals(pick({ ...LIVE_ENV, VAPID_PRIVATE_KEY: "" })[0], "off");
  assertEquals(pick({ ...LIVE_ENV, VAPID_SUBJECT: "it@kigantoglobal.test" })[0], "off");
  assertEquals(liveChannels(channelsFromEnv((k) => LIVE_ENV[k], noFetch)), ["push", "email"]);
  assertEquals(liveChannels(channelsFromEnv(() => undefined, noFetch)), []);
});
