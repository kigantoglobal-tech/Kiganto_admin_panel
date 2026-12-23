import {
  type ImportOutcome,
  importSchema,
  IMPORT_STATUSES,
  isErrorCode,
} from "../_lib/contract";

/**
 * The page's calls to its own route handlers (same origin; the browser never
 * calls the edge function). `redirect: "manual"`: when the session has ended
 * the proxy answers with a redirect to /login, which is reported as
 * "signed_out" instead of being followed.
 */
export async function postImport(
  path: "/admin/imports/validate" | "/admin/imports/apply",
  body: unknown,
  fetcher: typeof fetch = fetch,
): Promise<ImportOutcome> {
  let response: Response;
  try {
    response = await fetcher(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      redirect: "manual",
      cache: "no-store",
    });
  } catch {
    return { ok: false, error: "unreachable" };
  }
  if (
    response.type === "opaqueredirect" ||
    (response.status >= 300 && response.status < 400)
  ) {
    return { ok: false, error: "signed_out" };
  }
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return { ok: false, error: "bad_response" };
  }
  return readOutcome(json);
}

/** Re-checks what the route handler sent: the page shows nothing it did not expect. */
export function readOutcome(json: unknown): ImportOutcome {
  if (typeof json !== "object" || json === null) {
    return { ok: false, error: "bad_response" };
  }
  const value = json as Record<string, unknown>;
  if (value.ok === true) {
    const parsed = importSchema.safeParse(value.import);
    return parsed.success
      ? { ok: true, import: parsed.data }
      : { ok: false, error: "bad_response" };
  }
  if (value.ok !== false || !isErrorCode(value.error)) {
    return { ok: false, error: "bad_response" };
  }
  const outcome: ImportOutcome = { ok: false, error: value.error };
  if (
    typeof value.status === "string" &&
    (IMPORT_STATUSES as readonly string[]).includes(value.status)
  ) {
    outcome.status = value.status as (typeof IMPORT_STATUSES)[number];
  }
  if (typeof value.retryAfterSeconds === "number") {
    outcome.retryAfterSeconds = value.retryAfterSeconds;
  }
  const recorded = importSchema.safeParse(value.import);
  if (recorded.success) outcome.import = recorded.data;
  return outcome;
}
