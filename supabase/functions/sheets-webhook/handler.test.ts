// deno test (from supabase/functions/sheets-webhook). No network, no database (G-12); public.sheet_touched is tested in
// supabase/tests/sheets/01_live.test.sql.
import { assert, assertEquals } from "@std/assert";
import { handle } from "./handler.ts";

const CHANNEL = "c0000000-0000-4000-8000-000000000001";
const TOKEN = "ab".repeat(32);

async function call(headers: Record<string, string>, method = "POST", touched: () => Promise<boolean> = () => Promise.resolve(true)) {
  const asked: [string, string][] = [];
  const lines: string[] = [];
  const res = await handle(new Request("https://fixture-project.example/functions/v1/sheets-webhook", { method, headers }), {
    touched: (channel, token) => {
      asked.push([channel, token]);
      return touched();
    },
    log: (line) => void lines.push(line),
  });
  return { status: res.status, body: await res.text(), asked, lines };
}
const notice = (more: Record<string, string> = {}) => ({
  "x-goog-channel-id": CHANNEL,
  "x-goog-channel-token": TOKEN,
  "x-goog-resource-state": "update",
  ...more,
});

Deno.test("Google's notice: the database is asked about the channel and its token, nothing else", async () => {
  const r = await call(notice());
  assertEquals(r.asked, [[CHANNEL, TOKEN]]);
  assertEquals([r.status, r.body, r.lines.length], [200, '{"ok":true}', 0]);
});

Deno.test("the first word on a new channel and anything that is no notice of ours ask nothing", async () => {
  const others: Record<string, string>[] = [
    notice({ "x-goog-resource-state": "sync" }),
    notice({ "x-goog-channel-id": "1 or 1=1" }),
    notice({ "x-goog-channel-token": "guess" }),
    {},
  ];
  for (const headers of others) assertEquals((await call(headers)).asked, []);
  assertEquals((await call(notice(), "GET")).status, 405);
});

Deno.test("a wrong token and a fault look the same from outside, and the log holds neither", async () => {
  const wrong = await call(notice(), "POST", () => Promise.resolve(false));
  const fault = await call(notice(), "POST", () => Promise.reject(new Error("sheet_touched failed (57014)")));
  assertEquals([wrong.status, wrong.body], [200, '{"ok":true}']);
  assertEquals([fault.status, fault.body], [200, '{"ok":true}']);
  for (const line of [...wrong.lines, ...fault.lines]) assert(!line.includes(TOKEN) && !line.includes(CHANNEL));
});
