import {
  errorBodySchema,
  importSchema,
  IMPORT_STATUSES,
  type ImportOutcome,
  isErrorCode,
  type Template,
  templatesResponseSchema,
} from "./contract";

/**
 * Reads the function's answer (HTTP status and JSON body) into what the page
 * shows. Pure, so every code in the contract is covered by unit tests.
 *
 * - 200 with `{ import }` of the contract's shape: the import (ready, failed
 *   or applied; a failed import carries its row problems).
 * - Every error code of the contract is kept, with `status` (409),
 *   `retry_after_seconds` (429) and `import` (502 apply_not_finished; it
 *   may be null, and outcome_unknown always has null since round 2).
 * - 401 is "unauthorized" whatever the body says: the gateway answers 401
 *   with its own body before the function runs.
 * - Anything else is "bad_response" (or "internal" for a 5xx): never guessed.
 */
export function outcomeFromAnswer(
  httpStatus: number,
  body: unknown,
): ImportOutcome {
  if (httpStatus === 200) {
    const parsed = importSchema.safeParse(
      typeof body === "object" && body !== null
        ? (body as { import?: unknown }).import
        : undefined,
    );
    return parsed.success
      ? { ok: true, import: parsed.data }
      : { ok: false, error: "bad_response" };
  }
  if (httpStatus === 401) return { ok: false, error: "unauthorized" };

  const parsed = errorBodySchema.safeParse(body);
  if (!parsed.success || !isErrorCode(parsed.data.error)) {
    return {
      ok: false,
      error: httpStatus >= 500 ? "internal" : "bad_response",
    };
  }
  const { error, status, retry_after_seconds } = parsed.data;
  const outcome: ImportOutcome = { ok: false, error };
  if (
    status !== undefined &&
    (IMPORT_STATUSES as readonly string[]).includes(status)
  ) {
    outcome.status = status as (typeof IMPORT_STATUSES)[number];
  }
  if (retry_after_seconds !== undefined) {
    outcome.retryAfterSeconds = retry_after_seconds;
  }
  if (parsed.data.import !== undefined) {
    const recorded = importSchema.safeParse(parsed.data.import);
    if (recorded.success) outcome.import = recorded.data;
  }
  return outcome;
}

/** GET /import/templates: the sheets in load order, or null when the answer is not the contract's. */
export function templatesFromAnswer(
  httpStatus: number,
  body: unknown,
): Template[] | null {
  if (httpStatus !== 200) return null;
  const parsed = templatesResponseSchema.safeParse(body);
  if (!parsed.success) return null;
  return [...parsed.data.sheets].sort((a, b) => a.order - b.order);
}
