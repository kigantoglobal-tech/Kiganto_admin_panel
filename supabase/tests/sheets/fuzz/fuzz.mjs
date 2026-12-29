// People who move rows about in a connected Google Sheet: cut, paste, sort, edit, undo, delete, copy, by chance and many times.
//
//   node supabase/tests/sheets/fuzz/fuzz.mjs                 against the running local stack (CI, "database tests")
//   node supabase/tests/sheets/fuzz/fuzz.mjs --seeds=1-200   other or more seeds; --steps=40; --rows=150; --loud prints every step
//
// The real function (sync-sheets/handler.ts) and the real database, with the made-up Google of its tests. All of it is one
// transaction that is rolled back. The same seed does the same.
//
// This file knows what each line of the sheet stands for, whatever its hidden id says: a "thing". After every look:
//   - a record belongs to one thing for ever, and a thing has one record at most (nothing twice, nothing exchanged);
//   - a record says what its thing said at some time, never what another one said;
//   - a line that says "Saved" and its record say the same, and the money in the panel is the money of the things that have a record;
//   - whatever cannot be known waits.
// At the end somebody does what the lines ask for (empties the ids of the rows that say so, answers yes or no in the panel):
// then every line is saved, and there are as many records as there ever were things that were saved.
import { FakeGoogle, fakeTab, keyFile } from "../../../functions/sync-sheets/fixtures.ts";
import { createGoogle } from "../../../functions/sync-sheets/google.ts";
import { runSheets } from "../../../functions/sync-sheets/handler.ts";
import { lit, open } from "../../imports/golive/session.mjs";

const arg = (name, usual) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? usual;
const LOUD = process.argv.includes("--loud");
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
  match: async (tab, header, rows, present) => (await call(`public.sheet_rows_match(${lit(tab)}, ${A(header)}, ${J(rows)}, ${A(present)})`)) ?? {},
  here: (tab, rows, header, changed) => db.sql(`set local role service_role; do $do$ begin perform public.sheet_rows_here(${lit(tab)}, ${J(rows)}, ${A(header)}, ${J(changed)}); end $do$; reset role`),
  take: (tab, header, rows, dry, run) => call(`public.sheet_rows_take(${lit(tab)}, ${A(header)}, ${J(rows)}, ${dry}, ${lit(run)})`),
  checked: async () => {},
  tabDone: (tab, hash) => db.sql(`select public.sheet_tab_done(${lit(tab)}, ${lit(hash)}, true)`),
  lists: async () => null,
  listed: async () => {},
  outbox: async (tab, header, run) => (await call(`public.sheet_outbox(${lit(tab)}, ${A(header)}, 500, ${lit(run)})`)) ?? [],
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
  const file = `f0000000-0000-4000-8000-${String(seed).padStart(11, "0")}${kind === "tasks" ? 1 : 2}`;
  const tab = file.replace(/^f/, "b");
  const id = `fuzz-${kind}-${seed}-000000000000`;
  await db.sql(`insert into public.sheet_files (id, file_id, title, status, connected_by) values (${lit(file)}, ${lit(id)}, 'Fuzz', 'connected', ${lit(FOUNDER)});
    insert into public.sheet_tabs (id, file_id, gid, title, kind, person_id, person_role, status, started_at)
    values (${lit(tab)}, ${lit(file)}, 0, ${lit(kind)}, ${lit(kind)}, ${lit(FOUNDER)}, 'founder', 'live', now())`);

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
  const sheet = fakeTab(0, kind, [COLUMNS[kind]]);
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
    put(r, now);
    is[r].said.push(now);
  };
  const free = () => {
    const holes = is.flatMap((t, r) => (r > 0 && !t ? [r] : []));
    return holes.length > 0 && d.chance(0.5) ? d.one(holes) : is.length;
  };
  let before = null;
  let copied = false;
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
      if ((sheet.grid[r][sheet.grid[0].indexOf("panel_id")] ?? null) !== null) is[r].over = true;
    },
    cutPaste() {
      const from = d.one(full());
      if (things.some((t) => t.from === is[from])) return; // as in loseIds: the copy has the id already
      const to = free();
      put(to, read(from));
      is[to] = is[from];
      put(from, EMPTY);
      is[from] = null;
      if (d.chance(0.5)) edit(to);
    },
    clear() {
      const r = d.one(full());
      put(r, EMPTY);
      is[r] = null;
      if (d.chance(0.4)) add(r); // something else is typed there at once: for whoever reads it, a big change of the same line
      if (is[r]) Object.assign(is[r], { over: true });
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
    },
    copyCells() {
      const r = d.one(full());
      const to = is.length;
      put(to, read(r));
      is[to] = thing(read(r));
      edit(to, true);
    },
    pasteOver() {
      const [a, b] = shuffled(full());
      put(b, read(a));
      const root = is[a].root ?? is[a];
      is[b] = Object.assign(thing(read(a)), { root });
      if (d.chance(0.5)) {
        // Changed before anybody looked: the same as typing over the whole line.
        edit(b, true);
        Object.assign(is[b], { over: true, root: undefined });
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
    },
  };
  const often = ["edit", "edit", "edit", "editSome", "type", "cutPaste", "cutPaste", "clear", "deleteRow", "moveRow", "sort", "sortCells", "copyRow", "copyCells", "pasteOver", "loseIds", "undo"];

  const story = [];
  const fail = (what) => {
    console.log(story.join("\n"));
    console.log(sheet.grid.map((row, r) => `${r + 1} [${is[r]?.n ?? "-"}] ${row.map((c) => c ?? "").join(" | ")}`).join("\n"));
    throw new Error(`seed ${seed}, ${kind}: ${what}`);
  };
  const look = async () => {
    copied = false;
    const s = await runSheets(
      { db: store(file), google: (key) => createGoogle(key, google.fetch), newId: () => crypto.randomUUID(), log: (l) => /failed|refused|tab /.test(l) && story.push(`   log ${l}`), sleep: () => Promise.resolve(), now: () => 0 },
      file,
    );
    if (s.state !== "ok") fail(`the run says ${JSON.stringify(s)}`);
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
      if (twin > 0 && alike(kind, read(twin), read(r))) [is[twin], is[r]] = [is[r], is[twin]];
      // The same when a line was copied as it is and the first one was changed or lost its id afterwards.
      else if (had && had !== is[r] && !is[r].record && (had.root ?? had) === (is[r].root ?? is[r]) && had.said.some((c) => alike(kind, c, read(r)))) {
        const copy = is[r];
        is[r] = had;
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
      if (!row) fail(`row ${r + 1} has no id the panel knows`);
      if (row.status === "saved") {
        const t = is[r];
        const had = owner.get(row.record_id);
        // Everything in a line was typed over between two looks: nobody can tell that from a correction, so it may keep the record.
        // Nor can anybody when a whole line was copied and changed and the first one was deleted, all between two looks.
        if (had && had !== t && (t.over || (t.from === had && !is.includes(had)) || (had.took === t && !is.includes(had))) && !t.record) {
          t.over = false;
          t.took = had; // an undo gives it back
          t.said.push(...had.said);
          had.gave = true;
          had.record = null;
          owner.delete(row.record_id);
        } else if (had && had !== t) fail(`row ${r + 1} is thing ${t.n}, and its record was thing ${had.n}`);
        if (t.record && t.record !== row.record_id) fail(`row ${r + 1}, thing ${t.n}, has a second record; the first one is in ${JSON.stringify(all.filter((x) => x.record_id === t.record).map((x) => [x.row_no, x.status, x.gone, x.held]))}`);
        t.record = row.record_id;
        owner.set(row.record_id, t);
        if (!same(row.cells, read(r))) fail(`row ${r + 1} says Saved, but the record says ${JSON.stringify(row.cells)}`);
        if (!String(sheet.grid[r][state]).startsWith("Saved")) fail(`row ${r + 1} is saved and says "${sheet.grid[r][state]}"`);
      } else if (last) {
        fail(`row ${r + 1} is still open: ${row.status} ${row.message}`);
      }
    }
    for (const t of things) t.from = undefined;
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
      if (!t.said.some((c) => alike(kind, c, now))) fail(`the record of thing ${t.n} says ${JSON.stringify(now)}, which it never said`);
      want += now[2];
    }
    if (kind === "payments" && want !== sum) fail(`the panel counts ${sum}, the things come to ${want}`);
    return all;
  };
  // Somebody answers the panel, and says the truth.
  const answer = async (all) => {
    const at = sheet.grid[0].indexOf("panel_id");
    let said = 0;
    for (const row of all.filter((r) => r.same_as && !r.answer && !r.gone)) {
      const r = sheet.grid.findIndex((line, n) => n > 0 && line[at] === row.row_key);
      if (r < 1 || !is[r]) continue;
      const t = owner.get(row.same_as);
      const yes = t === is[r] || (is[r].over === true && !is[r].record && t !== undefined && !is.includes(t));
      await db.sql(`select set_config('request.jwt.claims', ${lit(JSON.stringify({ sub: FOUNDER, role: "authenticated" }))}, true); set local role authenticated;
        do $do$ begin perform public.sheet_row_answer(${lit(row.id)}, ${lit(yes ? "same" : "other")}); end $do$; reset role`);
      said += 1;
    }
    return said;
  };

  await look();
  await check(false);
  for (let n = 1; n <= STEPS; n += 1) {
    if (full().length < 8) add(free());
    const step = d.one(often);
    if (step !== "undo") keep();
    const was = is.map((t, r) => [t?.n, JSON.stringify(read(r))]);
    steps[step]();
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
  // What the lines ask for, until nothing is open.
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
    if (did === 0) break;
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
  console.log(`ok - ${done} sheets of ${ROWS} rows, ${STEPS} steps each, seeds ${FROM} to ${TO}: nothing twice, nothing exchanged`);
} catch (error) {
  console.error(String(error?.message ?? error).slice(0, 3000));
  process.exitCode = 1;
} finally {
  await db.end();
}
