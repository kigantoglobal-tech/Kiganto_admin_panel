// People who move rows about in a connected Google Sheet: cut, paste, sort, edit, undo, delete, copy, by chance and many times.
//
//   node supabase/tests/sheets/fuzz/fuzz.mjs                 against the running local stack (CI, "database tests")
//   node supabase/tests/sheets/fuzz/fuzz.mjs --seeds=1-200   other or more seeds; --steps=40; --rows=150; --loud prints every step
//   ... --plain    only what is done in the sheet: not the panel's own changes, and no copy of the file (seed 80022 with 70 steps
//                  is a case that failed once: P5-SHEETS-review-3, T-5)
//   ... --busy     people and the panel also work during a look: before every request to Google, at the moment of our writing too,
//                  and before the calls that take, give and note (P5-SHEETS-review-5, W-1 and W-2). --gentle: not at the writing
//   ... --no-clash the panel and a person never change the very same cell between two looks (the seeds of before 30 December 2026)
//   ... --broken   with --busy: lines often move just as values are written, some writings are done and their answer never comes,
//                  and some fail before anything is written
//
// The real function (sync-sheets/handler.ts) and the real database, with the made-up Google of its tests. All of it is one
// transaction that is rolled back. The same seed does the same.
//
// This file knows what each line of the sheet stands for, whatever its hidden id says: a "thing". After every look:
//   - a record belongs to one thing for ever, and a thing has one record at most (nothing twice, nothing exchanged);
//   - a record says what its thing said at some time, never what another one said;
//   - a line that says "Saved" and its record say the same, and the money in the panel is the money of the things that have a record;
//   - what somebody typed is still in a line that says "Saved", unless the panel changed that very cell since the last look: a change
//     that is lost would be written over with the old words, and then sheet and panel agree again (noted before every look);
//   - what the panel changed is in the record until the sheet has shown it: an older value of the sheet never wins (W-10);
//   - whatever cannot be known waits.
// At the end somebody does what the lines ask for (empties the ids of the rows that say so, answers yes or no in the panel):
// then every line is saved, and there are as many records as there ever were things that were saved.
import { FakeGoogle, fakeTab, keyFile } from "../../../functions/sync-sheets/fixtures.ts";
import { createGoogle } from "../../../functions/sync-sheets/google.ts";
import { runSheets } from "../../../functions/sync-sheets/handler.ts";
import { lit, open } from "../../imports/golive/session.mjs";

const arg = (name, usual) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? usual;
const BUSY = process.argv.includes("--busy");
const GENTLE = process.argv.includes("--gentle");
const CLASH = !process.argv.includes("--plain") && !process.argv.includes("--no-clash");
const BROKEN = process.argv.includes("--broken");
let during = 0, panels = 0, broken = 0;
const LOUD = process.argv.includes("--loud");
const PLAIN = process.argv.includes("--plain");
const STEPS = Number(arg("steps", 24));
const ROWS = Number(arg("rows", 30));
const [FROM, TO] = arg("seeds", "1-12").split("-").map(Number);
const FOUNDER = "a0000000-0000-4000-8000-000000000001";
const COLUMNS = {
  payments: ["brand_slug", "invoice_number", "amount_inr", "received_on", "method", "reference"],
  tasks: ["title", "brand_slug", "department_code", "assignee_work_email", "due_at", "priority"],
};

const db = open();
const json = async (text) => db.json(text);
const J = (v) => (v === null || v === undefined ? "null" : `${lit(JSON.stringify(v))}::jsonb`);
const A = (v) => `array[${v.map(lit).join(",")}]::text[]`;
/** One of the calls that the function makes, as the role it has. */
const call = async (text) => {
  const out = await db.sql(`set local role service_role; select to_jsonb(${text}); reset role`);
  return out === "" ? null : JSON.parse(out);
};
const store = (file) => ({
  key: async () => KEY,
  claim: async () => {
    // Everything is one transaction, so its clock stands still: the turn of the last run is taken off by hand.
    await db.sql(`update public.sheet_files set busy_until = null, next_look_at = now() where id = ${lit(file)}`);
    return (await call(`public.sheet_claim(1, ${lit(file)})`)).map((f) => ({ ...f, look: false, watch: null }));
  },
  looked: async () => {},
  watched: async () => {},
  hold: async (run) => (await call(`public.sheet_hold(${lit(run)})`)) === true,
  begin: (tab, header, rows) => call(`public.sheet_tab_begin(${lit(tab)}, ${A(header)}, ${rows})`),
  copy: async (tab, ids) => (await call(`public.sheet_is_copy(${lit(tab)}, ${A(ids)})`)) === true,
  match: async (tab, header, rows, present) => (await call(`public.sheet_rows_match(${lit(tab)}, ${A(header)}, ${J(rows)}, ${A(present)})`)) ?? {},
  here: (tab, rows, header, changed) => db.sql(`set local role service_role; do $do$ begin perform public.sheet_rows_here(${lit(tab)}, ${J(rows)}, ${A(header)}, ${J(changed)}); end $do$; reset role`),
  take: (tab, header, rows, dry, run) => call(`public.sheet_rows_take(${lit(tab)}, ${A(header)}, ${J(rows)}, ${dry}, ${lit(run)})`),
  checked: async () => {},
  tabDone: (tab, hash) => db.sql(`select public.sheet_tab_done(${lit(tab)}, ${lit(hash)}, true)`),
  lists: async () => null,
  listed: async () => {},
  outbox: async (tab, header, run) => (await call(`public.sheet_outbox(${lit(tab)}, ${A(header)}, 500, ${lit(run)})`)) ?? [],
  writing: async (tab, cells, run) => (await call(`public.sheet_writing(${lit(tab)}, ${J(cells)}, ${run === null ? "null" : lit(run)})`)) === true,
  written: (tab, keys) => call(`public.sheet_written(${lit(tab)}, ${A(keys)})`),
  fileDone: async () => false,
  note: async () => {},
});
const KEY = await keyFile();

/** Numbers by chance, the same ones for the same seed (mulberry32). */
function dice(seed) {
  let a = seed * 7919;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { below: (n) => Math.floor(next() * n), one: (list) => list[Math.floor(next() * list.length)], chance: (p) => next() < p };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** The same payment, whatever else is written about it: invoice, amount, day and reference (that is how the panel knows it too). */
const alike = (kind, a, b) => same(a, b) || (kind === "payments" && a[5] !== null && [1, 2, 3, 5].every((c) => a[c] === b[c]));
const day = (n) => new Date(Date.UTC(2026, 10, 1 + n)).toISOString().slice(0, 10);

async function game(seed, kind) {
  const d = dice(seed);
  const wide = COLUMNS[kind].length;
  let file = `f0000000-0000-4000-8000-${String(seed).padStart(11, "0")}${kind === "tasks" ? 1 : 2}`;
  let tab = file.replace(/^f/, "b");
  let id = `fuzz-${kind}-${seed}-000000000000`;
  await db.sql(`insert into public.sheet_files (id, file_id, title, status, connected_by) values (${lit(file)}, ${lit(id)}, 'Fuzz', 'connected', ${lit(FOUNDER)});
    insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, person_role, status, started_at)
    values (${lit(tab)}, ${lit(file)}, 0, ${lit(kind)}, ${lit(kind)}, ${lit(FOUNDER)}, 'founder', 'live', now())`);

  const movedOld = new Map();
  const cutOut = new Map(); // hidden id -> the thing whose cells were cut out of that line
  let ending = false;
  let serial = 0;
  const things = []; // {said: [cells, ...], record}
  const amounts = new Set();
  const amount = () => {
    let n;
    do n = 100 + d.below(ROWS * 250); while (amounts.has(n));
    amounts.add(n);
    return n;
  };
  const cells = () => {
    serial += 1;
    return kind === "payments"
      ? ["test-threads", d.one(["FUZZ-1", "FUZZ-2", "FUZZ-3"]), amount(), day(d.below(40)), d.one(["bank_transfer", "upi", null]), d.chance(0.5) ? `R-${seed}-${serial}` : null]
      : [`Job ${seed}-${serial} ${d.one(["reel", "post", "page"])}`, d.one(["test-threads", "demo-foods"]), "social_media", d.one(["jai.test@kigantoglobal.test", "isha.test@kigantoglobal.test"]), `${day(70 + d.below(40))} 17:00`, d.one(["low", "normal", "high"])];
  };
  const thing = (said) => {
    const t = { n: things.length, said: [[...said]], record: null };
    things.push(t);
    return t;
  };

  // The sheet: line by line, the cells of its first columns, and beside it what each line stands for.
  const google = new FakeGoogle();
  let sheet = fakeTab(0, kind, [COLUMNS[kind]]);
  google.files.set(id, { title: "Fuzz", tabs: [sheet], permissions: [] });
  const is = [null]; // is[row] = thing or null, the first row is the headings
  const read = (r) => Array.from({ length: wide }, (_, c) => sheet.grid[r]?.[c] ?? null);
  const put = (r, values) => {
    while (sheet.grid.length <= r) sheet.grid.push([]);
    while (is.length <= r) is.push(null);
    for (let c = 0; c < wide; c += 1) {
      while (sheet.grid[r].length <= c) sheet.grid[r].push(null);
      sheet.grid[r][c] = values[c];
    }
  };
  const EMPTY = Array(wide).fill(null);
  const full = () => is.flatMap((t, r) => (t ? [r] : []));
  const add = (r) => {
    const c = cells();
    put(r, c);
    is[r] = thing(c);
  };
  for (let r = 1; r <= ROWS; r += 1) add(r);

  /** telling: the copy of a payment is another payment only when its amount is another one; else the panel knows it by its reference. */
  const edit = (r, telling = false) => {
    const now = read(r);
    if (kind === "payments") {
      const c = telling ? 2 : d.one([2, 2, 3, 4, 5]);
      now[c] = c === 2 ? amount() : c === 3 ? day(d.below(40)) : c === 4 ? d.one(["bank_transfer", "upi", "cheque"]) : `R-${seed}-${(serial += 1)}`;
    } else {
      const c = telling ? 0 : d.one([0, 0, 3, 4, 5]);
      now[c] = c === 0 ? `${now[0]} v${(serial += 1)}` : c === 3 ? d.one(["jai.test@kigantoglobal.test", "isha.test@kigantoglobal.test"]) : c === 4 ? `${day(70 + d.below(40))} 17:00` : d.one(["low", "normal", "high", "urgent"]);
    }
    now.forEach((v, k) => {
      if (v === read(r)[k]) return;
      (is[r].fresh ??= new Map()).set(k, v);
      sinceRead.set(is[r], (sinceRead.get(is[r]) ?? new Set()).add(k));
    });
    put(r, now);
    is[r].said.push(now);
    // Pasted over another line and changed before anybody looked: the same as typing over the whole line.
    if (is[r].pasted) Object.assign(is[r], { over: is[r].pasted.on, root: undefined });
  };
  const free = () => {
    const holes = is.flatMap((t, r) => (r > 0 && !t ? [r] : []));
    return holes.length > 0 && d.chance(0.5) ? d.one(holes) : is.length;
  };
  const sinceRead = new Map(); // thing -> the columns that were typed in since Google was last read
  let before = null;
  let copied = false;
  let copies = 0;
  const keep = () => {
    before = { grid: sheet.grid.map((row) => row.slice(0, wide)), is: [...is] };
  };
  const shuffled = (rows) => {
    const out = [...rows];
    for (let i = out.length - 1; i > 0; i -= 1) {
      const k = d.below(i + 1);
      [out[i], out[k]] = [out[k], out[i]];
    }
    return out;
  };
  const steps = {
    edit: () => edit(d.one(full())),
    editSome: () => shuffled(full()).slice(0, 5).forEach((r) => edit(r)),
    type() {
      const r = free();
      add(r);
      // Cells were cut out of this line a moment ago, and its id is still there.
      const key = sheet.grid[r][sheet.grid[0].indexOf("panel_id")] ?? "";
      is[r].over = stood.get(key) ?? cutOut.get(key);
    },
    cutPaste() {
      const from = d.one(full());
      if (things.some((t) => t.from === is[from])) return; // as in loseIds: the copy has the id already
      const to = free();
      const key = sheet.grid[from][sheet.grid[0].indexOf("panel_id")];
      if (key) cutOut.set(key, is[from]); // during a look: the line got its id a moment ago
      put(to, read(from));
      is[to] = is[from];
      put(from, EMPTY);
      is[from] = null;
      if (d.chance(0.5)) edit(to);
    },
    clear() {
      const r = d.one(full());
      const was = is[r];
      put(r, EMPTY);
      is[r] = null;
      if (d.chance(0.4)) add(r); // something else is typed there at once: for whoever reads it, a big change of the same line
      if (is[r]) is[r].over = was;
    },
    deleteRow() {
      const r = d.one(full());
      sheet.grid.splice(r, 1);
      is.splice(r, 1);
    },
    moveRow() {
      const r = d.one(full());
      const [row] = sheet.grid.splice(r, 1);
      const [t] = is.splice(r, 1);
      while (is.length < sheet.grid.length) is.push(null); // the panel wrote below the last line
      const to = 1 + d.below(sheet.grid.length);
      sheet.grid.splice(to, 0, row);
      is.splice(to, 0, t);
    },
    sort() {
      // With the hidden column: whole rows.
      const order = shuffled(full());
      const rows = order.map((r) => sheet.grid[r]);
      const what = order.map((r) => is[r]);
      sheet.grid.splice(1, sheet.grid.length, ...rows);
      is.splice(1, is.length, ...what);
    },
    sortCells() {
      // A part of the sheet was marked, and the hidden column was not in it.
      const rows = full().filter(() => d.chance(0.4));
      const order = shuffled(rows);
      const was = order.map((r) => [read(r), is[r]]);
      rows.forEach((r, i) => {
        put(r, was[i][0]);
        is[r] = was[i][1];
      });
      if (d.chance(0.5)) for (const r of rows.slice(0, 2)) edit(r);
    },
    copyRow() {
      // With its id, and one cell of the copy is changed.
      const r = d.one(full());
      const to = is.length;
      sheet.grid[to] = [...sheet.grid[r]];
      copied = true;
      is[to] = Object.assign(thing(read(r)), { from: is[r] });
      edit(to, true);
      is[to].said.shift(); // what it said before the change nobody ever saw
    },
    copyCells() {
      const r = d.one(full());
      const to = is.length;
      put(to, read(r));
      is[to] = thing(read(r));
      edit(to, true);
      is[to].said.shift(); // what it said before the change nobody ever saw
    },
    pasteOver() {
      const [a, b] = shuffled(full());
      const was = is[b];
      put(b, read(a));
      const root = is[a].root ?? is[a];
      is[b] = Object.assign(thing(read(a)), { root, pasted: { on: was, of: is[a] } });
      if (d.chance(0.5)) {
        // Changed before anybody looked: the same as typing over the whole line.
        edit(b, true);
        is[b].said.shift();
        Object.assign(is[b], { over: was, root: undefined });
      }
    },
    loseIds() {
      // One id on two lines, and the first one loses it before anybody looked: the copy is taken for the row, and that is as good.
      if (copied) return;
      const at = sheet.grid[0].indexOf("panel_id");
      for (const r of full()) if (at >= 0 && d.chance(0.3)) sheet.grid[r][at] = null;
      if (d.chance(0.5)) edit(d.one(full()));
    },
    undo() {
      if (!before) return;
      // Our columns stay as they are: Google undoes what this person did.
      for (let r = 1; r < Math.max(is.length, before.is.length); r += 1) {
        put(r, before.grid[r] ?? EMPTY);
        is[r] = before.is[r] ?? null;
        if (is[r]) is[r].said.push(read(r));
      }
      before = null;
      for (const t of things) t.fresh = undefined;
    },
  };
  const often = ["edit", "edit", "edit", "editSome", "type", "cutPaste", "cutPaste", "clear", "deleteRow", "moveRow", "sort", "sortCells", "copyRow", "copyCells", "pasteOver", "loseIds", "undo"];
  if (!PLAIN) often.push("panel", "panel", "panelBack", "copyFile");

  const story = [];
  const fail = (what) => {
    console.log(story.join("\n"));
    console.log(sheet.grid.map((row, r) => `${r + 1} [${is[r]?.n ?? "-"}] ${row.map((c) => c ?? "").join(" | ")}`).join("\n"));
    throw new Error(`seed ${seed}, ${kind}: ${what}`);
  };
  const act = (op, when) => {
    const was = is.map((t, r) => [t?.n, JSON.stringify(read(r))]);
    const lines = new Map(is.flatMap((t, r) => (t ? [[t, read(r)]] : [])));
    steps[op]();
    // Somebody changes one cell of a line in which a stray value of the panel stands at that moment: they never said that value.
    // The record may have their cell and what the line said before.
    is.forEach((t, r) => {
      const before = t && lines.get(t);
      if (before && !same(before, read(r)) && !t.said.some((c) => same(c, before))) t.mixed = true;
    });
    const now = is.map((t, r) => `${r + 1} [${t?.n ?? "-"}] ${JSON.stringify(read(r))}`).filter((_, r) => was[r]?.[0] !== is[r]?.n || was[r]?.[1] !== JSON.stringify(read(r)));
    story.push(`   DURING a look: ${op}${when}: ${now.length > 6 ? `${now.length} rows` : now.join("; ")}`);
  };
  // What the panel changed and no line of the record has shown yet: record -> column -> value. Until then nobody can have typed
  // over it knowingly, so the record keeps it.
  const due = new Map();
  const agreed = new Map(); // record -> what sheet and panel said when the line was last found saved
  const shown = () => {
    is.forEach((t, r) => {
      const cells = t?.record && due.get(t.record);
      if (cells) for (const [c, v] of cells) if (same(read(r)[c], v)) cells.delete(c);
    });
  };
  const unanswered = new Map(); // thing -> what it said just before a writing whose answer never came
  const moved = new Map(); // record -> the columns that the panel changed since the line was last found saved
  let typed = []; // what stood in every line just before the last look
  const look = async (which = file) => {
    if (BUSY && !ending && which === file && !copied && d.chance(0.6)) {
      let left = 1 + d.below(3);
      google.meanwhile = (asked) => {
        if (GENTLE && asked.path.endsWith(":batchUpdate")) return;
        if (left < 1 || !d.chance(0.3) || full().length < 6) return;
        left -= 1; during += 1;
        const op = d.one(["edit", "edit", "edit", "moveRow", "sort", "deleteRow", "type", "cutPaste"]);
        shown();
        act(op, "");
      };
      const acts = google.meanwhile;
      google.meanwhile = (asked) => {
        acts(asked);
        if (asked.path.endsWith("batchGetByDataFilter")) sinceRead.clear();
      };
      if (BROKEN) {
        const at = google.meanwhile;
        google.meanwhile = (asked) => {
          at(asked);
          // A value of the panel is on its way: that is the moment in which lines should not move, so here they often do.
          const values = asked.path.endsWith(":batchUpdate") && asked.body.requests.some((x) => x.updateCells?.range.startRowIndex > 0 && x.updateCells.range.startColumnIndex < wide);
          if (values && full().length > 6 && d.chance(0.6)) {
            during += 1;
            const op = d.one(["moveRow", "deleteRow", "sort", "cutPaste"]);
            shown();
            act(op, ", just as values are written");
          }
          // Typed since the last reading into the very cell that is hit now: lost, whichever line it is (docs/08, known limit 1).
          if (values) {
            for (const { updateCells: x } of asked.body.requests) {
              const [t, c] = [is[x?.range.startRowIndex], x?.range.startColumnIndex];
              if (t && sinceRead.get(t)?.has(c)) (t.doubt ??= new Set()).add(c);
            }
          }
          // What a line says after our writing, and nobody typed there, is not what somebody typed: before the first one it is.
          if (asked.path.endsWith(":batchUpdate")) for (const [r, t] of is.entries()) if (t && !unanswered.has(t)) unanswered.set(t, read(r));
          if (!asked.path.endsWith(":batchUpdate") || !d.chance(values ? 0.4 : 0.1)) return;
          broken += 1;
          // Somebody typed the very value that was on its way to another row: nobody can tell it from a stray one (docs/08).
          for (const { updateCells: x } of asked.body.requests) {
            const c = x?.range.startColumnIndex;
            const v = Object.values(x?.rows?.[0]?.values?.[0]?.userEnteredValue ?? {})[0];
            for (const t of things) if (c < wide && t.fresh?.get(c) === v) (t.doubt ??= new Set()).add(c);
          }
          const before = d.chance(0.3);
          story.push(`   DURING a look: ${before ? "a writing fails" : "a writing is done, and its answer never comes"}`);
          if (before) google.next.push({ path: ":batchUpdate", status: 503 });
          else google.written = () => {
            google.written = null;
            throw new Error("no answer");
          };
        };
      }
      const real = store(which);
      const late = (f) => async (...a) => { if (d.chance(0.3)) { panels += 1; const t = await panel(); if (t) story.push(`   DURING a look: the panel changes thing ${t.n}`); } return f(...a); };
      const s = await runSheets({ db: { ...real, outbox: late(real.outbox), written: late(real.written), take: late(real.take) }, google: (key) => createGoogle(key, google.fetch), newId: () => crypto.randomUUID(), log: (l) => /failed|refused|tab /.test(l) && story.push(`   log ${l}`), sleep: () => Promise.resolve(), now: () => 0 }, which);
      google.meanwhile = google.written = null;
      if (s.state !== "ok") fail(`the run says ${JSON.stringify(s)}`);
      // Whose record is one that nobody has looked at yet: the thing that said exactly this.
      for (const r of await rows()) if (r.record_id && r.cells && !owner.has(r.record_id)) {
        const by = things.filter((t) => !t.record && t.said.some((c) => same(c, r.cells)));
        if (by.length === 1) { by[0].record = r.record_id; owner.set(r.record_id, by[0]); }
      }
    }
    shown();
    if (which === file) {
      copied = false;
      typed = is.map((t, r) => (t ? read(r).map((v, c) => (unanswered.has(t) && t.fresh?.get(c) !== v ? unanswered.get(t)[c] : v)) : null));
      unanswered.clear();
    }
    const s = await runSheets(
      { db: store(which), google: (key) => createGoogle(key, google.fetch), newId: () => crypto.randomUUID(), log: (l) => /failed|refused|tab /.test(l) && story.push(`   log ${l}`), sleep: () => Promise.resolve(), now: () => 0 },
      which,
    );
    if (s.state !== "ok") fail(`the run says ${JSON.stringify(s)}`);
    shown();
  };
  const RECORD =
    kind === "payments"
      ? `select r.row_key, r.row_no, r.status, r.message, r.id, r.same_as, r.answer, r.held, r.gone_at is not null as gone, r.record_id, case when p.id is not null then
           jsonb_build_array('test-threads', i.number, p.amount / 100, p.received_on, p.method, p.reference) end as cells from public.sheet_rows r left join public.payments p on p.id = r.record_id left join public.invoices i on i.id = p.invoice_id`
      : `select r.row_key, r.row_no, r.status, r.message, r.id, r.same_as, r.answer, r.held, r.gone_at is not null as gone, r.record_id, case when k.id is not null then
           jsonb_build_array(k.title, b.slug, 'social_media', w.work_email, to_char(k.due_at at time zone 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI'), k.priority) end as cells
         from public.sheet_rows r left join public.tasks k on k.id = r.record_id left join public.brands b on b.id = k.brand_id left join public.people w on w.id = k.assignee_id`;
  const rows = () => json(`select coalesce(jsonb_agg(z), '[]') from (${RECORD} where r.tab_id = ${lit(tab)}) z`);
  const owner = new Map(); // record -> thing
  const stood = new Map(); // hidden id -> the thing it stood beside at the last look
  const check = async (last) => {
    const at = sheet.grid[0].indexOf("panel_id");
    const state = sheet.grid[0].indexOf("panel_state");
    const all = await rows();
    const by = new Map(all.map((r) => [r.row_key, r]));
    // --thing=4 follows one of them.
    const r4 = is.findIndex((t) => t && t.n === Number(arg("thing", -1)));
    const w = r4 > 0 ? by.get(sheet.grid[r4][at]) : null;
    if (w) story.push(`   thing: row ${r4 + 1} ${w.status} ${String(w.message).slice(0, 130)} record ${w.record_id?.slice(0, 4)} asked about ${w.same_as?.slice(0, 4)} ${w.answer ?? ""}`);
    // Two lines that say the same in every cell are the same for everybody: which of them has the record does not matter.
    for (let r = 1; r < is.length; r += 1) {
      const had = is[r] && owner.get(by.get(sheet.grid[r][at])?.record_id);
      const twin = had && had !== is[r] ? is.indexOf(had) : -1;
      if (twin > 0 && alike(kind, read(twin), read(r))) { [is[twin], is[r]] = [is[r], is[twin]]; is[twin].fresh = is[r].fresh = undefined; }
      // The same when a line was copied as it is and the first one was changed or lost its id afterwards.
      // And a payment is known by its reference: whichever line names it, once the other one says something else, has it.
      else if (had && had !== is[r] && !is[r].record && ((had.root ?? had) === (is[r].root ?? is[r]) || (kind === "payments" && read(r)[5] !== null)) && had.said.some((c) => alike(kind, c, read(r)))) {
        const copy = is[r];
        is[r] = had;
        had.fresh = copy.fresh = undefined;
        if (twin > 0) {
          is[twin] = copy;
          copy.said.push(read(twin), ...had.said);
        }
      }
    }
    for (let r = 1; r < is.length; r += 1) {
      if (!is[r]) {
        if ((sheet.grid[r]?.[at] ?? null) !== null || (sheet.grid[r]?.[state] ?? "") !== "") fail(`row ${r + 1} is empty and still says "${sheet.grid[r][state]}"`);
        continue;
      }
      const row = by.get(sheet.grid[r][at]);
      if (row?.status === "saved") stood.set(row.row_key, is[r]);
      if (!row) fail(`row ${r + 1} has no id the panel knows`);
      if (row.status === "saved") {
        const t = is[r];
        const had = owner.get(row.record_id);
        // Everything in a line was typed over between two looks: nobody can tell that from a correction, so it may keep the record.
        // Nor can anybody when a whole line was copied and changed and the first one was deleted, all between two looks; or when
        // it was pasted over another one and then deleted while it was held itself. Nor when a line was copied with its id, and
        // before the next look the whole file was copied and connected instead (941005): two lines with one id, and the first is as good.
        if (had && had !== t && (t.over === had || t.either === had || (t.from === had && !is.includes(had)) || (had.took === t && !is.includes(had)) || (t.pasted?.on === had && !is.includes(t.pasted.of))) && !t.record) {
          t.over = undefined;
          t.took = had; // an undo gives it back
          t.said.push(...had.said);
          t.mixed ||= had.mixed;
          had.gave = true;
          had.record = null;
          owner.delete(row.record_id);
        } else if (had && had !== t && kind === "payments" && ((had.root ?? had) === (t.root ?? t) || (read(r)[5] !== null && had.said.some((c) => c[5] === read(r)[5])))) {
          // One is a copy of the other, or both name the same payment: which of the two lines has which record is as good.
          had.record = t.record;
          if (t.record) owner.set(t.record, had);
          t.record = null;
          [t.said, had.said] = [[...t.said, ...had.said], [...had.said, ...t.said]];
          t.mixed = had.mixed = t.mixed || had.mixed;
        } else if (had && had !== t) fail(`row ${r + 1} is thing ${t.n}, and its record was thing ${had.n}`);
        // Its cells stand elsewhere, and something else was typed into the line they were cut out of, all before anybody looked: that
        // line keeps the record, as a big change, and this one is new.
        const heir = t.record && t.record !== row.record_id ? is.find((x, k) => x && x !== t && !x.record && x.over === t && by.get(sheet.grid[k][at])?.record_id === t.record) : undefined;
        if (heir) {
          heir.over = undefined;
          heir.record = t.record;
          heir.said.push(...t.said);
          heir.mixed ||= t.mixed;
          owner.set(t.record, heir);
          t.record = null;
        }
        if (t.record && t.record !== row.record_id) fail(`row ${r + 1}, thing ${t.n}, has a second record; the first one is in ${JSON.stringify(all.filter((x) => x.record_id === t.record).map((x) => [x.row_no, x.status, x.gone, x.held]))}`);
        t.record = row.record_id;
        t.over = undefined; // from now on it is known by its own record
        if (t.mixed) t.said.push(read(r));
        owner.set(row.record_id, t);
        const lost = (typed[r] ?? read(r)).findIndex((v, c) => v !== read(r)[c] && !moved.get(row.record_id)?.has(c) && !t.doubt?.has(c));
        if (lost >= 0) fail(`row ${r + 1}, thing ${t.n}: ${COLUMNS[kind][lost]} was typed as ${JSON.stringify(typed[r][lost])}, and the line is saved with ${JSON.stringify(read(r)[lost])}`);
        if (BUSY && t.fresh) for (const [c, v] of t.fresh) if (!t.doubt?.has(c) && !moved.get(row.record_id)?.has(c) && !movedOld.get(row.record_id)?.has(c) && read(r)[c] !== v) fail(`row ${r + 1}, thing ${t.n}: ${COLUMNS[kind][c]} was typed as ${JSON.stringify(v)} during a look and is lost: ${JSON.stringify(read(r)[c])}`);
        agreed.set(row.record_id, read(r));
        t.fresh = t.doubt = undefined;
        if (moved.has(row.record_id)) movedOld.set(row.record_id, moved.get(row.record_id)); else movedOld.delete(row.record_id);
        moved.delete(row.record_id);
        for (const [c, v] of due.get(row.record_id) ?? []) if (!same(row.cells[c], v)) fail(`row ${r + 1}, thing ${t.n}: the panel changed ${COLUMNS[kind][c]} to ${JSON.stringify(v)}, the sheet never showed it, and the record says ${JSON.stringify(row.cells[c])}`);
        if (last && due.get(row.record_id)?.size > 0) fail(`row ${r + 1}, thing ${t.n}: a change of the panel never came into the sheet`);
        if (!same(row.cells, read(r))) fail(`row ${r + 1} says Saved, but the record says ${JSON.stringify(row.cells)}`);
        if (!/^(Saved|Changed)/.test(String(sheet.grid[r][state]))) fail(`row ${r + 1} is saved and says "${sheet.grid[r][state]}"`);
      } else if (last) {
        fail(`row ${r + 1} is still open: ${row.status} ${row.message}`);
      }
    }
    typed = [];
    for (const t of things) t.from = t.pasted = t.either = undefined;
    // What the panel has altogether, in a row or not.
    const [n, sum] = (await db.sql(kind === "payments"
      ? `select count(*) || ' ' || coalesce(sum(p.amount), 0) / 100 from public.payments p join public.invoices i on i.id = p.invoice_id where i.number ~ '^FUZZ-' and p.cancelled_at is null`
      : `select count(*) || ' 0' from public.tasks where title ~ ${lit(`^Job ${seed}-`)}`)).split(" ").map(Number);
    if (n !== owner.size + all.filter((r) => r.record_id && !owner.has(r.record_id) && !r.gone).length) fail(`${n} records for ${owner.size} things that were saved`);
    const told = kind === "payments"
      ? await json(`select coalesce(jsonb_agg(jsonb_build_array(p.id, jsonb_build_array('test-threads', i.number, p.amount / 100, p.received_on, p.method, p.reference))), '[]') from public.payments p join public.invoices i on i.id = p.invoice_id where i.number ~ '^FUZZ-'`)
      : [];
    let want = 0;
    for (const [record, now] of told) {
      const t = owner.get(record);
      if (!t) fail(`nobody knows the payment ${JSON.stringify(now)}`);
      if (!t.said.some((c) => alike(kind, c, now)) && !(t.mixed && now.every((v, k) => t.said.some((c) => c[k] === v)))) fail(`the record of thing ${t.n} says ${JSON.stringify(now)}, which it never said`);
      want += now[2];
    }
    if (kind === "payments" && want !== sum) fail(`the panel counts ${sum}, the things come to ${want}`);
    return all;
  };
  // Somebody answers the panel, and says the truth.
  const answer = async (all) => {
    const at = sheet.grid[0].indexOf("panel_id");
    let said = 0;
    const me = `select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: FOUNDER, role: "authenticated" }))}, true)`;
    const by = new Map(all.map((r) => [r.id, r]));
    const questions = JSON.parse((await db.sql(`${me}; set local role authenticated; select coalesce(jsonb_agg(q), '[]') from public.sheet_questions() q where q.tab_id = ${lit(tab)}; reset role`)).split("\n").at(-1));
    for (const q of questions) {
      const r = sheet.grid.findIndex((line, n) => n > 0 && line[at] === by.get(q.id)?.row_key);
      if (r < 1 || !is[r]) continue;
      const mine = q.choices.find((c) => owner.get(c.record) === is[r]) ?? q.choices.find((c) => {
        const t = owner.get(c.record);
        if (t !== undefined && t !== is[r] && is.includes(t) && kind === "payments" && read(r)[5] === null) return false; // the first one still stands in the sheet, and nothing names it
        // The same payment under the same reference: nobody would call that another one. (Of a copied task somebody may.)
        return (t !== undefined && !is[r].record && kind === "payments" && t.said.some((s) => alike(kind, s, read(r)))) || (t !== undefined && is[r].over === t && !is[r].record && !is.includes(t));
      });
      // Said before, and another line has it by now: "keep one of the two lines".
      if (mine && /^it was said to be a record that row/.test(by.get(q.id).message)) {
        story.push(`   taken out: row ${r + 1} [${is[r].n}], the same as [${owner.get(mine.record)?.n}]`);
        put(r, EMPTY);
        is[r] = null;
        said += 1;
        continue;
      }
      await db.sql(`${me}; set local role authenticated;
        do $do$ begin perform public.sheet_row_answer(${lit(q.id)}, ${lit(q.question)}, ${lit(mine?.record ?? null)}); end $do$; reset role`);
      story.push(`   answer: row ${r + 1} [${is[r].n}] is ${mine ? `the record of [${owner.get(mine.record)?.n}]` : "none of them"}`);
      said += 1;
    }
    return said;
  };

  // (Broken runs: the title, because among four priorities a stray one cannot be told from a typed one.)
  const COLUMN = kind === "payments" ? 2 : BROKEN ? 0 : 5;
  // The panel changes a record itself: the amount of a payment, the priority of a task.
  const panel = async () => {
    const known = [...owner].filter(([, t]) => is.includes(t));
    if (known.length === 0) return null;
    const [record, t] = d.one(known);
    const has = (await json(`select to_jsonb(z.cells) from (${RECORD} where r.record_id = ${lit(record)} and r.tab_id = ${lit(tab)}) z limit 1`));
    if (!has) return null;
    const now = [...has];
    const c = COLUMN;
    now[c] = kind === "payments" ? amount() : c === 0 ? `${now[0]} p${(serial += 1)}` : d.one(["low", "normal", "high", "urgent"].filter((p) => p !== now[c]));
    await db.sql(kind === "payments" ? `update public.payments set amount = ${now[2] * 100} where id = ${lit(record)}` : `update public.tasks set ${COLUMNS.tasks[c]} = ${lit(now[c])} where id = ${lit(record)}`);
    moved.set(record, (moved.get(record) ?? new Set()).add(c));
    // (Put back to what the sheet says anyway: nothing is on its way any more.)
    if (same(agreed.get(record)?.[c], now[c])) due.get(record)?.delete(c);
    else due.set(record, (due.get(record) ?? new Map()).set(c, now[c]));
    t.said.push(now);
    t.mixed = true; // from now on it may say one cell of the panel and one of the sheet
    return t;
  };
  steps.panel = panel;
  // The panel changes a cell, and before the sheet shows it somebody types another value there: the panel's stays.
  const clash = async () => {
    const t = await panel();
    if (!t) return;
    const at = is.indexOf(t);
    const now = read(at);
    const c = COLUMN;
    now[c] = c === 2 ? amount() : c === 0 ? `${now[0]} c${(serial += 1)}` : now[c] === "low" ? "high" : "low";
    put(at, now);
    t.said.push(now);
    story.push(`   the panel and somebody change the same cell of thing ${t.n}`);
  };
  // The panel writes its change into the sheet, and somebody puts the old value back at once.
  steps.panelBack = async () => {
    const t = await panel();
    if (!t) return;
    const old = read(is.indexOf(t));
    await look();
    await check(false);
    if (is.includes(t)) put(is.indexOf(t), old);
    t.fresh = undefined; // the whole line as it was, also what was typed during the look
  };
  // "File, Make a copy", with the hidden ids. While the first one is connected the copy is not started; once it was taken off,
  // the work goes on in the copy, and some of it was changed there before anybody connected it.
  steps.copyFile = async () => {
    copies += 1;
    if (copies > 2) return;
    const next = { file: file.replace(/^f./, `f${copies}`), tab: tab.replace(/^b./, `b${copies}`), id: `${id}-copy${copies}` };
    const twin = Object.assign(fakeTab(0, kind, sheet.grid), { columns: sheet.columns });
    google.files.set(next.id, { title: `Copy ${copies} of Fuzz`, tabs: [twin], permissions: [] });
    await db.sql(`insert into public.sheet_files (id, file_id, title, status, connected_by) values (${lit(next.file)}, ${lit(next.id)}, 'Copy of Fuzz', 'connected', ${lit(FOUNDER)});
      insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, person_role, status, started_at)
      values (${lit(next.tab)}, ${lit(next.file)}, 0, ${lit(kind)}, ${lit(kind)}, ${lit(FOUNDER)}, 'founder', 'first', now())`);
    if (sheet.grid[0].includes("panel_id") && sheet.grid.some((row, r) => r > 0 && row[sheet.grid[0].indexOf("panel_id")])) {
      await look(next.file);
      const said = await db.sql(`select status || ' ' || coalesce(stopped_for, '') from public.sheet_tabs where id = ${lit(next.tab)}`);
      if (!said.startsWith("stopped This is a copy")) fail(`a copy was started beside the first one: ${said}`);
    }
    if (d.chance(0.5)) return;
    await db.sql(`update public.sheet_tabs set status = 'off' where id = ${lit(tab)}; update public.sheet_tabs set status = 'first', stopped_for = null where id = ${lit(next.tab)}`);
    ({ file, tab, id } = next);
    for (const t of things) t.either = t.from;
    sheet = twin;
    before = null;
    shuffled(full()).slice(0, 2).forEach((r) => edit(r));
    await look();
    await check(false);
  };

  await look();
  await check(false);
  for (let n = 1; n <= STEPS; n += 1) {
    if (full().length < 8) add(free());
    const step = d.one(often);
    if (step !== "undo") keep();
    shown();
    const was = is.map((t, r) => [t?.n, JSON.stringify(read(r))]);
    await steps[step]();
    if (CLASH && d.chance(0.15)) await clash();
    // What changed, for whoever has to read a failure: row, thing, cells.
    const now = is.map((t, r) => `${r + 1} [${t?.n ?? "-"}] ${JSON.stringify(read(r))}`).filter((_, r) => was[r]?.[0] !== is[r]?.n || was[r]?.[1] !== JSON.stringify(read(r)));
    story.push(`${n} ${step}: ${now.length > 12 ? `${now.length} rows` : now.join("; ")}`);
    if (LOUD) console.log(story.at(-1));
    if (d.chance(0.6)) {
      await look();
      const all = await check(false);
      story.push(`   look: ${all.filter((r) => r.held).length} held, ${all.filter((r) => r.same_as && !r.gone).length} asked`);
      if (d.chance(0.3)) await answer(all);
    }
  }
  ending = true;
  // What the lines ask for, until nothing is open.
  let quiet = 0;
  for (let n = 0; n < 20 * ROWS; n += 1) {
    await look();
    const all = await check(false);
    const at = sheet.grid[0].indexOf("panel_id");
    const held = new Set(all.filter((r) => r.held && !r.gone).map((r) => r.row_key));
    let did = await answer(all);
    if (did === 0 && held.size > 0) {
      for (const line of sheet.grid.slice(1)) if (held.has(line[at])) line[at] = null;
      did = held.size;
    }
    // A line typed during a look and hit by a stray cell of a run that broke off: nobody knows what stood there, so the cell is
    // empty and the row says so. Whoever typed it fills it again. (Never a line that has a record.)
    if (BROKEN) {
      for (const row of all.filter((r) => r.status === "incomplete" && !r.gone && r.record_id === null && r.message === `${COLUMNS[kind][COLUMN]} is empty`)) {
        const r = sheet.grid.findIndex((line, k) => k > 0 && line[at] === row.row_key);
        const now = read(r);
        now[COLUMN] = is[r].said.findLast((c) => c[COLUMN] !== null)?.[COLUMN] ?? (kind === "payments" ? amount() : `Job ${seed}-${(serial += 1)}`);
        put(r, now);
        is[r].said.push(now);
        story.push(`   filled again: row ${r + 1} [${is[r].n}]`);
        did += 1;
      }
    }
    // Two lines that say the same in every cell: one of them is taken out.
    if (did === 0) {
      for (const row of all.filter((r) => r.status === "refused" && !r.gone && /^(the same as row|the same record is in row)/.test(r.message))) {
        const r = sheet.grid.findIndex((line, k) => k > 0 && line[at] === row.row_key);
        put(r, EMPTY);
        is[r] = null;
        did += 1;
      }
    }
    story.push(`end ${n}: ${did} put right`);
    // Twice: what was just written is read once more.
    quiet = did === 0 ? quiet + 1 : 0;
    if (quiet === 3) break;
  }
  await look();
  await check(true);
}

let done = 0;
try {
  await db.sql("begin; set local lock_timeout = '10s'; set session authorization postgres");
  await db.sql(`update public.people set auth_user_id = id where id = ${lit(FOUNDER)};
    insert into public.invoices (brand_id, kind, number, status, issued_on, due_on, amount, gst, total)
    select b.id, 'tax_invoice', 'FUZZ-' || n, 'sent', date '2026-10-01', date '2026-10-31', 1000000000, 0, 1000000000 from public.brands b, generate_series(1, 3) n where b.slug = 'test-threads'`);
  for (let seed = FROM; seed <= TO; seed += 1) {
    for (const kind of ["payments", "tasks"]) {
      if (kind === "payments") await db.sql("savepoint game");
      await game(seed, kind);
      done += 1;
    }
    await db.sql("rollback to savepoint game");
  }
  console.log(`ok - ${done} sheets of ${ROWS} rows, ${STEPS} steps each, seeds ${FROM} to ${TO}: nothing twice, nothing exchanged${BUSY ? `; somebody worked during a look ${during} times, the panel ${panels} times, a run broke off ${broken} times` : ""}`);
} catch (error) {
  console.error(String(error?.message ?? error).slice(0, 3000));
  process.exitCode = 1;
} finally {
  await db.end();
}
