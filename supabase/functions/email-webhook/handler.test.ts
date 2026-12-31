// deno test (from supabase/functions/email-webhook). No network and no database (G-12): events in the shape of Brevo's
// documentation, made up (../_shared/fixtures/brevo.ts). The SQL is tested in supabase/tests/delivery/10_brevo.test.sql.
import { assert, assertEquals } from "@std/assert";
import { event } from "../_shared/fixtures/brevo.ts";
import { type Failure, handle, MAX_BODY, readEvents } from "./handler.ts";

const SECRET = "fixture-webhook-token-".padEnd(40, "x"); // made up, not a credential
const ID = "a0000000-0000-4000-8000-000000000001";
const NOTE = `notification-${ID}-email`;
const MAIL = "asha.test@kigantoglobal.test";

function setup(answer: number | "down" = 0, secret: string | undefined = SECRET) {
  const rows: Failure[] = [];
  const lines: string[] = [];
  const call = (body: unknown, headers: Record<string, string> = { Authorization: `Bearer ${SECRET}` }, method = "POST") =>
    handle(
      new Request("https://fixture.functions.test/email-webhook", {
        method,
        headers,
        ...(method === "POST" ? { body: typeof body === "string" ? body : JSON.stringify(body) } : {}),
      }),
      {
        secret,
        failures: (r) => {
          if (answer === "down") return Promise.reject(new Error("database"));
          rows.push(...r);
          return Promise.resolve(answer);
        },
        log: (l) => lines.push(l),
      },
    );
  return { rows, lines, call };
}

Deno.test("only a call with our token is read; without a long enough secret nobody's is", async () => {
  const s = setup();
  const bounce = event("hard_bounce", NOTE);
  for (const headers of [{}, { Authorization: "Bearer wrong" }, { Authorization: "Bearer " }, { "x-token": SECRET }] as Record<string, string>[]) {
    assertEquals((await s.call(bounce, headers)).status, 401);
  }
  assertEquals((await s.call(null, {}, "GET")).status, 405);
  assertEquals(s.rows, []);
  for (const weak of ["short", ""]) {
    assertEquals((await setup(0, weak).call(bounce, { Authorization: `Bearer ${weak}` })).status, 401);
  }
  assertEquals((await s.call(bounce)).status, 200);
  assertEquals((await s.call(bounce, { Authorization: SECRET })).status, 200, "the token alone, as a form may send it");
  assertEquals(s.rows.length, 2);
});

Deno.test("the four ways an email does not arrive, for our own emails only; opens, clicks and the rest are dropped", () => {
  const read = (name: string, custom: string | null = NOTE) => readEvents(event(name, custom)).map((r) => `${r.kind} ${r.outcome}`);
  assertEquals(read("hard_bounce"), ["notification bounced"]);
  assertEquals(read("invalid_email", `digest-${ID}-email`), ["digest bad_address"]);
  assertEquals(read("blocked", `client-report-${ID}`), ["client-report blocked"]);
  assertEquals(read("error"), ["notification not_taken"]);
  for (const other of ["request", "delivered", "soft_bounce", "deferred", "opened", "unique_opened", "click", "spam", "unsubscribed", "toString"]) {
    assertEquals(read(other), [], other);
  }
  for (const custom of [null, "", "x", `notification-${ID}`, `client-report-${ID}-email`, `notification-${ID}-email; drop`]) {
    assertEquals(read("hard_bounce", custom), [], String(custom));
  }
  assertEquals(readEvents([event("hard_bounce", NOTE), null, "x", event("click", NOTE), event("blocked", NOTE)]).length, 2, "a list of events");
  for (const odd of [null, 1, "x", [], {}]) assertEquals(readEvents(odd), []);
});

Deno.test("handled: 200, and the log holds counts only", async () => {
  const s = setup();
  assertEquals((await s.call(event("hard_bounce", NOTE))).status, 200);
  assertEquals(s.rows, [{ kind: "notification", id: ID, outcome: "bounced", email: MAIL }]);
  assertEquals((await s.call(event("opened", NOTE))).status, 200);
  assertEquals(s.rows.length, 1);
  assert(!s.lines.join().includes(MAIL) && !s.lines.join().includes(ID), s.lines.join());
});

Deno.test("try again is a 429, the one refusal Brevo repeats: the database is down, or the send is not recorded yet", async () => {
  for (const s of [setup("down"), setup(1)]) {
    const res = await s.call(event("hard_bounce", NOTE));
    assertEquals([res.status, res.headers.get("retry-after")], [429, "600"]);
  }
});

Deno.test("bodies that are no JSON or too large are refused", async () => {
  const s = setup();
  assertEquals((await s.call("{not json")).status, 400);
  assertEquals((await s.call("x".repeat(MAX_BODY + 1))).status, 413);
  assertEquals(s.rows, []);
});
