import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  PUSH_ENDPOINT_MAX,
  PUSH_HOSTS,
  pushEndpointAllowed,
} from "./push-endpoint";

const root = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
);
const read = (...parts: string[]) => readFileSync(join(root, ...parts), "utf8");

/** The endpoints the generated pgTAP file (spec/spec.py) inserts, with the answer the database gives. */
function databaseCases(): { endpoint: string; allowed: boolean }[] {
  const sql = read("supabase", "tests", "schema", "02_push_endpoint.test.sql");
  const out: { endpoint: string; allowed: boolean }[] = [];
  const re =
    /select (lives_ok|throws_ok)\(\$\$ insert into pg_temp\.spec_push \(endpoint\) values \('((?:[^']|'')*)'\) \$\$/g;
  for (const m of sql.matchAll(re))
    out.push({
      endpoint: m[2].replace(/''/g, "'"),
      allowed: m[1] === "lives_ok",
    });
  return out;
}

describe("push endpoint allowlist (security review M2)", () => {
  it("is the same list as spec/push_hosts.json (the database check)", () => {
    const spec = JSON.parse(read("spec", "push_hosts.json")) as {
      hosts: string[];
      max_length: number;
    };
    expect([...PUSH_HOSTS]).toEqual(spec.hosts);
    expect(PUSH_ENDPOINT_MAX).toBe(spec.max_length);
  });

  it("is the same list as dispatch (supabase/functions/_shared/webpush.ts PUSH_HOSTS)", () => {
    const source = read("supabase", "functions", "_shared", "webpush.ts");
    const block = /export const PUSH_HOSTS[^=]*=\s*\[([^\]]*)\]/.exec(source);
    expect(block).not.toBeNull();
    const hosts = [...(block?.[1] ?? "").matchAll(/"([^"]+)"/g)].map(
      (m) => m[1],
    );
    expect(hosts).toEqual([...PUSH_HOSTS]);
  });

  it("gives the database's answer for every endpoint its pin test tries", () => {
    const cases = databaseCases();
    expect(cases.length).toBeGreaterThan(20);
    expect(cases.some((c) => !c.allowed)).toBe(true);
    for (const c of cases)
      expect([
        c.endpoint.slice(0, 60),
        pushEndpointAllowed(c.endpoint),
      ]).toEqual([c.endpoint.slice(0, 60), c.allowed]);
  });

  it.each([
    [
      "a real FCM endpoint",
      "https://fcm.googleapis.com/fcm/send/abc:APA91b",
      true,
    ],
    [
      "Mozilla autopush",
      "https://updates.push.services.mozilla.com/wpush/v2/gAAA",
      true,
    ],
    ["Apple", "https://web.push.apple.com/QGx", true],
    [
      "WNS with a query",
      "https://wns2-par02p.notify.windows.com/w/?token=BQY",
      true,
    ],
    ["a newline", "https://fcm.googleapis.com/fcm/send/a\nb", false],
    ["a tab", "https://fcm.googleapis.com/fcm/\tsend", false],
    ["not a string", 42, false],
    ["empty", "", false],
  ])("%s", (_name, value, want) => {
    expect(pushEndpointAllowed(value)).toBe(want);
  });
});
