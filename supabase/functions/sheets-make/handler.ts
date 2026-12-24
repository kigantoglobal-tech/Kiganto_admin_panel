// sheets-make (P1-T22, docs/02 F28 "Making it", docs/08 "Make"): makes or links every sheet that was asked
// for (HR's Create, the joiner's "Create my Google Sheet", HR from the progress view) and is not made yet.
// Called only by pg_cron through pg_net with x-cron-signature (private.call_edge_function, P1-T07);
// sync-sheets also runs the same queue every 15 minutes, so a make that failed is tried again.
//
// For a new sheet: a spreadsheet "<name> · Daily work" in the shared drive folder
// (settings.people_sheets_folder), the tab "Daily work", the header row written, frozen and protected
// (editors: the service account only), data validation per column (dates, numbers, the list choices,
// the person's brands and projects), the hidden "_row_id" column, then shared: the person writes; their
// manager and HR read; Drive's own emails off. For a linked sheet: the same, but the columns it misses
// and the row id column are added at the right end; nothing of its own is moved or removed.
//
// The answer goes to public.sheets_make_done: the file id, link and the place of each column, or a
// short error code (never a body, a token or a cell). Without LIVE_CALLS=1 nothing is read (not even the
// service account key, round 2 security L-3) and the requests stay queued; without credentials nothing
// is called.
//
// Round 2 (security M-2): the queue claims each sheet (a 10-minute lease), so two runs never make the
// same sheet; a new file's id is kept (sheets_make_started) the moment Drive gives it, so a step that
// fails later is retried on that file, never by creating another.

import { refuseUnlessCron, json } from "../_shared/auth.ts";
import { type Credentials, GoogleError, type GoogleApi } from "./google.ts";
import { a1, colLetter, linkLayout, type Layout, type MakeJob, makeLayout, makeRequests, SHEET_TITLE } from "./plan.ts";

export const FUNCTION_NAME = "sheets-make";
export const QUEUE_LIMIT = 20;

export interface MakeDone {
  work_sheet_id: string;
  file_id: string | null;
  url: string | null;
  row_id_col: number | null;
  columns: { id: string; sheet_col: number }[];
  error: string | null;
}

export interface MakeDb {
  credentials(): Promise<Credentials | null>;
  makeQueue(limit: number): Promise<MakeJob[]>;
  /** Keeps a new file's id on the pending sheet: "kept", "skipped" or "refused". */
  makeStarted(workSheetId: string, fileId: string): Promise<string>;
  makeDone(done: MakeDone): Promise<string>;
}

export interface MakeDeps {
  cronSecret: string | undefined;
  /** LIVE_CALLS=1: only then is the queue read, the key fetched and Google called. */
  live: boolean;
  db: MakeDb;
  /** The Google client for these credentials, or null when live calls are off. */
  google: (creds: Credentials) => GoogleApi | null;
  log: (line: string) => void;
  nowS?: () => number;
}

export interface MakeSummary {
  queued: number;
  made: number;
  failed: number;
  off: boolean;
}

/** A failure as a short code that is safe to store and show to the Portal Admin. */
export function errorCode(e: unknown): string {
  if (e instanceof GoogleError) return e.code;
  if (e instanceof Error && /^[a-z_]{3,40}$/.test(e.message)) return e.message;
  return "error";
}

export const sheetUrl = (fileId: string) => `https://docs.google.com/spreadsheets/d/${fileId}/edit`;

/** Makes (or links) one sheet in Google. Returns what sheets_make_done records. */
export async function makeOne(
  api: GoogleApi,
  job: MakeJob,
  keep: (fileId: string) => Promise<string> = () => Promise.resolve("kept"),
): Promise<Omit<MakeDone, "error">> {
  let fileId: string;
  let layout: Layout;
  let rename = false;
  // Security L-1: only an allowed company address is shared with; without one nothing is made.
  if (!job.writer) throw new GoogleError("writer_email_not_allowed", 0);
  if (job.linked_file_id) {
    fileId = job.linked_file_id;
  } else if (job.file_id) {
    fileId = job.file_id; // made by an earlier run that failed later: carry on with it (M-2)
    rename = true;
  } else {
    if (!job.folder_id) throw new GoogleError("folder_not_set", 0); // TODO(Q-42): the shared drive folder
    fileId = await api.createSpreadsheet(job.title, job.folder_id);
    rename = true;
    if ((await keep(fileId)) !== "kept") throw new GoogleError("file_not_kept", 0);
  }
  const first = (await api.sheets(fileId))[0];
  if (!first) throw new GoogleError("no_sheet", 0);
  const title = rename ? SHEET_TITLE : first.title;
  if (job.linked_file_id) {
    const header = (await api.valuesGet(fileId, a1(first.title, "1:1")))[0] ?? [];
    layout = linkLayout(header, job.columns);
  } else {
    layout = makeLayout(job.columns);
  }
  await api.batchUpdate(fileId, makeRequests(first, layout, job.columns, job.choices, api.serviceEmail, rename));
  await api.valuesWrite(fileId, layout.header.map(([col, text]) => ({ range: a1(title, `${colLetter(col)}1`), values: [[text]] })));
  const writer = job.writer;
  await api.share(fileId, writer, "writer");
  for (const reader of job.readers) {
    if (reader.toLowerCase() !== writer.toLowerCase()) await api.share(fileId, reader, "reader");
  }
  return { work_sheet_id: job.work_sheet_id, file_id: fileId, url: sheetUrl(fileId), row_id_col: layout.rowIdCol, columns: layout.places };
}

/** The make queue, one sheet at a time. Used by this function and by sync-sheets. */
export async function runMake(deps: Omit<MakeDeps, "cronSecret">): Promise<MakeSummary> {
  if (!deps.live) {
    // L-3: with live calls off, the queue is not claimed and the key never leaves Vault.
    deps.log(`[${FUNCTION_NAME}] Google calls are off (LIVE_CALLS); nothing read or sent`);
    return { queued: 0, made: 0, failed: 0, off: true };
  }
  const jobs = await deps.db.makeQueue(QUEUE_LIMIT);
  const summary: MakeSummary = { queued: jobs.length, made: 0, failed: 0, off: false };
  if (jobs.length === 0) return summary;
  const creds = await deps.db.credentials();
  const api = creds ? deps.google(creds) : null;
  if (!api) {
    summary.off = true;
    deps.log(`[${FUNCTION_NAME}] ${jobs.length} queued; no service account in Vault; nothing sent`);
    return summary;
  }
  for (const job of jobs) {
    try {
      const done = await makeOne(api, job, (fileId) => deps.db.makeStarted(job.work_sheet_id, fileId));
      await deps.db.makeDone({ ...done, error: null });
      summary.made += 1;
    } catch (e) {
      summary.failed += 1;
      const code = errorCode(e);
      deps.log(`[${FUNCTION_NAME}] sheet ${job.work_sheet_id}: ${code}`);
      await deps.db.makeDone({ work_sheet_id: job.work_sheet_id, file_id: null, url: null, row_id_col: null, columns: [], error: code });
    }
  }
  return summary;
}

export async function handle(req: Request, deps: MakeDeps): Promise<Response> {
  const refused = await refuseUnlessCron(req, deps.cronSecret, FUNCTION_NAME, deps.nowS?.());
  if (refused) return refused;
  try {
    const summary = await runMake(deps);
    deps.log(`[${FUNCTION_NAME}] queued ${summary.queued}, made ${summary.made}, failed ${summary.failed}${summary.off ? ", off" : ""}`);
    return json(200, { ...summary });
  } catch (e) {
    deps.log(`[${FUNCTION_NAME}] run failed: ${errorCode(e)}`);
    return json(500, { error: "run_failed" });
  }
}
