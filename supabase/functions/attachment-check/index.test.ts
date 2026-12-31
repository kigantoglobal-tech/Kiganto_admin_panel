// The real index.ts (P5-CHAT review, finding 1: handler.test.ts puts a stand-in in its place, so nobody saw that it asked
// for files of remarks only). The Data API and Storage are stand-ins here: they obey the filters of each request, and the
// caller reads only their own rows, as RLS has it. No network: this runs without --allow-net.
import { assertEquals } from "@std/assert";

const T1 = "09000000-0000-4000-8000-000000000001";
const T2 = "09000000-0000-4000-8000-000000000002";
const F = "0a000000-0000-4000-8000-000000000001";
const PDF = "%PDF-1.7\nhello";
const CALLER = "Bearer caller.of.test";

interface Row {
  record_type: string;
  storage_path: string;
  name: string;
  mime: string;
  checked_mime: string | null;
  /** RLS: the caller of the test sees it. */
  mine: boolean;
}
let rows: Row[] = [];
let bytes = PDF;
let calls: string[] = [];

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function standIn(input: Request | URL | string, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const url = new URL(req.url);
  const service = req.headers.get("Authorization") !== CALLER;
  if (url.pathname.startsWith("/storage/")) {
    calls.push(`${service ? "service" : "caller"} ${req.method} storage`);
    return req.method === "DELETE" ? json([]) : new Response(bytes, { status: 206 });
  }
  const hit = rows.filter((row) =>
    (service || row.mine) &&
    [...url.searchParams].every(([key, value]) => {
      if (!(key in row)) return true;
      const is = row[key as keyof Row];
      return value === "is.null" ? is === null : value === `eq.${is}`;
    })
  );
  calls.push(`${service ? "service" : "caller"} ${req.method} ${url.searchParams.get("record_type")}: ${hit.length}`);
  if (req.method !== "PATCH") return json(hit);
  const change = await req.json();
  for (const row of hit) Object.assign(row, change);
  return new Response(null, { status: 204 });
}

let serve: (req: Request) => Response | Promise<Response> = () => {
  throw new Error("index.ts did not start");
};
Deno.env.set("SUPABASE_URL", "http://api.test");
Deno.env.set("SUPABASE_ANON_KEY", "anon-of-the-test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-of-the-test");
Object.defineProperty(globalThis, "fetch", { value: standIn, configurable: true, writable: true });
Object.defineProperty(Deno, "serve", { value: (handler: typeof serve) => (serve = handler), configurable: true, writable: true });
await import("./index.ts");

const file = (kind: string, of = T1, over: Partial<Row> = {}): Row => ({
  record_type: kind,
  storage_path: `${kind}/${of}/${F}/plan.pdf`,
  name: "plan.pdf",
  mime: "application/pdf",
  checked_mime: null,
  mine: true,
  ...over,
});
async function check(path: string): Promise<number> {
  calls = [];
  const res = await serve(new Request("http://fn/attachment-check", { method: "POST", headers: { Authorization: CALLER }, body: JSON.stringify({ path }) }));
  await res.body?.cancel();
  return res.status;
}
// The client's time limits run on after the stand-in answered.
const test = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

for (const kind of ["thread", "chat"]) {
  test(`index.ts, ${kind}: the row is read as the caller and confirmed by the service, each by its own kind`, async () => {
    rows = [file("thread"), file("chat")];
    assertEquals(await check(`${kind}/${T1}/${F}/plan.pdf`), 200);
    assertEquals(rows.map((r) => [r.record_type, r.checked_mime]), [["thread", kind === "thread" ? "application/pdf" : null], ["chat", kind === "chat" ? "application/pdf" : null]]);
    assertEquals(calls, [`caller GET eq.${kind}: 1`, "caller GET storage", `service PATCH eq.${kind}: 1`]);
  });

  test(`index.ts, ${kind}: bytes that are something else are taken away, and nothing is confirmed`, async () => {
    rows = [file(kind)];
    bytes = "<!doctype html><script>1</script>";
    assertEquals(await check(rows[0].storage_path), 422);
    bytes = PDF;
    assertEquals([rows[0].checked_mime, calls.at(-1)], [null, "service DELETE storage"]);
  });
}

test("index.ts: a row of the other kind under this path is not taken for it", async () => {
  rows = [file("chat", T1, { record_type: "thread" }), file("thread", T1, { record_type: "chat" })];
  for (const row of rows) assertEquals(await check(row.storage_path), 404);
  assertEquals(rows.map((r) => r.checked_mime), [null, null]);
});

test("index.ts: a file of a chat of others is not there, and nothing is read or written for it", async () => {
  rows = [file("chat"), file("chat", T2, { mine: false })];
  assertEquals(await check(rows[1].storage_path), 404);
  assertEquals([calls, rows[1].checked_mime], [["caller GET eq.chat: 0"], null]);
});
