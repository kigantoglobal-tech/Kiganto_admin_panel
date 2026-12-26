// deno test (from supabase/functions/whatsapp-webhook). No network (G-12): the payloads are written by hand after Meta's
// reference, with made-up numbers and ids. The SQL is tested in supabase/tests/triggers/client_reports.test.sql.
import { assert, assertEquals } from "@std/assert";
import { bodySignature, type Deps, handle, isStart, isStop, MAX_BODY, type StatusUpdate, type Stop } from "./handler.ts";

const APP_SECRET = "fixture-app-secret-0000000000000"; // made up, not a credential
const VERIFY = "fixture-verify-token-000000000000000"; // made up, not a credential
const URL_ = "https://fixture.functions.test/whatsapp-webhook";
const encoder = new TextEncoder();

function setup(over: Partial<Deps> = {}) {
  const updates: StatusUpdate[][] = [];
  const stops: Stop[][] = [];
  const starts: Stop[][] = [];
  const lines: string[] = [];
  const deps: Deps = {
    appSecret: APP_SECRET,
    verifyToken: VERIFY,
    updates: (rows) => (updates.push(rows), Promise.resolve(rows.length)),
    stops: (rows) => (stops.push(rows), Promise.resolve(rows.length)),
    starts: (rows) => (starts.push(rows), Promise.resolve(rows.length)),
    log: (line) => lines.push(line),
    ...over,
  };
  return { deps, updates, stops, starts, lines };
}
const payload = (value: unknown, field = "messages") => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field, value }] }] });
const text = (from: string, body: string) => ({ from, id: "wamid.in", timestamp: "1804646400", type: "text", text: { body } });
async function post(body: string, secret = APP_SECRET, headers: Record<string, string> = {}) {
  return new Request(URL_, { method: "POST", body, headers: { "x-hub-signature-256": await bodySignature(secret, encoder.encode(body)), ...headers } });
}

Deno.test("the handshake gives the challenge back only for our token", async () => {
  const { deps } = setup();
  const ask = (q: Record<string, string>) => handle(new Request(`${URL_}?${new URLSearchParams(q)}`), deps);
  const right = { "hub.mode": "subscribe", "hub.verify_token": VERIFY, "hub.challenge": "1158201444" };
  const res = await ask(right);
  assertEquals([res.status, await res.text(), res.headers.get("content-type")], [200, "1158201444", "text/plain; charset=utf-8"]);
  assertEquals((await ask({ ...right, "hub.verify_token": `${VERIFY}x` })).status, 403);
  assertEquals((await ask({ ...right, "hub.mode": "other" })).status, 403);
  assertEquals((await ask({ ...right, "hub.challenge": "<script>" })).status, 403);
  for (const verifyToken of [undefined, "short"]) {
    const req = new Request(`${URL_}?${new URLSearchParams({ ...right, "hub.verify_token": verifyToken ?? "" })}`);
    assertEquals((await handle(req, setup({ verifyToken }).deps)).status, 403);
  }
});

Deno.test("the signature is over the raw body: a change of one byte, another secret or none is refused", async () => {
  const s = setup();
  const body = JSON.stringify(payload({ messages: [text("919876543210", "STOP")] }));
  assertEquals((await handle(await post(body), s.deps)).status, 200);
  assertEquals(s.stops.length, 1);
  const signature = { "x-hub-signature-256": await bodySignature(APP_SECRET, encoder.encode(body)) };
  assertEquals((await handle(new Request(URL_, { method: "POST", body: `${body} `, headers: signature }), s.deps)).status, 401);
  assertEquals((await handle(await post(body, "another-secret-00000000000000000"), s.deps)).status, 401);
  assertEquals((await handle(new Request(URL_, { method: "POST", body }), s.deps)).status, 401);
  assertEquals((await handle(await post(body, APP_SECRET, { "x-hub-signature-256": "sha256=" }), s.deps)).status, 401);
  assertEquals((await handle(new Request(URL_, { method: "PUT", body }), s.deps)).status, 405);
  // Not set up: refused, also when signed with the empty or short text.
  for (const appSecret of [undefined, "short"]) {
    assertEquals((await handle(await post(body, appSecret ?? "x"), setup({ appSecret }).deps)).status, 401);
  }
  assertEquals(s.stops.length, 1);
});

Deno.test("too large, not JSON, not ours", async () => {
  const { deps, updates, stops } = setup();
  assertEquals((await handle(await post("x".repeat(MAX_BODY + 1)), deps)).status, 413);
  assertEquals((await handle(await post("{"), deps)).status, 400);
  for (const body of [null, [], { object: "page" }, payload({ messages: "x", statuses: [null, 1] }), payload({ messages: [text("919876543210", "STOP")] }, "account_update")]) {
    assertEquals((await handle(await post(JSON.stringify(body)), deps)).status, 200);
  }
  assertEquals([updates.length, stops.length], [0, 0]);
});

Deno.test("delivery states: only what we use, and an error only as its number", async () => {
  const { deps, updates, lines } = setup();
  const status = (id: string, over: Record<string, unknown>) => ({ id, recipient_id: "919876543210", timestamp: "1804646400", ...over });
  await handle(await post(JSON.stringify(payload({
    statuses: [
      status("wamid.1", { status: "sent" }),
      status("wamid.1", { status: "delivered" }),
      status("wamid.2", { status: "read" }),
      status("wamid.3", { status: "failed", errors: [{ code: 131026, title: "Message undeliverable" }] }),
      status("wamid.4", { status: "failed", errors: [{ code: "919876543210" }] }),
      status("wamid.5", { status: "delivered", timestamp: "yesterday" }),
    ],
  }))), deps);
  assertEquals(updates, [[
    { id: "wamid.1", status: "delivered", at: "1804646400" },
    { id: "wamid.2", status: "read", at: "1804646400" },
    { id: "wamid.3", status: "failed", at: "1804646400", code: "131026" },
    { id: "wamid.4", status: "failed", at: "1804646400" },
  ]]);
  assertEquals(lines, ["[whatsapp-webhook] updates=4 known=4 stops=0 ours=0 starts=0"]);
});

Deno.test("STOP in the ways people write it; anything else is dropped without a trace", async () => {
  for (const said of ["STOP", " stop. ", "Stop!!", "Please stop", "stop please", "UNSUBSCRIBE", "opt-out", "Opt out", "बंद करो", "band karo",
    "Stop sending me messages", "stop now", "STOP STOP", "unsubscribe me", "do not send", "Don't send me any more messages", "band kar do", "नहीं चाहिए"]) assert(isStop(said), said);
  for (const said of ["Could we stop the summer campaign today", "Stop the summer campaign for the shoes and start one for bags", "don't stop", "Thanks", "", "unstoppable", "stop ".repeat(30)]) assert(!isStop(said), said);
  const { deps, stops, lines } = setup();
  const res = await handle(await post(JSON.stringify(payload({
    messages: [
      text("919876543210", "Please call me about invoice 42"),
      text("919876543211", "Stop"),
      { from: "919876543212", id: "w", timestamp: "1804646400", type: "button", button: { payload: "STOP", text: "Stop these messages" } },
      { from: "919876543213", id: "w", timestamp: "1804646400", type: "image", image: { id: "1" } },
      text("not a number", "STOP"),
    ],
  }))), deps);
  assertEquals(res.status, 200);
  assertEquals(stops, [[{ number: "919876543211", at: "1804646400" }, { number: "919876543212", at: "1804646400" }]]);
  assert(!/invoice|9198/.test(lines.join()));
});

Deno.test("when the database does not answer, Meta is asked to send it again", async () => {
  const { deps, updates, lines } = setup({ stops: () => Promise.reject(new Error("whatsapp_stop failed (57014)")) });
  const res = await handle(await post(JSON.stringify(payload({ messages: [text("919876543210", "stop")], statuses: [] }))), deps);
  assertEquals([res.status, updates.length, lines], [500, 0, ["[whatsapp-webhook] failed (database)"]]);
});

Deno.test("START is only the plain word, and goes with its time", async () => {
  for (const said of ["START", " start. ", "Start again", "unstop", "शुरू करो"]) assert(isStart(said) && !isStop(said), said);
  for (const said of ["Start the campaign on Monday", "please restart", "stop", ""]) assert(!isStart(said), said);
  const { deps, stops, starts } = setup();
  await handle(await post(JSON.stringify(payload({
    messages: [text("919876543210", "STOP"), { ...text("919876543210", "Start"), timestamp: "1804646460" }, text("919876543211", "start the ads")],
  }))), deps);
  assertEquals(stops, [[{ number: "919876543210", at: "1804646400" }]]);
  assertEquals(starts, [[{ number: "919876543210", at: "1804646460" }]]);
});
