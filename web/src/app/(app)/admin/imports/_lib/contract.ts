import { z } from "zod";
import { Constants } from "@/types/database";

/**
 * The `import` edge function's contract (orchestration/reports/P1-T18-build.md,
 * "Contract for the frontend"). Pure: no Next.js or Supabase imports, so the
 * browser and Vitest can use it too.
 *
 * Everything the function sends is parsed here before it is shown: an answer
 * of another shape is treated as "the service did not answer", never guessed.
 */

export const IMPORT_STATUSES = Constants.public.Enums.import_status;
export type ImportStatus = (typeof IMPORT_STATUSES)[number];

/** File limits of the function (docs/07 §7, P1-T18 build report "Limits"). */
export const MAX_ROWS = 2_000;
export const MAX_CSV_CHARS = 2_000_000;
/** The function's request body limit: 4 MiB. */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** A validate or apply that has not moved for this long is shown as stalled. */
export const STALLED_AFTER_MS = 5 * 60_000;

/** Template names are table names: lower case, digits and underscores. */
export const sheetNameSchema = z
  .string()
  .min(1)
  .max(63)
  .regex(/^[a-z][a-z0-9_]*$/);

export const problemSchema = z.object({
  /** Spreadsheet row: 1 = header, 2 = first data row; null = the whole file. */
  row: z.number().int().nullable(),
  /** CSV header name; null = the whole row. */
  column: z.string().nullable(),
  /** Plain text, shown as it is (React renders it as text). */
  message: z.string(),
});
export type Problem = z.infer<typeof problemSchema>;

const count = z.number().int().nonnegative().nullable();

export const importSchema = z.object({
  id: z.guid(),
  sheet: z.string(),
  file_name: z.string(),
  status: z.enum(IMPORT_STATUSES),
  rows_total: count,
  rows_ok: count,
  rows_error: count,
  errors: z.array(problemSchema).nullable().default([]),
  applied_at: z.string().nullable(),
  created_at: z.string(),
});
export type Import = z.infer<typeof importSchema>;

export const templateSchema = z.object({
  sheet: sheetNameSchema,
  order: z.number().int(),
  columns: z.array(z.string().min(1)).min(1),
  may_upload: z.boolean(),
});
export type Template = z.infer<typeof templateSchema>;

export const templatesResponseSchema = z.object({
  sheets: z.array(templateSchema),
  max_rows: z.number().int().positive().optional(),
  max_csv_chars: z.number().int().positive().optional(),
});

/** The error codes in the contract, plus the ones this app adds on its side. */
export const ERROR_CODES = [
  "bad_request",
  "unknown_sheet",
  "unauthorized",
  "sheet_not_allowed",
  "not_uploader",
  "import_not_found",
  "not_found",
  "method_not_allowed",
  "import_not_ready",
  // Round 2: the file sent to apply is not the one that was checked (sha256).
  "file_changed",
  // Round 2: another import of this person is running; nothing was written.
  "import_busy",
  "file_too_large",
  "rate_limited",
  "outcome_unknown",
  // Round 2: the apply was rolled back; the import is still ready.
  "apply_not_finished",
  "try_again",
  "internal",
  // Added by the web app: the function could not be reached, or did not
  // finish in time, or answered something that is not the contract.
  "unreachable",
  "timeout",
  "bad_response",
  // The web app's session ended (the route answered with the sign-in page).
  "signed_out",
  // The request did not come from a page of this app.
  "forbidden_origin",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const errorBodySchema = z.object({
  error: z.string(),
  message: z.string().optional(),
  status: z.string().optional(),
  retry_after_seconds: z.number().nonnegative().optional(),
  import: z.unknown().optional(),
});

/** What the app's own route handlers answer to the page. */
export type ImportOutcome =
  | { ok: true; import: Import }
  | {
      ok: false;
      error: ErrorCode;
      /** The import's status, for 409 import_not_ready. */
      status?: ImportStatus;
      /** For 429. */
      retryAfterSeconds?: number;
      /** For 502 outcome_unknown: the import as recorded. */
      import?: Import;
    };

export function isErrorCode(value: unknown): value is ErrorCode {
  return (
    typeof value === "string" &&
    (ERROR_CODES as readonly string[]).includes(value)
  );
}

/** Imports as the history list reads them (PostgREST, as the user). */
export const historyRowSchema = importSchema.omit({ errors: true }).extend({
  created_by: z.guid().nullable(),
  updated_at: z.string().optional(),
  creator: z
    .object({
      full_name: z.string(),
      display_name: z.string().nullable(),
    })
    .nullable()
    .optional(),
});
export type HistoryRow = z.infer<typeof historyRowSchema>;

/**
 * Whether a validating import has not moved for {@link STALLED_AFTER_MS}:
 * since its last change (an apply claims an old import, which stamps
 * updated_at), or since it was uploaded.
 */
export function isStalled(
  row: Pick<Import, "status" | "created_at"> & { updated_at?: string },
  now: Date = new Date(),
): boolean {
  if (row.status !== "validating") return false;
  const since = Date.parse(row.updated_at ?? row.created_at);
  return Number.isFinite(since) && now.getTime() - since > STALLED_AFTER_MS;
}

/** Cancel is the uploader's, from these statuses only (imports_bookkeeping). */
export function canCancel(status: ImportStatus): boolean {
  return status === "validating" || status === "ready" || status === "failed";
}
