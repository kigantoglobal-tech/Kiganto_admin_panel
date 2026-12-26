// deno test supabase/functions/revoke-sessions/
// Mock mode: handler.ts is driven with fake dependencies. No network, no live calls (G-12).
import { assert, assertEquals, assertRejects } from "@std/assert";
import { cronSignature } from "../_shared/auth.ts";
import {
  CRON_SECRET_HEADER,
  CRON_SIGNATURE_HEADER,
  type Deps,
  handle,
  MIN_SECRET_LENGTH,
  type RevokedRow,
  sameSecret,
  withRetry,
} from "./handler.ts";

// Made-up test values, not credentials.
const SECRET = "fixture-cron-secret-".padEnd(MIN_SECRET_LENGTH + 8, "x");
const TOKEN = "fixture.jwt.value";
const NOW = 1767225600; // a fixed clock
/** A fresh x-cron-signature for revoke-sessions (or another function), made with `secret`. */
function signed(secret = SECRET, name = "revoke-sessions", t = NOW): Promise<Record<string, string>> {
  return cronSignature(secret, t, name).then((v) => ({ [CRON_SIGNATURE_HEADER]: v }));
}

const ROWS: RevokedRow[] = [
  { person_id: "a0000000-0000-4000-8000-000000000010", sessions_ended: 2 },
  { person_id: "a0000000-0000-4000-8000-000000000013", sessions_ended: 0 },
];

/** Fake dependencies that record what the handler did. */
function fake(overrides: Partial<Deps> = {}) {
  const seen = { logs: [] as string[], sweeps: 0, roleChecks: [] as string[] };
  const roleOf = overrides.roleOf ?? (() => Promise.resolve("hr"));
  const revokeExited = overrides.revokeExited ?? (() => Promise.resolve(ROWS));
  const deps: Deps = {
    cronSecret: "cronSecret" in overrides ? overrides.cronSecret : SECRET,
    roleOf: (authorization) => {
      seen.roleChecks.push(authorization);
      return roleOf(authorization);
    },
    revokeExited: () => {
      seen.sweeps += 1;
      return revokeExited();
    },
    log: (line) => {
      seen.logs.push(line);
    },
    nowS: () => NOW,
  };
  return { deps, seen };
}

function post(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost/functions/v1/revoke-sessions", {
    method: "POST",
    headers,
    body: "{}",
  });
}

Deno.test("only POST is accepted", async () => {
  const { deps, seen } = fake();
  const res = await handle(new Request("http://localhost/", { method: "GET" }), deps);
  assertEquals(res.status, 405);
  assertEquals(res.headers.get("allow"), "POST");
  assertEquals(seen.sweeps, 0);
});

Deno.test("no credentials: 401 and nothing runs", async () => {
  const { deps, seen } = fake();
  const res = await handle(post(), deps);
  assertEquals(res.status, 401);
  assertEquals(seen.sweeps, 0);
  assertEquals(seen.roleChecks.length, 0);
});

Deno.test("a fresh signature for revoke-sessions runs the sweep", async () => {
  const { deps, seen } = fake();
  const res = await handle(post(await signed()), deps);
  assertEquals(res.status, 200);
  assertEquals(await res.json(), { ok: true, people: 2, sessions_ended: 2 });
  assertEquals(seen.sweeps, 1);
});

Deno.test("the raw secret in x-cron-secret is refused, even the right one (P1-T07 security L-3)", async () => {
  const { deps, seen } = fake();
  const cases: Record<string, string>[] = [
    { [CRON_SECRET_HEADER]: SECRET },
    { [CRON_SECRET_HEADER]: SECRET, ...(await signed()) },
    { [CRON_SECRET_HEADER]: SECRET, Authorization: `Bearer ${TOKEN}` },
  ];
  for (const headers of cases) {
    const res = await handle(post(headers), deps);
    assertEquals(res.status, 401);
  }
  assertEquals(seen.sweeps, 0);
  assertEquals(seen.roleChecks.length, 0);
});

Deno.test("a signature for another function, with another secret, or too old: 401", async () => {
  const { deps, seen } = fake();
  for (const headers of [await signed(SECRET, "dispatch"), await signed(`${SECRET}y`), await signed(SECRET, "revoke-sessions", NOW - 61),
                         await signed(SECRET, "revoke-sessions", NOW + 31), { [CRON_SIGNATURE_HEADER]: "t=1,v1=00" }]) {
    const res = await handle(post({ ...headers, Authorization: `Bearer ${TOKEN}` }), deps);
    assertEquals(res.status, 401, JSON.stringify(headers));
  }
  assertEquals(seen.sweeps, 0);
  assertEquals(seen.roleChecks.length, 0, "a bearer token beside a bad signature does not help");
});

Deno.test("no or short configured secret disables the cron route (fail closed)", async () => {
  for (const configured of [undefined, "", "short-secret"]) {
    const { deps, seen } = fake({ cronSecret: configured });
    const res = await handle(post(await signed(configured || "x")), deps);
    assertEquals(res.status, 401, `configured secret: ${String(configured)}`);
    assertEquals(seen.sweeps, 0);
  }
});

Deno.test("a signed-in HR person runs the sweep", async () => {
  const { deps, seen } = fake();
  const res = await handle(post({ Authorization: `Bearer ${TOKEN}` }), deps);
  assertEquals(res.status, 200);
  assertEquals(seen.sweeps, 1);
  assertEquals(seen.roleChecks, [`Bearer ${TOKEN}`]);
});

Deno.test("founder and business head may run it too", async () => {
  for (const role of ["founder", "business_head"]) {
    const { deps } = fake({ roleOf: () => Promise.resolve(role) });
    const res = await handle(post({ Authorization: `Bearer ${TOKEN}` }), deps);
    assertEquals(res.status, 200, role);
  }
});

Deno.test("other roles: 403 and nothing runs", async () => {
  for (const role of ["employee", "team_lead", "portal_admin", "finance"]) {
    const { deps, seen } = fake({ roleOf: () => Promise.resolve(role) });
    const res = await handle(post({ Authorization: `Bearer ${TOKEN}` }), deps);
    assertEquals(res.status, 403, role);
    assertEquals(seen.sweeps, 0, role);
  }
});

Deno.test("an invalid token, or an unlinked or exited person: 401", async () => {
  const { deps, seen } = fake({ roleOf: () => Promise.resolve(null) });
  const res = await handle(post({ Authorization: `Bearer ${TOKEN}` }), deps);
  assertEquals(res.status, 401);
  assertEquals(seen.sweeps, 0);
});

Deno.test("a malformed Authorization header: 401 without a role check", async () => {
  for (const value of ["Basic abc", "Bearer", "Bearer two parts", TOKEN]) {
    const { deps, seen } = fake();
    const res = await handle(post({ Authorization: value }), deps);
    assertEquals(res.status, 401, value);
    assertEquals(seen.roleChecks.length, 0, value);
  }
});

Deno.test("the role check failing: 503, nothing runs", async () => {
  const { deps, seen } = fake({ roleOf: () => Promise.reject(new Error("network down")) });
  const res = await handle(post({ Authorization: `Bearer ${TOKEN}` }), deps);
  assertEquals(res.status, 503);
  assertEquals(seen.sweeps, 0);
});

Deno.test("the sweep failing: 500 with a generic body", async () => {
  const { deps } = fake({ revokeExited: () => Promise.reject(new Error("db said: secret detail")) });
  const res = await handle(post(await signed()), deps);
  assertEquals(res.status, 500);
  assertEquals(await res.json(), { error: "revoke_failed" });
});

Deno.test("logs never hold the secret or the token", async () => {
  const { deps, seen } = fake();
  await handle(post(await signed()), deps);
  await handle(post({ Authorization: `Bearer ${TOKEN}` }), deps);
  await handle(post({ [CRON_SECRET_HEADER]: SECRET }), deps);
  assert(seen.logs.length >= 2);
  for (const line of seen.logs) {
    assert(!line.includes(SECRET), line);
    assert(!line.includes(TOKEN), line);
    assert(!line.includes("@"), line); // no email addresses
  }
});

Deno.test("an idempotent second run reports nothing new", async () => {
  let calls = 0;
  const { deps } = fake({
    revokeExited: () => {
      calls += 1;
      return Promise.resolve(
        calls === 1 ? [{ person_id: "a0000000-0000-4000-8000-000000000010", sessions_ended: 1 }] : [],
      );
    },
  });
  const first = await handle(post(await signed()), deps);
  const second = await handle(post(await signed()), deps);
  assertEquals(await first.json(), { ok: true, people: 1, sessions_ended: 1 });
  assertEquals(await second.json(), { ok: true, people: 0, sessions_ended: 0 });
});

Deno.test("sameSecret compares exactly", async () => {
  assert(await sameSecret(SECRET, SECRET));
  assert(!(await sameSecret(SECRET, `${SECRET} `)));
  assert(!(await sameSecret("", SECRET)));
});

Deno.test("withRetry: three tries with backoff, then the last error", async () => {
  const waits: number[] = [];
  let tries = 0;
  await assertRejects(
    () =>
      withRetry(
        () => {
          tries += 1;
          return Promise.reject(new Error(`fail ${tries}`));
        },
        { sleep: (ms) => (waits.push(ms), Promise.resolve()) },
      ),
    Error,
    "fail 3",
  );
  assertEquals(tries, 3);
  assertEquals(waits, [500, 1000]);
});

Deno.test("withRetry: stops at the first success and passes a timeout signal", async () => {
  let tries = 0;
  let sawSignal = false;
  const value = await withRetry(
    (signal) => {
      tries += 1;
      sawSignal = signal instanceof AbortSignal;
      return tries < 2 ? Promise.reject(new Error("once")) : Promise.resolve("ok");
    },
    { sleep: () => Promise.resolve() },
  );
  assertEquals(value, "ok");
  assertEquals(tries, 2);
  assert(sawSignal);
});
