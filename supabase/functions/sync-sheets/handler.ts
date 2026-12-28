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
//   3. a row without an id gets one, written into the sheet BEFORE the row is saved: whatever breaks afterwards, the same row
//      is never saved twice. A copied row has the id of the row it was copied from: the second one gets its own.
//   4. the rows that are new or changed go to the database (sheet_rows_take), which writes each as the person the tab acts for.
//   5. what the panel changed (sheet_outbox), and what became of each row, is written into the sheet, after one more look where
//      each row stands: somebody may have sorted the sheet meanwhile. Then sheet_written, so that our own writing is not read
//      as a change (no loops).
// A failed Google call is a short code on the file, and it is tried again later. Nothing here logs a cell, a title, an
// address or a link. Pure module: the database, Google and the clock are passed in.

import { json, refuseUnlessCron } from "../_shared/auth.ts";
import { SyncError } from "../_shared/connector.ts";
import type { Cell, Google, Grid, Requests, Shared } from "./google.ts";
import { MAX_ROWS } from "./google.ts";
import { blank, hashOf, heading, ID, layOut, type LayoutColumn, newTab, ownCells, put, putColumn, STATE, type Want } from "./sheet.ts";

export const FUNCTION_NAME = "sync-sheets";
export const JOB = "sheets.live";
export const BUDGET_MS = 45_000;
/** Google allows 60 reads a minute; some are left for what comes at the same time. */
export const READS_PER_RUN = 45;
export const CHUNK = 200;
export const PREVIEW_ROWS = 20;
const PAUSE_MS = 4_000;
const CLAIM = 3;

export interface TabJob {
  id: string;
  gid: number;
  title: string;
  kind: string;
  status: "checking" | "first" | "live";
  laid_out: boolean;
  layout: LayoutColumn[] | null;
  /** Of the content last read; null: look at every row again. */
  hash: string | null;
}
export interface FileJob {
  file: string;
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

/** The functions of 20261229000000_52_sheets.sql. */
export interface SheetsDb {
  key(): Promise<string | null>;
  claim(limit: number, file: string | null): Promise<FileJob[]>;
  looked(file: string, title: string, shared: Shared | null, tabs: { gid: number; title: string; header: string[] }[], prepared: boolean): Promise<void>;
  watched(file: string, channel: string, until: string): Promise<void>;
  begin(tab: string, header: string[], rows: number): Promise<{ ok: boolean; rows?: Record<string, string> }>;
  take(tab: string, header: string[], rows: RowIn[], dry: boolean): Promise<{ stopped?: boolean; done: number; saved?: number; rows: RowOut[] }>;
  checked(tab: string, preview: Record<string, unknown>): Promise<void>;
  tabDone(tab: string, rows: Record<string, number>, hash: string): Promise<void>;
  outbox(tab: string, header: string[]): Promise<RowOut[]>;
  written(tab: string, keys: string[]): Promise<void>;
  fileDone(file: string, error: string | null, changed: boolean): Promise<boolean>;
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
          error = codeOf(e);
          deps.log(`[${FUNCTION_NAME}] file ${file.file}: ${error}`);
          if (e instanceof SyncError && (e.kind === "auth" || e.kind === "rate_limit")) {
            sum.error = error;
            stop = true;
          } else sum.targets_failed += 1;
        }
      }
      busy = busy || changed;
      if (await deps.db.fileDone(file.file, error, changed)) again = true;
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
      await google.write(job.file_id, requests);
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
  for (const tab of here) {
    const known = info?.tabs.find((x) => x.gid === tab.gid) ?? null;
    if (await oneTab(job, tab, known, grids.get(tab.gid) ?? [], google, deps, sum, deadline, now)) changed = true;
    if (now() >= deadline) break;
  }
  return changed;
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
    const rows = filled(grid, state, id).slice(0, PREVIEW_ROWS);
    const out: RowOut[] = [];
    for (let at = 0; at < rows.length;) {
      const part = await db.take(tab.id, header, rows.slice(at).map((r) => ({ id: "", hash: "", ...r })), true);
      if (part.stopped || part.done === 0) break;
      out.push(...part.rows);
      at += part.done;
    }
    await db.checked(tab.id, {
      rows: filled(grid, state, id).length,
      checked: out.length,
      ok: out.filter((r) => r.status === "saved").length,
      problems: out.filter((r) => r.status !== "saved").map((r) => ({ row: r.n, status: r.status, text: r.text })),
    });
    return true;
  }

  // Our own words in the state column are not a change.
  const contentHash = () => hashOf(grid.map((row) => row.map((cell, at) => (at === state || blank(cell) ? null : cell))));
  const writes = new Map<string, RowOut>();
  let changed = false;
  let hash = await contentHash();
  if (tab.status !== "live" || !tab.laid_out || state < 0 || id < 0 || hash !== tab.hash) {
    const begun = await db.begin(tab.id, header, grid.length - 1);
    if (!begun.ok) return true;
    const was = begun.rows ?? {};
    if (!tab.laid_out || state < 0 || id < 0) {
      const place = layOut(known ?? { gid: tab.gid, columns: Math.max(26, header.length), protections: [] }, grid, tab.layout, google.address);
      await google.write(file.file_id, place.requests);
      state = place.state;
      id = place.id;
    }

    // Ids first. Two rows with one id: the row that was there keeps it (the one whose cells we know), a copy gets its own.
    const rows = filled(grid, state, id);
    const hashes = new Map<number, string>();
    for (const row of rows) hashes.set(row.n, await hashOf(row.v));
    const owner = new Map<string, number>();
    for (const row of rows) {
      const key = text(grid[row.n - 1][id]).trim();
      if (!isKey(key)) continue;
      const other = owner.get(key);
      if (other === undefined || (was[key] !== hashes.get(other) && was[key] === hashes.get(row.n))) owner.set(key, row.n);
    }
    const keyOf = new Map<number, string>([...owner].map(([key, n]) => [n, key]));
    const fresh = new Map<number, string>();
    for (const row of rows) if (!keyOf.has(row.n)) fresh.set(row.n - 1, deps.newId());
    if (fresh.size > 0) {
      // Where they stood a moment ago: a row that moved meanwhile gets its id at the next look.
      const again = (await google.read(file.file_id, [tab.gid])).get(tab.gid) ?? [];
      for (const [at] of fresh) {
        if (JSON.stringify(ownCells(again[at] ?? [], state, id)) !== JSON.stringify(ownCells(grid[at], state, id)) || text(again[at]?.[id]) !== text(grid[at][id])) fresh.delete(at);
      }
      await google.write(file.file_id, putColumn(tab.gid, id, fresh));
      for (const [at, key] of fresh) {
        keyOf.set(at + 1, key);
        while (grid[at].length <= id) grid[at].push(null);
        grid[at][id] = key;
      }
      changed = true;
    }

    const places: Record<string, number> = {};
    const send: RowIn[] = [];
    for (const row of rows) {
      const key = keyOf.get(row.n);
      if (key === undefined) continue;
      places[key] = row.n;
      if (was[key] !== hashes.get(row.n)) send.push({ id: key, n: row.n, hash: hashes.get(row.n)!, v: row.v });
    }
    let sent = 0;
    while (sent < send.length && (sent === 0 || now() < deadline)) {
      const part = await db.take(tab.id, header, send.slice(sent, sent + CHUNK), false);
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
    if (keyOf.size === rows.length && sent === send.length) {
      hash = await contentHash();
      await db.tabDone(tab.id, places, hash);
    } else changed = true; // the rest comes with the next look, at once
  }

  // What the panel changed, over what the row's own turn said.
  for (const row of await db.outbox(tab.id, header)) {
    const own = writes.get(row.id);
    writes.set(row.id, { ...row, text: own?.text ?? row.text, set: { ...own?.set, ...row.set } });
  }
  if (writes.size === 0) return changed;
  const at = new Map<string, number>();
  ((await google.read(file.file_id, [tab.gid], { column: id })).get(tab.gid) ?? []).forEach((row, index) => {
    const key = text(row[0]).trim();
    if (index > 0 && isKey(key) && !at.has(key)) at.set(key, index);
  });
  const states = new Map<number, string>();
  const requests: Requests = [];
  const keys: string[] = [];
  for (const [key, row] of writes) {
    const index = at.get(key);
    if (index === undefined) continue;
    if (row.text !== null) states.set(index, row.text);
    for (const [name, want] of Object.entries(row.set ?? {})) {
      const column = heads.indexOf(name);
      if (column >= 0) requests.push(put(tab.gid, index, column, want));
    }
    if (Object.keys(row.set ?? {}).length > 0) keys.push(key);
  }
  await google.write(file.file_id, [...requests, ...putColumn(tab.gid, state, states)]);
  if (keys.length > 0) await db.written(tab.id, keys);
  return changed;
}

/** An id we made: anything else in that column is no id. */
const isKey = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);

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
