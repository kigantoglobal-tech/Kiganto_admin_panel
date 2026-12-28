// deno test (from supabase/functions/daily-client-report). No network and nothing is sent (G-12): the database is a fake
// that hands each message out once, email is the mock or a fake fetch, and WhatsApp's answers are written by hand from
// its reference. The SQL itself is tested in supabase/tests/triggers/client_reports.test.sql.
import { assert, assertEquals } from "@std/assert";
import { CRON_SIGNATURE_HEADER, cronSignature } from "../_shared/auth.ts";
import { createMockEmailProvider, createResendProvider, type EmailProvider } from "../_shared/email.ts";
import type { Finish, Started } from "../_shared/runner.ts";
import { Secret } from "../_shared/vault.ts";
import { type ClaimedReport, type Deps, handle, type ReportResult, runReports, whatsAppLine } from "./handler.ts";
import { type ReportData, reportEmail, reportParams, RESULTS_MAX } from "./render.ts";

const SECRET = "fixture-cron-secret-".padEnd(40, "x"); // made up, not a credential
const TOKEN = "fixture-whatsapp-token-0000"; // made up, not a credential

const data: ReportData = {
  v: 1,
  kind: "daily",
  brand: "Demo & Sons",
  period: "Tuesday, 9 March 2027",
  sections: [
    {
      key: "meta",
      title: "Meta Ads",
      rows: [{ label: "Spend", text: "₹1,25,001" }, { label: "Leads", text: "40", change: "12% more than in February" }],
    },
    { key: "google", title: "Google Ads", note: "Not available yet.", rows: [] },
    { key: "top_ads", title: "Top ads by spend, last 28 days", rows: [{ label: '<img src=x onerror="a()"> https://evil.example', text: "₹50,000" }] },
  ],
  notes: ["Meta counts a lead within 7 days of a click."],
  manager: { name: "Asha Rao", email: "asha@kigantoglobal.test" },
};

const item = (id: string, over: Partial<ClaimedReport> = {}): ClaimedReport => ({
  delivery_id: id,
  attempt: 1,
  channel: "email",
  address: `${id}@client.test`,
  contact_name: "Dev Fixture",
  kind: "daily",
  revision: 1,
  data,
  summary: null,
  ...over,
});

/** Each message is handed out once, and only on the channels asked for. */
function store(items: ClaimedReport[]) {
  const left = [...items];
  const results: ReportResult[] = [];
  const asked: string[][] = [];
  const claim = (channels: string[], limit: number) => {
    asked.push(channels);
    const out: ClaimedReport[] = [];
    for (let i = 0; i < left.length && out.length < limit;) {
      const [one] = left.splice(i, 1);
      if (channels.includes(one.channel)) out.push(one);
    }
    return Promise.resolve(out);
  };
  const report = (r: ReportResult[]) => {
    results.push(...r);
    return Promise.resolve(r.length);
  };
  return { claim, report, results, asked };
}

const deps = (s: ReturnType<typeof store>, over: Partial<Deps> = {}): Deps & { lines: string[] } => {
  const lines: string[] = [];
  return { cronSecret: SECRET, claim: s.claim, report: s.report, email: null, whatsapp: null, log: (l) => lines.push(l), lines, ...over };
};

/** A WhatsApp connection whose HTTP answers are given; records requests and how the run was closed. */
function whatsApp(answers: (() => Response | Promise<Response>)[], started: Partial<Extract<Started, { state: "started" }>> | "busy" = {}) {
  const requests: { url: string; init: RequestInit }[] = [];
  const finished: Finish[] = [];
  const starts: string[] = [];
  const line = whatsAppLine({
    connections: () => Promise.resolve([{ id: "c1", ready: true }]),
    start: (_id, job) => {
      starts.push(job);
      return Promise.resolve(
        started === "busy"
          ? { state: "busy" }
          : { state: "started", runId: "r1", accountRef: "109876543210", resume: null, lastComplete: null, ...started },
      );
    },
    secret: () => Promise.resolve(new Secret(TOKEN)),
    finish: (_run, f) => {
      finished.push(f);
      return Promise.resolve(true);
    },
  }, async (url, init) => {
    requests.push({ url, init });
    return await answers[Math.min(requests.length, answers.length) - 1]();
  });
  return { line, requests, finished, starts };
}
const accepted = (id: string) => () => Response.json({ messaging_product: "whatsapp", messages: [{ id, message_status: "accepted" }] });
const refused = (code: number, status = 400) => () => Response.json({ error: { message: `text with ${TOKEN}`, code } }, { status });
const wa = (id: string) => item(id, { channel: "whatsapp", address: "919876543210" });

Deno.test("only the signed call of the database is taken", async () => {
  const s = store([item("a")]);
  const email = createMockEmailProvider();
  const d = deps(s, { email });
  const url = "https://fixture.functions.test/daily-client-report";
  assertEquals((await handle(new Request(url, { method: "POST" }), d)).status, 401);
  assertEquals((await handle(new Request(url), d)).status, 405);
  const t = Math.floor(Date.now() / 1000);
  const other = { [CRON_SIGNATURE_HEADER]: await cronSignature(SECRET, t, "dispatch") };
  assertEquals((await handle(new Request(url, { method: "POST", headers: other }), d)).status, 401);
  assertEquals(email.sent.length, 0);
  const ours = { [CRON_SIGNATURE_HEADER]: await cronSignature(SECRET, t, "daily-client-report") };
  const res = await handle(new Request(url, { method: "POST", headers: ours }), d);
  assertEquals(await res.json(), { ok: true, claimed: 1, sent: 1, retry: 0, failed: 0 });
  assertEquals(email.sent.length, 1);
});

Deno.test("LIVE_CALLS off: nothing is sent, and the database is asked to record what was due", async () => {
  const s = store([item("a"), wa("b")]);
  const d = deps(s);
  assertEquals(await runReports(d), { claimed: 0, sent: 0, retry: 0, failed: 0 });
  assertEquals(s.asked, [[]]);
  assertEquals(s.results, []);
});

Deno.test("a run that comes twice, or two at once, sends each message once", async () => {
  const s = store(Array.from({ length: 45 }, (_, i) => item(`m${i}`)));
  const email = createMockEmailProvider();
  await Promise.all([runReports(deps(s, { email })), runReports(deps(s, { email }))]);
  await runReports(deps(s, { email }));
  assertEquals(new Set(email.sent.map((m) => m.to)).size, 45);
  assertEquals(email.sent.length, 45);
  assertEquals(s.results.length, 45);
});

Deno.test("a message nobody answered for is not tried again, except where the service can tell a repeat", async () => {
  const lost: EmailProvider = { name: "gmail", send: () => Promise.resolve({ ok: false, retry: true, detail: "timeout" }) };
  const s = store([item("a")]);
  await runReports(deps(s, { email: lost }));
  assertEquals(s.results, [{ delivery_id: "a", attempt: 1, ok: false, retry: false, detail: "no_answer", provider: "gmail" }]);

  const keys: string[] = [];
  const resend = createResendProvider({
    apiKey: "fixture",
    from: "reports@kigantoglobal.test",
    fetch: (_url, init) => {
      keys.push(new Headers(init.headers).get("Idempotency-Key") ?? "");
      return Promise.reject(new TypeError("fetch failed"));
    },
  });
  const r = store([item("a")]);
  await runReports(deps(r, { email: resend }));
  assertEquals([r.results[0].retry, r.results[0].detail, keys], [true, "network", ["client-report-a"]]);

  const busy = store([item("a")]);
  await runReports(deps(busy, { email: { name: "gmail", send: () => Promise.resolve({ ok: false, retry: true, detail: "http_429" }) } }));
  assertEquals([busy.results[0].retry, busy.results[0].detail], [true, "http_429"]);
});

Deno.test("a gateway's 502 or 504 is no answer, except with Resend (Brevo was asked twice by then)", async () => {
  for (const [name, status, retry, detail] of [
    ["gmail", 502, false, "no_answer"],
    ["gmail", 504, false, "no_answer"],
    ["gmail", 503, true, "http_503"],
    ["brevo", 502, false, "no_answer"],
    ["brevo", 503, true, "http_503"],
    ["resend", 502, true, "http_502"],
    ["resend", 504, true, "http_504"],
  ] as const) {
    const s = store([item("a")]);
    await runReports(deps(s, { email: { name, send: () => Promise.resolve({ ok: false, retry: true, detail: `http_${status}` }) } }));
    assertEquals([name, status, s.results[0].retry, s.results[0].detail], [name, status, retry, detail]);
  }
});

Deno.test("WhatsApp: the approved template only, the token in the header only, one recorded run", async () => {
  const w = whatsApp([accepted("wamid.1"), accepted("wamid.2")]);
  const s = store([wa("a"), wa("b")]);
  const d = deps(s, { whatsapp: w.line, concurrency: 1 });
  assertEquals(await runReports(d), { claimed: 2, sent: 2, retry: 0, failed: 0 });
  assertEquals(w.starts, ["whatsapp.client_reports"]);
  assertEquals(w.requests[0].url, "https://graph.facebook.com/v26.0/109876543210/messages");
  assertEquals(new Headers(w.requests[0].init.headers).get("Authorization"), `Bearer ${TOKEN}`);
  assertEquals(w.requests[0].init.redirect, "error");
  const body = JSON.parse(String(w.requests[0].init.body));
  assertEquals([body.to, body.type, body.template.name, body.template.language], ["919876543210", "template", "daily_report", { code: "en" }]);
  assertEquals(body.template.components[0].parameters.map((p: { text: string }) => p.text), [
    "Dev Fixture",
    "Demo & Sons",
    "Tuesday, 9 March 2027",
    "Meta Ads: Spend ₹1,25,001, Leads 40. Google Ads: Not available yet.",
    "Asha Rao",
  ]);
  assertEquals(s.results.map((r) => [r.ok, r.provider, r.message_id]), [[true, "whatsapp_cloud", "wamid.1"], [true, "whatsapp_cloud", "wamid.2"]]);
  assertEquals([w.finished.length, w.finished[0].status, w.finished[0].counts.rows_upserted, w.finished[0].error], [1, "ok", 2, null]);
  assert(!d.lines.join().includes("wamid") && !d.lines.join().includes("9198"));
});

Deno.test("WhatsApp is opened only when a message needs it", async () => {
  const w = whatsApp([accepted("x")]);
  const s = store([item("a")]);
  await runReports(deps(s, { email: createMockEmailProvider(), whatsapp: w.line }));
  assertEquals([s.asked[0], w.starts.length, w.finished.length], [["email", "whatsapp"], 0, 0]);
});

Deno.test("WhatsApp's refusals: later, for good, and a refused token stops the rest", async () => {
  for (const [answer, retry, detail] of [
    [refused(130429), true, "graph.130429"],
    [refused(131026), false, "graph.131026"],
    // A server error: the message may have gone out, so nobody repeats it by itself.
    [refused(131000, 500), false, "no_answer"],
    [refused(131016, 500), true, "graph.131016"],
    [() => new Response("oops", { status: 502 }), false, "no_answer"],
    [() => new Response("oops", { status: 504 }), false, "no_answer"],
    [() => new Response("slow down", { status: 429 }), true, "http_429"],
    [() => Promise.reject(new TypeError("fetch failed")), false, "no_answer"],
  ] as [() => Response | Promise<Response>, boolean, string][]) {
    const s = store([wa("a")]);
    await runReports(deps(s, { whatsapp: whatsApp([answer]).line }));
    assertEquals([s.results[0].ok, s.results[0].retry, s.results[0].detail], [false, retry, detail]);
  }
  const w = whatsApp([refused(190, 401)]);
  const s = store([wa("a"), wa("b")]);
  const d = deps(s, { whatsapp: w.line, concurrency: 1 });
  await runReports(d);
  assertEquals([w.requests.length, s.results.map((r) => r.detail)], [1, ["graph.190", "graph.190"]]);
  assertEquals([w.finished[0].status, w.finished[0].connectionStatus, w.finished[0].error], ["failed", "token_expired", "graph.190"]);
  assert(!JSON.stringify([s.results, w.finished, d.lines]).includes(TOKEN));
});

Deno.test("WhatsApp taken by another run waits; a connection without a number id sends nothing", async () => {
  const busy = store([wa("a")]);
  await runReports(deps(busy, { whatsapp: whatsApp([accepted("x")], "busy").line }));
  assertEquals([busy.results[0].retry, busy.results[0].detail], [true, "busy"]);
  const w = whatsApp([accepted("x")], { accountRef: null });
  const s = store([wa("a")]);
  await runReports(deps(s, { whatsapp: w.line }));
  assertEquals([w.requests.length, s.results[0].detail, w.finished[0].error], [0, "token_missing", "token_missing"]);
});

Deno.test("the email: the same words, escaped, no link, nothing about the panel", () => {
  const mail = reportEmail({ data, summary: "Leads grew.\n<b>Next</b>: a new reel & more", contactName: "Dev\r\nBcc: x@evil.example", corrected: false });
  assertEquals(mail.subject, "Daily ads report for Demo & Sons, Tuesday, 9 March 2027");
  assert(mail.html.includes("Demo &amp; Sons") && mail.html.includes("&lt;b&gt;Next&lt;/b&gt;: a new reel &amp; more") && mail.html.includes("Leads grew.<br>"));
  assert(mail.html.includes("&lt;img src=x onerror=&quot;a()&quot;&gt; https://evil.example"));
  assert(!/<a |<img|href=|src="/i.test(mail.html));
  for (const text of [mail.html, mail.text]) {
    assert(!/kiganto os|inbox|settings|panel/i.test(text));
    for (const part of ["₹1,25,001", "12% more than in February", "Not available yet.", "Asha Rao", "asha@kigantoglobal.test"]) assert(text.includes(part), part);
  }
  assert(mail.text.includes("Hello Dev Bcc: x@evil.example,"));
  assertEquals(reportEmail({ data, summary: null, contactName: "Dev", corrected: true }).subject.slice(0, 11), "Corrected: ");
  assert(!reportEmail({ data, summary: "  \n ", contactName: "Dev", corrected: false }).text.includes("What this means"));
});

Deno.test("the WhatsApp text says what the numbers leave out", () => {
  const note = "Another ad account is not connected yet, so it is not counted here.";
  const rows = Array.from({ length: 80 }, (_, i) => ({ label: `Line ${i}`, text: "₹1,25,001" }));
  const said = (r: typeof rows) => reportParams({ data: { ...data, sections: [{ key: "meta", title: "Meta Ads", rows: r, note }] }, contactName: "Dev" })[3];
  assertEquals(said(rows.slice(0, 1)), `Meta Ads: Line 0 ₹1,25,001. ${note}`);
  assert(said(rows).length <= RESULTS_MAX && said(rows).endsWith(`₹1,25,001. ${note}`));
});

Deno.test("the WhatsApp text leaves whole lines out, and never cuts a number", () => {
  const long: ReportData = { ...data, manager: null, sections: [{ key: "meta", title: "Meta Ads", rows: Array.from({ length: 80 }, (_, i) => ({ label: `Line ${i}`, text: "₹1,25,001" })) }] };
  const params = reportParams({ data: long, contactName: "Dev" });
  assert(params[3].length <= RESULTS_MAX && params[3].endsWith("₹1,25,001."));
  assertEquals(params[4], "Kiganto");
  assertEquals(reportParams({ data: { ...data, sections: [] }, contactName: "Dev" })[3], "Not available");
});
