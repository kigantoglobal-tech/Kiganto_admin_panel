// deno test (from supabase/functions/digest). Mock mode: a fake store with the rules of
// public.digest_claim (one digest a day; a stamped one is never claimed again) and the mock email
// provider. No network (G-12). The SQL is tested in supabase/tests/delivery/03_digest.test.sql.
import { assert, assertEquals } from "@std/assert";
import { CRON_SECRET_HEADER, CRON_SIGNATURE_HEADER, cronSignature, MIN_SECRET_LENGTH } from "../_shared/auth.ts";
import { createMockEmailProvider, type EmailProvider } from "../_shared/email.ts";
import { type ClaimedDigest, type Deps, type DigestReport, handle, runDigest } from "./handler.ts";

const SECRET = "fixture-cron-secret-".padEnd(MIN_SECRET_LENGTH + 8, "x"); // made-up, not a credential
const APP = "https://os.kigantoglobal.test";
const D1 = "a3000000-0000-4000-8000-000000000001";

const SECTIONS = [
  {
    key: "remarks_waiting",
    count: 1,
    items: [{ label: "KG-1001 · Draft the January content calendar", link: "/tasks/KG-1001?thread=t1", overdue: true }],
  },
  { key: "reviews_waiting", count: 1, items: [{ label: "KG-1002 · Edit the launch reel", link: "/tasks/KG-1002", overdue: false }] },
];

function fakeStore(digests: Omit<ClaimedDigest, "attempt">[]) {
  const rows = new Map<string, { state: string; attempts: number }>();
  const reports: DigestReport[][] = [];
  // Same rule as public.digest_claim: with email not live nothing is claimed; due digests end provider_off.
  const claim = (limit: number, emailLive: boolean): Promise<ClaimedDigest[]> => {
    const out: ClaimedDigest[] = [];
    for (const d of digests) {
      const r = rows.get(d.notification_id) ?? { state: "new", attempts: 0 };
      if (!(r.state === "new" || r.state === "waiting") || out.length >= limit) continue;
      if (!emailLive) {
        r.state = "provider_off";
        rows.set(d.notification_id, r);
        continue;
      }
      r.state = "sending";
      r.attempts += 1;
      rows.set(d.notification_id, r);
      out.push({ ...d, attempt: r.attempts });
    }
    return Promise.resolve(out);
  };
  const report = (results: DigestReport[]): Promise<number> => {
    reports.push(results);
    let n = 0;
    for (const res of results) {
      const r = rows.get(res.notification_id);
      if (!r || r.state !== "sending" || r.attempts !== res.attempt) continue;
      r.state = res.ok ? "sent" : res.retry && res.attempt < 4 ? "waiting" : "failed";
      n += 1;
    }
    return Promise.resolve(n);
  };
  return { rows, reports, claim, report };
}

function setup(over: Partial<Deps> = {}, digests: Omit<ClaimedDigest, "attempt">[] = [digest()]) {
  const store = fakeStore(digests);
  const email = createMockEmailProvider();
  const logs: string[] = [];
  const deps: Deps = { cronSecret: SECRET, claim: store.claim, report: store.report, email, appUrl: APP, log: (l) => logs.push(l), ...over };
  return { store, email, logs, deps };
}

function digest(extra: Partial<ClaimedDigest> = {}): Omit<ClaimedDigest, "attempt"> {
  return {
    notification_id: D1,
    recipient_id: "a0000000-0000-4000-8000-000000000010",
    email: "asha.test@kigantoglobal.test",
    display_name: "Asha T.",
    digest_date: "2026-12-24",
    title: "Your morning digest: 1 remark waiting, 1 review waiting",
    sections: SECTIONS,
    ...extra,
  };
}

/** A POST as pg_cron sends it (signed now for digest), or with the given headers instead. */
const cron = async (headers?: Record<string, string>) =>
  new Request("http://localhost/functions/v1/digest", {
    method: "POST",
    headers: headers ?? { [CRON_SIGNATURE_HEADER]: await cronSignature(SECRET, Math.floor(Date.now() / 1000), "digest") },
    body: "{}",
  });

Deno.test("digest: refused without a fresh signature for digest", async () => {
  const s = setup();
  assertEquals((await handle(await cron({}), s.deps)).status, 401);
  assertEquals((await handle(await cron({ Authorization: "Bearer fixture.jwt" }), s.deps)).status, 401);
  // P1-T07 (P1-T12 security L-1): the secret itself is no longer accepted, nor dispatch's signature
  assertEquals((await handle(await cron({ [CRON_SECRET_HEADER]: SECRET }), s.deps)).status, 401);
  const dispatchSig = await cronSignature(SECRET, Math.floor(Date.now() / 1000), "dispatch");
  assertEquals((await handle(await cron({ [CRON_SIGNATURE_HEADER]: dispatchSig }), s.deps)).status, 401);
  assertEquals(s.email.sent.length, 0);
});

Deno.test("digest twice: one email, stamped; the second run sends nothing", async () => {
  const s = setup();
  const a = await handle(await cron(), s.deps);
  assertEquals(await a.json(), { ok: true, claimed: 1, sent: 1, retry: 0, failed: 0, reported: 1 });
  const b = await handle(await cron(), s.deps);
  assertEquals(await b.json(), { ok: true, claimed: 0, sent: 0, retry: 0, failed: 0, reported: 0 });
  assertEquals(s.email.sent.length, 1);
  assertEquals(s.store.rows.get(D1)?.state, "sent");
  assertEquals(s.store.reports[0], [
    { notification_id: D1, channel: "email", attempt: 1, ok: true, retry: false, detail: "mock", provider: "mock" },
  ]);
});

Deno.test("digest with email off (QA D1, security L-7): claims with email not live, sends nothing, warns", async () => {
  const flags: boolean[] = [];
  const s = setup({ email: null });
  s.deps.claim = (limit, emailLive) => {
    flags.push(emailLive);
    return s.store.claim(limit, emailLive);
  };
  assertEquals(await (await handle(await cron(), s.deps)).json(), { ok: true, claimed: 0, sent: 0, retry: 0, failed: 0, reported: 0 });
  assertEquals(flags, [false], "one claim, telling the database email is not live");
  assertEquals([...s.store.rows.values()].map((r) => r.state), ["provider_off"], "the due digest is recorded provider_off");
  assertEquals(s.store.reports.length, 0);
  assertEquals(s.logs[0], "[digest] warning: no live email provider; due digests are recorded as provider_off, see sync_runs");
  const noApp = setup({ appUrl: null });
  assertEquals((await runDigest(noApp.deps)).claimed, 0);
  assertEquals(noApp.email.sent.length, 0);
  assertEquals(noApp.logs.length, 1, "the warning");
  // a live run logs no warning
  const live = setup();
  await handle(await cron(), live.deps);
  assertEquals(live.logs.some((l) => l.includes("warning")), false);
});

Deno.test("digest email: subject, sections and absolute links; key per digest", async () => {
  const s = setup();
  await runDigest(s.deps);
  const mail = s.email.sent[0];
  assertEquals(mail.subject, "Your morning digest: 1 remark waiting, 1 review waiting");
  assertEquals(mail.idempotencyKey, `digest-${D1}-email`);
  assert(mail.text.includes("Remarks waiting for you (1)"));
  assert(mail.text.includes(`(overdue): ${APP}/tasks/KG-1001?thread=t1`));
  assert(mail.text.includes("Work waiting for your review (1)"));
  assert(mail.html.includes(`href="${APP}/tasks/KG-1002"`));
});

Deno.test("digest: a retryable failure is retried on the next run, then sent once", async () => {
  let n = 0;
  const flaky: EmailProvider = {
    name: "mock",
    send: () => Promise.resolve(++n === 1 ? { ok: false, retry: true, detail: "http_429" } : { ok: true, retry: false, detail: null }),
  };
  const s = setup({ email: flaky });
  assertEquals((await runDigest(s.deps)).retry, 1);
  assertEquals((await runDigest(s.deps)).sent, 1);
  assertEquals((await runDigest(s.deps)).claimed, 0);
  assertEquals(n, 2);
});

Deno.test("digest: no address or no sections is not sent; a database error is a 500", async () => {
  const s = setup({}, [digest({ email: null }), digest({ notification_id: "a3000000-0000-4000-8000-000000000002", sections: [] })]);
  const r = await runDigest(s.deps);
  assertEquals([r.claimed, r.sent, r.failed], [2, 0, 2]);
  assertEquals(s.store.reports[0].map((x) => x.detail), ["no_address", "nothing"]);
  assertEquals(s.email.sent.length, 0);
  const broken = setup({ claim: () => Promise.reject(new Error("db down")) });
  assertEquals((await handle(await cron(), broken.deps)).status, 500);
});
