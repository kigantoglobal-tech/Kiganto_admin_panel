// sync-sheets (P5 sheets, Q-49, docs/08 "Google Sheets"): takes what the team writes in its connected Google Sheets into the
// panel, and writes the panel's own changes back.
//
// When it runs. Three ways, the same work:
//   notice   Google calls sheets-webhook when a file changes (Drive files.watch), and the database asks for that file at once;
//   minute   pg_cron calls every minute, whatever Google sent: every connected file is read again at least that often. This is
//            what the panel relies on; the notice only makes it quicker;
//   again    a run stays for 45 seconds while somebody is writing, and reads those files again every 12 seconds.
//
// One tab of one file:
//   1. read its cells. The same content as last time: only step 5.
//   2. the database looks at the first row (sheet_tab_begin): a heading gone, twice, or for a password stops the tab.
//   3. a row without an id is first looked for among the rows that are not in the sheet any more: the one that said the same
//      gives its id back (sheet_rows_match). Only a row nobody knows gets a new one. The id is written into the sheet BEFORE
//      the row is saved: whatever breaks afterwards, the same row is never saved twice. Of two rows with one id the row that
//      was there keeps it.
//      Before that, sheet_rows_here looks once at all of the reading: rows that are gone, and rows with another one's cells.
//   4. the rows that are new or changed go to the database (sheet_rows_take), which writes each as the person the tab acts
//      for. Cells that belong to another row (sorted or pasted without the hidden id) are left alone there, with a word why.
//   5. what the panel changed (sheet_outbox), and what became of each row, is written into the sheet, only where the row still
//      says what it said at the first reading, and with a look at where it landed (land.ts): people move lines meanwhile. Then
//      sheet_written, so that our own writing is not read as a change (no loops).
// Files come one at a time, each with a turn of 2 minutes that every step renews (sheet_hold). A run that was too slow has lost
// it to another one, and writes nothing more. A tab that fails does not stop the tabs after it.
// A failed Google call is a short code on the file, and it is tried again later. Nothing here logs a cell, a title, an
// address or a link. Pure module: the database, Google and the clock are passed in.

import { json, refuseUnlessCron } from "../_shared/auth.ts";
import { SyncError } from "../_shared/connector.ts";
import type { Cell, Google, Grid, Requests, Shared } from "./google.ts";
import { MAX_ROWS } from "./google.ts";
import { HELP } from "./help.gen.ts";
import { isKey, land, type Noted, type Put, recover, type Sheet } from "./land.ts";
import { blank, hashOf, heading, ID, layOut, type LayoutColumn, listRequests, newTab, ownCells, STATE, type Want } from "./sheet.ts";

export const FUNCTION_NAME = "sync-sheets";
export const JOB = "sheets.live";
export const BUDGET_MS = 45_000;
/** Google allows 60 reads a minute; some are left for what comes at the same time. */
export const READS_PER_RUN = 45;
export const CHUNK = 100;
export const PREVIEW_ROWS = 20;
const PAUSE_MS = 4_000;
const CLAIM = 1;
/** Kinds that say who leads or manages: all their rows are named before the take-over. */
const NAMED = new Set(["people", "departments", "business_units"]);

export interface TabJob {
  id: string;
  gid: number;
  title: string;
  kind: string;
  status: "checking" | "first" | "live";
  laid_out: boolean;
  /** Of the content last read; null: look at every row again. */
  hash: string | null;
}
export interface FileJob {
  file: string;
  /** Our turn at it. */
  run: string;
  file_id: string;
  look: boolean;
  prepare: { kind: string; layout: LayoutColumn[] }[] | null;
  watch: { id: string; token: string; address: string } | null;
  tabs: TabJob[];
}
export interface RowIn {
  id: string;
  n: number;
  hash: string;
  v: Cell[];
  /** Say its state again, also when nothing is new. */
  tell?: boolean;
}
export interface RowOut {
  id: string;
  n: number;
  status: string;
  text: string | null;
  set?: Record<string, Want>;
}
export interface Counts {
  rows_in: number;
  rows_upserted: number;
  rows_failed: number;
  targets_total: number;
  targets_failed: number;
}

/** The functions of 20261229000000_52_sheets.sql and the files after it. */
export interface SheetsDb {
  key(): Promise<string | null>;
  claim(limit: number, file: string | null): Promise<FileJob[]>;
  looked(file: string, title: string, shared: Shared | null, tabs: { gid: number; title: string; header: string[] }[], prepared: boolean): Promise<void>;
  watched(file: string, channel: string, until: string): Promise<void>;
  begin(tab: string, header: string[], rows: number): Promise<{ ok: boolean; rows?: Record<string, string | null>; states?: Record<string, string>; linked?: string[]; writing?: Noted | null }>;
  /** False: another run has the file now. */
  hold(run: string): Promise<boolean>;
  match(tab: string, header: string[], rows: { n: number; v: Cell[] }[], present: string[]): Promise<Record<string, string>>;
  /** True: these ids are those of another connected tab, so this one is a copy. It was stopped. */
  copy(tab: string, ids: string[]): Promise<boolean>;
  /** Once for a whole reading, before anything is taken: every row, and those that changed with their cells. */
  here(tab: string, rows: Record<string, number>, header: string[], changed: { id: string; n: number; v: Cell[] }[]): Promise<void>;
  take(tab: string, header: string[], rows: RowIn[], dry: boolean, run: string): Promise<{ stopped?: boolean; done: number; saved?: number; rows: RowOut[] }>;
  /** rows: all of them, for a kind whose rows are named one by one before the take-over. */
  checked(tab: string, preview: Record<string, unknown>, header: string[], rows: { n: number; v: Cell[] }[] | null): Promise<void>;
  tabDone(tab: string, hash: string): Promise<void>;
  lists(tab: string): Promise<{ lists: Record<string, string[]>; hash: string; same: boolean } | null>;
  listed(tab: string, hash: string): Promise<void>;
  outbox(tab: string, header: string[], run: string): Promise<RowOut[]>;
  /** What is about to be written into lines, before it is; null: it is seen where it went. False: another run has the file now. */
  writing(tab: string, cells: Noted | null, run: string | null): Promise<boolean>;
  /** After every writing: what stands there is read once more. */
  written(tab: string, keys: string[]): Promise<void>;
  fileDone(file: string, error: string | null, changed: boolean, run: string): Promise<boolean>;
  note(counts: Counts, error: string | null): Promise<void>;
}

export interface Deps {
  db: SheetsDb;
  /** Null: LIVE_CALLS is not 1, nothing is called. */
  google: ((key: string) => Google) | null;
  newId(): string;
  log(line: string): void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  budgetMs?: number;
}

export interface Summary extends Counts {
  state: "ok" | "off" | "not_connected" | "failed";
  files: number;
  error: string | null;
}

const text = (value: Cell | undefined): string => (value === null || value === undefined ? "" : String(value));
/** Our turn at the file is over: another run has it. */
class LostTurn extends Error {}
const codeOf = (error: unknown): string => (error instanceof SyncError ? error.code : "internal_error");

export async function runSheets(deps: Deps, only: string | null = null): Promise<Summary> {
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const deadline = now() + (deps.budgetMs ?? BUDGET_MS);
  const sum: Summary = { state: "ok", files: 0, error: null, rows_in: 0, rows_upserted: 0, rows_failed: 0, targets_total: 0, targets_failed: 0 };
  if (deps.google === null) return { ...sum, state: "off" };
  const key = await deps.db.key();
  if (key === null) return { ...sum, state: "not_connected" };

  let google: Google;
  try {
    google = deps.google(key);
  } catch (error) {
    sum.error = codeOf(error);
    await deps.db.note(counts(sum), sum.error);
    return { ...sum, state: "failed" };
  }
  const seen = new Set<string>();
  /** Somebody is writing: stay, and look again. */
  let busy = false;
  while (now() < deadline && google.reads() < READS_PER_RUN) {
    const files = await deps.db.claim(CLAIM, only);
    if (files.length === 0) {
      if (!busy || only !== null || now() + PAUSE_MS >= deadline) break;
      await sleep(PAUSE_MS);
      continue;
    }
    let stop = false;
    let again = false;
    for (const file of files) {
      seen.add(file.file);
      let changed = false;
      let error: string | null = null;
      if (stop) {
        error = sum.error; // the key or the quota: true for this file as well
      } else {
        try {
          changed = await oneFile(file, google, deps, sum, deadline, now);
        } catch (e) {
          if (e instanceof LostTurn) {
            deps.log(`[${FUNCTION_NAME}] file ${file.file}: too slow, another run has it`);
            continue;
          }
          error = codeOf(e);
          deps.log(`[${FUNCTION_NAME}] file ${file.file}: ${error}`);
          if (e instanceof SyncError && (e.kind === "auth" || e.kind === "rate_limit")) {
            sum.error = error;
            stop = true;
          } else sum.targets_failed += 1;
        }
      }
      busy = busy || changed;
      if (await deps.db.fileDone(file.file, error, changed, file.run)) again = true;
    }
    if (stop) break;
    // One file was asked for: once, and again only when Google said meanwhile that it changed, or it was not finished.
    if (only !== null && !again) break;
  }
  sum.files = seen.size;
  sum.targets_total = seen.size;
  if (sum.error !== null) sum.state = "failed";
  await deps.db.note(counts(sum), sum.error);
  return sum;
}

const counts = (s: Summary): Counts => ({
  rows_in: s.rows_in,
  rows_upserted: s.rows_upserted,
  rows_failed: s.rows_failed,
  targets_total: s.targets_total,
  targets_failed: s.targets_failed,
});

/** True: something was new. */
async function oneFile(job: FileJob, google: Google, deps: Deps, sum: Summary, deadline: number, now: () => number): Promise<boolean> {
  const { db } = deps;
  let changed = false;
  let info: Awaited<ReturnType<Google["info"]>> | null = null;
  if (job.look || job.tabs.some((t) => t.status !== "checking" && !t.laid_out)) info = await google.info(job.file_id);
  if (job.look && info !== null) {
    if (job.prepare) {
      const names = new Set(info.tabs.map((t) => heading(t.title)));
      const used = new Set(info.tabs.map((t) => t.gid));
      const requests: Requests = [];
      for (const { kind, layout } of job.prepare) {
        if (names.has(kind)) continue; // there already: not touched
        let gid = 1000 + requests.length;
        while (used.has(gid)) gid += 1;
        used.add(gid);
        requests.push(...newTab(gid, kind, layout));
      }
      await write(job, google, db, requests);
      info = await google.info(job.file_id);
      changed = true;
    }
    const [shared, heads] = [await google.shared(job.file_id), await google.read(job.file_id, info.tabs.map((t) => t.gid), { rows: 1 })];
    await db.looked(
      job.file,
      info.title,
      shared,
      info.tabs.map((t) => ({ gid: t.gid, title: t.title, header: (heads.get(t.gid)?.[0] ?? []).map(text) })),
      job.prepare !== null,
    );
  }
  if (job.watch !== null) {
    try {
      await db.watched(job.file, job.watch.id, await google.watch(job.file_id, job.watch));
    } catch (error) {
      // Without the notice the file is still read every minute.
      deps.log(`[${FUNCTION_NAME}] file ${job.file}: no notice (${codeOf(error)})`);
      if (error instanceof SyncError && error.kind === "auth") throw error;
    }
  }
  const here = info === null ? job.tabs : job.tabs.filter((t) => info!.tabs.some((x) => x.gid === t.gid));
  if (here.length === 0) return changed;

  let grids: Map<number, Grid>;
  try {
    grids = await google.read(job.file_id, here.map((t) => t.gid));
  } catch (error) {
    // Too much for one answer: one tab at a time. A tab that is gone: the next look finds out (Google refuses the whole request).
    if (!(error instanceof SyncError) || error.code !== "too_large" || here.length === 1) {
      if (error instanceof SyncError && error.code === "http_400" && !job.look) return await oneFile({ ...job, look: true }, google, deps, sum, deadline, now);
      throw error;
    }
    grids = new Map();
    for (const t of here) grids.set(t.gid, (await google.read(job.file_id, [t.gid])).get(t.gid) ?? []);
  }
  let failed: unknown = null;
  for (const tab of here) {
    const known = info?.tabs.find((x) => x.gid === tab.gid) ?? null;
    try {
      if (await oneTab(job, tab, known, grids.get(tab.gid) ?? [], google, deps, sum, deadline, now)) changed = true;
    } catch (error) {
      // The key, the limit or our turn: true for every tab. Anything else is this tab's own trouble.
      if (error instanceof LostTurn || (error instanceof SyncError && (error.kind === "auth" || error.kind === "rate_limit"))) throw error;
      deps.log(`[${FUNCTION_NAME}] tab ${tab.id}: ${codeOf(error)}`);
      failed ??= error;
    }
    if (now() >= deadline) break;
  }
  if (failed !== null) throw failed;
  return changed;
}

/** Writes only while the file is ours. */
async function write(job: FileJob, google: Google, db: SheetsDb, requests: Requests): Promise<void> {
  if (requests.length === 0) return;
  if (!(await db.hold(job.run))) throw new LostTurn();
  await google.write(job.file_id, requests);
}

async function oneTab(
  file: FileJob,
  tab: TabJob,
  known: { gid: number; columns: number; protections: string[] } | null,
  grid: Grid,
  google: Google,
  deps: Deps,
  sum: Summary,
  deadline: number,
  now: () => number,
): Promise<boolean> {
  const { db } = deps;
  const header = (grid[0] ?? []).map(text);
  const heads = header.map(heading);
  let state = heads.indexOf(STATE);
  let id = heads.indexOf(ID);

  if (tab.status === "checking") {
    if (!(await db.begin(tab.id, header, grid.length - 1)).ok) return true;
    if (await isCopy(tab, grid, id, db)) return true;
    const rows = filled(grid, state, id).slice(0, PREVIEW_ROWS);
    const out: RowOut[] = [];
    for (let at = 0; at < rows.length;) {
      const part = await db.take(tab.id, header, rows.slice(at).map((r) => ({ id: "", hash: "", ...r })), true, file.run);
      if (part.stopped || part.done === 0) break;
      out.push(...part.rows);
      at += part.done;
    }
    const all = filled(grid, state, id);
    await db.checked(tab.id, {
      rows: all.length,
      checked: out.length,
      ok: out.filter((r) => r.status === "saved").length,
      problems: out.filter((r) => r.status !== "saved").map((r) => ({ row: r.n, status: r.status, text: r.text })),
    }, header, NAMED.has(tab.kind) ? all : null);
    return true;
  }

  const sheet: Sheet = {
    gid: tab.gid,
    read: async () => (await google.read(file.file_id, [tab.gid])).get(tab.gid) ?? [],
    write: (requests, rows) => google.write(file.file_id, requests, { gid: tab.gid, rows }),
    note: async (cells) => {
      if (!(await db.writing(tab.id, cells, file.run))) throw new LostTurn();
    },
    known: new Set(Object.keys(HELP[tab.kind] ?? {})),
    refused: (error) => error instanceof SyncError && /^(rate_limited|write_refused|http_4\d\d)$/.test(error.code),
  };
  // Our own words in the state column are not a change, nor is a column we do not know: one with =NOW() is another at every look.
  const theirs = (at: number) => at !== id && at !== state && !sheet.known.has(heads[at] ?? "");
  const contentHash = () => hashOf(grid.map((row, n) => row.map((cell, at) => (at === state || blank(cell) || (n > 0 && theirs(at)) ? null : cell))));
  const writes = new Map<string, RowOut>();
  const told = new Map<string, number>();
  let changed = false;
  let hash = await contentHash();
  if (tab.status !== "live" || !tab.laid_out || state < 0 || id < 0 || hash !== tab.hash) {
    const begun = await db.begin(tab.id, header, grid.length - 1);
    if (!begun.ok) return true;
    if (tab.status === "first" && !tab.laid_out && (await isCopy(tab, grid, id, db))) return true;
    const was = begun.rows ?? {};
    // Our two columns first: without them nothing can be put right, and somebody may have deleted them.
    if (!tab.laid_out || state < 0 || id < 0) {
      const place = layOut(known ?? { gid: tab.gid, columns: Math.max(26, header.length), protections: [] }, grid, tab.kind);
      await write(file, google, db, place.requests);
      state = place.state;
      id = place.id;
    }
    // A run broke off while it was writing: first its cells, then what people typed.
    const broken = begun.writing ?? null;
    if (broken !== null) {
      const rest = await recover(sheet, broken);
      if (rest === null) return true;
      if (rest.fixed) grid = await sheet.read();
      await sheet.note(null);
      if (rest.arrived.length > 0) await db.written(tab.id, rest.arrived);
      if (rest.fixed) {
        const now = (grid[0] ?? []).map(heading);
        state = now.indexOf(STATE);
        id = now.indexOf(ID);
        // (The rest of the run knows the columns by their places.)
        if (state < 0 || id < 0 || !heads.every((h, at) => h === STATE || h === ID || (now[at] ?? "") === h)) return true;
      }
    }
    // A line of which nothing is left that is needed: its cells were cut out, and what stands there is a remainder. It counts
    // as gone, so that the line into which they were pasted is recognised or asked about.
    const needed = heads.flatMap((h, at) => (HELP[tab.kind]?.[h]?.need === "needed" && heads.indexOf(h) === at ? [at] : []));
    const linked = new Set(begun.linked ?? []);
    const cutOut = (row: number, key: string) =>
      needed.length > 0 && key in was && (begun.states?.[key] === "saved" || linked.has(key)) && needed.every((at) => blank(grid[row][at]));

    // Two rows with one id: the row that was there keeps it (the one whose cells we know).
    const rows = filled(grid, state, id);
    const hashes = new Map<number, string>();
    for (const row of rows) hashes.set(row.n, await hashOf(ownCells(row.v.map((cell, at) => (theirs(at) ? null : cell)), state, id)));
    const owner = new Map<string, number>();
    const both = new Map<string, Set<number>>();
    for (const row of rows) {
      const key = text(grid[row.n - 1][id]).trim();
      if (!isKey(key) || cutOut(row.n - 1, key)) continue;
      const other = owner.get(key);
      if (other !== undefined) both.set(key, (both.get(key) ?? new Set([other])).add(row.n));
      if (other === undefined || (was[key] !== hashes.get(other) && was[key] === hashes.get(row.n))) owner.set(key, row.n);
    }
    // (Just after our own writing the hash is not known, only what the database has seen there. Else the copy would take the
    // record when it stands above the row it was made of.)
    const unsure = [...both].filter(([key]) => was[key] !== undefined && was[key] !== hashes.get(owner.get(key)!));
    if (unsure.length > 0) {
      const keys = new Set(unsure.map(([key]) => key));
      const lines = new Set(unsure.flatMap(([, at]) => [...at]));
      const found = await db.match(tab.id, header, rows.filter((row) => lines.has(row.n)), [...owner.keys()].filter((k) => !keys.has(k)));
      for (const [key, at] of unsure) {
        const first = [...at].find((n) => found[String(n)] === key);
        if (first !== undefined) owner.set(key, first);
      }
    }
    const keyOf = new Map<number, string>([...owner].map(([key, n]) => [n, key]));
    const lost = rows.filter((row) => !keyOf.has(row.n));
    // A row whose cells were cut away keeps no id and no "Saved" behind. Its record is known; the cells find it again.
    const emptied: number[] = [];
    const empty = new Set(rows.map((row) => row.n - 1));
    grid.forEach((row, at) => {
      if (at > 0 && !empty.has(at) && (!blank(row[id]) || !blank(row[state]))) emptied.push(at);
    });
    if (lost.length > 0 || emptied.length > 0) {
      const found = lost.length > 0 && Object.keys(was).length > 0 ? await db.match(tab.id, header, lost, [...owner.keys()]) : {};
      const fresh = new Map<number, string>();
      for (const row of lost) fresh.set(row.n - 1, found[String(row.n)] ?? deps.newId());
      for (const at of emptied) fresh.set(at, "");
      // A row that moved or changed meanwhile gets its id at the next look.
      const puts: Put[] = [];
      for (const [at, key] of fresh) {
        puts.push({ id: "", n: at, h: ID, want: { v: key, t: "text" } });
        if (key === "") puts.push({ id: "", n: at, h: STATE, want: { v: "", t: "text" } });
      }
      const done = await land(sheet, grid, puts);
      if (done.moved || done.strayed) {
        if (done.settled && !done.moved) await sheet.note({}); // the next look says every state again
        return true;
      }
      await sheet.note(null);
      for (const [at, key] of fresh) {
        if (!done.arrived.has(String(at))) continue;
        if (key !== "") keyOf.set(at + 1, key);
        while (grid[at].length <= id) grid[at].push(null);
        grid[at][id] = key === "" ? null : key;
      }
      changed = true;
      // Somebody moves rows this moment. A row without its id could only be guessed at, so all of it waits for the next look.
      if (keyOf.size < rows.length) return true;
    }

    const places: Record<string, number> = {};
    const send: RowIn[] = [];
    for (const row of rows) {
      const key = keyOf.get(row.n);
      if (key === undefined) continue;
      places[key] = row.n;
      told.set(key, row.n - 1);
      // An id that was given back, or words that are not those of this row's state: it was moved while we wrote.
      const words = text(grid[row.n - 1][state]).trim();
      const tell = broken !== null || lost.includes(row) || words === "" || !(SAYS[begun.states?.[key] ?? ""] ?? /^/).test(words);
      if (tell || was[key] !== hashes.get(row.n)) send.push({ id: key, n: row.n, hash: hashes.get(row.n)!, v: row.v, ...(tell && key in was ? { tell } : {}) });
    }
    // Before anything is taken, and over all of it at once: which rows are gone, and whose cells are those of another.
    await db.here(tab.id, places, header, send.map(({ id, n, v }) => ({ id, n, v })));
    let sent = 0;
    while (sent < send.length && (sent === 0 || now() < deadline)) {
      const part = await db.take(tab.id, header, send.slice(sent, sent + CHUNK), false, file.run);
      if (part.stopped) return true;
      if (part.done === 0) break;
      sent += part.done;
      sum.rows_in += part.done;
      sum.rows_upserted += part.saved ?? 0;
      for (const row of part.rows) {
        writes.set(row.id, row);
        if (row.status === "refused" || row.status === "waiting") sum.rows_failed += 1;
        // A row that waits and still waits is not news.
        if (row.status === "saved" || !(row.id in was)) changed = true;
      }
    }
    if (sent === send.length) {
      hash = await contentHash();
      await db.tabDone(tab.id, hash);
    } else changed = true; // the rest comes with the next look, at once
  }

  // The lists: when the tab is new, and every hour when a brand, a person or a code was added.
  if (!tab.laid_out || file.look) {
    const now = await db.lists(tab.id);
    if (now !== null && !now.same) {
      await write(file, google, db, listRequests(tab.gid, heads, now.lists));
      await db.listed(tab.id, now.hash);
    }
  }

  // What the panel changed, over what the row's own turn said.
  for (const row of await db.outbox(tab.id, header, file.run)) {
    const own = writes.get(row.id);
    writes.set(row.id, { ...row, text: own?.text ?? row.text, set: { ...own?.set, ...row.set } });
  }
  if (writes.size === 0) return changed;
  const lineOf = new Map<string, number>();
  grid.forEach((row, at) => {
    const key = text(row[id]).trim();
    if (at > 0 && isKey(key) && !lineOf.has(key)) lineOf.set(key, at);
  });
  const puts: Put[] = [];
  const keys: string[] = [];
  for (const [key, row] of writes) {
    // Two lines with one id: the one that the database was told of.
    const n = told.get(key) ?? lineOf.get(key);
    if (n === undefined) continue;
    if (row.text !== null) puts.push({ id: key, n, h: STATE, want: { v: row.text, t: "text" } });
    for (const [h, want] of Object.entries(row.set ?? {})) puts.push({ id: key, n, h, want });
    if (Object.keys(row.set ?? {}).length > 0) keys.push(key);
  }
  const done = await land(sheet, grid, puts);
  // Our columns moved this moment, or a cell of ours stands where it should not and somebody keeps moving lines: the next look.
  if (done.moved || !done.settled) return true;
  await db.written(tab.id, keys.filter((key) => done.arrived.has(key)));
  if (done.strayed) {
    await sheet.note({});
    return true;
  }
  return changed;
}

/** How the last column begins, by the state of a row (private.sheet_state_text). */
const SAYS: Readonly<Record<string, RegExp>> = { saved: /^(Saved|Changed)/, incomplete: /^Not complete/, waiting: /^Waiting/, refused: /^Not saved/ };

/** "Make a copy" takes the hidden ids along. */
async function isCopy(tab: TabJob, grid: Grid, id: number, db: SheetsDb): Promise<boolean> {
  const ids = id < 0 ? [] : grid.slice(1).map((row) => text(row[id]).trim()).filter(isKey);
  return ids.length > 0 && (await db.copy(tab.id, ids));
}

/** The rows with something in them, with their number in the sheet (the first row is 1). */
function filled(grid: Grid, state: number, id: number): { n: number; v: Cell[] }[] {
  const out: { n: number; v: Cell[] }[] = [];
  for (let i = 1; i < grid.length && i <= MAX_ROWS + 1; i += 1) {
    const v = ownCells(grid[i], state, id);
    if (v.length > 0) out.push({ n: i + 1, v });
  }
  return out;
}

export async function handle(req: Request, deps: Deps & { cronSecret: string | undefined; nowS?: () => number }): Promise<Response> {
  const refused = await refuseUnlessCron(req, deps.cronSecret, FUNCTION_NAME, deps.nowS?.());
  if (refused) return refused;
  let only: string | null = null;
  try {
    const file = ((await req.json()) as { file?: unknown } | null)?.file;
    if (typeof file === "string" && isKey(file)) only = file;
  } catch {
    // The call of every minute may have no body.
  }
  try {
    const s = await runSheets(deps, only);
    deps.log(`[${FUNCTION_NAME}] ${s.state} files=${s.files} in=${s.rows_in} saved=${s.rows_upserted} open=${s.rows_failed} failed=${s.targets_failed}${s.error ? ` error=${s.error}` : ""}`);
    return json(200, { ...s });
  } catch (error) {
    // Only the database calls throw here: a function's name and a code.
    deps.log(`[${FUNCTION_NAME}] error: ${error instanceof Error ? error.message.slice(0, 80) : "unknown"}`);
    return json(500, { error: "run_failed" });
  }
}
