// deno test (from supabase/functions/dispatch). Mock mode: the database is a fake store that keeps the
// rules of public.dispatch_claim and dispatch_report (a stamped channel is never claimed again; a report
// applies only to the claim it answers), and every channel is a mock or a fake fetch. No network (G-12).
// The SQL itself is tested in supabase/tests/delivery/*.test.sql.
import { assert, assertEquals } from "@std/assert";
import { CRON_SECRET_HEADER, CRON_SIGNATURE_HEADER, cronSignature, MIN_SECRET_LENGTH } from "../_shared/auth.ts";
import { createMockEmailProvider, createResendProvider, type EmailProvider } from "../_shared/email.ts";
import { createGmailProvider, GMAIL_SEND_URL, GOOGLE_TOKEN_URL } from "../_shared/gmail.ts";
import { createMockPushSender, type PushSender } from "../_shared/webpush.ts";
import { createMockWhatsAppSender } from "../_shared/whatsapp.ts";
import { type Channel, type ClaimedItem, type Deps, handle, runDispatch, type SendReport } from "./handler.ts";

const SECRET = "fixture-cron-secret-".padEnd(MIN_SECRET_LENGTH + 8, "x"); // made-up, not a credential
const APP = "https://os.kigantoglobal.test";
const SUB = { endpoint: "https://fcm.googleapis.com/fcm/send/device-a", p256dh: "BCVx", auth: "BTBZ" };

type Row = {
  state: "sending" | "waiting" | "sent" | "failed" | "provider_off" | null;
  attempts: number;
  sentAt: number | null;
  nextAt: number;
};

/** In-memory stand-in for the delivery functions, keeping their idempotency rules and the provider-off
 * rule: a channel not in the claim's list becomes provider_off. strict = public.dispatch_report: a success
 * counts only when the report names a live provider of the channel. */
function fakeStore(items: Omit<ClaimedItem, "attempt">[], clock: { t: number }, strict = false) {
  const rows = new Map<string, Row>();
  const key = (id: string, ch: Channel) => `${id}/${ch}`;
  for (const it of items) rows.set(key(it.notification_id, it.channel), { state: null, attempts: 0, sentAt: null, nextAt: 0 });
  const calls = { claims: 0, channels: [] as Channel[][], reports: [] as SendReport[][] };
  const claim = (limit: number, channels: Channel[]): Promise<ClaimedItem[]> => {
    calls.claims += 1;
    calls.channels.push(channels);
    const out: ClaimedItem[] = [];
    for (const it of items) {
      const r = rows.get(key(it.notification_id, it.channel))!;
      const open = r.sentAt === null && (r.state === null || r.state === "waiting" || r.state === "sending") && r.nextAt <= clock.t;
      if (!open || out.length >= limit) continue;
      if (!channels.includes(it.channel)) {
        r.state = "provider_off";
        continue;
      }
      r.state = "sending";
      r.attempts += 1;
      r.nextAt = clock.t + 5 * 60_000;
      out.push({ ...it, attempt: r.attempts });
    }
    return Promise.resolve(out);
  };
  const report = (results: SendReport[]): Promise<number> => {
    calls.reports.push(results);
    let n = 0;
    for (const res of results) {
      const r = rows.get(key(res.notification_id, res.channel));
      if (!r || r.state !== "sending" || r.attempts !== res.attempt || r.sentAt !== null) continue;
      n += 1;
      const live = res.channel === "push" ? res.provider === "web_push" : res.channel === "email" && (res.provider === "gmail" || res.provider === "resend");
      if (res.ok && strict && !live) {
        r.state = "provider_off";
      } else if (res.ok) {
        r.state = "sent";
        r.sentAt = clock.t;
      } else if (res.retry && res.attempt < 4) {
        r.state = "waiting";
        r.nextAt = clock.t + 60_000 * 4 ** (res.attempt - 1);
      } else {
        r.state = "failed";
      }
    }
    return Promise.resolve(n);
  };
  return { rows, calls, claim, report, key };
}

function item(id: string, channel: Channel, extra: Partial<ClaimedItem> = {}): Omit<ClaimedItem, "attempt"> {
  return {
    notification_id: id,
    channel,
    recipient_id: "a0000000-0000-4000-8000-000000000010",
    kind: "remark_assigned",
    priority: "high",
    title: "Isha T. assigned you an instruction on KG-1001 · Draft the January content calendar",
    link: "/tasks/KG-1001?thread=t1&msg=m1",
    email: channel === "email" ? "asha.test@kigantoglobal.test" : null,
    display_name: "Asha T.",
    phone: channel === "whatsapp" ? "+910000000000" : null,
    subscriptions: channel === "push" ? [SUB] : null,
    ...extra,
  };
}

const N1 = "a1000000-0000-4000-8000-000000000001";
const N2 = "a1000000-0000-4000-8000-000000000002";

function setup(items: Omit<ClaimedItem, "attempt">[], over: Partial<Deps> = {}, strict = false) {
  const clock = { t: 1_000_000 };
  const store = fakeStore(items, clock, strict);
  const push = createMockPushSender();
  const email = createMockEmailProvider();
  const whatsapp = createMockWhatsAppSender();
  const logs: string[] = [];
  const deps: Deps = {
    cronSecret: SECRET,
    claim: store.claim,
    report: store.report,
    push,
    email,
    whatsapp,
    appUrl: APP,
    log: (l) => logs.push(l),
    now: () => clock.t,
    ...over,
  };
  return { clock, store, push, email, whatsapp, logs, deps };
}

/** A POST as pg_cron sends it (signed now for dispatch), or with the given headers instead. */
async function cronPost(headers?: Record<string, string>, method = "POST"): Promise<Request> {
  const h = headers ?? { [CRON_SIGNATURE_HEADER]: await cronSignature(SECRET, Math.floor(Date.now() / 1000), "dispatch") };
  return new Request("http://localhost/functions/v1/dispatch", { method, headers: h, body: method === "POST" ? "{}" : undefined });
}

Deno.test("no secret, a wrong one, a bearer token or GET: refused and nothing is claimed", async () => {
  const s = setup([item(N1, "push")]);
  assertEquals((await handle(await cronPost({}), s.deps)).status, 401);
  assertEquals((await handle(await cronPost({ [CRON_SECRET_HEADER]: `${SECRET}y` }), s.deps)).status, 401);
  // P1-T07 (P1-T12 security L-1): the secret itself is no longer accepted, nor digest's signature
  assertEquals((await handle(await cronPost({ [CRON_SECRET_HEADER]: SECRET }), s.deps)).status, 401);
  const digestSig = await cronSignature(SECRET, Math.floor(Date.now() / 1000), "digest");
  assertEquals((await handle(await cronPost({ [CRON_SIGNATURE_HEADER]: digestSig }), s.deps)).status, 401);
  const stale = await cronSignature(SECRET, Math.floor(Date.now() / 1000) - 120, "dispatch");
  assertEquals((await handle(await cronPost({ [CRON_SIGNATURE_HEADER]: stale }), s.deps)).status, 401);
  assertEquals((await handle(await cronPost({ Authorization: "Bearer fixture.jwt" }), s.deps)).status, 401);
  assertEquals((await handle(await cronPost(undefined, "GET"), s.deps)).status, 405);
  const unset = setup([item(N1, "push")], { cronSecret: undefined });
  assertEquals((await handle(await cronPost(), unset.deps)).status, 401);
  assertEquals(s.store.calls.claims + unset.store.calls.claims, 0);
});

Deno.test("dispatch twice: every channel is sent once and stamped; the second run sends nothing", async () => {
  const s = setup([item(N1, "push"), item(N1, "email"), item(N2, "whatsapp", { priority: "critical", kind: "remark_escalation" })]);
  const first = await handle(await cronPost(), s.deps);
  assertEquals(first.status, 200);
  assertEquals(await first.json(), { ok: true, claimed: 3, sent: 3, retry: 0, failed: 0, reported: 3, rounds: 1 });
  const second = await handle(await cronPost(), s.deps);
  assertEquals(await second.json(), { ok: true, claimed: 0, sent: 0, retry: 0, failed: 0, reported: 0, rounds: 1 });
  s.clock.t += 24 * 3600_000; // even a day later
  await handle(await cronPost(), s.deps);
  assertEquals([s.push.sent.length, s.email.sent.length, s.whatsapp.sent.length], [1, 1, 1]);
  for (const r of s.store.rows.values()) assertEquals([r.state, r.attempts], ["sent", 1]);
  // mock adapters say so in the report (detail 'mock' on the row)
  assertEquals(s.store.calls.reports[0].map((r) => r.detail), ["mock", "mock", "mock"]);
  assertEquals(s.logs[0], "[dispatch] rounds=1 claimed=3 sent=3 retry=0 failed=0");
});

Deno.test("a report that comes back twice changes nothing the second time", async () => {
  const s = setup([item(N1, "email")]);
  await runDispatch(s.deps);
  assertEquals(await s.store.report(s.store.calls.reports[0]), 0);
  assertEquals(s.email.sent.length, 1);
});

Deno.test("push: title and deep link only, topic from the id, urgency from the priority", async () => {
  const s = setup([item(N1, "push"), item(N2, "push", { priority: "normal", link: "//evil.test/x" })]);
  await runDispatch(s.deps);
  assertEquals(s.push.sent[0].message, { title: item(N1, "push").title, url: "/tasks/KG-1001?thread=t1&msg=m1" });
  assertEquals(s.push.sent[0].options, { topic: "a1000000000040008000000000000001", urgency: "high", ttlSeconds: 86400 });
  assertEquals(s.push.sent[1].message.url, "/inbox");
  assertEquals(s.push.sent[1].options.urgency, "normal");
});

Deno.test("email: the title, the absolute deep link, no preview text, a stable idempotency key", async () => {
  const s = setup([item(N1, "email")]);
  await runDispatch(s.deps);
  const mail = s.email.sent[0];
  assertEquals(mail.to, "asha.test@kigantoglobal.test");
  assertEquals(mail.subject, item(N1, "email").title);
  assertEquals(mail.idempotencyKey, `notification-${N1}-email`);
  assert(mail.text.includes(`${APP}/tasks/KG-1001?thread=t1&msg=m1`));
  assert(mail.text.includes("Replying to this email is not supported."));
});

Deno.test("retries: a retryable failure waits (1 min), then sends once; the provider is called twice", async () => {
  let calls = 0;
  const flaky: EmailProvider = {
    name: "mock",
    send: () => {
      calls += 1;
      return Promise.resolve(calls === 1 ? { ok: false, retry: true, detail: "http_503" } : { ok: true, retry: false, detail: null });
    },
  };
  const s = setup([item(N1, "email")], { email: flaky });
  const a = await runDispatch(s.deps);
  assertEquals([a.sent, a.retry], [0, 1]);
  assertEquals(s.store.rows.get(s.store.key(N1, "email"))!.state, "waiting");
  assertEquals((await runDispatch(s.deps)).claimed, 0); // not yet: backoff
  s.clock.t += 60_000;
  const b = await runDispatch(s.deps);
  assertEquals([b.claimed, b.sent], [1, 1]);
  assertEquals(s.store.calls.reports[1][0].attempt, 2);
  s.clock.t += 3600_000;
  await runDispatch(s.deps);
  assertEquals(calls, 2);
});

Deno.test("retries stop after the 4th try, which fails for good", async () => {
  const down: EmailProvider = { name: "mock", send: () => Promise.resolve({ ok: false, retry: true, detail: "timeout" }) };
  const s = setup([item(N1, "email")], { email: down });
  for (let i = 0; i < 10; i += 1) {
    await runDispatch(s.deps);
    s.clock.t += 60 * 60_000;
  }
  const row = s.store.rows.get(s.store.key(N1, "email"))!;
  assertEquals([row.state, row.attempts], ["failed", 4]);
  assertEquals(s.store.calls.reports.map((r) => r[0].retry), [true, true, true, true]);
});

Deno.test("Resend through a fake fetch: a 422 is reported as failed, not retried", async () => {
  const fetchFn = () => Promise.resolve(new Response("{}", { status: 422 }));
  const s = setup([item(N1, "email")], {
    email: createResendProvider({ apiKey: "fixture-key", from: "x@kigantoglobal.test", fetch: fetchFn }),
  });
  const r = await runDispatch(s.deps);
  assertEquals([r.sent, r.failed], [0, 1]);
  assertEquals(s.store.calls.reports[0][0], {
    notification_id: N1,
    channel: "email",
    attempt: 1,
    ok: false,
    retry: false,
    detail: "http_422",
    provider: "resend",
  });
});

Deno.test("Gmail through a fake fetch: 503s back off to the same cap of 4 tries; one token for all of them", async () => {
  const urls: string[] = [];
  const fetchFn = (url: string) => {
    urls.push(url);
    if (url === GOOGLE_TOKEN_URL) {
      return Promise.resolve(new Response(JSON.stringify({ access_token: "fixture-access", expires_in: 3599 }), { status: 200 }));
    }
    return Promise.resolve(new Response(JSON.stringify({ error: { code: 503 } }), { status: 503 }));
  };
  const clock = { t: 0 };
  const s = setup([item(N1, "email")], {
    email: createGmailProvider({
      clientId: "fixture-client-id",
      clientSecret: "fixture-client-secret",
      refreshToken: "fixture-refresh-token",
      from: "Kiganto OS <notifications@kigantoglobal.test>",
      fetch: fetchFn,
      nowMs: () => clock.t,
    }),
  });
  clock.t = s.clock.t;
  const waits: number[] = [];
  for (let i = 0; i < 8; i += 1) {
    const before = s.store.calls.reports.length;
    await runDispatch(s.deps);
    if (s.store.calls.reports.length > before) waits.push(s.store.rows.get(s.store.key(N1, "email"))!.nextAt - s.clock.t);
    s.clock.t += 10 * 60_000; // tries at 0, 10, 20 and 40 minutes: inside one token lifetime (59 min)
    clock.t = s.clock.t;
  }
  const row = s.store.rows.get(s.store.key(N1, "email"))!;
  assertEquals([row.state, row.attempts], ["failed", 4]);
  assertEquals(waits.slice(0, 3), [60_000, 4 * 60_000, 16 * 60_000], "backoff 1, 4, 16 minutes");
  assertEquals(s.store.calls.reports.map((r) => [r[0].retry, r[0].detail, r[0].provider]), [
    [true, "http_503", "gmail"],
    [true, "http_503", "gmail"],
    [true, "http_503", "gmail"],
    [true, "http_503", "gmail"],
  ]);
  assertEquals(urls.filter((u) => u === GMAIL_SEND_URL).length, 4);
  assertEquals(urls.filter((u) => u === GOOGLE_TOKEN_URL).length, 1, "the access token is cached across runs");
});

Deno.test("push endpoints that are gone are reported for expiry; an adapter that throws is retried", async () => {
  const gone: PushSender = {
    name: "web_push",
    send: (subs) => Promise.resolve({ ok: false, retry: false, detail: "no_device", gone: subs.map((x) => x.endpoint) }),
  };
  const s = setup([item(N1, "push")], { push: gone });
  await runDispatch(s.deps);
  assertEquals(s.store.calls.reports[0][0].gone, [SUB.endpoint]);
  const throwing: PushSender = { name: "web_push", send: () => Promise.reject(new Error("boom")) };
  const t = setup([item(N1, "push")], { push: throwing });
  await runDispatch(t.deps);
  assertEquals(t.store.calls.reports[0][0], {
    notification_id: N1,
    channel: "push",
    attempt: 1,
    ok: false,
    retry: true,
    detail: "adapter_error",
    provider: "web_push",
  });
});

Deno.test("provider off (QA D1): channels without an adapter are not claimed and end provider_off, never sent", async () => {
  const items = [item(N1, "push"), item(N1, "email"), item(N1, "whatsapp")];
  const s = setup(items, { push: null, email: null, whatsapp: null });
  const r = await runDispatch(s.deps);
  assertEquals(s.store.calls.channels, [[]], "the claim still runs, with no live channel");
  assertEquals([r.claimed, r.sent], [0, 0]);
  assertEquals(s.logs, [
    "[dispatch] warning: no live push provider; push sends that fall due are recorded as provider_off (critical items wait 30 minutes), see sync_runs",
    "[dispatch] warning: no live email provider; email sends that fall due are recorded as provider_off (critical items wait 30 minutes), see sync_runs",
  ], "security L-7: a warning per expected channel that is off (WhatsApp is off by design until P3)");
  for (const ch of ["push", "email", "whatsapp"] as const) {
    assertEquals(s.store.rows.get(s.store.key(N1, ch))?.state, "provider_off", ch);
    assertEquals(s.store.rows.get(s.store.key(N1, ch))?.sentAt, null, ch);
  }
  // switching a provider on later does not send the old item: provider_off is final
  const pushNow = createMockPushSender();
  assertEquals((await runDispatch({ ...s.deps, push: pushNow })).claimed, 0);
  assertEquals(pushNow.sent.length, 0);

  // only email live: push and WhatsApp off, email claimed
  const e = setup(items, { push: null, whatsapp: null });
  await runDispatch(e.deps);
  assertEquals(e.store.calls.channels[0], ["email"]);
  assertEquals(e.logs.filter((l) => l.includes("warning")).length, 1, "only push is warned about");
  assertEquals(e.store.rows.get(e.store.key(N1, "email"))?.state, "sent");
  assertEquals(e.store.rows.get(e.store.key(N1, "push"))?.state, "provider_off");

  // no APP_URL: nothing is live even with adapters
  const noApp = setup(items, { appUrl: null });
  await runDispatch(noApp.deps);
  assertEquals(noApp.store.calls.channels, [[]]);
});

Deno.test("strict report (public.dispatch_report): a mock's success is provider_off; each report names its adapter", async () => {
  const items = [item(N1, "push"), item(N1, "email"), item(N1, "whatsapp")];
  const s = setup(items, {}, true);
  await runDispatch(s.deps);
  assertEquals(s.store.calls.reports[0].map((x) => [x.channel, x.ok, x.provider]), [
    ["push", true, "mock"],
    ["email", true, "mock"],
    ["whatsapp", true, "mock"],
  ]);
  for (const ch of ["push", "email", "whatsapp"] as const) {
    assertEquals(s.store.rows.get(s.store.key(N1, ch))?.state, "provider_off", ch);
  }
  const resend = createResendProvider({
    apiKey: "fixture-resend-key",
    from: "Kiganto OS <notifications@kigantoglobal.test>",
    fetch: () => Promise.resolve(new Response(JSON.stringify({ id: "re_fixture" }), { status: 200 })),
  });
  const live = setup([item(N2, "email")], { email: resend }, true);
  await runDispatch(live.deps);
  assertEquals(live.store.calls.reports[0][0].provider, "resend");
  assertEquals(live.store.rows.get(live.store.key(N2, "email"))?.state, "sent");
});

Deno.test("batches: claims again while full, stops at the time budget; a database error is a 500", async () => {
  const many = Array.from({ length: 5 }, (_, i) => item(`a2000000-0000-4000-8000-00000000000${i}`, "email"));
  const s = setup(many, { batchSize: 2 });
  const r = await runDispatch(s.deps);
  assertEquals([r.rounds, r.claimed, r.sent], [3, 5, 5]);
  const slow = setup(many, { batchSize: 2, budgetMs: 1000 });
  slow.deps.report = async (results) => {
    slow.clock.t += 2000;
    return await slow.store.report(results);
  };
  assertEquals((await runDispatch(slow.deps)).rounds, 1);
  const broken = setup(many, { claim: () => Promise.reject(new Error("db down")) });
  const res = await handle(await cronPost(), broken.deps);
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: "dispatch_failed" });
  assertEquals(broken.logs, ["[dispatch] run failed (database)"]);
});
