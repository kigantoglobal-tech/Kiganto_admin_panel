// sync-sheets (P1-T22, docs/02 F28 "Reading it", docs/08 "Read"): every 15 minutes (pg_cron at :03, :18,
// :33 and :48, signed with x-cron-signature through private.call_edge_function, P1-T07).
//
// One run:
//   1. the make queue (sheets-make's runMake), so a make that failed is tried again;
//   2. each made or linked sheet: read the first tab; put back a header cell changed by hand; write the
//      columns HR added since the last run at the right end (header and validation); give every row
//      without a good row id a new one in the hidden column; then hand the rows to the database
//      (public.sheets_ingest), which checks every cell, keeps the good and red rows, and fills that
//      day's daily update from the good rows with its own time as submitted_at (P1-T15 security L-2);
//   3. who may open it (round 2, security M-3): when the database says access changed (a new manager, an
//      HR person who left, a new work address, an exit), the file's permissions are moved to the set it
//      gives (the person writes, their manager and HR read; anyone else's direct access is taken away),
//      then public.sheets_access_done;
//   4. the sheet of someone who left: the same, with the person as a reader, then public.sheets_archived.
// Google is written before the database, so a failed write never leaves rows the sheet does not carry.
// A failed read is public.sheets_sync_failed with a short code; work_sheet_sync_failed fires at 3 in a row.
//
// Never: nothing is ever deleted in a sheet (no delete* or cutPaste batch request, and DELETE only for a
// Drive permission: google.ts refuses the rest), and a row no longer in the sheet stays in the database,
// marked removed.

import { json, refuseUnlessCron } from "../_shared/auth.ts";
import type { Credentials, GoogleApi } from "../sheets-make/google.ts";
import { errorCode, type MakeDb, type MakeSummary, runMake } from "../sheets-make/handler.ts";
import {
  a1,
  type Access,
  columnRequests,
  growRequest,
  type IngestRow,
  MAX_ROWS,
  type Place,
  planAccess,
  planSync,
  type SyncJob,
} from "../sheets-make/plan.ts";

export const FUNCTION_NAME = "sync-sheets";
export const QUEUE_LIMIT = 200;

export interface SyncDb extends MakeDb {
  syncQueue(limit: number): Promise<SyncJob[]>;
  ingest(workSheetId: string, rows: IngestRow[], columns: Place[], headerFixed: number): Promise<Record<string, number>>;
  syncFailed(workSheetId: string, error: string): Promise<number>;
  accessDone(workSheetId: string, changedAt: string): Promise<boolean>;
  archived(workSheetId: string): Promise<boolean>;
}

export interface SyncDeps {
  cronSecret: string | undefined;
  live: boolean;
  db: SyncDb;
  google: (creds: Credentials) => GoogleApi | null;
  newId: () => string;
  log: (line: string) => void;
  nowS?: () => number;
}

export interface SyncSummary {
  make: MakeSummary;
  sheets: number;
  read: number;
  failed: number;
  archived: number;
  access: number;
  rows: number;
  invalid: number;
  off: boolean;
}

/** Reads one sheet and hands it to the database. Returns sheets_ingest's answer. */
export async function syncOne(api: GoogleApi, job: SyncJob, db: SyncDb, newId: () => string): Promise<Record<string, number>> {
  const first = (await api.sheets(job.file_id))[0];
  if (!first) throw new Error("no_sheet");
  const grid = await api.valuesGet(job.file_id, a1(first.title, `A1:ZZ${MAX_ROWS + 1}`));
  const plan = planSync(job, first.title, grid, newId);
  const requests: Record<string, unknown>[] = [...growRequest(first.sheetId, first.columnCount, plan.maxCol)];
  for (const c of plan.addedColumns) {
    const at = plan.added.find((p) => p.id === c.id)!.sheet_col;
    requests.push(...columnRequests(first.sheetId, c, at, job.choices));
  }
  await api.batchUpdate(job.file_id, requests);
  await api.valuesWrite(job.file_id, [...plan.headerWrites, ...plan.idWrites]);
  return db.ingest(job.work_sheet_id, plan.rows, plan.added, plan.headerFixed);
}

/** Moves a file's permissions to the expected set. Returns how many permissions changed. */
export async function reconcileAccess(api: GoogleApi, fileId: string, access: Access): Promise<number> {
  const plan = planAccess(await api.permissions(fileId), access, api.serviceEmail);
  for (const [id, role] of plan.change) await api.updatePermission(fileId, id, role);
  for (const [email, role] of plan.add) await api.share(fileId, email, role);
  for (const id of plan.remove) await api.removePermission(fileId, id);
  return plan.change.length + plan.add.length + plan.remove.length;
}

export async function runSync(deps: Omit<SyncDeps, "cronSecret">): Promise<SyncSummary> {
  const make = await runMake(deps);
  const summary: SyncSummary = { make, sheets: 0, read: 0, failed: 0, archived: 0, access: 0, rows: 0, invalid: 0, off: false };
  if (!deps.live) {
    summary.off = true; // L-3: nothing read, no key fetched
    return summary;
  }
  const jobs = await deps.db.syncQueue(QUEUE_LIMIT);
  summary.sheets = jobs.length;
  if (jobs.length === 0) return summary;
  const creds = await deps.db.credentials();
  const api = creds ? deps.google(creds) : null;
  if (!api) {
    summary.off = true;
    deps.log(`[${FUNCTION_NAME}] ${jobs.length} sheets; Google calls are off (no service account or LIVE_CALLS); nothing read`);
    return summary;
  }
  for (const job of jobs) {
    try {
      if (job.archive) {
        if (job.access) await reconcileAccess(api, job.file_id, job.access);
        if (await deps.db.archived(job.work_sheet_id)) summary.archived += 1;
        continue;
      }
      const out = await syncOne(api, job, deps.db, deps.newId);
      summary.read += 1;
      summary.rows += out.rows ?? 0;
      summary.invalid += out.invalid ?? 0;
      if (job.access) {
        await reconcileAccess(api, job.file_id, job.access);
        if (job.access.changed_at) await deps.db.accessDone(job.work_sheet_id, job.access.changed_at);
        summary.access += 1;
      }
    } catch (e) {
      summary.failed += 1;
      const code = errorCode(e);
      deps.log(`[${FUNCTION_NAME}] sheet ${job.work_sheet_id}: ${code}`);
      await deps.db.syncFailed(job.work_sheet_id, code);
    }
  }
  return summary;
}

export async function handle(req: Request, deps: SyncDeps): Promise<Response> {
  const refused = await refuseUnlessCron(req, deps.cronSecret, FUNCTION_NAME, deps.nowS?.());
  if (refused) return refused;
  try {
    const s = await runSync(deps);
    deps.log(
      `[${FUNCTION_NAME}] made ${s.make.made}/${s.make.queued}, read ${s.read}/${s.sheets}, failed ${s.failed}, ` +
        `archived ${s.archived}, access ${s.access}, rows ${s.rows}, invalid ${s.invalid}${s.off ? ", off" : ""}`,
    );
    return json(200, { ...s });
  } catch (e) {
    deps.log(`[${FUNCTION_NAME}] run failed: ${errorCode(e)}`);
    return json(500, { error: "run_failed" });
  }
}
