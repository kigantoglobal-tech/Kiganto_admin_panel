// deno test (from supabase/functions/sync-sheets). The function over a made-up Google (fixtures.ts) and a small stand-in for
// the database, which keeps rows by their id. No network (G-12). What the real database does with a row is tested in
// supabase/tests/sheets/01_live.test.sql.
import { assert, assertEquals } from "@std/assert";
import { cronSignature } from "../_shared/auth.ts";
import { FakeGoogle, fakeTab, keyFile } from "./fixtures.ts";
import { HELP } from "./help.gen.ts";
import { type Cell, createGoogle, type Grid } from "./google.ts";
import { type Counts, type Deps, type FileJob, handle, type RowIn, type RowOut, runSheets, type SheetsDb, type TabJob } from "./handler.ts";
import type { Noted } from "./land.ts";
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
  finished = false;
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
  /** Our turn at the file, and what the last reading of the lists said. */
  mine = true;
  /** Ids of another connected tab, and the state of each row when a test says it. */
  elsewhere: string[] = [];
  states: Record<string, string> | undefined = undefined;
  lists: Record<string, string[]> | null = null;
  known = "";
  second = false;
  begun: string[] = [];
  people: unknown = undefined;
  turns = 1;
  /** What a run said it was writing, each time and last. */
  noted: (Noted | null)[] = [];
  writes: Noted | null = null;
  /** Rows one call has time for. */
  perCall = 1000;

  db: SheetsDb = {
    key: () => keyFile(),
    claim: () => {
      if (this.turns-- <= 0) return Promise.resolve([]);
      const tab: TabJob = { id: TAB, gid: 0, title: "tasks", kind: "tasks", status: this.status, laid_out: this.laidOut, hash: this.hash };
      const tabs = this.second ? [tab, { ...tab, id: "b0000000-0000-4000-8000-000000000002", gid: 5, title: "other" }] : [tab];
      return Promise.resolve([{ file: FILE, run: "e0000000-0000-4000-8000-000000000001", file_id: GID, look: this.look, prepare: this.prepare, watch: this.watch, tabs }]);
    },
    looked: (...args) => Promise.resolve(void this.lookedAt.push(args)),
    watched: (...args) => Promise.resolve(void this.lookedAt.push(args)),
    hold: () => Promise.resolve(this.mine),
    copy: (_tab, ids) => Promise.resolve(ids.some((x) => this.elsewhere.includes(x))),
    match: (_tab, _header, rows, present) => {
      const free = [...this.rows].filter(([key]) => !present.includes(key));
      const out: Record<string, string> = {};
      for (const row of rows) {
        const at = free.findIndex(([, r]) => JSON.stringify(r.v) === JSON.stringify(row.v));
        if (at >= 0) out[String(row.n)] = free.splice(at, 1)[0][0];
      }
      return Promise.resolve(out);
    },
    here: (_tab, rows) => Promise.resolve(void (this.done = rows)),
    lists: () => Promise.resolve(this.lists === null ? null : { lists: this.lists, hash: JSON.stringify(this.lists), same: this.known === JSON.stringify(this.lists) }),
    listed: (_tab, hash) => Promise.resolve(void (this.known = hash)),
    begin: (tab) => (this.begun.push(tab), Promise.resolve(this.begins ? { ok: true, rows: Object.fromEntries([...this.rows].map(([k, r]) => [k, r.hash])), states: this.states, writing: this.writes } : { ok: false })),
    take: (_tab, _header, rows, dry) => {
      const now = rows.slice(0, this.perCall);
      const out: RowOut[] = now.map((r) => {
        const ok = r.v[1] !== undefined && r.v[1] !== null;
        if (!dry) {
          this.taken.push(r);
          // As the database: a row that is only told its state again is not saved again.
          if (ok && !(r.tell && this.rows.get(r.id)?.hash === r.hash)) this.saves += 1;
          this.rows.set(r.id, { hash: r.hash, v: r.v });
        }
        return { id: r.id, n: r.n, status: ok ? "saved" : "incomplete", text: ok ? "Saved" : "Not complete yet" };
      });
      return Promise.resolve({ done: now.length, saved: out.filter((r) => r.status === "saved").length, rows: out });
    },
    checked: (_tab, preview, _header, rows) => Promise.resolve(void ((this.preview = preview), (this.people = rows))),
    tabDone: (_tab, hash) => {
      this.finished = true;
      this.hash = hash;
      this.laidOut = true;
      return Promise.resolve();
    },
    outbox: () => Promise.resolve(this.out.splice(0)),
    writing: (_tab, cells) => (this.noted.push(cells), (this.writes = cells), Promise.resolve(this.mine)),
    written: (_tab, keys) => ((this.writes = null), Promise.resolve(void this.owed.push(...keys))),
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
  assertEquals([w.tab.hidden, w.tab.protections.length], [[4], 1]);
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

Deno.test("just after our own writing: a copy with the same id, above the row it was made of, does not take its record", async () => {
  const w = world([HEAD, ["A", "demo"], ["B", "demo"]]);
  await w.run();
  w.store.rows.get(id(2))!.hash = ""; // sheet_written: the row is to be read once more
  const [head, a, b] = w.tab.grid;
  w.tab.grid = [head, ["B, another one", ...b.slice(1)], a, b];
  await w.run();
  assertEquals(w.store.done, { [id(3)]: 2, [id(1)]: 3, [id(2)]: 4 });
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

Deno.test("cells cut and pasted lower down, and an id column that was emptied: the rows get their own ids back", async () => {
  const w = world([HEAD, ["A", "demo"], ["B", "demo"]]);
  await w.run();
  w.store.taken = [];
  const a = w.tab.grid[1];
  w.tab.grid[1] = [null, null, null, null, a[4]];
  w.tab.grid[5] = ["A", "demo"];
  for (const at of [3, 4]) w.tab.grid[at] = [];
  await w.run();
  assertEquals([w.tab.grid[5][4], w.tab.grid[1][4] ?? null, w.tab.grid[1][3] ?? null, w.store.saves], [id(1), null, null, 2]);
  assertEquals(w.store.done, { [id(2)]: 3, [id(1)]: 6 });
  for (const row of w.tab.grid.slice(1)) if (row.length > 4) row[4] = null;
  await w.run();
  assertEquals([w.tab.grid[2][4], w.tab.grid[5][4], w.store.saves], [id(2), id(1), 2]);
});

Deno.test("a run that lost its turn writes nothing more, in the sheet or on the file", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  w.store.mine = false;
  await w.run();
  assertEquals([w.google.count(":batchUpdate"), w.store.errors, w.store.saves], [0, [], 0]);
  assert(w.lines.some((l) => l.includes("another run has it")));
});

Deno.test("a tab that Google does not let us write in does not hold up the one after it", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  w.google.files.get(GID)!.tabs.push(fakeTab(5, "other", [HEAD, ["B", "demo"]]));
  w.tab.locked = true;
  w.store.second = true;
  await w.run();
  assertEquals([w.store.begun.length, w.store.taken.map((r) => r.v[0]), w.store.errors], [2, ["B"], ["write_refused"]]);
});

Deno.test("columns that change places before we write: the panel's value goes under its own heading", async () => {
  const w = world([HEAD, ["A", "demo", "mine"]]);
  await w.run();
  w.store.out = [{ id: id(1), n: 2, status: "saved", text: "Changed", set: { brand_slug: { v: "from-panel", t: "text" } } }];
  let reads = 0;
  w.google.meanwhile = (asked) => {
    if (!asked.path.endsWith("batchGetByDataFilter") || ++reads !== 2) return;
    for (const row of w.tab.grid) [row[1], row[2]] = [row[2], row[1]];
  };
  await w.run();
  assertEquals([w.tab.grid[0].slice(0, 3), w.tab.grid[1].slice(0, 3)], [["title", "my notes", "brand_slug"], ["A", "mine", "from-panel"]]);
});

// W-1 and W-2 (P5-SHEETS-review-5): people move lines while the panel writes.
const four = async () => {
  const w = world([HEAD, ["A", "a1"], ["B", "b1"], ["C", "c1"], ["D", "d1"]]);
  await w.run();
  w.store.out = [{ id: id(3), n: 4, status: "saved", text: "Changed", set: { brand_slug: { v: "from-panel", t: "text" } } }];
  w.store.owed = [];
  w.store.noted = [];
  return w;
};
/** Once, when the n-th writing arrives at Google. */
const atWrite = (w: ReturnType<typeof world>, act: (grid: Grid) => void, n = 1) => {
  let writes = 0;
  w.google.meanwhile = (asked) => {
    if (asked.path.endsWith(":batchUpdate") && ++writes === n) act(w.tab.grid);
  };
};
const seen = (grid: Grid) => Object.fromEntries(grid.slice(1).filter((row) => row[0]).map((row) => [row[0], row[1]]));
const PLAIN = { A: "a1", B: "b1", C: "c1", D: "d1" };

Deno.test("a line is deleted, inserted or sorted just as we write: the other line gets its words back, and the value stays owed", async () => {
  const acts: [string, (grid: Grid) => void, Record<string, Cell>][] = [
    ["deleted above", (g) => void g.splice(1, 1), { B: "b1", C: "c1", D: "d1" }],
    ["inserted above", (g) => void g.splice(1, 0, []), PLAIN],
    ["sorted", (g) => void g.push(...g.splice(1).reverse()), PLAIN],
    ["the row itself deleted", (g) => void g.splice(3, 1), { A: "a1", B: "b1", D: "d1" }],
    ["a column inserted", (g) => g.forEach((row) => row.splice(1, 0, null)), { A: null, B: null, C: null, D: null }],
  ];
  for (const [what, act, want] of acts) {
    const w = await four();
    atWrite(w, act);
    await w.run();
    assertEquals([what, seen(w.tab.grid), w.store.owed, w.store.writes], [what, want, [], {}]);
    if (what === "a column inserted") assertEquals(w.tab.grid.slice(1).map((row) => row[2]), ["a1", "b1", "c1", "d1"]);
    if (what === "inserted above") assertEquals(w.tab.grid[1].filter((cell) => cell !== null && cell !== ""), []);
  }
});

Deno.test("Google moves our writing along with the line, or its answer is too long: all is well, and nothing is written twice", async () => {
  const w = await four();
  // The cell goes where its row stands now, and the lines we asked for are others.
  w.google.written = () => {
    w.google.written = null;
    w.tab.grid.splice(1, 0, []);
  };
  const writes = w.google.count(":batchUpdate");
  await w.run();
  assertEquals([seen(w.tab.grid), w.store.owed, w.google.count(":batchUpdate") - writes], [{ ...PLAIN, C: "from-panel" }, [id(3)], 1]);

  const v = await four();
  v.deps.google = (key) =>
    createGoogle(key, async (input, init) => {
      const answer = await v.google.fetch(input, init);
      return input.includes(":batchUpdate") ? new Response(answer.body, { headers: { "content-length": "6000000" } }) : answer;
    });
  await v.run();
  assertEquals([seen(v.tab.grid), v.store.owed, v.store.writes, v.store.errors.at(-1)], [{ ...PLAIN, C: "from-panel" }, [id(3)], null, null]);
});

Deno.test("the lines go on moving while we put it right", async () => {
  const w = await four();
  let writes = 0;
  w.google.meanwhile = (asked) => {
    if (asked.path.endsWith(":batchUpdate") && ++writes < 4) w.tab.grid.splice(1, 0, ...w.tab.grid.splice(-1));
  };
  await w.run();
  assertEquals([seen(w.tab.grid), w.store.owed], [PLAIN, []]);
});

Deno.test("a line that somebody typed just before, and that has no id yet, gets back what they typed", async () => {
  const w = await four();
  let reads = 0;
  w.google.meanwhile = (asked) => {
    if (asked.path.endsWith("batchGetByDataFilter") && ++reads === 2) w.tab.grid.splice(4, 0, ["New", "typed", "notes"]);
    if (asked.path.endsWith(":batchUpdate")) {
      w.tab.grid.splice(1, 1);
      w.google.meanwhile = null;
    }
  };
  await w.run();
  assertEquals(seen(w.tab.grid), { B: "b1", C: "c1", New: "typed", D: "d1" });
});

Deno.test("a row whose cells are cut out of their line at that moment gets back what they said, in this run or in the next", async () => {
  for (const answered of [true, false]) {
    const w = await four();
    // The cells of D go to the line of C, and those of C lower down: our value lands in D, which has the id of C or none.
    atWrite(w, (g) => {
      const d = g[4].slice(0, 3);
      for (const at of [0, 1, 2]) g[4][at] = null;
      g.splice(3, 0, d);
    });
    if (!answered) {
      w.google.written = () => {
        w.google.written = null;
        throw new Error("gone");
      };
    }
    await w.run();
    w.google.meanwhile = null;
    w.store.hash = null;
    await w.run();
    assertEquals([answered, seen(w.tab.grid), w.tab.grid[3][4]], [answered, PLAIN, id(4)]);
  }
});

Deno.test("somebody types over our stray cell before it is put right: their words stay", async () => {
  const w = await four();
  atWrite(w, (g) => void g.splice(1, 1));
  w.google.written = () => {
    w.tab.grid[3][1] = "typed";
    w.google.written = null;
  };
  await w.run();
  assertEquals(seen(w.tab.grid), { B: "b1", C: "c1", D: "typed" });
});

Deno.test("what somebody typed after our first writing is not lost when putting it right goes astray in its turn", async () => {
  const w = await four();
  let writes = 0;
  w.google.meanwhile = (asked) => {
    if (!asked.path.endsWith(":batchUpdate")) return;
    writes += 1;
    // First our value for C lands in D, and A is typed in; then what D is to get back lands in A.
    if (writes === 1) {
      w.tab.grid[1][1] = "typed";
      w.tab.grid.splice(1, 0, w.tab.grid.pop()!);
      w.tab.grid.splice(3, 0, ...w.tab.grid.splice(1, 1));
    }
    if (writes === 2) w.tab.grid.splice(3, 0, ...w.tab.grid.splice(1, 1));
  };
  await w.run();
  assertEquals(seen(w.tab.grid), { ...PLAIN, A: "typed" });
});

Deno.test("the answer to our writing never comes: the next run puts the stray cell right before it takes anything", async () => {
  const w = await four();
  atWrite(w, (g) => void g.splice(1, 1));
  w.google.written = () => {
    w.google.written = null;
    throw new Error("gone");
  };
  await w.run();
  assertEquals([seen(w.tab.grid).D, w.store.writes?.cells], ["from-panel", [[id(3), 3, "brand_slug", "from-panel"]]]);
  w.google.meanwhile = null;
  w.store.taken = [];
  w.store.hash = null;
  await w.run();
  assertEquals([seen(w.tab.grid), w.store.rows.get(id(4))!.v[1], w.store.writes], [{ B: "b1", C: "c1", D: "d1" }, "d1", null]);
});

Deno.test("the answer never comes, and the value is where it belongs: the database is told, so it is not read as a change of a person", async () => {
  const w = await four();
  w.google.written = () => {
    w.google.written = null;
    throw new Error("gone");
  };
  await w.run();
  assertEquals(w.store.owed, []);
  w.store.hash = null;
  await w.run();
  assertEquals([w.store.owed, w.store.writes, seen(w.tab.grid)], [[id(3)], null, { ...PLAIN, C: "from-panel" }]);
});

Deno.test("the answer never comes, and nothing was written: what a person typed meanwhile is theirs", async () => {
  const w = await four();
  w.google.next.push({ path: ":batchUpdate", status: 500 });
  await w.run();
  w.tab.grid[1][1] = "from-panel";
  w.store.hash = null;
  await w.run();
  assertEquals([seen(w.tab.grid), w.store.rows.get(id(1))!.v[1]], [{ ...PLAIN, A: "from-panel" }, "from-panel"]);
  // Google said no: then there is nothing to look for.
  const v = await four();
  v.google.next.push({ path: ":batchUpdate", status: 429 });
  await v.run();
  assertEquals(v.store.writes, null);
});

Deno.test("a line is deleted just as the ids are written: no row loses its own id, and none gets two", async () => {
  const w = await four();
  w.store.out = [];
  w.tab.grid.push(["E", "e1"]);
  atWrite(w, (g) => void g.splice(1, 1));
  w.tab.grid.push(["F", "f1"]);
  await w.run();
  const ids = () => w.tab.grid.slice(1).filter((row) => row[0]).map((row) => [row[0], row[4] ?? null]);
  assertEquals(ids().slice(0, 3), [["B", id(2)], ["C", id(3)], ["D", id(4)]]);
  w.google.meanwhile = null;
  for (let i = 0; i < 2; i += 1) await w.run();
  assertEquals(ids().slice(0, 3), [["B", id(2)], ["C", id(3)], ["D", id(4)]]);
  assertEquals([new Set(ids().map((x) => x[1])).size, w.store.rows.size], [5, 6]);
});

Deno.test("words for the last column land in another line: put back, and said where the row stands now", async () => {
  const w = await four();
  w.store.out = [];
  w.tab.grid[3][1] = null; // not complete
  atWrite(w, (g) => void g.splice(1, 1));
  await w.run();
  assertEquals(w.tab.grid.slice(1).map((row) => row[3]), ["Saved", "Not complete yet", "Saved"]);
});

Deno.test("cells cut and pasted between our two readings: nothing is written into the empty line", async () => {
  const w = await four();
  let reads = 0;
  w.google.meanwhile = (asked) => {
    if (!asked.path.endsWith("batchGetByDataFilter") || ++reads !== 2) return;
    w.tab.grid.push([...w.tab.grid[3].slice(0, 3)]);
    for (const at of [0, 1, 2]) w.tab.grid[3][at] = null;
  };
  await w.run();
  assertEquals([w.tab.grid[3].slice(0, 3), w.store.owed], [[null, null, null], []]);
  w.google.meanwhile = null;
  await w.run();
  assertEquals([w.tab.grid[5][4], w.tab.grid[3][4] ?? null], [id(3), null]);
});

Deno.test("cells cut and pasted at the very moment of our writing: our value does not stay in the empty line", async () => {
  for (const answered of [true, false]) {
    const w = await four();
    atWrite(w, (g) => {
      g.push(g[3].slice(0, 3));
      for (const at of [0, 1, 2]) g[3][at] = null;
    });
    if (!answered) {
      w.google.written = () => {
        w.google.written = null;
        throw new Error("gone");
      };
    }
    await w.run();
    w.google.meanwhile = null;
    w.store.hash = null;
    await w.run();
    assertEquals([w.tab.grid[3].filter((cell) => cell), w.store.owed, w.tab.grid[5][1], w.tab.grid[5][4]], [[], [], "c1", id(3)]);
  }
});

Deno.test("a line of which only something that is not needed is left counts as gone", async () => {
  const w = await four();
  w.store.out = [];
  w.store.states = { [id(3)]: "saved" };
  w.tab.grid.push([...w.tab.grid[3].slice(0, 3)]);
  w.tab.grid[3][0] = null; // the title; the brand is left
  await w.run();
  assertEquals([w.tab.grid[5][4], w.tab.grid[3][4]], [id(3), id(5)]);
});

Deno.test("many lines copied with their ids: one question to the database", async () => {
  const w = await four();
  w.store.out = [];
  for (const row of w.store.rows.values()) row.hash = "";
  const [head, ...rows] = w.tab.grid;
  w.tab.grid = [head, ...rows.map((row) => [`${row[0]}, copied`, ...row.slice(1)]), ...rows];
  let asked = 0;
  const match = w.store.db.match;
  w.store.db.match = (tab, header, lines, present) => (lines.length === 8 && (asked += 1), match(tab, header, lines, present));
  await w.run();
  assertEquals([asked, w.tab.grid.slice(5).map((row) => row[4])], [1, [1, 2, 3, 4].map(id)]);
});

// Sixth look (P5-SHEETS-review-6), X-1 to X-5.
Deno.test("the answer never comes and somebody deletes our columns: they are made again, and the tab goes on", async () => {
  for (const gone of [[4], [3], [4, 3]]) {
    const w = await four();
    w.google.written = () => {
      w.google.written = null;
      throw new Error("gone");
    };
    await w.run();
    for (const at of gone) for (const row of w.tab.grid) row.splice(at, 1);
    w.tab.grid.push(["E", "e1"]);
    w.store.hash = null;
    w.store.taken = [];
    for (let i = 0; i < 3; i += 1) await w.run();
    const heads = w.tab.grid[0];
    assertEquals([gone, heads.includes("panel_state"), heads.includes("panel_id"), w.store.writes], [gone, true, true, null]);
    const line = w.tab.grid.find((row) => row[0] === "E")!;
    assertEquals([line[heads.indexOf("panel_state")], w.store.taken.some((r) => r.v[0] === "E")], ["Saved", true]);
  }
});

Deno.test("forty new lines, and a line is inserted above them just as their ids are written: put right in one writing", async () => {
  const w = await four();
  w.store.out = [];
  for (let i = 0; i < 40; i += 1) w.tab.grid.push([`N${i}`, "new"]);
  atWrite(w, (g) => void g.splice(5, 0, []));
  const before = [w.google.count("batchGetByDataFilter"), w.google.count(":batchUpdate")];
  await w.run();
  // Read, read again, written; read and put right; read: all is well.
  assertEquals([w.google.count("batchGetByDataFilter") - before[0], w.google.count(":batchUpdate") - before[1]], [4, 2]);
  assertEquals(w.tab.grid.slice(6).map((row) => row[4]), Array.from({ length: 40 }, (_, i) => id(5 + i)));
  assertEquals(w.tab.grid[5].filter((cell) => cell), []);
});

/** One task with more cells; the panel gives it another brand. */
const wide = async () => {
  const w = world([["title", "brand_slug", "department_code", "assignee_work_email", "due_at", "age"], ["A", "a1", "seo", "x@example.test", "2027-01-01", 1], ["B", "b1", "design", "y@example.test", "2027-01-02", 1]]);
  await w.run();
  w.store.out = [{ id: id(1), n: 2, status: "saved", text: "Changed", set: { brand_slug: { v: "from-panel", t: "text" } } }];
  w.store.owed = [];
  return w;
};

Deno.test("something else is pasted over the very line just as we write: our value does not stay in it", async () => {
  for (const answered of [true, false]) {
    const w = await wide();
    atWrite(w, (g) => void g[1].splice(0, 5, "Another", "other", "design", "z@example.test", "2027-02-02"));
    if (!answered) {
      w.google.written = () => {
        w.google.written = null;
        throw new Error("gone");
      };
    }
    await w.run();
    w.google.meanwhile = null;
    w.store.hash = null;
    await w.run();
    assertEquals([answered, w.tab.grid[1].slice(0, 5), w.store.owed], [answered, ["Another", null, "design", "z@example.test", "2027-02-02"], []]);
  }
  // The cells of a line that is there already: then what that line says.
  const w = await wide();
  atWrite(w, (g) => void g[1].splice(0, 5, ...g[2].slice(0, 5)));
  await w.run();
  assertEquals([w.tab.grid[1].slice(0, 5), w.store.owed], [["B", "b1", "design", "y@example.test", "2027-01-02"], []]);
});

Deno.test("one other cell of the line is corrected just as we write: both count, and nothing is written twice", async () => {
  const w = await wide();
  const writes = w.google.count(":batchUpdate");
  atWrite(w, (g) => void (g[1][4] = "2027-03-03"));
  await w.run();
  assertEquals([w.tab.grid[1].slice(0, 5), w.store.owed, w.google.count(":batchUpdate") - writes], [["A", "from-panel", "seo", "x@example.test", "2027-03-03"], [id(1)], 1]);
});

Deno.test("a column of one's own that is another at every reading holds up neither a new tab nor a change of the panel", async () => {
  const w = world([["title", "brand_slug", "age"], ["A", "a1", 1], ["B", "b1", 1], [null, null, 1]]);
  let n = 1;
  w.google.meanwhile = (asked) => {
    if (asked.path.endsWith("batchGetByDataFilter")) for (const row of w.tab.grid.slice(1)) row[2] = n += 1;
  };
  await w.run();
  assertEquals(w.tab.grid.slice(1, 3).map((row) => [row[3], row[4]]), [["Saved", id(1)], ["Saved", id(2)]]);
  // The line with only that is not an empty one: it has its id, and keeps it.
  assertEquals([w.tab.grid[3][4], typeof w.tab.grid[3][2]], [id(3), "number"]);
  w.store.out = [{ id: id(2), n: 3, status: "saved", text: "Changed", set: { brand_slug: { v: "from-panel", t: "text" } } }];
  w.store.taken = [];
  await w.run();
  assertEquals([w.tab.grid[2][1], w.store.owed, w.tab.grid[3][4]], ["from-panel", [id(2)], id(3)]);
  assertEquals(w.store.taken, []);
});

Deno.test("every heading we know gets a note and a colour, columns get their lists; other headings stay as they are", async () => {
  const w = world([HEAD, ["A", "demo"]]);
  w.store.lists = { brand_slug: ["demo", "other"], not_here: ["x"] };
  await w.run();
  assertEquals([w.tab.notes[0], w.tab.notes[2], w.tab.grid[0].slice(0, 3)], [HELP.tasks.title.note, undefined, HEAD]);
  assertEquals(w.tab.lists, { 1: ["demo", "other"] });
  const writes = w.google.count(":batchUpdate");
  w.store.look = true;
  await w.run();
  assertEquals(w.google.count(":batchUpdate"), writes);
  w.store.lists = { brand_slug: ["demo", "other", "new"] };
  await w.run();
  assertEquals(w.tab.lists[1], ["demo", "other", "new"]);
  // An empty list takes the old one away: a file of the team names no clients.
  w.store.lists = { brand_slug: [] };
  await w.run();
  assertEquals(w.tab.lists, {});
});

Deno.test("a copy of a connected sheet, with its hidden ids, is not started", async () => {
  for (const status of ["checking", "first"] as const) {
    const w = world([[...HEAD, "panel_state", "panel_id"], ["A", "demo", null, "Saved", id(77)]]);
    w.store.status = status;
    w.store.laidOut = false;
    w.store.elsewhere = [id(77)];
    await w.run();
    assertEquals([w.store.taken.length, w.store.preview, w.google.count(":batchUpdate")], [0, null, 0]);
  }
});

Deno.test("words of another row in the last column are put right at the next look", async () => {
  const w = world([HEAD, ["A", "demo"], ["B", "demo"]]);
  await w.run();
  w.store.states = { [id(1)]: "saved", [id(2)]: "saved" };
  const at = w.tab.grid[0].indexOf("panel_state");
  w.tab.grid[2][at] = "Not saved: the cells of this row are those of row 9";
  w.store.hash = null;
  w.store.taken = [];
  await w.run();
  assertEquals([w.store.taken.map((r) => [r.v[0], r.tell]), w.tab.grid[2][at], w.store.saves], [[["B", true]], "Saved", 2]);
});

Deno.test("a tab of people is handed over whole for the check, so that nobody comes in unnamed", async () => {
  const w = world([HEAD, ...Array.from({ length: 30 }, (_, i) => [`P${i}`, "demo"])]);
  w.store.status = "checking";
  const claim = w.store.db.claim;
  w.store.db.claim = async (...args) => (await claim(...args)).map((f) => ({ ...f, tabs: f.tabs.map((t) => ({ ...t, kind: "people" })) }));
  await w.run();
  assertEquals([(w.store.people as unknown[]).length, w.store.preview?.checked], [30, 20]);
});

/** The parts of a workbook that spec/xlsx.py wrote: stored, not compressed. */
async function workbook(name: string): Promise<Map<string, string>> {
  const raw = await Deno.readFile(new URL(`../../../templates/sheets/${name}`, import.meta.url));
  const bytes = new Uint8Array(raw);
  const view = new DataView(bytes.buffer);
  const parts = new Map<string, string>();
  for (let at = 0; view.getUint32(at, true) === 0x04034b50;) {
    const [size, nameSize, extra] = [view.getUint32(at + 18, true), view.getUint16(at + 26, true), view.getUint16(at + 28, true)];
    assertEquals(view.getUint16(at + 8, true), 0);
    const start = at + 30 + nameSize + extra;
    const decode = (from: number, length: number) => new TextDecoder().decode(bytes.subarray(from, from + length));
    parts.set(decode(at + 30, nameSize), decode(start, size));
    at = start + size;
  }
  return parts;
}
const plain = (xml: string) => xml.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

Deno.test("the workbooks: a tab for each kind with its headings and notes, and one of them can be connected as it is", async () => {
  const kinds = JSON.parse(await Deno.readTextFile(new URL("../../../spec/sheet_kinds.json", import.meta.url))) as {
    kind: string; columns: string[]; extras: string[]; shown: string[]; private_to: string[]; book: string; readers: string[]; apart: string[];
  }[];
  // What the spec marks as money or as private data of a person.
  const schema = JSON.parse(await Deno.readTextFile(new URL("../../../spec/schema.json", import.meta.url))) as {
    tables: { name: string; columns: { name: string; type: string; pii: boolean }[] }[];
  };
  const marked = (kind: string, header: string) => {
    const c = schema.tables.find((t) => t.name === kind)!.columns.find((x) => x.name === header || `${x.name}_inr` === header);
    return header.endsWith("_inr") || c?.type === "money" || c?.pii === true;
  };
  for (const book of ["setup", "sales", "money", "daily", "private"]) {
    const name = `Kiganto-${book}.xlsx`;
    const own = kinds.filter((k) => k.book === book || (book === "money" && k.apart.length > 0)).map((k) => ({
      ...k,
      heads: [...k.columns.filter((h) => book !== "daily" || !k.apart.includes(h)), ...k.extras, ...k.shown],
    }));
    const parts = await workbook(name);
    const strings = [...parts.get("xl/sharedStrings.xml")!.matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map((m) => plain(m[1]));
    const tabs = [...parts.get("xl/workbook.xml")!.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
    assertEquals([...tabs].sort(), ["Guide", "Headings", ...own.map((k) => k.kind)].sort());
    assertEquals(tabs.slice(0, 2), ["Guide", "Headings"]);
    const row1 = (n: number) => [...parts.get(`xl/worksheets/sheet${n}.xml`)!.matchAll(/<c r="[A-Z]+1"[^>]*t="s"><v>(\d+)<\/v>/g)].map((m) => strings[Number(m[1])]);
    for (const k of own) {
      const at = tabs.indexOf(k.kind) + 1;
      assertEquals(row1(at), k.heads);
      // One row only: an example in here would be taken for a record.
      assertEquals((parts.get(`xl/worksheets/sheet${at}.xml`)!.match(/<row /g) ?? []).length, 1);
      const notes = [...parts.get(`xl/comments${at}.xml`)!.matchAll(/<t [^>]*>([\s\S]*?)<\/t>/g)].map((m) => plain(m[1]));
      assertEquals(notes, k.heads.map((h) => HELP[k.kind][h].note));
      if (book === "daily") assertEquals([k.heads.filter((h) => marked(k.kind, h)), k.readers, k.private_to], [[], [], []]);
      if (book !== "private") assertEquals(k.private_to, []);
    }
    if (book === "daily") {
      // As the file comes from Google Drive: connected without a change, a row typed, saved.
      const w = world([row1(tabs.indexOf("tasks") + 1), ["Edit the reel", "with captions"]]);
      await w.run();
      assertEquals([w.store.saves, w.store.errors], [1, [null]]);
    }
  }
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
  assertEquals(w.store.finished, false);
  assert(w.store.saves > 3000 && w.store.saves < 5000);
  w.pass(60_000);
  await w.run();
  assertEquals([w.store.saves, Object.keys(w.store.done ?? {}).length, w.store.taken.length, w.store.finished], [5000, 5000, 5000, true]);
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
  w.pass(60_000);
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
  const kinds = JSON.parse(await read("../../../spec/sheet_kinds.json")) as { kind: string; columns: string[]; extras: string[]; shown: string[]; apart: string[] }[];
  assertEquals(kinds.length, 40);
  for (const k of kinds) {
    assertEquals((await read(`../../../templates/sheets/${k.kind}.csv`)).trim(), [...k.columns.filter((h) => !k.apart.includes(h)), ...k.extras, ...k.shown].join(","));
    if (k.kind !== "blockers") assertEquals((await read(`../../../templates/import/${k.kind}.csv`)).trim(), k.columns.join(","));
  }
});
