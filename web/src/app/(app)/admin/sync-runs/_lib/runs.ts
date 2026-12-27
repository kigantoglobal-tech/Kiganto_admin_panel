import { z } from "zod";
import { type AppRole, ENUM_VALUES } from "@/lib/enums";

/** docs/04 §3 "Integrations, imports, sync runs" and the sync_runs policy. UI only (G-04). */
export function readsSyncRuns(role: AppRole): boolean {
  return ["founder", "business_head", "portal_admin"].includes(role);
}

export const RUNS_LIMIT = 100;

/** resume, the saved place, is readable by nobody signed in; has_more says whether there is one. */
export const RUN_COLUMNS =
  "id, provider, job, status, started_at, finished_at, rows_in, rows_upserted, rows_failed, targets_total, targets_failed, operations, error, has_more";

export const runSchema = z.object({
  id: z.string(),
  provider: z.enum(ENUM_VALUES.provider),
  job: z.string(),
  status: z.enum(ENUM_VALUES.run_status),
  started_at: z.string(),
  finished_at: z.string().nullable(),
  rows_in: z.number().nullable(),
  rows_upserted: z.number().nullable(),
  rows_failed: z.number().nullable(),
  targets_total: z.number().nullable(),
  targets_failed: z.number().nullable(),
  operations: z.number().nullable(),
  error: z.string().nullable(),
  has_more: z.boolean().nullable(),
});
export type Run = z.infer<typeof runSchema>;

/** One value of a list filter in the URL, or null for anything else. */
export function pick<T extends string>(
  value: string | string[] | undefined,
  allowed: readonly T[],
): T | null {
  const one = Array.isArray(value) ? value[0] : value;
  return allowed.find((item) => item === one) ?? null;
}

const count = (value: number | null) =>
  value === null ? "not counted" : value.toLocaleString("en-IN");

/** What a run read and wrote. A run that did not count says so (G-10). */
export function rowsText(run: Run): string {
  if (run.rows_in === null && run.rows_upserted === null) return "Not counted";
  const failed = run.rows_failed ? ` · ${count(run.rows_failed)} unusable` : "";
  return `${count(run.rows_in)} read · ${count(run.rows_upserted)} written${failed}`;
}

/**
 * Requests that count against the provider's daily limit. Only Google Ads has
 * such a limit; every other source leaves it empty.
 */
export function operationsText(run: Run): string {
  if (run.operations !== null) return count(run.operations);
  return run.provider === "google_ads" ? "Not counted" : "No daily limit";
}

export function targetsText(run: Run): string {
  if (run.targets_total === null) return "Not counted";
  return run.targets_failed
    ? `${count(run.targets_failed)} of ${count(run.targets_total)} failed`
    : count(run.targets_total);
}

export function durationText(run: Run): string {
  if (run.finished_at === null) return "Still running";
  const s = Math.max(
    0,
    Math.round(
      (Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000,
    ),
  );
  return s < 1
    ? "Under 1 s"
    : s < 60
      ? `${s} s`
      : `${Math.floor(s / 60)} min ${s % 60} s`;
}

/**
 * An error as shown: the framework's short codes, and the longer codes that
 * dispatch and digest write. No row holds a token; this only shortens.
 */
export function shortError(error: string): string {
  return error.length > 120 ? `${error.slice(0, 117)}...` : error;
}
