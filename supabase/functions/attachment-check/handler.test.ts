// attachment-check, mocked (no network calls): the caller's reads, the service role's two writes, CORS.
import { assert, assertEquals } from "@std/assert";
import { type AttachmentRow, type Deps, handle, HEAD_BYTES, MAX_BODY, MISMATCH_MESSAGE, originCheck, readAtMost } from "./handler.ts";

const PATH = "thread/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/brief.pdf";
const JWT = "Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln";
const PDF = new TextEncoder().encode("%PDF-1.7\n%âãÏÓ\n1 0 obj\n");
const HTML = new TextEncoder().encode("<!doctype html><script>alert(1)</script>");
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

type Call = { fn: string; authorization?: string; path?: string; bytes?: number; mime?: string };

function fakes(opts: { row?: AttachmentRow | null; head?: Uint8Array | null; fail?: string } = {}) {
  const calls: Call[] = [];
  const row = opts.row === undefined ? { name: "brief.pdf", mime: "application/pdf", checked_mime: null } : opts.row;
  const head = opts.head === undefined ? PDF : opts.head;
  const deps: Deps = {
    readAttachment: (authorization, path) => {
      calls.push({ fn: "caller.readAttachment", authorization, path });
      if (opts.fail === "read") return Promise.reject(new Error("attachments read failed (57014)"));
      return Promise.resolve(row ? { ...row } : null);
    },
    readHead: (authorization, path, bytes) => {
      calls.push({ fn: "caller.readHead", authorization, path, bytes });
      if (opts.fail === "fetch") {
        // What Deno's fetch throws on a network failure: the full URL, with the remark id and file name.
        return Promise.reject(new TypeError(`error sending request for url (http://kong:8000/storage/v1/object/authenticated/attachments/${path})`));
      }
      return Promise.resolve(head);
    },
    markChecked: (path, mime) => {
      calls.push({ fn: "service.markChecked", path, mime });
      return Promise.resolve();
    },
    removeObject: (path) => {
      calls.push({ fn: "service.removeObject", path });
      return Promise.resolve();
    },
    allowedOrigin: originCheck("https://os.kigantoglobal.test"),
    log: (line) => calls.push({ fn: `log ${line}` }),
  };
  return { calls, deps };
}

const post = (body: unknown, headers: Record<string, string> = { Authorization: JWT }) =>
  new Request("http://fn/attachment-check", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const body = async (res: Response) => (await res.json()) as Record<string, unknown>;

Deno.test("a PDF declared as a PDF: read as the caller, then checked_mime set by the service role", async () => {
  const f = fakes();
  const res = await handle(post({ path: PATH }), f.deps);
  assertEquals([res.status, await body(res)], [200, { checked_mime: "application/pdf" }]);
  assertEquals(f.calls.map((c) => c.fn), ["caller.readAttachment", "caller.readHead", "service.markChecked"]);
  assertEquals([f.calls[0].authorization, f.calls[1].authorization, f.calls[1].bytes], [JWT, JWT, HEAD_BYTES]);
  assertEquals(f.calls[2], { fn: "service.markChecked", path: PATH, mime: "application/pdf" });
});

Deno.test("a file of a chat between people goes the same way", async () => {
  const f = fakes();
  const res = await handle(post({ path: PATH.replace("thread/", "chat/") }), f.deps);
  assertEquals([res.status, f.calls.at(-1)?.path], [200, PATH.replace("thread/", "chat/")]);
});

Deno.test("HTML declared as a PNG: 422 with a plain message, the object removed, nothing marked", async () => {
  const f = fakes({ row: { name: "photo.png", mime: "image/png", checked_mime: null }, head: HTML });
  const res = await handle(post({ path: PATH }), f.deps);
  assertEquals([res.status, await body(res)], [422, { error: "type_mismatch", message: "Web pages and SVG files can't be attached." }]);
  const fns = f.calls.map((c) => c.fn);
  assert(fns.includes("service.removeObject"));
  assert(!fns.includes("service.markChecked"));
  // The log line names the types compared, never the path or the file name.
  const log = fns.find((fn) => fn.startsWith("log "))!;
  assert(!log.includes("photo") && !log.includes("thread/"), log);
});

Deno.test("an allowed type that differs from the declared one (a PNG declared as a PDF) is refused too", async () => {
  const f = fakes({ head: PNG });
  const res = await handle(post({ path: PATH }), f.deps);
  assertEquals([res.status, (await body(res)).message], [422, MISMATCH_MESSAGE]);
  assertEquals(f.calls.at(-1)!.fn, "service.removeObject");
});

Deno.test("no declared type (the stored object had none) is never confirmed", async () => {
  const f = fakes({ row: { name: "brief.pdf", mime: null, checked_mime: null } });
  assertEquals((await handle(post({ path: PATH }), f.deps)).status, 422);
  assert(!f.calls.some((c) => c.fn === "service.markChecked"));
});

Deno.test("a row the caller cannot see, or a file Storage will not give the caller: 404, no service write", async () => {
  for (const f of [fakes({ row: null }), fakes({ head: null })]) {
    const res = await handle(post({ path: PATH }), f.deps);
    assertEquals(res.status, 404);
    assert(!f.calls.some((c) => c.fn.startsWith("service.")));
  }
});

Deno.test("already checked: 200 without reading the file again", async () => {
  const f = fakes({ row: { name: "brief.pdf", mime: "application/pdf", checked_mime: "application/pdf" } });
  const res = await handle(post({ path: PATH }), f.deps);
  assertEquals([res.status, f.calls.map((c) => c.fn)], [200, ["caller.readAttachment"]]);
});

Deno.test("refused before any read: not POST 405, no bearer 401, bad body or path 400", async () => {
  const cases: [Request, number][] = [
    [new Request("http://fn/attachment-check", { method: "GET", headers: { Authorization: JWT } }), 405],
    [post({ path: PATH }, {}), 401],
    [post({ path: PATH }, { Authorization: "Basic abc" }), 401],
    [post("not json"), 400],
    [post({}), 400],
    [post({ path: "thread/../../secret" }), 400],
    [post({ path: "other/09000000-0000-4000-8000-000000000001/0a000000-0000-4000-8000-000000000001/a.pdf" }), 400],
    [post({ path: `${PATH}/x` }), 400],
    [post("null"), 400],
    [post(""), 400],
    // Larger than any path: not read to its end (P5-T01 L-4).
    [post({ path: PATH, more: "x".repeat(MAX_BODY) }), 413],
  ];
  for (const [req, status] of cases) {
    const f = fakes();
    assertEquals((await handle(req, f.deps)).status, status);
    assertEquals(f.calls.length, 0);
  }
});

Deno.test("a failure is logged as a fixed step code, never the error's message or URL (P1-T07 security L-4)", async () => {
  for (const [fail, code] of [["read", "read_row"], ["fetch", "read_head"]]) {
    const f = fakes({ fail });
    const res = await handle(post({ path: PATH }), f.deps);
    assertEquals(res.status, 503);
    const logs = f.calls.filter((c) => c.fn.startsWith("log ")).map((c) => c.fn);
    assertEquals(logs, [`log [attachment-check] failed: ${code}`]);
    for (const line of logs) assert(!line.includes("brief") && !line.includes("thread/") && !line.includes("http"), line);
  }
});

Deno.test("a failed read answers 503 and writes nothing", async () => {
  const f = fakes({ fail: "read" });
  const res = await handle(post({ path: PATH }), f.deps);
  assertEquals(res.status, 503);
  assert(!f.calls.some((c) => c.fn.startsWith("service.")));
});

Deno.test("CORS: only the panel's origin is echoed; a preflight is answered without a token", async () => {
  const f = fakes();
  const pre = await handle(
    new Request("http://fn/attachment-check", { method: "OPTIONS", headers: { Origin: "https://os.kigantoglobal.test" } }),
    f.deps,
  );
  assertEquals([pre.status, pre.headers.get("Access-Control-Allow-Origin")], [204, "https://os.kigantoglobal.test"]);
  const other = await handle(post({ path: PATH }, { Authorization: JWT, Origin: "https://evil.example" }), f.deps);
  assertEquals(other.headers.get("Access-Control-Allow-Origin"), null);
  const local = originCheck(undefined);
  assertEquals(
    [local("http://localhost:3000"), local("http://127.0.0.1:3000"), local("https://evil.example"), local("http://localhost.evil.example")],
    [true, true, false, false],
  );
  const app = originCheck("https://os.kigantoglobal.test/path");
  assertEquals([app("https://os.kigantoglobal.test"), app("http://localhost:3000")], [true, false]);
});

Deno.test("readAtMost stops at the limit and cancels the rest", async () => {
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      c.enqueue(new Uint8Array(700).fill(65));
    },
    cancel() {
      cancelled = true;
    },
  });
  const head = await readAtMost(stream, HEAD_BYTES);
  assertEquals([head.length, cancelled], [HEAD_BYTES, true]);
  assertEquals((await readAtMost(null, 10)).length, 0);
});

Deno.test("index.ts: the service role writes only checked_mime on attachments and removes only from the attachments bucket", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  const service = src.split("asService()").slice(1).map((s) => s.slice(0, 200));
  assertEquals(service.length, 2);
  assert(service[0].includes('.from("attachments")') && service[0].includes(".update({ checked_mime: mime })"), service[0]);
  assert(service[1].includes('.storage.from("attachments").remove([path])'), service[1]);
  assert(!/\.(insert|upsert|delete|rpc)\(/.test(src), "no other write");
});
