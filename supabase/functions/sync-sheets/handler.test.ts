// deno test (from supabase/functions/sync-sheets). The function over a made-up Google (fixtures.ts) and a small stand-in for
// the database, which keeps rows by their id. No network (G-12). What the real database does with a row is tested in
// supabase/tests/sheets/01_live.test.sql.
import { assert, assertEquals } from "@std/assert";
import { cronSignature } from "../_shared/auth.ts";
import { FakeGoogle, fakeTab, keyFile } from "./fixtures.ts";
import { type Cell, createGoogle, type Grid } from "./google.ts";
import { type Counts, type Deps, type FileJob, handle, type RowIn, type RowOut, runSheets, type SheetsDb, type TabJob } from "./handler.ts";
import { cellData, heading, hashOf } from "./sheet.ts";

const FILE = "f0000000-0000-4000-8000-000000000001";
const TAB = "b0000000-0000-4000-8000-000000000001";
const GID = "fixture-spreadsheet";

/** Saves every row that has a second cell; a row without one is not complete. */
class Store {
  rows = new Map<string, { hash: string; v: Cell[] }>();
  taken: RowIn[] = [];
  saves = 0;
  hash: string | null = null;
  laidOut = false;
  status: TabJob["status"] = "live";
  done: Record<string, number> | null = null;
  out: RowOut[] = [];
  owed: string[] = [];
  errors: (string | null)[] = [];
  notes: { counts: Counts; error: string | null }[] = [];
  preview: Record<string, unknown> | null = null;
  lookedAt: unknown[] = [];
  look = false;
  prepare: FileJob["prepare"] = null;
  watch: FileJob["watch"] = null;
  begins = true;
  turns = 1;
  /** Rows one call has time for. */
  perCall = 1000;

  db: SheetsDb = {
    key: () => keyFile(),
    claim: () => {
      if (this.turns-- <= 0) return Promise.resolve([]);
      const tab: TabJob = { id: TAB, gid: 0, title: "tasks", kind: "tasks", status: this.status, laid_out: this.laidOut, layout: null, hash: this.hash };
      return Promise.resolve([{ file: FILE, file_id: GID, look: this.look, prepare: this.prepare, watch: this.watch, tabs: [tab] }]);
    },
    looked: (...args) => Promise.resolve(void this.lookedAt.push(args)),
    watched: (...args) => Promise.resolve(void this.lookedAt.push(args)),
    begin: () => Promise.resolve(this.begins ? { ok: true, rows: Object.fromEntries([...this.rows].map(([k, r]) => [k, r.hash])) } : { ok: false }),
    take: (_tab, _header, rows, dry) => {
      const now = rows.slice(0, this.perCall);
      const out: RowOut[] = now.map((r) => {
        const ok = r.v[1] !== undefined && r.v[1] !== null;
        if (!dry) {
          this.taken.push(r);
          if (ok) this.saves += 1;
          this.rows.set(r.id, { hash: r.hash, v: r.v });
        }
        return { id: r.id, n: r.n, status: ok ? "saved" : "incomplete", text: ok ? "Saved" : "Not complete yet" };
      });
      return Promise.resolve({ done: now.length, saved: out.filter((r) => r.status === "saved").length, rows: out });
    },
    checked: (_tab, preview) => Promise.resolve(void (this.preview = preview)),
    tabDone: (_tab, rows, hash) => {
      this.done = rows;
      this.hash = hash;
      this.laidOut = true;
      return Promise.resolve();
    },
    outbox: () => Promise.resolve(this.out.splice(0)),
    written: (_tab, keys) => Promise.resolve(void this.owed.push(...keys)),
    fileDone: (_file, error) => Promise.resolve((this.errors.push(error), false)),
    note: (counts, error) => Promise.resolve(void this.notes.push({ counts, error })),
  };
}

function world(grid: Grid) {
  const google = new FakeGoogle();
  google.files.set(GID, { title: "Team", permissions: null, tabs: [fakeTab(0, "tasks", grid)] });
  const store = new Store();
  const lines: string[] = [];
  let ids = 0;
  let clock = Date.parse("2026-12-28T06:00:00Z");
  const deps: Deps = {
    db: store.db,
    google: (key) => createGoogle(key, google.fetch, () => clock),
    newId: () => `d0000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`,
    log: (line) => void lines.push(line),
    now: () => clock,
    sleep: (ms) => Promise.resolve(void (clock += ms)),
  };
  const run = (turns = 1) => ((store.turns = turns), runSheets(deps));
  return { google, store, deps, lines, run, tab: google.tab(GID, 0), pass: (ms: number) => void (clock += ms) };
}
const HEAD = ["title", "brand_slug", "my notes"];
const id = (n: number) => `d0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

Deno.test("the first look: our two columns at the right end, an id for every row, then what became of it", async () => {
  const w = world([HEAD, ["Edit", "demo", "x"], [], ["Half"]]);
  await w.run();
  assertEquals(w.tab.grid, [[...HEAD, "panel_state", "panel_id"], ["Edit", "demo", "x", "Saved", id(1)], [], ["Half", null, null, "Not complete yet", id(2)]]);
  assertEquals([w.tab.hidden, w.tab.protections.length], [[4], 3]);
  assertEquals(w.store.done, { [id(1)]: 2, [id(2)]: 4 });
});

Deno.test("nothing changed: one reading, nothing sent, nothing written", async () => {
  const w = world([HEAD, ["Edit", "demo"]]);
  await w.run();
  const [reads, writes] = [w.google.count("batchGetByDataFilter"), w.google.count(":batchUpdate")];
  await w.run();
  assertEquals([w.google.count("batchGetByDataFilter") - reads, w.google.count(":batchUpdate") - writes, w.store.taken.length], [1, 0, 1]);
});

Deno.test("only the row that changed is sent; sorting changes no record; a copy gets an id of its own", async () => {
  const w = world([HEAD, ["A", "demo"], ["B", "demo"], ["C", "demo"]]);
  await w.run();
  w.store.taken = [];
  w.tab.grid[2][1] = "other";
  await w.run();
  assertEquals(w.store.taken.map((r) => [r.id, r.n]), [[id(2), 3]]);
  w.store.taken = [];
  const [head, a, b, c] = w.tab.grid;
  w.tab.grid = [head, c, b, a, [...b]];
  await w.run();
  assertEquals(w.store.taken.map((r) => [r.id, r.n]), [[id(4), 5]]);
  assertEquals(w.store.done, { [id(3)]: 2, [id(2)]: 3, [id(1)]: 4, [id(4)]: 5 });
});

Deno.test("an id is in the sheet before its row is saved: a fault in between doubles nothing", async () => {
  const w = world([HEAD, ["Edit", "demo"]]);
  const take = w.store.db.take;
  w.store.db.take = () => Promise.reject(new Error("sheet_rows_take failed (57014)"));
  await w.run();
  assertEquals([w.tab.grid[1][4], w.store.saves, w.store.errors], [id(1), 0, ["internal_error"]]);
  w.store.db.take = take;
  await w.run();
  assertEquals([w.store.taken.map((r) => r.id), w.store.saves], [[id(1)], 1]);
});

Deno.test("a row that moved while we worked: its state is written where it stands now", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  await w.run();
  w.tab.grid[1][1] = "other";
  let reads = 0;
  w.google.meanwhile = (asked) => {
    if (asked.path.endsWith("batchGetByDataFilter") && ++reads === 2) w.tab.grid.splice(1, 0, ["New above", "demo"]);
  };
  w.tab.grid[1][3] = "old words";
  await w.run();
  assertEquals([w.tab.grid[1][3] ?? null, w.tab.grid[2][3]], [null, "Saved"]);
});

Deno.test("the panel's change goes into its cell, as what it is; a text is never a formula", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  await w.run();
  w.store.out = [{ id: id(1), n: 2, status: "saved", text: "Changed in the panel", set: { title: { v: "=1+1", t: "text" } } }];
  await w.run();
  assertEquals([w.tab.grid[1][0], w.tab.grid[1][3], w.store.owed], ["=1+1", "Changed in the panel", [id(1)]]);
  assertEquals(cellData({ v: "=1+1", t: "text" }).value, { stringValue: "=1+1" });
  assertEquals(cellData({ v: "2026-12-20 12:00", t: "time" }).value, { numberValue: 46376.5 });
  assertEquals(cellData({ v: "2026-12-20", t: "date" }).value, { numberValue: 46376 });
  assertEquals([cellData({ v: "35000.5", t: "number" }).value, cellData({ v: "true", t: "yes" }).value, cellData({ v: null, t: "text" }).value], [{ numberValue: 35000.5 }, { boolValue: true }, {}]);
});

Deno.test("a check before the take-over writes nothing, in the sheet or in the panel", async () => {
  const w = world([HEAD, ["A", "demo"], ["B"]]);
  w.store.status = "checking";
  await w.run();
  assertEquals(w.store.preview, { rows: 2, checked: 2, ok: 1, problems: [{ row: 3, status: "incomplete", text: "Not complete yet" }] });
  assertEquals([w.google.count(":batchUpdate"), w.store.taken.length], [0, 0]);
});

Deno.test("a first row the database refuses: no row is sent and nothing is written", async () => {
  const w = world([["title"], ["A"]]);
  w.store.begins = false;
  await w.run();
  assertEquals([w.store.taken.length, w.google.count(":batchUpdate"), w.store.done], [0, 0, null]);
});

Deno.test("5,000 rows: in parts, each once; an unfinished tab is not called done, and goes on where it was", async () => {
  const w = world([HEAD, ...Array.from({ length: 5000 }, (_, i) => [`Row ${i}`, "demo"])]);
  w.store.perCall = 90;
  const take = w.store.db.take;
  w.store.db.take = (...args) => {
    w.pass(1000);
    return take(...args);
  };
  await w.run();
  assertEquals(w.store.done, null);
  assert(w.store.saves > 3000 && w.store.saves < 5000);
  w.pass(60_000);
  await w.run();
  assertEquals([w.store.saves, Object.keys(w.store.done ?? {}).length, w.store.taken.length], [5000, 5000, 5000]);
});

Deno.test("a new, empty sheet: a tab for each kind that is asked for, those that are there stay as they are", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  w.store.look = true;
  const column = (header: string, type: "text" | "date", choices: string[] | null = null) => ({ header, type, required: true, part: "plain", choices });
  w.store.prepare = [{ kind: "tasks", layout: [column("title", "text")] }, { kind: "holidays", layout: [column("day", "date"), column("name", "text", ["Diwali", "Holi"])] }];
  await w.run();
  const made = w.google.files.get(GID)!.tabs;
  assertEquals(made.map((t) => t.title), ["tasks", "holidays"]);
  assertEquals([made[1].grid, made[1].lists], [[["day", "name"]], { 1: ["Diwali", "Holi"] }]);
  assertEquals((w.store.lookedAt[0] as unknown[]).slice(1, 3), ["Team", null]);
});

Deno.test("who can open the file is told as Google says it", async () => {
  const w = world([HEAD]);
  w.store.look = true;
  w.google.files.get(GID)!.permissions = [
    { type: "user", role: "owner", emailAddress: "Asha@example.test" },
    { type: "anyone", role: "reader" },
    { type: "domain", role: "writer", domain: "example.test" },
    { type: "user", role: "writer", emailAddress: "gone@example.test", deleted: true },
  ];
  await w.run();
  assertEquals((w.store.lookedAt[0] as unknown[])[2], { people: [{ email: "asha@example.test", role: "owner" }], anyone: "reader", domain: "writer" });
});

Deno.test("no notice from Google: said in the log, and the sheet is read all the same", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  w.store.watch = { id: "c0000000-0000-4000-8000-000000000001", token: "fixture-token", address: "https://fixture-project.example/functions/v1/sheets-webhook" };
  w.google.next = [{ path: "/watch", status: 400 }];
  await w.run();
  assertEquals([w.store.saves, w.store.errors], [1, [null]]);
  assert(w.lines.some((l) => l.includes("no notice")) && !w.lines.join().includes("fixture-token"));
});

Deno.test("faults: a sheet that is not shared any more, the limit, a refused key; short codes only", async () => {
  for (const [path, status, body, code, stops] of [
    ["batchGetByDataFilter", 403, { error: { message: "secret text", status: "PERMISSION_DENIED" } }, "http_403", null],
    ["batchGetByDataFilter", 429, {}, "rate_limited", "rate_limited"],
    ["/token", 400, { error: "invalid_grant" }, "http_401", "http_401"],
  ] as const) {
    const w = world([HEAD, ["A", "demo"]]);
    w.store.laidOut = true;
    w.google.next = [{ path, status, body }];
    const sum = await w.run();
    assertEquals([w.store.errors, sum.error, w.store.notes[0].error], [[code], stops, stops]);
    assert(!w.lines.join().includes("secret"));
  }
});

Deno.test("while somebody writes the run stays and looks again; for one file it looks once", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  let claims = 0;
  const claim = w.store.db.claim;
  w.store.db.claim = (...args) => (claims++, claim(...args));
  await w.run();
  assert(claims > 5, String(claims));
  claims = 0;
  w.tab.grid[1][1] = "other";
  w.store.turns = 9;
  await runSheets(w.deps, FILE);
  assertEquals(claims, 1);
});

Deno.test("only the signed call gets in; without LIVE_CALLS or a key nothing is called", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  const cronSecret = "fixture-cron-secret-".repeat(2);
  const nowS = 1_798_000_000;
  const req = (headers: Record<string, string>) => new Request("https://fixture-project.example/sync-sheets", { method: "POST", headers, body: "{}" });
  const deps = { ...w.deps, cronSecret, nowS: () => nowS };
  assertEquals((await handle(req({}), deps)).status, 401);
  assertEquals(w.google.asked.length, 0);
  const signed = { "x-cron-signature": await cronSignature(cronSecret, nowS, "sync-sheets") };
  assertEquals((await (await handle(req(signed), { ...deps, google: null })).json()).state, "off");
  w.store.db.key = () => Promise.resolve(null);
  assertEquals((await (await handle(req(signed), deps)).json()).state, "not_connected");
  assertEquals(w.google.asked.length, 0);
});

Deno.test("a heading as the database reads it; empty cells at the end do not count", async () => {
  assertEquals([" Brand slug", "Raised-On", "_x_", null].map((h) => heading(h)), ["brand_slug", "raised_on", "x", ""]);
  assertEquals(await hashOf([1, "a"]), await hashOf([1, "a"]));
});

Deno.test("the kinds: the migration, the spec and the templates say the same", async () => {
  const read = (path: string) => Deno.readTextFile(new URL(path, import.meta.url));
  const sql = await read("../../../spec/sheet_kinds.sql");
  const migration = await read("../../migrations/20261229000000_52_sheets.sql");
  assert(migration.includes(sql.trim()), "spec/sheet_kinds.sql is not the block in the migration");
  const kinds = JSON.parse(await read("../../../spec/sheet_kinds.json")) as { kind: string; columns: string[]; extras: string[]; shown: string[] }[];
  assertEquals(kinds.length, 43);
  for (const k of kinds) {
    assertEquals((await read(`../../../templates/sheets/${k.kind}.csv`)).trim(), [...k.columns, ...k.extras, ...k.shown].join(","));
    if (!["daily_updates", "blockers"].includes(k.kind)) assertEquals((await read(`../../../templates/import/${k.kind}.csv`)).trim(), k.columns.join(","));
  }
});
